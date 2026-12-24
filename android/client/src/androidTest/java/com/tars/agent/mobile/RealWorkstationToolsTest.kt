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
import java.io.File
class RealWorkstationToolsTest{
 @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
 @Test fun productionBrowserAndApprovalRoundtrip()=runBlocking{
  require(InstrumentationRegistry.getArguments().getString("ownedRealTools")=="true")
  val credential=File(compose.activity.getExternalFilesDir(null),"owned-real-tools.json")
  val token=JSONObject(credential.readText()).getString("token");credential.delete()
  val host=HostGateway(compose.activity,"http://127.0.0.1:3134/");host.pair(token)
  compose.activityRule.scenario.onActivity{it.setContent{AgentTheme{Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())){WorkstationToolsPanel(host)}}}}
  compose.onNodeWithText("读取工作机浏览器标签").performScrollTo().performClick()
  compose.waitUntil(10000){compose.onAllNodesWithText("读取 · Owned production browser").fetchSemanticsNodes().size==1}
  compose.onNodeWithText("读取 · Owned production browser").performScrollTo().performClick()
  compose.waitUntil(10000){compose.onAllNodes(hasText("OWNED_PRODUCTION_BROWSER",substring=true)).fetchSemanticsNodes().size==1}
  compose.onNodeWithText("读取工作机待审批工具").performScrollTo().performClick()
  compose.waitUntil(10000){compose.onAllNodesWithText("browser_fill").fetchSemanticsNodes().size==1}
  compose.onNodeWithText("允许此工具").performScrollTo().performClick()
  compose.waitUntil(10000){compose.onAllNodesWithText("已批准此工具").fetchSemanticsNodes().size==1}
  compose.onNodeWithText("读取工作机待审批工具").performScrollTo().performClick()
  compose.waitUntil(10000){compose.onAllNodesWithText("browser_fill").fetchSemanticsNodes().size==1}
  compose.onNodeWithText("拒绝此工具").performScrollTo().performClick()
  compose.waitUntil(10000){compose.onAllNodesWithText("已拒绝此工具").fetchSemanticsNodes().size==1}
  assertEquals(1,android.view.inspector.WindowInspector.getGlobalWindowViews().size)
 }
}
