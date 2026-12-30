package com.tars.agent.mobile

import android.view.InputDevice
import android.view.MotionEvent
import androidx.activity.compose.setContent
import androidx.compose.runtime.*
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.text.TextLayoutResult
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import java.io.File

/** Real isolated desktop underneath measured controls, including the actual Android IME. */
class DesktopVisualGalleryTest {
 @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
 private val instrumentation get()=InstrumentationRegistry.getInstrumentation()
 private fun shot(name:String){
  println("Owned desktop gallery screenshot: $name")
  compose.mainClock.advanceTimeBy(600);compose.waitForIdle()
  compose.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsActions.GetTextLayoutResult),true).fetchSemanticsNodes().forEach{node->
   val layouts=mutableListOf<TextLayoutResult>()
   node.config[SemanticsActions.GetTextLayoutResult].action?.invoke(layouts)
   layouts.forEach{layout->
    if(layout.layoutInput.text.text in listOf("Esc","Tab","回车"))assertEquals("Keyboard key label must stay on one line",1,layout.lineCount)
    assertFalse("Text truncated: ${layout.layoutInput.text}",layout.multiParagraph.didExceedMaxLines)
    repeat(layout.lineCount){line->
     assertFalse("Text ellipsized: ${layout.layoutInput.text}",layout.isLineEllipsized(line))
     assertTrue("Glyph clipped: ${layout.layoutInput.text}",layout.getLineLeft(line)>=-1f&&layout.getLineRight(line)<=layout.size.width+1f&&layout.getLineBottom(line)<=layout.size.height+1f)
    }
   }
  }
  assertEquals("Sheets must share the desktop Activity",1,android.view.inspector.WindowInspector.getGlobalWindowViews().count{it.isShown})
  val image=instrumentation.uiAutomation.takeScreenshot() ?: error("Missing compositor screenshot")
  try{File(compose.activity.filesDir,"desktop-gallery-$name.png").outputStream().use{image.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)}}finally{image.recycle()}
 }
 private fun tap(matcher:SemanticsMatcher,scroll:Boolean=false){
  println("Owned desktop gallery tap: $matcher; scroll=$scroll")
  val node=compose.onNode(matcher)
  if(scroll){
   var parent=node.fetchSemanticsNode().parent
   var scrollable=false
   while(parent!=null){if(parent.config.contains(SemanticsActions.ScrollBy))scrollable=true;parent=parent.parent}
   if(scrollable)node.performScrollTo()
  }
  compose.mainClock.advanceTimeBy(600);compose.waitForIdle()
  node.assertIsDisplayed().assertIsEnabled()
  val area=node.fetchSemanticsNode().boundsInWindow
  val full=node.getUnclippedBoundsInRoot()
  assertEquals("Clipped touch width",with(compose.density){(full.right-full.left).toPx()},area.width,2f)
  assertEquals("Clipped touch height",with(compose.density){(full.bottom-full.top).toPx()},area.height,2f)
  compose.runOnUiThread{
   val decor=compose.activity.window.decorView
   val insets=decor.rootWindowInsets?.getInsets(android.view.WindowInsets.Type.systemBars() or android.view.WindowInsets.Type.ime() or android.view.WindowInsets.Type.displayCutout())
   if(insets!=null){assertTrue("Control under system/IME top",area.top>=insets.top-2);assertTrue("Control under system/IME bottom",area.bottom<=decor.height-insets.bottom+2)}
  }
  val location=IntArray(2);compose.runOnUiThread{compose.activity.window.decorView.getLocationOnScreen(location)}
  val now=android.os.SystemClock.uptimeMillis()
  for(action in listOf(MotionEvent.ACTION_DOWN,MotionEvent.ACTION_UP)){
   val event=MotionEvent.obtain(now,android.os.SystemClock.uptimeMillis(),action,area.center.x+location[0],area.center.y+location[1],0)
   event.source=InputDevice.SOURCE_TOUCHSCREEN
   try{assertTrue(instrumentation.uiAutomation.injectInputEvent(event,true))}finally{event.recycle()}
  }
  compose.mainClock.advanceTimeBy(600);compose.waitForIdle()
 }
 @Test fun fullscreenQualityAndKeyboardRemainReachable()=runBlocking{
  require(InstrumentationRegistry.getArguments().getString("ownedDesktopFixture")==":98")
  val context=instrumentation.targetContext
  val originalError=File(context.filesDir,"desktop-gallery-original-error.txt").also{it.delete()}
  val file=File(context.getExternalFilesDir(null),"desktop-interaction-credentials.json")
  val config=JSONObject(file.readText());file.delete()
  require(config.getString("endpoint")=="http://127.0.0.1:3101/")
  val host=HostGateway(context,config.getString("endpoint"));host.pair(config.getString("token"))
  val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
  val stream=DesktopStream(host,scope)
  fun icon(name:String)=hasContentDescription(name)
  fun button(name:String)=hasText(name) and hasClickAction()
  fun expand(){tap(icon("展开桌面工具"))}
  try{
   compose.activityRule.scenario.onActivity{it.setContent{AgentTheme{
    var fullscreen by remember{mutableStateOf(true)}
    DesktopScreen(stream,fullscreen,{fullscreen=it})
   }}}
   compose.waitUntil(30000){stream.state.value.frames>=2}
   val lease=stream.state.value.lease;assertNotNull(lease)
   compose.mainClock.advanceTimeBy(6000);compose.waitForIdle()
   shot("fullscreen-hidden")
   compose.onNodeWithContentDescription("桌面键盘").assertDoesNotExist()
   expand();shot("fullscreen-tools")
   tap(icon("电脑声音设置"));shot("audio")
   compose.onNodeWithText("播放电脑声音").assertExists()
   tap(icon("播放电脑声音"),true);assertFalse(stream.state.value.audioEnabled)
   tap(icon("播放电脑声音"),true);assertTrue(stream.state.value.audioEnabled)
   tap(icon("电脑声音播放音量"),true)
   assertTrue("Sound slider must update local volume",stream.state.value.audioVolume in .45f.. .55f)
   shot("audio-volume")
   tap(button("收起面板"));expand()
   tap(icon("画质与分辨率"));shot("quality")
   for((index,label) in listOf("自动","清晰","均衡","省流").withIndex()){
    val matcher=(hasText(label) or hasText("已选 · $label")) and hasClickAction()
    tap(matcher,true)
    compose.waitUntil(15000){stream.state.value.quality==index&&stream.inputReady}
    assertEquals("Quality switch changed the computer lease",lease,stream.state.value.lease)
   }
   tap(button("桌面分辨率设置"),true)
   compose.waitUntil(10000){compose.onAllNodes(hasText("工作机驱动未提供可切换的显示模式。") or hasText("显示器：",substring=true)).fetchSemanticsNodes().isNotEmpty()}
   shot("display-modes")
   tap(button("收起面板"));expand()
   tap(icon("桌面键盘"));compose.onNodeWithText("电脑原始输入").assertIsDisplayed();shot("keyboard")
   for((bank,key,name) in listOf(Triple("字母","A","keyboard-letters"),Triple("F1–F12","F12","keyboard-functions"),Triple("快捷","锁屏 Win+L","keyboard-shortcuts"))){
    tap(button(bank),true)
    compose.onNode(button(key)).assertExists().assertIsEnabled()
    shot(name)
    assertEquals("Keyboard bank changed the computer lease",lease,stream.state.value.lease)
   }
   tap(button("基础"),true)
   if(compose.onAllNodes(button("文字输入")).fetchSemanticsNodes().isNotEmpty())tap(button("文字输入"),true)
   tap(hasText("输入电脑文字"),true);
   compose.waitUntil(5000){compose.activity.window.decorView.rootWindowInsets?.isVisible(android.view.WindowInsets.Type.ime())==true}
   compose.onNodeWithText("输入电脑文字").performTextReplacement("OWNED_UNSENT_KEYBOARD_DRAFT")
   shot("keyboard-ime")
   instrumentation.uiAutomation.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK)
   compose.waitUntil(5000){compose.activity.window.decorView.rootWindowInsets?.isVisible(android.view.WindowInsets.Type.ime())!=true}
   tap(button("收起面板"));expand();tap(icon("画质与分辨率"))
   tap(button("收起面板"));expand();tap(icon("桌面键盘"))
   compose.onNodeWithText("OWNED_UNSENT_KEYBOARD_DRAFT").assertExists()
   tap(button("收起面板"));expand();tap(icon("退出全屏"));shot("windowed")
   assertEquals("Fullscreen and keyboard changed the computer lease",lease,stream.state.value.lease)
  }catch(error:Throwable){
   // Disposal can itself fail after a composition error. Keep the triggering
   // stack independently so cleanup cannot hide the first failing interaction.
   originalError.writeText(error.stackTraceToString())
   val image=instrumentation.uiAutomation.takeScreenshot()
   if(image!=null)try{File(context.filesDir,"desktop-gallery-failure.png").outputStream().use{image.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)}}finally{image.recycle()}
   throw error
  }finally{
   compose.activityRule.scenario.onActivity{it.setContent{}}
   stream.close();scope.cancel();file.delete()
  }
 }
}
