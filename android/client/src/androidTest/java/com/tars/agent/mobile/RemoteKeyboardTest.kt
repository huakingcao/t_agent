package com.tars.agent.mobile

import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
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
        tap("Win");tap("R")
        assertEquals(114 to listOf(0xffeb),events.last())
        tap("锁屏 Win+L")
        assertEquals(108 to listOf(0xffeb),events.last())
        tap("Ctrl");tap("Shift");tap("Esc")
        assertEquals(0xff1b to listOf(0xffe3,0xffe1),events.last())
        tap("Fn / F1–F12 功能键");tap("F12")
        assertEquals(0xffc9 to emptyList<Int>(),events.last())
        tap("删除");tap("退格");tap("空格")
        assertEquals(listOf(0xffff,0xff08,0x20),events.takeLast(3).map{it.first})
        tap("Ctrl");tap("取消组合键");tap("A")
        assertEquals(97 to emptyList<Int>(),events.last())
    }
}
