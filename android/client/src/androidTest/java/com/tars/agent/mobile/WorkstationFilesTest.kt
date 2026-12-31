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
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import java.io.File

class WorkstationFilesTest {
 @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
 @Test fun independentWorkstationFilePreviewAndErrors()=runBlocking{
  require(InstrumentationRegistry.getArguments().getString("ownedFilesFixture")=="true")
  val host=HostGateway(compose.activity,"http://127.0.0.1:3133/")
  val real=InstrumentationRegistry.getArguments().getString("ownedProductionFiles")=="true"
  val directory=if(real){val file=File(compose.activity.getExternalFilesDir(null),"owned-real-files.json");val data=JSONObject(file.readText());file.delete();host.pair(data.getString("token"));data.getString("directory")}else "/owned"
  compose.activityRule.scenario.onActivity{it.setContent{AgentTheme{Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())){WorkstationFilesPanel(host,directory)}}}}
  compose.waitUntil(5000){compose.onAllNodesWithText("sample.txt").fetchSemanticsNodes().size==1}
  compose.onNodeWithText("sample.txt").performScrollTo().performClick()
  compose.waitUntil(5000){compose.onAllNodesWithText("WORKSTATION_FILE_ONLY").fetchSemanticsNodes().size==1}
  compose.onNodeWithText("WORKSTATION_FILE_ONLY").performScrollTo().assertIsDisplayed()
  compose.onNodeWithText("保存所选文件到手机").performScrollTo().assertIsEnabled()
  compose.onNodeWithText("保存所选文件到手机").performClick()
  val automation=InstrumentationRegistry.getInstrumentation().uiAutomation
  fun appHasText(text:String):Boolean{
   if(automation.rootInActiveWindow?.packageName?.toString()!=compose.activity.packageName)return false
   return try{compose.onAllNodesWithText(text).fetchSemanticsNodes().size==1}
   catch(error:IllegalStateException){if(error.message?.startsWith("No compose hierarchies found")==true)false else throw error}
  }
  compose.waitUntil(5000){automation.rootInActiveWindow?.packageName?.toString()?.contains("documentsui")==true}
  // Actual Android picker cancellation, not a fabricated activity-result callback.
  automation.executeShellCommand("input keyevent KEYCODE_BACK").use{android.os.ParcelFileDescriptor.AutoCloseInputStream(it).readBytes()}
  val cancellationStarted=android.os.SystemClock.uptimeMillis();var dismissedPickerKeyboard=false
  compose.waitUntil(5000){
   // The system picker can consume Back to hide its keyboard before cancelling.
   if(!dismissedPickerKeyboard&&android.os.SystemClock.uptimeMillis()-cancellationStarted>=600&&
    automation.rootInActiveWindow?.packageName?.toString()?.contains("documentsui")==true){
    automation.executeShellCommand("input keyevent KEYCODE_BACK").use{android.os.ParcelFileDescriptor.AutoCloseInputStream(it).readBytes()}
    dismissedPickerKeyboard=true
   }
   appHasText("已取消保存，工作机文件保留")
  }
  compose.onNodeWithText("保存所选文件到手机").performScrollTo().assertIsEnabled()
  // Save through the real system provider, then inspect the bytes it wrote.
  val exportName="tars-owned-export-${System.currentTimeMillis()}.txt"
  compose.onNodeWithText("保存所选文件到手机").performClick()
  compose.waitUntil(5000){automation.rootInActiveWindow?.packageName?.toString()?.contains("documentsui")==true}
  fun find(node:android.view.accessibility.AccessibilityNodeInfo?,predicate:(android.view.accessibility.AccessibilityNodeInfo)->Boolean):android.view.accessibility.AccessibilityNodeInfo?{
   if(node==null)return null
   if(predicate(node))return node
   for(i in 0 until node.childCount){find(node.getChild(i),predicate)?.let{return it}}
   return null
  }
  val filename=find(automation.rootInActiveWindow){it.className?.toString()=="android.widget.EditText"} ?: error("System filename control missing")
  assertTrue(filename.performAction(android.view.accessibility.AccessibilityNodeInfo.ACTION_SET_TEXT,android.os.Bundle().apply{putCharSequence(android.view.accessibility.AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,exportName)}))
  val save=find(automation.rootInActiveWindow){it.isEnabled&&it.isClickable&&(it.viewIdResourceName=="android:id/button1"||it.text?.toString()?.lowercase() in listOf("save","保存"))} ?: error("System save control missing")
  val bounds=android.graphics.Rect();save.getBoundsInScreen(bounds)
  val time=android.os.SystemClock.uptimeMillis()
  for(action in listOf(android.view.MotionEvent.ACTION_DOWN,android.view.MotionEvent.ACTION_UP)){
   val event=android.view.MotionEvent.obtain(time,android.os.SystemClock.uptimeMillis(),action,bounds.exactCenterX(),bounds.exactCenterY(),0)
   event.source=android.view.InputDevice.SOURCE_TOUCHSCREEN
   assertTrue(automation.injectInputEvent(event,true));event.recycle()
  }
  compose.waitUntil(10000){appHasText("所选工作机文件已保存到手机")}
  val exported=automation.executeShellCommand("cat /sdcard/Download/$exportName").use{android.os.ParcelFileDescriptor.AutoCloseInputStream(it).readBytes().toString(Charsets.UTF_8)}
  try{assertEquals("WORKSTATION_FILE_ONLY",exported)}finally{
   automation.executeShellCommand("rm -f /sdcard/Download/$exportName").use{android.os.ParcelFileDescriptor.AutoCloseInputStream(it).readBytes()}
  }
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
  if(real){
   compose.onNodeWithText("工作机绝对目录").performTextReplacement(directory+"/missing")
   compose.onNodeWithText("读取工作机目录").performScrollTo().performClick()
   compose.waitUntil(5000){compose.onAllNodesWithText("工作目录不存在，请选择已有目录或创建目录后重试").fetchSemanticsNodes().size==1}
   compose.onNodeWithText("inside.txt").assertDoesNotExist()
   compose.onNodeWithText("保存所选文件到手机").assertDoesNotExist()
   compose.onNodeWithText("工作机绝对目录").performTextReplacement(directory)
   compose.onNodeWithText("读取工作机目录").performScrollTo().performClick()
   compose.waitUntil(5000){compose.onAllNodesWithText("large.txt").fetchSemanticsNodes().size==1}
   compose.onNodeWithText("large.txt").performScrollTo().performClick()
   compose.waitUntil(5000){compose.onAllNodesWithText("文本预览限制为 1 MB").fetchSemanticsNodes().size==1}
   compose.onNodeWithText("保存所选文件到手机").assertDoesNotExist()
  }
  assertEquals(1,android.view.inspector.WindowInspector.getGlobalWindowViews().size)
 }
}
