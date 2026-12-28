package com.tars.agent.mobile

import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.dp
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test

class RemoteKeyboardTest {
    @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
    @Test fun combinationsHaveCompleteReverseRelease() {
        val events=mutableListOf<Pair<Int,Boolean>>()
        RemoteKeyComposer{code,down->events.add(code to down)}.press(0xff1b,listOf(0xffe3,0xffe1))
        assertEquals(listOf(0xffe3 to true,0xffe1 to true,0xff1b to true,0xff1b to false,0xffe1 to false,0xffe3 to false),events)
        events.clear()
        try{RemoteKeyComposer{code,down->events.add(code to down);if(code==97&&down)error("input failed")}.press(97,listOf(0xffeb))}catch(_:IllegalStateException){}
        assertEquals(listOf(0xffeb to true,97 to true,97 to false,0xffeb to false),events)
    }
    @Test fun winShiftCtrlFunctionAndArbitraryCombinationAreReachable() {
        val events=mutableListOf<Pair<Int,List<Int>>>()
        compose.activityRule.scenario.onActivity{it.setContent{AgentTheme{
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())){RemoteKeyboard(true){code,mods->events.add(code to mods)}}
        }}}
        fun tap(text:String){compose.onNodeWithText(text).performScrollTo().performTouchInput{click()}}
        tap("Win");tap("字母");tap("R")
        assertEquals(114 to listOf(0xffeb),events.last())
        tap("快捷");tap("锁屏 Win+L")
        assertEquals(108 to listOf(0xffeb),events.last())
        tap("Ctrl");tap("Shift");tap("基础");tap("Esc")
        assertEquals(0xff1b to listOf(0xffe3,0xffe1),events.last())
        tap("F1–F12");tap("F12")
        assertEquals(0xffc9 to emptyList<Int>(),events.last())
        tap("基础");tap("删除");tap("退格");tap("空格")
        assertEquals(listOf(0xffff,0xff08,0x20),events.takeLast(3).map{it.first})
        tap("Ctrl");tap("字母");tap("取消组合键");tap("A")
        assertEquals(97 to emptyList<Int>(),events.last())
    }
    @Test fun everyDesktopKeyHasUsableGlyphBoundsAndProducesItsOwnCode() {
        val events=mutableListOf<Pair<Int,List<Int>>>()
        compose.activityRule.scenario.onActivity{it.setContent{AgentTheme{
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())){RemoteKeyboard(true){code,mods->events.add(code to mods)}}
        }}}
        val keys=listOf("Esc" to 0xff1b,"Tab" to 0xff09,"回车" to 0xff0d,"退格" to 0xff08,"删除" to 0xffff,"空格" to 32,
            "Home" to 0xff50,"End" to 0xff57,"Insert" to 0xff63,"PgUp" to 0xff55,"PgDn" to 0xff56,"PrtSc" to 0xff61,
            "←" to 0xff51,"↑" to 0xff52,"↓" to 0xff54,"→" to 0xff53)
        var specialWidth:Float?=null
        fun tap(label:String,expected:Int,modifiers:List<Int> = emptyList(),uniform:Boolean=false){
            val button=compose.onNode(hasText(label) and hasClickAction()).performScrollTo().assertIsDisplayed().assertIsEnabled()
            val bounds=button.fetchSemanticsNode().boundsInRoot
            assertTrue("Touch target too short: $label",bounds.height>=with(compose.density){48.dp.toPx()}-1)
            if(uniform){if(specialWidth==null)specialWidth=bounds.width;assertEquals("Incomplete keyboard row stretched $label",specialWidth!!,bounds.width,2f)}
            compose.onAllNodes(hasText(label),useUnmergedTree=true).fetchSemanticsNodes().forEach{node->
                val results=mutableListOf<TextLayoutResult>();if(node.config.contains(SemanticsActions.GetTextLayoutResult))node.config[SemanticsActions.GetTextLayoutResult].action?.invoke(results)
                results.forEach{layout->assertFalse("Truncated key: $label",layout.multiParagraph.didExceedMaxLines)
                    repeat(layout.lineCount){line->assertFalse(layout.isLineEllipsized(line));assertTrue(layout.getLineLeft(line)>=-1f);assertTrue(layout.getLineRight(line)<=layout.size.width+1f);assertTrue(layout.getLineBottom(line)<=layout.size.height+1f)}}
            }
            button.performTouchInput{click()};assertEquals(label,expected to modifiers,events.last())
        }
        keys.forEach{(label,code)->tap(label,code,uniform=true)}
        compose.onNodeWithText("字母").performScrollTo().performTouchInput{click()}
        ('A'..'Z').forEach{tap(it.toString(),it.lowercaseChar().code)}
        ('0'..'9').forEach{tap(it.toString(),it.code)}
        compose.onNodeWithText("F1–F12").performScrollTo().performTouchInput{click()}
        (1..12).forEach{tap("F$it",0xffbd+it)}
        compose.onNodeWithText("快捷").performScrollTo().performTouchInput{click()}
        listOf(Triple("开始菜单 Win",emptyList(),0xffeb),Triple("安全界面 Ctrl+Alt+Del",listOf(0xffe3,0xffe9),0xffff),
            Triple("复制 Ctrl+C",listOf(0xffe3),99),Triple("粘贴 Ctrl+V",listOf(0xffe3),118),Triple("全选 Ctrl+A",listOf(0xffe3),97),
            Triple("撤销 Ctrl+Z",listOf(0xffe3),122),Triple("运行 Win+R",listOf(0xffeb),114),Triple("显示桌面 Win+D",listOf(0xffeb),100),
            Triple("锁屏 Win+L",listOf(0xffeb),108),Triple("切换窗口 Alt+Tab",listOf(0xffe9),0xff09),
            Triple("任务管理 Ctrl+Shift+Esc",listOf(0xffe3,0xffe1),0xff1b)).forEach{(label,mods,code)->tap(label,code,mods)}
    }
}
