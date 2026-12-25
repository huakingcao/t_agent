package com.tars.agent.mobile

import android.graphics.Point
import android.graphics.Rect
import android.view.MotionEvent
import android.view.inspector.WindowInspector
import androidx.activity.compose.setContent
import androidx.compose.runtime.*
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import java.io.File

/** Actual isolated :98 RFB pixels, physical touch and same-lease fullscreen; never the user desktop. */
class DesktopInteractionTest {
    @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
    @Test fun realPixelsClickAndFullscreenTools()=runBlocking {
        val instrumentation=InstrumentationRegistry.getInstrumentation()
        require(InstrumentationRegistry.getArguments().getString("ownedDesktopFixture")==":98")
        val context=instrumentation.targetContext
        val file=File(context.getExternalFilesDir(null),"desktop-interaction-credentials.json")
        val config=JSONObject(file.readText());file.delete()
        require(config.getString("endpoint")=="http://127.0.0.1:3101/")
        val host=HostGateway(context,config.getString("endpoint"));host.pair(config.getString("token"))
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
        val stream=DesktopStream(host,scope)
        try {
            compose.activityRule.scenario.onActivity{activity->activity.setContent{AgentTheme{
                var fullscreen by remember{mutableStateOf(true)}
                DesktopScreen(stream,fullscreen,{fullscreen=it})
            }}}
            try { compose.waitUntil(30000){stream.state.value.frames>=2} }
            catch (failure:Throwable) {
                println("DESKTOP_INITIAL_FRAME_FAILURE state=${stream.state.value}")
                throw failure
            }
            val lease=stream.state.value.lease
            assertNotNull(lease)
            val bounds=Rect()
            compose.activityRule.scenario.onActivity{activity->
                fun find(view:android.view.View):DesktopViewport? {
                    if(view is DesktopViewport)return view
                    if(view is android.view.ViewGroup)for(i in 0 until view.childCount)find(view.getChildAt(i))?.let{return it}
                    return null
                }
                assertTrue(find(activity.window.decorView)!!.getGlobalVisibleRect(bounds))
                assertEquals("Native sheets and surface must remain in one Activity window",1,WindowInspector.getGlobalWindowViews().size)
            }
            val sx=stream.state.value.width;val sy=stream.state.value.height
            val scale=minOf(bounds.width().toFloat()/sx,bounds.height().toFloat()/sy)
            fun pixel(x:Int,y:Int)=Point((bounds.left+(bounds.width()-sx*scale)/2+x*scale).toInt(),(bounds.top+(bounds.height()-sy*scale)/2+y*scale).toInt())
            fun tap(point:Point,hold:Long=50){val now=android.os.SystemClock.uptimeMillis()
                for(action in listOf(MotionEvent.ACTION_DOWN,MotionEvent.ACTION_UP)){
                    if(action==MotionEvent.ACTION_UP)Thread.sleep(hold)
                    val event=MotionEvent.obtain(now,android.os.SystemClock.uptimeMillis(),action,point.x.toFloat(),point.y.toFloat(),0)
                    event.source=android.view.InputDevice.SOURCE_TOUCHSCREEN
                    assertTrue(instrumentation.uiAutomation.injectInputEvent(event,true));event.recycle()
                }
            }
            val point=pixel(500,400)
            val probe=pixel(450,380) // Sample away from the mouse cursor at the clicked coordinate.
            // Decoder frame count alone does not prove that the Surface compositor has presented it.
            var presented=false
            val presentDeadline=System.nanoTime()+5_000_000_000L
            while(!presented&&System.nanoTime()<presentDeadline){delay(100);val shot=instrumentation.uiAutomation.takeScreenshot()!!
                val c=shot.getPixel(probe.x,probe.y);presented=android.graphics.Color.red(c)>80||android.graphics.Color.blue(c)>80;shot.recycle()}
            if(!presented){val shot=instrumentation.uiAutomation.takeScreenshot()!!
                File(context.getExternalFilesDir(null),"desktop-failure.png").outputStream().use{shot.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)}
                println("DESKTOP_FAILURE bounds=$bounds source=${sx}x$sy point=$point color=${shot.getPixel(point.x,point.y)} frames=${stream.state.value.frames} phase=${stream.state.value.phase} error=${stream.state.value.error}")
                stream.paint{bitmap->File(context.getExternalFilesDir(null),"desktop-decoded-failure.png").outputStream().use{bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)}};shot.recycle()}
            assertTrue("Decoded desktop must actually be presented before input",presented)
            val before=instrumentation.uiAutomation.takeScreenshot()!!
            val color=before.getPixel(probe.x,probe.y);before.recycle()
            tap(point)
            var changed=false
            val deadline=System.nanoTime()+10_000_000_000L
            while(!changed&&System.nanoTime()<deadline){delay(150);val shot=instrumentation.uiAutomation.takeScreenshot()!!;changed=shot.getPixel(probe.x,probe.y)!=color;shot.recycle()}
            assertTrue("Touching displayed source pixels must change the actual isolated desktop target",changed)
            // Pump the actual exit animation before tapping the former toolbar's letterbox area.
            compose.waitUntil(5000){compose.onAllNodesWithContentDescription("适应屏幕").fetchSemanticsNodes().isEmpty()}
            val events=(host.json("__test/events") as JSONObject).getJSONArray("events").length()
            // Letterboxing is visible space, not a coordinate in the remote computer.
            tap(Point(bounds.centerX(),bounds.top+80))
            delay(250)
            assertEquals("Letterbox tap must not become a remote click",events,(host.json("__test/events") as JSONObject).getJSONArray("events").length())
            tap(point,700)
            val rightDeadline=System.nanoTime()+5_000_000_000L
            var right=false
            while(!right&&System.nanoTime()<rightDeadline){right=(host.json("__test/events") as JSONObject).getJSONArray("events").objects().drop(events).any{it.optString("num")=="3"};if(!right)delay(100)}
            assertTrue("Long press must produce an actual remote right mouse button",right)
            val motion=MotionEvent.PointerCoords().apply{x=point.x.toFloat();y=point.y.toFloat();setAxisValue(MotionEvent.AXIS_VSCROLL,-0.5f)}
            val pointer=MotionEvent.PointerProperties().apply{id=0;toolType=MotionEvent.TOOL_TYPE_MOUSE}
            val now=android.os.SystemClock.uptimeMillis()
            repeat(2){
                val wheel=MotionEvent.obtain(now,android.os.SystemClock.uptimeMillis(),MotionEvent.ACTION_SCROLL,1,arrayOf(pointer),arrayOf(motion),0,0,1f,1f,0,0,android.view.InputDevice.SOURCE_MOUSE,0)
                assertTrue(instrumentation.uiAutomation.injectInputEvent(wheel,true));wheel.recycle()
            }
            for(action in listOf(android.view.KeyEvent.ACTION_DOWN,android.view.KeyEvent.ACTION_UP)){
                assertTrue(instrumentation.uiAutomation.injectInputEvent(android.view.KeyEvent(now,android.os.SystemClock.uptimeMillis(),action,android.view.KeyEvent.KEYCODE_A,0,0,android.view.KeyCharacterMap.VIRTUAL_KEYBOARD,0,0,android.view.InputDevice.SOURCE_KEYBOARD),true))
            }
            val inputDeadline=System.currentTimeMillis()+5000;var input=false
            while(!input&&System.currentTimeMillis()<inputDeadline){val captured=(host.json("__test/events") as JSONObject).getJSONArray("events").objects().drop(events)
                input=captured.any{it.optString("num")=="5"}&&captured.any{it.optString("key")=="a"};if(!input)delay(100)}
            assertTrue("Physical mouse wheel and keyboard must reach actual isolated desktop",input)
            assertEquals("Touch must keep the selected desktop lease",lease,stream.state.value.lease)
            try{compose.waitUntil(5000){compose.onAllNodesWithContentDescription("展开桌面工具").fetchSemanticsNodes().size==1}}
            catch(e:Throwable){
                val screenshot=instrumentation.uiAutomation.takeScreenshot()
                File(context.filesDir,"desktop-tool-failure.png").outputStream().use{screenshot.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)};screenshot.recycle()
                compose.onRoot(useUnmergedTree=true).printToLog("DESKTOP_TOOL_FAILURE")
                throw e
            }
            compose.onNodeWithContentDescription("适应屏幕").assertDoesNotExist()
            compose.onNodeWithContentDescription("展开桌面工具").performClick()
            compose.waitUntil(2000){compose.onAllNodesWithContentDescription("退出全屏").fetchSemanticsNodes().size==1}
            compose.onNodeWithContentDescription("退出全屏").performClick()
            assertEquals("Fullscreen changes must not create a new desktop or chat",lease,stream.state.value.lease)
            compose.onNodeWithContentDescription("桌面键盘").performClick()
            compose.onNodeWithText("电脑原始输入").assertIsDisplayed()
            compose.activityRule.scenario.onActivity{assertEquals(1,WindowInspector.getGlobalWindowViews().size)}
            compose.onNodeWithText("返回桌面").performClick()
            compose.waitUntil(3000){compose.onAllNodesWithText("电脑原始输入").fetchSemanticsNodes().isEmpty()}
            delay(250)
            val shot=instrumentation.uiAutomation.takeScreenshot()!!
            File(context.getExternalFilesDir(null),"new-desktop-interaction.png").outputStream().use{shot.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)};shot.recycle()
            println("NEW_DESKTOP_INTERACTION realRfbPixels=true physicalClick=true rightClick=true letterboxRejected=true sameLeaseFullscreen=true autoHide=true nativeSheetSingleWindow=true")
        } finally {
            compose.activityRule.scenario.onActivity{it.setContent{}}
            stream.close();scope.cancel();file.delete()
        }
    }
}
