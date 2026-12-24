package com.tars.agent.mobile

import androidx.activity.compose.setContent
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.lifecycle.viewModelScope
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.delay
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test

class WorkstationNavigationTest {
 @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
 private fun tap(label:String){compose.onNodeWithText(label).performScrollTo().assertIsDisplayed().performTouchInput{click()};compose.waitForIdle()}
 @Test fun addressSwitchAndRemovalDropForeignHistoryRoutes()=runBlocking{
  require(InstrumentationRegistry.getArguments().getString("ownedNavigationFixture")=="true")
  val context=InstrumentationRegistry.getInstrumentation().targetContext
  val preferences=context.getSharedPreferences("workstations-v1",0)
  val original=preferences.getString("devices",null);val originalDefault=preferences.getString("default",null)
  preferences.edit().putString("devices","[]").remove("default").commit()
  val vm=AgentViewModel(compose.activity.application)
  try{
   compose.activityRule.scenario.onActivity{it.setContent{AgentTheme{AgentRoot(vm)}}}
   fun save(address:String){
    compose.onNodeWithContentDescription("连接与设置").performTouchInput{click()}
    compose.onNodeWithText("开发机HTTPS地址").performTextReplacement(address)
    tap("保存工作机地址")
    compose.waitUntil(5000){vm.selected.value?.host?.endpoint==address}
   }
   save("http://127.0.0.1:3146/")
   compose.onNode(hasText("开发机") and hasClickAction()).performTouchInput{click()}
   compose.waitUntil(5000){vm.remote.state.value.threads.any{it.optString("id")=="owned-navigation-A"}}
   tap("查看开发机任务")
   compose.waitUntil(5000){compose.onAllNodesWithText("OWNED_HISTORY_A").fetchSemanticsNodes().isNotEmpty()}
   val firstHost=vm.host
   firstHost.json("__test/version?value=1")
   compose.waitUntil(8000){compose.onAllNodesWithText("OWNED_HISTORY_A_LIVE_1").fetchSemanticsNodes().isNotEmpty()}
   tap("读取更早的记录")
   compose.waitUntil(5000){compose.onAllNodesWithText("OWNED_HISTORY_A_OLDER").fetchSemanticsNodes().isNotEmpty()}
   val reads=(firstHost.json("__test/stats") as org.json.JSONObject).getInt("historyReads")
   firstHost.json("__test/version?value=2");delay(2500)
   assertEquals(reads,(firstHost.json("__test/stats") as org.json.JSONObject).getInt("historyReads"))
   compose.onNodeWithText("OWNED_HISTORY_A_OLDER").assertExists()
   tap("返回最新记录")
   compose.waitUntil(5000){compose.onAllNodesWithText("OWNED_HISTORY_A_LIVE_2").fetchSemanticsNodes().isNotEmpty()}
   compose.activityRule.scenario.moveToState(androidx.lifecycle.Lifecycle.State.CREATED)
   delay(300)
   val stoppedReads=(firstHost.json("__test/stats") as org.json.JSONObject).getInt("historyReads")
   firstHost.json("__test/version?value=3");delay(2500)
   assertEquals("A stopped Activity must not keep polling",stoppedReads,(firstHost.json("__test/stats") as org.json.JSONObject).getInt("historyReads"))
   compose.activityRule.scenario.moveToState(androidx.lifecycle.Lifecycle.State.RESUMED)
   compose.waitUntil(8000){compose.onAllNodesWithText("OWNED_HISTORY_A_LIVE_3").fetchSemanticsNodes().isNotEmpty()}
   val a=vm.selected.value!!;a.host.draft("new","KEEP_A_TASK_DRAFT")
   save("http://127.0.0.1:3147/")
   compose.waitUntil(5000){vm.remote.state.value.threads.any{it.optString("id")=="owned-navigation-B"}}
   compose.onNodeWithText("电脑原始输入框").assertDoesNotExist()
   compose.onNodeWithText("OWNED_HISTORY_A").assertDoesNotExist()
   assertEquals("KEEP_A_TASK_DRAFT",a.host.draft("new"));assertEquals("",vm.host.draft("new"));assertNull(vm.host.pending())
   tap("查看开发机任务")
   compose.waitUntil(5000){compose.onAllNodesWithText("OWNED_HISTORY_B").fetchSemanticsNodes().isNotEmpty()}
   val b=vm.selected.value!!
   compose.onNodeWithContentDescription("选择工作电脑").performTouchInput{click()}
   // The second card is selected; its removal is deliberately exercised while
   // the background route still points at that computer's original history.
   compose.onAllNodesWithText("移除电脑")[1].performScrollTo().performTouchInput{click()}
   tap("确认移除电脑")
   compose.waitUntil(5000){vm.selected.value==null}
   tap("关闭")
   compose.onNodeWithText("电脑原始输入框").assertDoesNotExist()
   compose.onNodeWithText("OWNED_HISTORY_B").assertDoesNotExist()
   assertFalse(vm.registry.devices.value.any{it.id==b.record.id})
  }finally{
   vm.registry.devices.value.toList().forEach{record->vm.registry.session(record.id).host.draft("new","");vm.registry.remove(record.id)}
   vm.desktop.close();vm.registry.close();vm.viewModelScope.cancel()
   preferences.edit().putString("devices",original).putString("default",originalDefault).commit()
  }
 }
}
