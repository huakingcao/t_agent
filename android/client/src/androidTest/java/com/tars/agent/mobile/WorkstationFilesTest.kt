package com.tars.agent.mobile
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test

class WorkstationFilesTest {
 @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
 @Test fun independentWorkstationFilePreviewAndErrors(){
  require(InstrumentationRegistry.getArguments().getString("ownedFilesFixture")=="true")
  val host=HostGateway(compose.activity,"http://127.0.0.1:3133/")
  compose.activityRule.scenario.onActivity{it.setContent{AgentTheme{Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())){WorkstationFilesPanel(host,"/owned")}}}}
  compose.waitUntil(5000){compose.onAllNodesWithText("sample.txt").fetchSemanticsNodes().size==1}
  compose.onNodeWithText("sample.txt").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodesWithText("WORKSTATION_FILE_ONLY").fetchSemanticsNodes().size==1}
  compose.onNodeWithText("WORKSTATION_FILE_ONLY").performScrollTo().assertIsDisplayed()
  compose.onNodeWithText("保存所选文件到手机").performScrollTo().assertIsEnabled()
  compose.onNodeWithText("保存所选文件到手机").performClick()
  val automation=InstrumentationRegistry.getInstrumentation().uiAutomation
  compose.waitUntil(5000){automation.rootInActiveWindow?.packageName?.toString()?.contains("documentsui")==true}
  // Actual Android picker cancellation, not a fabricated activity-result callback.
  automation.executeShellCommand("input keyevent KEYCODE_BACK").use{android.os.ParcelFileDescriptor.AutoCloseInputStream(it).readBytes()}
  compose.waitUntil(5000){compose.onAllNodesWithText("已取消保存，工作机文件保留").fetchSemanticsNodes().size==1}
  compose.onNodeWithText("保存所选文件到手机").performScrollTo().assertIsEnabled()
  compose.onNodeWithText("sample.png").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodesWithContentDescription("所选工作机文件预览").fetchSemanticsNodes().size==1}
  compose.onNodeWithContentDescription("所选工作机文件预览").performScrollTo().assertIsDisplayed()
  compose.onNodeWithText("sample.pdf").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodes(hasText("PDF 第",substring=true)).fetchSemanticsNodes().size==1}
  compose.onNodeWithText("上一页PDF").performScrollTo().assertIsNotEnabled()
  compose.onNodeWithText("bad.png").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodesWithText("图片无法解码").fetchSemanticsNodes().size==1}
  compose.onNodeWithText("保存所选文件到手机").assertDoesNotExist()
  compose.onNodeWithText("folder /").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodesWithText("inside.txt").fetchSemanticsNodes().size==1}
  compose.onNodeWithText("inside.txt").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodesWithText("WORKSTATION_FILE_ONLY").fetchSemanticsNodes().size==1}
  assertEquals(1,android.view.inspector.WindowInspector.getGlobalWindowViews().size)
 }
}
