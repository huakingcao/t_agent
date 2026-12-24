package com.tars.agent.mobile

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import org.json.JSONObject

data class RecoveryState(val busy:Boolean=false,val status:JSONObject?=null,val error:String?=null,val result:String?=null)

/** An unreachable phone cannot infer that the workstation needs a restart. */
class WorkstationRecovery(private val host:HostGateway,private val scope:CoroutineScope){
    private val mutable=MutableStateFlow(RecoveryState())
    val state=mutable.asStateFlow()
    private val active=java.util.concurrent.atomic.AtomicBoolean(false)
    private fun operation(work:suspend ()->Unit):Job {
        if(!active.compareAndSet(false,true))return Job().apply{complete()}
        return scope.launch {
            mutable.update{it.copy(busy=true,error=null,result=null)}
            try{work()}catch(error:CancellationException){throw error}
            catch(error:Exception){mutable.update{it.copy(error=error.message ?: "无法连接独立恢复服务")}}
            finally{active.set(false);mutable.update{it.copy(busy=false)}}
        }
    }
    fun inspect(token:String="")=operation {
        val status=host.recovery("status",token=token.trim())
        mutable.update{it.copy(status=status,result=if(status.optBoolean("ok"))"工作服务正常" else if(status.optBoolean("paused"))"工作服务已暂停" else "工作服务不可用，可尝试重启")}
    }
    fun recoverIfUnhealthy()=operation {
        val status=host.recovery("status")
        mutable.update{it.copy(status=status)}
        // A reachable, authenticated controller must explicitly report an unhealthy
        // unpaused main service. Missing fields and a failed phone network are not proof.
        if(status.opt("ok") != false || status.optBoolean("paused") || status.optBoolean("recovering") ||
            status.optLong("cooldownMs")>0 || host.recoveryRequestId()!=null)return@operation
        restartOnce("auto","")
    }
    fun restart(token:String="")=operation {restartOnce("manual",token)}
    private suspend fun restartOnce(reason:String,token:String) {
        val id=withContext(Dispatchers.IO){host.beginRecoveryRequest()}
        // A lost response retains this ID across process death; retry cannot restart twice.
        val receipt=try{host.recovery("restart",JSONObject().put("requestId",id).put("reason",reason),token.trim())}
        catch(error:HostFailure){
            // A definitive controller rejection did not leave an unknown response.
            if(error.status in 400..499)withContext(Dispatchers.IO){host.finishRecoveryRequest(id)}
            throw error
        }
        require(receipt.optString("status")=="restarted"){"重启结果未确认，请再次查询状态；原请求编号已保留"}
        withContext(Dispatchers.IO){host.finishRecoveryRequest(id)}
        mutable.update{it.copy(status=null,result="工作服务已重启，请重新连接当前电脑")}
    }
}

@Composable fun WorkstationRecoveryPanel(host:HostGateway){
    key(host){
        val scope=rememberCoroutineScope()
        val recovery=remember(host){WorkstationRecovery(host,scope)}
        val state by recovery.state.collectAsState()
        var token by remember{mutableStateOf("")}
        var confirming by remember{mutableStateOf(false)}
        Text("工作服务恢复",style=MaterialTheme.typography.titleMedium)
        Text("仅操作当前电脑：${host.endpoint}",style=MaterialTheme.typography.bodySmall)
        Text("连接不到电脑时，先检查应用内 VPN。独立恢复服务可用时，才能检查或重启工作服务。")
        Text("已有有效配对时可留空；密钥仅用于本次恢复，不会保存。",style=MaterialTheme.typography.bodySmall)
        OutlinedTextField(token,{token=it},Modifier.fillMaxWidth(),label={Text("恢复配对密钥")},
            visualTransformation=PasswordVisualTransformation(),singleLine=true)
        Action("查看工作服务状态",Modifier.fillMaxWidth(),!state.busy){recovery.inspect(token)}
        if(confirming){
            Text("重启将断开当前远程画面。电脑上的原始聊天和任务数据会保留。")
            Row(Modifier.height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(8.dp)){
                Action("取消重启",Modifier.weight(1f).fillMaxHeight(),!state.busy){confirming=false}
                Action("确认重启工作服务",Modifier.weight(1f).fillMaxHeight(),!state.busy){confirming=false;recovery.restart(token)}
            }
        }else Action("重启工作服务",Modifier.fillMaxWidth(),!state.busy){confirming=true}
        if(state.busy)Text("正在连接独立恢复服务…")
        Notice(state.error,state.result)
    }
}
