package com.tars.agent.mobile
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Rule
import org.junit.Test
class HostSwitchPanelsTest{
 @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
 @Test fun switchHostDropsPendingFileAndBrowserState(){
  require(InstrumentationRegistry.getArguments().getString("ownedHostSwitch")=="true")
  val a=HostGateway(compose.activity,"http://127.0.0.1:3144/");val b=HostGateway(compose.activity,"http://127.0.0.1:3145/")
  var selected by mutableStateOf(a);var tools by mutableStateOf(false)
  compose.activityRule.scenario.onActivity{it.setContent{AgentTheme{Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())){
   if(tools)WorkstationToolsPanel(selected)else WorkstationFilesPanel(selected,"/owned")
  }}}}
  compose.waitUntil(5000){compose.onAllNodesWithText("A.txt").fetchSemanticsNodes().size==1}
  compose.onNodeWithText("A.txt").performScrollTo().performClick()
  compose.runOnIdle{selected=b}
  compose.waitUntil(5000){compose.onAllNodesWithText("B.txt").fetchSemanticsNodes().size==1}
  compose.onNodeWithText("A.txt").assertDoesNotExist()
  compose.onNodeWithText("B.txt").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodesWithText("B_PRIVATE_FILE").fetchSemanticsNodes().size==1}
  // The old response arrives after the new host is already visible.
  Thread.sleep(2300);compose.waitForIdle()
  compose.onNodeWithText("A_PRIVATE_FILE").assertDoesNotExist();compose.onNodeWithText("B_PRIVATE_FILE").assertExists()
  compose.runOnIdle{selected=a;tools=true}
  compose.onNodeWithText("读取工作机浏览器标签").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodesWithText("读取 · A_BROWSER").fetchSemanticsNodes().size==1}
  compose.onNodeWithText("读取工作机待审批工具").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodesWithText("A_PENDING").fetchSemanticsNodes().size==1}
  compose.runOnIdle{selected=b}
  compose.onNodeWithText("A_PENDING").assertDoesNotExist();compose.onNodeWithText("读取 · A_BROWSER").assertDoesNotExist()
  compose.onNodeWithText("允许此工具").assertDoesNotExist()
  compose.onNodeWithText("读取工作机浏览器标签").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodesWithText("读取 · B_BROWSER").fetchSemanticsNodes().size==1}
 }
}
