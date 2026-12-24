package com.tars.agent.mobile

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import org.json.JSONObject

/** Large tool/file output is disclosed explicitly and laid out in bounded native paragraphs. */
@Composable fun PhoneMessage(message:JSONObject){
 Panel(Modifier.fillMaxWidth()){
  val role=message.optString("role")
  Text(when(role){"user"->"你";"assistant"->"手机 Agent";"tool"->"工具结果 · ${message.optString("name")}";else->role},color=Awr.accent)
  message.optString("reasoning_content").takeIf{it.isNotEmpty()}?.let{DetailedPhoneText("思考过程",it,muted=true)}
  message.optString("content").takeIf{it.isNotEmpty()}?.let{DetailedPhoneText(if(role=="tool")"工具输出" else "消息",it,code=role=="tool")}
  message.optJSONArray("tool_calls").objects().forEach{call->
   val function=call.optJSONObject("function") ?: return@forEach
   Text("调用工具 · ${function.optString("name")}",style=MaterialTheme.typography.titleSmall)
   DetailedPhoneText("工具参数",function.optString("arguments"),code=true)
  }
 }
}

@Composable fun PhoneApprovalArguments(approval:JSONObject,onDetails:()->Unit){
 Text("操作：${approval.optString("name")}",style=MaterialTheme.typography.titleMedium)
 val args=approval.optJSONObject("args")?.toString(2) ?: "无参数"
 Text(args.take(320)+(if(args.length>320)"\n…共 ${args.length} 字符" else ""),style=MaterialTheme.typography.bodySmall,fontFamily=FontFamily.Monospace)
 if(args.length>320)Action("查看完整审批参数",Modifier.fillMaxWidth(),click=onDetails)
}

@Composable private fun DetailedPhoneText(label:String,value:String,code:Boolean=false,muted:Boolean=false){
 var expanded by remember(value){mutableStateOf(false)}
 val preview=remember(value){value.take(1600)}
 Text(preview+(if(value.length>preview.length)"\n…共 ${value.length} 字符，可展开查看完整内容" else ""),
  color=if(muted)Awr.muted else Awr.ink,fontFamily=if(code)FontFamily.Monospace else null,style=MaterialTheme.typography.bodyMedium)
 if(value.length>1600)Action("查看完整$label",Modifier.fillMaxWidth()){expanded=true}
 if(expanded){
  Column(Modifier.fillMaxWidth(),verticalArrangement=Arrangement.spacedBy(12.dp)){
   Text(label,style=MaterialTheme.typography.titleLarge)
   val paragraphs=remember(value){value.chunked(4000)}
   LazyColumn(Modifier.fillMaxWidth().height(320.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
    items(paragraphs){part->SelectionContainer{Text(part,fontFamily=if(code)FontFamily.Monospace else null)}}
   }
   Action("返回手机任务",Modifier.fillMaxWidth()){expanded=false}
  }
 }
}
