package com.tars.agent.mobile

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import org.json.JSONObject

data class MachinePowerState(val busy:Boolean=false,val bootId:String?=null,val pending:Boolean=false,val result:String?=null,val error:String?=null)

/** Never replays a POST, including after process death or a lost HTTP response. */
class MachinePowerController(private val host:HostGateway,private val scope:CoroutineScope){
    private val mutable=MutableStateFlow(MachinePowerState())
    val state=mutable.asStateFlow()
    private val active=java.util.concurrent.atomic.AtomicBoolean(false)
    private fun operation(block:suspend ()->Unit):Job{
        if(!active.compareAndSet(false,true))return Job().apply{complete()}
        return scope.launch{
            mutable.update{it.copy(busy=true,error=null)}
            try{block()}catch(error:CancellationException){throw error}
            catch(error:Exception){mutable.update{it.copy(error=error.message ?: "独立电源服务不可达；未自动重发重启指令")}}
            finally{active.set(false);mutable.update{it.copy(busy=false)}}
        }
    }
    fun inspect()=operation{inspectNow()}
    private suspend fun inspectNow():Boolean{
        val pending=withContext(Dispatchers.IO){host.powerPending()}
        mutable.update{it.copy(pending=pending!=null)}
        val status=host.power("status")
        val boot=status.optString("bootId")
        require(status.optBoolean("supported")&&boot.matches(Regex("[a-f0-9]{64}"))){"电脑尚未启用 1.1.2 整机重启管理"}
        mutable.update{it.copy(bootId=if(status.optBoolean("storageHealthy"))boot else null)}
        if(pending==null){mutable.update{it.copy(result="独立电源服务在线，可在未连接桌面时操作")};return false}
        val receipt=host.power("receipt?requestId="+pending.getString("requestId")).optJSONObject("request")
        if(receipt?.optBoolean("rebootObserved")==true){
            withContext(Dispatchers.IO){host.finishPowerRequest(pending.getString("requestId"))}
            mutable.update{it.copy(pending=false,result="已确认电脑重新启动，独立电源服务已恢复；可重新连接桌面")}
            return true
        }
        mutable.update{it.copy(result=when(receipt?.optString("status")){
            "scheduled"->"重启指令已交给系统，正在等待电脑重新上线；这还不等于重启已完成"
            "submitting","uncertain"->"指令结果待确认，请继续查询；不会自动重发"
            else->"电脑尚未记录该请求，未自动重发。请稍后查询，或等待三分钟后结束跟踪"
        })}
        return false
    }
    fun restart(confirmedBootId:String)=operation{
        val request=withContext(Dispatchers.IO){host.beginPowerRequest(confirmedBootId)}
        mutable.update{it.copy(pending=true,result="正在提交整机重启；断线时请查询结果，勿反复操作")}
        host.power("restart",request)
        mutable.update{it.copy(result="请求已记录。正在等待系统重启并重新上线…")}
        // Only GETs after submission. Leaving the sheet cancels polling, never the saved receipt.
        repeat(36){
            delay(5000)
            try{if(inspectNow())return@operation}
            catch(error:CancellationException){throw error}
            catch(_:Exception){mutable.update{it.copy(result="等待电脑重启后重新上线…；可离开此页面，稍后查询")}}
        }
        mutable.update{it.copy(result="暂未确认电脑重启完成。原请求已保存，稍后查询；未自动重发")}
    }
    fun stopTracking()=operation{
        val pending=withContext(Dispatchers.IO){host.powerPending()} ?: return@operation
        check(System.currentTimeMillis()-pending.getLong("createdAt")>=180000){"请求仍可能生效，请等待三分钟后再结束跟踪"}
        withContext(Dispatchers.IO){host.finishPowerRequest(pending.getString("requestId"))}
        mutable.update{it.copy(pending=false,result="已结束本机跟踪；这不会撤销已经提交给电脑的重启指令")}
        inspectNow()
    }
}

@Composable fun MachinePowerPanel(host:HostGateway,name:String){
    key(host){
        val scope=rememberCoroutineScope()
        val controller=remember(host){MachinePowerController(host,scope)}
        val state by controller.state.collectAsState()
        var confirming by remember{mutableStateOf<String?>(null)}
        LaunchedEffect(controller){controller.inspect()}
        Text("电脑电源与重启",style=MaterialTheme.typography.titleLarge)
        Text("目标电脑：$name",style=MaterialTheme.typography.titleMedium)
        Text(host.endpoint,style=MaterialTheme.typography.bodySmall)
        Text("独立系统服务，不依赖远程画面或 Codex。需电脑端 1.1.2；重启后原配对保留，无需重新配置。")
        Text("电脑断电、断网或系统完全死锁时，软件指令无法送达。",style=MaterialTheme.typography.bodySmall)
        Action("查询电脑与重启结果",Modifier.fillMaxWidth(),!state.busy){controller.inspect()}
        if(confirming!=null){
            Text("确认重启 $name？这会结束所有用户的程序和任务，未保存内容可能丢失。电脑约十秒后重启；这不是重启工作服务。",color=MaterialTheme.colorScheme.error)
            Row(Modifier.height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                Action("取消",Modifier.weight(1f).fillMaxHeight(),!state.busy){confirming=null}
                Action("确认重启电脑",Modifier.weight(1f).fillMaxHeight(),!state.busy){val boot=confirming!!;confirming=null;controller.restart(boot)}
            }
        }else Action("重启整台电脑",Modifier.fillMaxWidth(),!state.busy&&!state.pending&&state.bootId!=null){confirming=state.bootId}
        if(state.pending)Action("结束本次跟踪",Modifier.fillMaxWidth(),!state.busy){controller.stopTracking()}
        if(state.busy){LinearProgressIndicator(Modifier.fillMaxWidth());Text("正在处理；不会重复发送重启指令")}
        Notice(state.error,state.result)
    }
}
