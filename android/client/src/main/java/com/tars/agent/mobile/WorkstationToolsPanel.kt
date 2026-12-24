package com.tars.agent.mobile

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.*
import org.json.*

/** Workstation browser reading and explicit pending approvals use the selected host only. */
@Composable fun WorkstationToolsPanel(host:HostGateway){
 key(host){WorkstationToolsContent(host)}
}
@Composable private fun WorkstationToolsContent(host:HostGateway){
 val scope=rememberCoroutineScope();var busy by remember{mutableStateOf(false)}
 var tabs by remember{mutableStateOf(emptyList<JSONObject>())};var approvals by remember{mutableStateOf(emptyList<JSONObject>())}
 var content by remember{mutableStateOf<String?>(null)};var error by remember{mutableStateOf<String?>(null)};var result by remember{mutableStateOf<String?>(null)}
 fun work(action:suspend ()->Unit){if(busy)return;busy=true;scope.launch{try{action();error=null}catch(e:CancellationException){throw e}catch(e:Exception){error=e.message}finally{busy=false}}}
 fun unpack(value:JSONObject):String{val rows=value.optJSONArray("content").objects();return rows.filter{it.optString("type")=="text"}.joinToString("\n"){it.optString("text")}}
 Text("工作机浏览器与审批",style=MaterialTheme.typography.titleLarge)
 Text("读取当前电脑的浏览器标签页。审批只处理这台电脑明确等待授权的工具。",style=MaterialTheme.typography.bodySmall)
 Action("读取工作机浏览器标签",Modifier.fillMaxWidth(),!busy){work{
  val response=host.json("api/tools",JSONObject().put("name","browser_tabs").put("arguments",JSONObject())) as JSONObject
  tabs=JSONArray(unpack(response)).objects();content=null
 }}
 tabs.forEach{tab->Action("读取 · ${tab.optString("title").ifBlank{tab.optString("url")}}",Modifier.fillMaxWidth(),!busy){work{
  val response=host.json("api/tools",JSONObject().put("name","browser_read").put("arguments",JSONObject().put("tab",tab.getInt("id")))) as JSONObject
  val snapshot=JSONObject(unpack(response));content=listOf(snapshot.optString("title"),snapshot.optString("url"),snapshot.optString("snapshot")).joinToString("\n")
 }}}
 content?.let{Text(it,style=MaterialTheme.typography.bodySmall)}
 Action("读取工作机待审批工具",Modifier.fillMaxWidth(),!busy){work{approvals=(host.json("api/approvals") as JSONArray).objects();result=if(approvals.isEmpty())"没有等待审批的工具" else null}}
 approvals.forEach{approval->Panel(Modifier.fillMaxWidth()){
  Text(approval.optString("name"),style=MaterialTheme.typography.titleMedium);Text(approval.optJSONObject("args")?.toString() ?: "")
  Row(Modifier.height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(8.dp)){
   listOf("拒绝此工具" to false,"允许此工具" to true).forEach{(label,allowed)->Action(label,Modifier.weight(1f).fillMaxHeight(),!busy){work{
    host.json("api/approvals",JSONObject().put("id",approval.getString("id")).put("allow",allowed))
    approvals=(host.json("api/approvals") as JSONArray).objects();result=if(allowed)"已批准此工具" else "已拒绝此工具"
   }}}
  }
 }}
 Notice(error,result)
}
