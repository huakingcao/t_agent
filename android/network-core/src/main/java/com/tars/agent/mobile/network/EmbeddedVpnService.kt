package com.tars.agent.mobile.network

import android.app.*
import android.content.*
import android.net.*
import android.os.Build
import kotlinx.coroutines.*
import libtailscale.Libtailscale
import java.net.InetAddress
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

/** App-owned official VPN path; traffic and media use the system private-network route. */
class EmbeddedVpnService : android.net.VpnService(), libtailscale.IPNService {
    private val identity=UUID.randomUUID().toString()
    private val descriptorLock=Any()
    private var descriptor: android.os.ParcelFileDescriptor?=null
    private val closed=AtomicBoolean(false)
    private val established=AtomicBoolean(false)
    private var startup: Job?=null
    override fun id()=identity
    override fun onStartCommand(intent: Intent?,flags: Int,startId: Int): Int {
        val network=EmbeddedNetwork.get(this)
        if(intent?.action=="stop") { close(true);return START_NOT_STICKY }
        if(closed.get())return START_NOT_STICKY
        val manager=getSystemService(android.app.NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("private-network","开发机私有网络",NotificationManager.IMPORTANCE_LOW))
        startForeground(420,Notification.Builder(this,"private-network").setSmallIcon(android.R.drawable.stat_notify_sync)
            .setContentTitle("Tars Agent 私有工作网络").setContentText("开发机任务与桌面通过加密私有网络连接").setOngoing(true).build())
        if(startup==null)startup=network.requestVpn(this) {closed.get()}
        return START_STICKY
    }
    override fun newBuilder(): libtailscale.VPNServiceBuilder {
        val builder=Builder().setSession("Tars Agent Private Network").setBlocking(true)
        return object:libtailscale.VPNServiceBuilder {
            override fun setMTU(value: Int){builder.setMtu(value)}
            override fun addDNSServer(value: String){builder.addDnsServer(value)}
            override fun addSearchDomain(value: String){builder.addSearchDomain(value)}
            override fun addRoute(value: String,prefix: Int){builder.addRoute(value,prefix)}
            override fun excludeRoute(value: String,prefix: Int){if(Build.VERSION.SDK_INT>=33)builder.excludeRoute(IpPrefix(InetAddress.getByName(value),prefix))}
            override fun addAddress(value: String,prefix: Int){builder.addAddress(value,prefix)}
            override fun establish():libtailscale.ParcelFileDescriptor? {
                val next=try { builder.establish() ?: throw IllegalStateException("系统未建立VPN，请重新授权") }
                    catch(error:Exception){EmbeddedNetwork.get(this@EmbeddedVpnService).failure("系统未建立VPN，请重新授权");throw error}
                synchronized(descriptorLock){
                    if(closed.get()){next.close();return null}
                    descriptor?.close();descriptor=next
                }
                return object:libtailscale.ParcelFileDescriptor {override fun detach():Int=synchronized(descriptorLock){
                    check(!closed.get() && descriptor===next){"VPN descriptor is no longer active"}
                    next.detachFd().also {fd->
                        check(fd>=0){"VPN descriptor detach failed"}
                        descriptor=null;established.set(true)
                        EmbeddedNetwork.get(this@EmbeddedVpnService).vpn(identity,true)
                    }
                }}
            }
        }
    }
    override fun updateVpnStatus(value: Boolean){if(!closed.get())EmbeddedNetwork.get(this).vpn(identity,value && established.get())}
    override fun disconnectVPN(){established.set(false);synchronized(descriptorLock){descriptor?.close();descriptor=null};EmbeddedNetwork.get(this).vpn(identity,false);stopSelf()}
    override fun close()=close(false)
    private fun close(stopNetwork:Boolean){
        if(!closed.compareAndSet(false,true))return
        startup?.cancel()
        disconnectVPN()
        EmbeddedNetwork.get(this).releaseVpn(this,stopNetwork)
    }
    override fun onRevoke(){EmbeddedNetwork.get(this).failure("系统撤销了VPN授权，请重新授权连接");close(true);super.onRevoke()}
    override fun onDestroy(){close();super.onDestroy()}
}
