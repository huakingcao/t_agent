package com.tars.agent.mobile

import android.view.InputDevice
import android.view.MotionEvent
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import java.io.File

/** Actual new-client screens, measured glyphs and injected touches; never the legacy launcher. */
class NewClientVisualGalleryTest {
 @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
 private val instrumentation get()=InstrumentationRegistry.getInstrumentation()
 private fun text(label:String)=hasText(label) and hasClickAction()
 private fun audit(){
  val nodes=compose.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsActions.GetTextLayoutResult),true).fetchSemanticsNodes()
  assertTrue("Rendered screen must contain measured text",nodes.isNotEmpty())
  nodes.forEach{node->
   val layouts=mutableListOf<TextLayoutResult>()
   node.config[SemanticsActions.GetTextLayoutResult].action?.invoke(layouts)
   layouts.forEach{layout->
    if(layout.layoutInput.text.text in listOf("工作台","开发机","桌面","手机"))assertEquals("Navigation label must stay on one line",1,layout.lineCount)
    assertFalse("Truncated text: ${layout.layoutInput.text}",layout.multiParagraph.didExceedMaxLines)
    repeat(layout.lineCount){line->
     assertFalse("Ellipsized text: ${layout.layoutInput.text}",layout.isLineEllipsized(line))
     assertTrue("Glyph left clipped: ${layout.layoutInput.text}",layout.getLineLeft(line)>=-1f)
     assertTrue("Glyph right clipped: ${layout.layoutInput.text}",layout.getLineRight(line)<=layout.size.width+1f)
     assertTrue("Glyph bottom clipped: ${layout.layoutInput.text}",layout.getLineBottom(line)<=layout.size.height+1f)
    }
   }
  }
  assertEquals("Product sheets must not create platform dialogs",1,android.view.inspector.WindowInspector.getGlobalWindowViews().count{it.isShown})
 }
 private fun shot(name:String){
  compose.mainClock.advanceTimeBy(600);compose.waitForIdle();audit()
  val bitmap=instrumentation.uiAutomation.takeScreenshot() ?: throw AssertionError("Missing compositor screenshot")
  File(compose.activity.filesDir,"new-gallery-$name.png").outputStream().use{bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)}
  bitmap.recycle()
 }
 private fun tap(matcher:SemanticsMatcher,scroll:Boolean=false){
  val node=compose.onNode(matcher)
  if(scroll){
   // Lazy lists expose prefetched, unplaced semantics nodes. Existence does not
   // establish visibility; let the lazy-list action locate and place its item.
   val lazy=SemanticsMatcher.keyIsDefined(SemanticsActions.ScrollToIndex)
   if(compose.onAllNodes(lazy).fetchSemanticsNodes().isNotEmpty()){
    compose.onNode(lazy).performScrollToNode(matcher)
   }else node.performScrollTo()
  }
  compose.mainClock.advanceTimeBy(600);compose.waitForIdle()
  node.assertIsDisplayed().assertIsEnabled()
  val area=node.fetchSemanticsNode().boundsInWindow
  val full=node.getUnclippedBoundsInRoot()
  assertEquals("Touch target is horizontally clipped",with(compose.density){(full.right-full.left).toPx()},area.width,2f)
  assertEquals("Touch target is vertically clipped",with(compose.density){(full.bottom-full.top).toPx()},area.height,2f)
  compose.runOnUiThread{
   val decor=compose.activity.window.decorView
   val insets=decor.rootWindowInsets?.getInsets(android.view.WindowInsets.Type.systemBars() or android.view.WindowInsets.Type.displayCutout())
   if(insets!=null){
    assertTrue("Touch target overlaps bottom system controls",area.bottom<=decor.height-insets.bottom+2)
    assertTrue("Touch target overlaps top system controls",area.top>=insets.top-2)
   }
  }
  val location=IntArray(2);compose.runOnUiThread{compose.activity.window.decorView.getLocationOnScreen(location)}
  val now=android.os.SystemClock.uptimeMillis()
  for(action in listOf(MotionEvent.ACTION_DOWN,MotionEvent.ACTION_UP)){
   val event=MotionEvent.obtain(now,android.os.SystemClock.uptimeMillis(),action,area.center.x+location[0],area.center.y+location[1],0)
   event.source=InputDevice.SOURCE_TOUCHSCREEN
   try{assertTrue("Physical touch injection failed",instrumentation.uiAutomation.injectInputEvent(event,true))}finally{event.recycle()}
  }
  compose.mainClock.advanceTimeBy(600);compose.waitForIdle()
 }
 private fun close(){tap(text("关闭"),true);compose.onNodeWithContentDescription("连接与设置").assertExists()}
 @Test fun allEntryPagesAndNativeSheets()=runBlocking{
  require(InstrumentationRegistry.getArguments().getString("ownedDesktopFixture")==":98")
  val context=instrumentation.targetContext
  val credentials=File(context.getExternalFilesDir(null),"desktop-interaction-credentials.json")
  val config=JSONObject(credentials.readText());credentials.delete()
  val host=HostGateway(context);val previous=host.endpoint
  val vm=AgentViewModel(compose.activity.application)
  try{
   host.changeHost("http://127.0.0.1:3101/");host.pair(config.getString("token"));host.json("__test/mode?value=normal")
   // Negative control reproduces the old edge-to-edge bottom-button bug. A
   // screenshot/partial visibility check alone accepted it; real bounds must not.
   compose.activityRule.scenario.onActivity{it.setContent{AgentTheme{
    Box(Modifier.fillMaxSize()){Action("OWNED_UNSAFE_BOTTOM_BUTTON",Modifier.align(Alignment.BottomCenter).fillMaxWidth()){} }
   }}}
   val unsafe=runCatching{tap(text("OWNED_UNSAFE_BOTTOM_BUTTON"))}.exceptionOrNull()
   assertTrue("Bottom-system-bar negative control was accepted",unsafe is AssertionError)
   compose.activityRule.scenario.onActivity{it.setContent{AgentTheme{AgentRoot(vm)}}}
   shot("home")
   val navigation=listOf("工作台","开发机","桌面","手机").map{compose.onNode(text(it)).fetchSemanticsNode().boundsInRoot}
   assertTrue("Navigation widths differ",navigation.maxOf{it.width}-navigation.minOf{it.width}<1.5f)
   tap(hasContentDescription("选择工作电脑"));shot("devices");close()
   tap(hasContentDescription("连接与设置"));shot("settings")
   compose.onNodeWithText("启动内嵌网络核心").performScrollTo();shot("network")
   compose.onNodeWithText("查看工作服务状态").performScrollTo();shot("service-recovery")
   tap(text("重启工作服务"),true)
   compose.onNodeWithText("确认重启工作服务").performScrollTo();shot("service-recovery-confirm")
   tap(text("取消重启"),true);close()
   tap(text("手机"));shot("phone-list")
   tap(text("手机模型与 Key"),true);shot("providers")
   val provider=listOf("DeepSeek","GLM").map{compose.onNode(text(it)).fetchSemanticsNode().boundsInRoot}
   assertEquals(provider[0].width,provider[1].width,1.5f);assertEquals(provider[0].height,provider[1].height,1.5f)
   tap(text("GLM"),true);shot("glm-provider")
   compose.onNodeWithText("保存手机 Key").performScrollTo();shot("provider-actions");close()
   tap(text("手机工作文件与附件"),true);shot("phone-files");close()
   tap(text("开发机"))
   compose.waitUntil(10000){vm.remote.state.value.threads.isNotEmpty()}
   compose.onNode(hasScrollAction()).performScrollToNode(hasText("Native fixture chat"))
   shot("workstation-list")
   tap(text("配对开发机"),true);shot("pair");close()
   tap(text("新建开发机任务"),true);shot("new-task")
   compose.onNodeWithText("开发机工作目录").performTextReplacement("/owned-gallery")
   compose.onNodeWithText("开发机工作目录").performImeAction()
   tap(text("读取当前目录模型"),true)
   compose.waitUntil(10000){vm.remote.state.value.models.any{it.optString("id")=="native-test"}}
   tap(text("native-test"),true);shot("workstation-model")
   tap(hasText("思考强度：low",substring=true) and hasClickAction(),true);shot("workstation-effort")
   compose.onNodeWithText("解除失败请求").performScrollTo();shot("task-recovery");close()
   tap(text("查看开发机任务"),true)
   compose.waitUntil(10000){vm.remote.state.value.history!=null}
   compose.onNode(hasScrollAction()).performScrollToNode(hasText("NATIVE_RECORD_OK"))
   shot("history");tap(text("读取更早的记录"),true)
   compose.waitUntil(10000){vm.remote.state.value.history.toString().contains("NATIVE_OLDER_RECORD_OK")}
   compose.onNode(hasScrollAction()).performScrollToNode(hasText("NATIVE_OLDER_RECORD_OK"))
   shot("history-older")
   host.json("__test/mode?value=history-error");tap(text("重新读取此任务"),true)
   compose.waitUntil(10000){vm.remote.state.value.error!=null};shot("history-error")
   tap(text("工作台"));shot("return-home")
   println("NEW_CLIENT_GALLERY nativeScreens=21 physicalTouches=true glyphBounds=true singleWindow=true originalDesktopUntouched=true")
  }catch(error:Throwable){
   println("GALLERY_FAILURE remote=${vm.remote.state.value}")
   compose.onRoot().printToLog("NEW_GALLERY_FAILURE")
   val bitmap=instrumentation.uiAutomation.takeScreenshot()
   if(bitmap!=null){File(context.filesDir,"new-gallery-failure.png").outputStream().use{bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)};bitmap.recycle()}
   throw error
  }finally{vm.desktop.close();host.pending(null);host.draft("directory","");host.changeHost(previous);credentials.delete()}
 }
}
