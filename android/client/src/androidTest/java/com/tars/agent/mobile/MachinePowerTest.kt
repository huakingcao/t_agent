package com.tars.agent.mobile

import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import java.io.File

class MachinePowerTest{
 @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
 private val instrumentation get()=InstrumentationRegistry.getInstrumentation()
 private fun tap(label:String){compose.onNodeWithText(label).performScrollTo().assertIsDisplayed().performTouchInput{click()}}
 private fun host():HostGateway{
  require(InstrumentationRegistry.getArguments().getString("ownedPowerFixture")=="true")
  return HostGateway(instrumentation.targetContext,"http://127.0.0.1:3140/")
 }
 private fun render(host:HostGateway,width:Int=393,font:Float=1f){
  compose.activityRule.scenario.onActivity{it.setContent{
   val density=LocalDensity.current.density
   CompositionLocalProvider(LocalDensity provides Density(density,font)){AgentTheme{
    Column(Modifier.width(width.dp).fillMaxHeight().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
     MachinePowerPanel(host,"自有验收电脑")
    }
   }}
  }}
 }
 private fun checkGlyphs(){
  for(node in compose.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsActions.GetTextLayoutResult),useUnmergedTree=true).fetchSemanticsNodes()){
   val layouts=mutableListOf<TextLayoutResult>();node.config[SemanticsActions.GetTextLayoutResult].action?.invoke(layouts)
   for(layout in layouts)assertFalse("Clipped power UI: ${layout.layoutInput.text.text}",layout.multiParagraph.didExceedMaxLines||(0 until layout.lineCount).any{
    layout.isLineEllipsized(it)||layout.getLineLeft(it)<-1f||layout.getLineRight(it)>layout.size.width+1f||layout.getLineBottom(it)>layout.size.height+1f
   })
  }
 }
 @Test fun confirmationLostResponseAndRecoveryNeverReplayRestart()=runBlocking{
  val host=host();val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
  val file=File(instrumentation.targetContext.getExternalFilesDir(null),"power-test-credentials.json")
  val token=JSONObject(file.readText()).getString("token")
  try{
   host.powerPending(null);host.pair(token);render(host)
   compose.waitUntil(10000){compose.onAllNodesWithText("独立电源服务在线，可在未连接桌面时操作").fetchSemanticsNodes().isNotEmpty()}
   tap("重启整台电脑");tap("取消");assertEquals(0,(host.json("__test/count") as JSONObject).getInt("restarts"))
   tap("重启整台电脑");tap("确认重启电脑")
   compose.waitUntil(15000){compose.onAllNodesWithText("已确认电脑重新启动，独立电源服务已恢复；可重新连接桌面").fetchSemanticsNodes().isNotEmpty()}
   assertEquals(1,(host.json("__test/count") as JSONObject).getInt("restarts"));assertNull(host.powerPending())
   host.json("__test/drop-next")
   val controller=MachinePowerController(host,scope)
   controller.inspect().join();controller.restart(controller.state.value.bootId!!).join()
   assertNotNull(controller.state.value.error);assertNotNull(host.powerPending())
   assertEquals(2,(host.json("__test/count") as JSONObject).getInt("restarts"))
   delay(1500)
   val restored=MachinePowerController(HostGateway(instrumentation.targetContext,host.endpoint),scope)
   restored.inspect().join();assertNull(restored.state.value.error);assertNull(host.powerPending())
   assertEquals(2,(host.json("__test/count") as JSONObject).getInt("restarts"))
   assertNull(HostGateway(instrumentation.targetContext,"http://127.0.0.1:3141/").powerPending())
   val first=withContext(Dispatchers.IO){host.beginPowerRequest(restored.state.value.bootId!!)}
   val duplicate=runCatching{withContext(Dispatchers.IO){HostGateway(instrumentation.targetContext,host.endpoint).beginPowerRequest(restored.state.value.bootId!!)}}
   assertTrue(duplicate.isFailure);host.finishPowerRequest(first.getString("requestId"))
   assertEquals(1,android.view.inspector.WindowInspector.getGlobalWindowViews().count{it.isShown})
  }finally{scope.cancel();host.powerPending(null)}
 }
 @Test fun powerConfirmationFitsNarrowLargeFontAndLandscape()=runBlocking{
  val host=host()
  val credentials=File(instrumentation.targetContext.getExternalFilesDir(null),"power-test-credentials.json")
  host.pair(JSONObject(credentials.readText()).getString("token"))
  val profile=InstrumentationRegistry.getArguments().getString("powerLayoutName")
  val profiles=if(profile!=null)listOf(Triple(profile,compose.activity.resources.configuration.screenWidthDp,compose.activity.resources.configuration.fontScale))
    else listOf(Triple("narrow",320,1f),Triple("large",320,2f),Triple("xiaomi",393,1.3f),Triple("landscape",780,1f))
  for((name,width,font) in profiles){
   render(host,width,font)
   compose.waitUntil(10000){compose.onAllNodesWithText("独立电源服务在线，可在未连接桌面时操作").fetchSemanticsNodes().isNotEmpty()}
   tap("重启整台电脑");compose.waitForIdle();checkGlyphs()
   for(label in listOf("确认重启电脑","取消")){
    compose.onNodeWithText(label).performScrollTo().assertIsDisplayed();compose.waitForIdle();checkGlyphs()
    val bounds=compose.onNodeWithText(label).fetchSemanticsNode().boundsInRoot
    assertTrue(bounds.height>=48*compose.activity.resources.displayMetrics.density)
   }
   val a=compose.onNodeWithText("取消").fetchSemanticsNode().boundsInRoot
   val b=compose.onNodeWithText("确认重启电脑").fetchSemanticsNode().boundsInRoot
   assertTrue(kotlin.math.abs(a.width-b.width)<2);assertTrue(kotlin.math.abs(a.height-b.height)<2)
   val bitmap=instrumentation.uiAutomation.takeScreenshot()
   File(instrumentation.targetContext.filesDir,"power-layout-$name.png").outputStream().use{bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)};bitmap.recycle()
   tap("取消")
  }
 }
}
