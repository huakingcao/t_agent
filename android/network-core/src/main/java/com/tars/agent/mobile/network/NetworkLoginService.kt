package com.tars.agent.mobile.network

import android.app.*
import android.content.Intent
import android.os.IBinder
import kotlinx.coroutines.*

/** Keeps the user's in-progress interactive login alive while the browser is in front. */
class NetworkLoginService:Service(){
    private val scope=CoroutineScope(SupervisorJob()+Dispatchers.IO)
    private var login:Job?=null
    override fun onBind(intent:Intent?):IBinder?=null
    override fun onStartCommand(intent:Intent?,flags:Int,startId:Int):Int {
        if(intent?.action=="cancel"){stopSelf();return START_NOT_STICKY}
        val manager=getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("network-login","私有网络登录",NotificationManager.IMPORTANCE_LOW))
        val cancel=PendingIntent.getService(this,421,Intent(this,NetworkLoginService::class.java).setAction("cancel"),PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        startForeground(421,Notification.Builder(this,"network-login").setSmallIcon(android.R.drawable.stat_notify_sync)
            .setContentTitle("正在连接私有工作网络").setContentText("请完成浏览器账号授权，身份将在本机加密保存")
            .setOngoing(true).addAction(Notification.Action.Builder(null,"取消登录",cancel).build()).build())
        if(login==null)login=scope.launch {
            val network=EmbeddedNetwork.get(this@NetworkLoginService)
            network.loginProgress(true)
            try {
                // Reopening settings must not force an already paired node to reauthenticate.
                if(network.status().optJSONObject("CurrentTailnet")==null) network.requestLogin()
                val deadline=System.nanoTime()+600_000_000_000L
                while(isActive&&System.nanoTime()<deadline){
                    if(network.status().optJSONObject("CurrentTailnet")!=null)return@launch
                    delay(500)
                }
                network.failure("账号登录等待超时，可重新发起登录；手机本地任务仍可使用")
            }catch(error:CancellationException){throw error}
            catch(error:Exception){network.failure(error.message ?: "账号登录失败，请重试")}
            finally{network.loginProgress(false);stopSelf()}
        }
        return START_NOT_STICKY
    }
    override fun onDestroy(){scope.cancel();super.onDestroy()}
}
