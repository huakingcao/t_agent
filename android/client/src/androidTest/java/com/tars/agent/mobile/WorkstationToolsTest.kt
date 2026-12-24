package com.tars.agent.mobile
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test

class WorkstationToolsTest{
 @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
 @Test fun readBrowserAndDecideOnlyCurrentWorkstationApprovals()=runBlocking{
  require(InstrumentationRegistry.getArguments().getString("ownedToolsFixture")=="true")
  val host=HostGateway(compose.activity,"http://127.0.0.1:3134/")
  compose.activityRule.scenario.onActivity{it.setContent{AgentTheme{Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())){WorkstationToolsPanel(host)}}}}
  compose.onNodeWithText("读取工作机浏览器标签").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodesWithText("读取 · Owned browser tab").fetchSemanticsNodes().size==1}
  compose.onNodeWithText("读取 · Owned browser tab").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodes(hasText("OWNED_BROWSER_SNAPSHOT",substring=true)).fetchSemanticsNodes().size==1}
  compose.onNodeWithText("读取工作机待审批工具").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodesWithText("owned_click").fetchSemanticsNodes().size==1}
  compose.onNodeWithText("允许此工具").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodesWithText("已批准此工具").fetchSemanticsNodes().size==1}
  assertEquals(true,(host.json("events") as JSONObject).getJSONArray("decisions").getJSONObject(0).getBoolean("allow"))
  compose.onNodeWithText("读取工作机待审批工具").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodesWithText("owned_click").fetchSemanticsNodes().size==1}
  compose.onNodeWithText("拒绝此工具").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodesWithText("已拒绝此工具").fetchSemanticsNodes().size==1}
  val decisions=(host.json("events") as JSONObject).getJSONArray("decisions")
  assertEquals(2,decisions.length());assertFalse(decisions.getJSONObject(1).getBoolean("allow"))
  host.json("fault")
  compose.onNodeWithText("读取工作机待审批工具").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodesWithText("owned_click").fetchSemanticsNodes().size==1}
  compose.onNodeWithText("允许此工具").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodesWithText("审批已结束或不存在").fetchSemanticsNodes().size==1}
  assertEquals(2,(host.json("events") as JSONObject).getJSONArray("decisions").length())
 }
}
