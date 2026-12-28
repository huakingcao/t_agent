package com.tars.agent.mobile

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity

/** One-shot modifiers: complete down/up pairs, never leave a remote key latched after dismissal. */
internal class RemoteKeyComposer(private val send:(Int,Boolean)->Unit) {
    fun press(code:Int,modifiers:List<Int> = emptyList()) {
        val held=modifiers.distinct()
        try { held.forEach{send(it,true)};try{send(code,true)}finally{send(code,false)} }
        finally { held.asReversed().forEach{send(it,false)} }
    }
}

@Composable internal fun RemoteKeyboard(inputReady:Boolean,onKey:(Int,List<Int>)->Unit) {
    val fontScale=LocalDensity.current.fontScale
    val narrow=LocalConfiguration.current.screenWidthDp<400
    val smallKeys=if(fontScale>=1.4f||narrow)4 else 6
    val wideKeys=if(fontScale>=1.4f)2 else 4
    var modifiers by remember{mutableStateOf(emptyList<Int>())}
    var functions by remember{mutableStateOf(false)}
    fun press(code:Int){onKey(code,modifiers);modifiers=emptyList()}
    Text("组合键：选中 Ctrl / Shift / Alt / Win，再点按键；发送后自动释放。")
    listOf("Ctrl" to 0xffe3,"Shift" to 0xffe1,"Alt" to 0xffe9,"Win" to 0xffeb).chunked(wideKeys).forEach{row->
        Row(Modifier.height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(6.dp)){
            row.forEach{(label,code)->Action((if(code in modifiers)"✓ " else "")+label,Modifier.weight(1f).fillMaxHeight(),inputReady){
                modifiers=if(code in modifiers)modifiers-code else modifiers+code
            }}
            repeat(wideKeys-row.size){Spacer(Modifier.weight(1f))}
        }
    }
    if(modifiers.isNotEmpty()) Action("取消组合键",Modifier.fillMaxWidth()){modifiers=emptyList()}
    val rows=listOf(
        listOf("Esc" to 0xff1b,"Tab" to 0xff09,"回车" to 0xff0d),
        listOf("退格" to 0xff08,"删除" to 0xffff,"空格" to 0x20),
        listOf("Home" to 0xff50,"End" to 0xff57,"Insert" to 0xff63),
        listOf("PgUp" to 0xff55,"PgDn" to 0xff56,"PrtSc" to 0xff61),
        listOf("←" to 0xff51,"↑" to 0xff52,"↓" to 0xff54,"→" to 0xff53))
    val specialColumns=if(fontScale>=1.4f)2 else 3
    rows.flatMap{it}.chunked(specialColumns).forEach{row->Row(Modifier.height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(6.dp)){
        row.forEach{(label,code)->Action(label,Modifier.weight(1f).fillMaxHeight(),inputReady){press(code)}}
        repeat(specialColumns-row.size){Spacer(Modifier.weight(1f))}
    }}
    // Fn is handled by physical keyboard firmware, not a portable remote keysym.
    Action(if(functions)"收起 Fn / F1–F12" else "Fn / F1–F12 功能键",Modifier.fillMaxWidth()){functions=!functions}
    if(functions){
        Text("Fn 通常由实体键盘硬件处理；这里直接发送它对应的 F1–F12。")
        (1..12).chunked(if(fontScale>=1.4f)2 else 4).forEach{row->Row(Modifier.height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(6.dp)){
            row.forEach{n->Action("F$n",Modifier.weight(1f).fillMaxHeight(),inputReady){press(0xffbd+n)}}
        }}
    }
    Text("字母与数字（用于 Win+R、Ctrl+A 等组合）")
    (('A'..'Z').map{it.toString() to it.lowercaseChar().code}+('0'..'9').map{it.toString() to it.code}).chunked(smallKeys).forEach{row->
        Row(Modifier.height(IntrinsicSize.Min),horizontalArrangement=Arrangement.spacedBy(4.dp)){
            row.forEach{(label,code)->Action(label,Modifier.weight(1f).fillMaxHeight(),inputReady){press(code)}}
            repeat(smallKeys-row.size){Spacer(Modifier.weight(1f))}
        }
    }
    Text("常用快捷键")
    listOf(Triple("开始菜单 Win",emptyList(),0xffeb),Triple("安全界面 Ctrl+Alt+Del",listOf(0xffe3,0xffe9),0xffff),Triple("复制 Ctrl+C",listOf(0xffe3),99),Triple("粘贴 Ctrl+V",listOf(0xffe3),118),
        Triple("全选 Ctrl+A",listOf(0xffe3),97),Triple("撤销 Ctrl+Z",listOf(0xffe3),122),
        Triple("运行 Win+R",listOf(0xffeb),114),Triple("显示桌面 Win+D",listOf(0xffeb),100),Triple("锁屏 Win+L",listOf(0xffeb),108),
        Triple("切换窗口 Alt+Tab",listOf(0xffe9),0xff09),Triple("任务管理 Ctrl+Shift+Esc",listOf(0xffe3,0xffe1),0xff1b)
    ).forEach{(label,mods,code)->Action(label,Modifier.fillMaxWidth(),inputReady){onKey(code,mods);modifiers=emptyList()}}
}
