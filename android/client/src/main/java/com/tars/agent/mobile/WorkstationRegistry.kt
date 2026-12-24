package com.tars.agent.mobile

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.*
import org.json.*
import java.util.UUID

data class Workstation(val id: String, val name: String, val endpoint: String, val nodeId: String? = null)

/** Stable per-computer records; no network request is silently retargeted when selection changes. */
class WorkstationRegistry(private val context: Context, private val parent: CoroutineScope) {
    private val preferences=context.getSharedPreferences("workstations-v1",0)
    private val sessions=mutableMapOf<String,WorkstationSession>()
    private val mutable=MutableStateFlow(read())
    val devices=mutable.asStateFlow()
    private fun read():List<Workstation> {
        val value=preferences.getString("devices","[]")!!
        return JSONArray(value).objects().map { Workstation(it.getString("id"),it.getString("name"),it.getString("endpoint"),it.optString("nodeId").ifEmpty { null }) }
    }
    private fun persist(values:List<Workstation>) {
        val rows=JSONArray();values.forEach { rows.put(JSONObject().put("id",it.id).put("name",it.name).put("endpoint",it.endpoint).put("nodeId",it.nodeId)) }
        check(preferences.edit().putString("devices",rows.toString()).commit()) { "电脑列表保存失败" }
        mutable.value=values
    }
    @Synchronized fun add(name:String,endpoint:String,nodeId:String?=null):Workstation {
        require(name.isNotBlank() && name.length<=100) { "请输入电脑名称" }
        val normalized=validateHost(endpoint)
        require(devices.value.none { it.endpoint==normalized || nodeId!=null && it.nodeId==nodeId }) { "此电脑已经添加" }
        val record=Workstation(UUID.randomUUID().toString(),name.trim(),normalized,nodeId)
        persist(devices.value+record);return record
    }
    @Synchronized fun rename(id:String,name:String) {
        require(name.isNotBlank() && name.length<=100)
        require(devices.value.any { it.id==id })
        persist(devices.value.map { if(it.id==id)it.copy(name=name.trim())else it })
    }
    @Synchronized fun session(id:String):WorkstationSession = sessions.getOrPut(id) {
        val record=devices.value.firstOrNull { it.id==id } ?: throw IllegalArgumentException("电脑记录不存在")
        val scope=CoroutineScope(parent.coroutineContext+SupervisorJob(parent.coroutineContext[kotlinx.coroutines.Job]))
        WorkstationSession(record,HostGateway(context,record.endpoint),scope,context)
    }
    @Synchronized fun remove(id:String) { sessions.remove(id)?.close();persist(devices.value.filterNot { it.id==id });if(preferences.getString("default",null)==id)preferences.edit().remove("default").commit() }
    fun default(id:String) { require(devices.value.any { it.id==id });check(preferences.edit().putString("default",id).commit()) }
    fun default():String?=preferences.getString("default",null)
    @Synchronized fun close() { sessions.values.forEach { it.close() };sessions.clear() }
}
class WorkstationSession(val record:Workstation,val host:HostGateway,val scope:CoroutineScope,context:Context?=null) {
    val tasks=RemoteTasks(host,scope)
    val desktop=DesktopStream(host,scope,context)
    fun close(){desktop.close();scope.cancel()}
}
fun validateHost(value:String):String {
    val url=java.net.URI(value.trim())
    require(url.userInfo==null&&url.query==null&&url.fragment==null&&(url.path.isNullOrEmpty()||url.path=="/")) { "请输入工作机根地址" }
    require(url.scheme=="https"&&url.host?.endsWith(".ts.net")==true || BuildConfig.DEBUG&&url.scheme=="http"&&url.host=="127.0.0.1") { "工作机必须使用Tailscale HTTPS" }
    return value.trim().trimEnd('/')+"/"
}
