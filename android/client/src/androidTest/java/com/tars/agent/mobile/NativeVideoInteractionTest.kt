package com.tars.agent.mobile

import android.graphics.Point
import android.graphics.Rect
import android.view.MotionEvent
import androidx.activity.compose.setContent
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import java.io.File

/** Exercises the real product gateway, receiver, compositor and remote input on the owned :98. */
class NativeVideoInteractionTest {
    @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
    @Test fun wrongFingerprintFallsBackWithoutNativePixels()=runBlocking {
        require(InstrumentationRegistry.getArguments().getString("ownedDesktopFixture")==":98")
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val file=File(context.getExternalFilesDir(null),"product-media-credentials.json")
        val config=JSONObject(file.readText());file.delete()
        require(config.getString("endpoint")=="http://127.0.0.1:3106/")
        val host=HostGateway(context,config.getString("endpoint"));host.pair(config.getString("token"))
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main);val stream=DesktopStream(host,scope,context)
        try{
            compose.activityRule.scenario.onActivity{activity->activity.setContent{AgentTheme{DesktopScreen(stream,true,{})}}}
            compose.waitUntil(45000){stream.state.value.phase.startsWith("兼容画面")&&stream.state.value.frames>0}
            assertFalse("Untrusted media must never become active",stream.state.value.nativeVideo)
            assertTrue("Trusted independent compatibility connection remains available",stream.state.value.frames>0)
            assertNotNull(stream.state.value.lease)
        }finally{compose.activityRule.scenario.onActivity{stream.close()};scope.cancel()}
    }
    @Test fun nativeVideoAndSameLeaseCompatibility()=runBlocking {
        require(InstrumentationRegistry.getArguments().getString("ownedDesktopFixture")==":98")
        val instrumentation=InstrumentationRegistry.getInstrumentation()
        val context=instrumentation.targetContext
        val file=File(context.getExternalFilesDir(null),"product-media-credentials.json")
        val config=JSONObject(file.readText());file.delete()
        val endpoint=config.getString("endpoint")
        val privateNetwork=InstrumentationRegistry.getArguments().getString("authorizedTemporaryNode")=="tars-agent-acceptance-android"
        require(endpoint=="http://127.0.0.1:3106/" || privateNetwork&&endpoint=="https://tars-system-product-name.tail83106a.ts.net:8443/")
        if(privateNetwork){
            val network=com.tars.agent.mobile.network.EmbeddedNetwork.get(context);network.initialize().await()
            assertEquals("tars-agent-acceptance-android",network.getDeviceName())
            assertNull("Owned emulator VPN permission required",android.net.VpnService.prepare(context))
            context.startForegroundService(android.content.Intent(context,com.tars.agent.mobile.network.EmbeddedVpnService::class.java))
            val deadline=System.currentTimeMillis()+60000
            while(System.currentTimeMillis()<deadline&&(!network.state.value.vpnActive||network.status().optString("BackendState")!="Running"))delay(100)
            assertTrue(network.state.value.vpnActive);assertEquals("Running",network.status().optString("BackendState"))
        }
        val host=HostGateway(context,config.getString("endpoint"));host.pair(config.getString("token"))
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
        val stream=DesktopStream(host,scope,context)
        var viewport:DesktopViewport?=null
        try {
            compose.activityRule.scenario.onActivity{activity->activity.setContent{AgentTheme{DesktopScreen(stream,true,{})}}}
            try{compose.waitUntil(45000){stream.state.value.nativeVideo&&stream.state.value.frames>=60}}
            catch(error:Throwable){val failed=stream.state.value
                throw AssertionError("Native video not ready: phase=${failed.phase}, dimensions=${failed.width}x${failed.height}, frames=${failed.frames}, video=${failed.nativeVideo}, mediaError=${failed.mediaError}, error=${failed.error}, lastDisconnect=${failed.lastDisconnect}",error)
            }
            val bounds=Rect()
            compose.activityRule.scenario.onActivity{activity->
                fun find(view:android.view.View):DesktopViewport? {
                    if(view is DesktopViewport)return view
                    if(view is android.view.ViewGroup)for(i in 0 until view.childCount)find(view.getChildAt(i))?.let{return it}
                    return null
                }
                viewport=find(activity.window.decorView);assertTrue(viewport!!.getGlobalVisibleRect(bounds))
            }
            val scale=minOf(bounds.width()/3440f,bounds.height()/1440f)
            fun point(x:Int,y:Int)=Point((bounds.left+(bounds.width()-3440*scale)/2+x*scale).toInt(),(bounds.top+(bounds.height()-1440*scale)/2+y*scale).toInt())
            val startFrames=stream.state.value.frames;val start=android.os.SystemClock.elapsedRealtime()
            val first=instrumentation.uiAutomation.takeScreenshot();delay(10000);val second=instrumentation.uiAutomation.takeScreenshot()
            val fps=(stream.state.value.frames-startFrames)*1000.0/(android.os.SystemClock.elapsedRealtime()-start)
            assertTrue("Native stream must sustain >=8 decoded fps on this isolated link, fps=$fps",fps>=8)
            var changing=0
            for(y in 274..326 step 2)for(x in 274..326 step 2){val pixel=point(x,y)
                if(first.getPixel(pixel.x,pixel.y)!=second.getPixel(pixel.x,pixel.y))changing++}
            first.recycle();second.recycle();assertTrue("Actual compositor desktop pixels must change",changing>30)
            println("PRODUCT_VIDEO_SUSTAINED decodedFps=$fps changingCompositorPixels=$changing")
            compose.onNodeWithContentDescription("展开桌面工具").performClick()
            compose.waitUntil(5000){compose.onAllNodesWithContentDescription("桌面键盘").fetchSemanticsNodes().isNotEmpty()}
            compose.onNodeWithContentDescription("桌面键盘").performClick()
            compose.onNodeWithText("电脑原始输入").assertExists()
            assertEquals("Native sheet must stay in the same Activity window",1,android.view.inspector.WindowInspector.getGlobalWindowViews().size)
            compose.onNodeWithText("返回桌面").performClick();compose.waitForIdle();delay(350)
            val lease=stream.state.value.lease
            assertNotNull(lease);assertEquals(3440,stream.state.value.width);assertEquals(1440,stream.state.value.height)
            val sample=point(450,380)
            val shot=instrumentation.uiAutomation.takeScreenshot()
            val before=shot.getPixel(sample.x,sample.y);shot.recycle()
            assertTrue("Compositor must show source window pixels",android.graphics.Color.red(before)>20)
            val tap=point(500,400);val now=android.os.SystemClock.uptimeMillis()
            for(action in listOf(MotionEvent.ACTION_DOWN,MotionEvent.ACTION_UP)){
                if(action==MotionEvent.ACTION_UP)Thread.sleep(70)
                val event=MotionEvent.obtain(now,android.os.SystemClock.uptimeMillis(),action,tap.x.toFloat(),tap.y.toFloat(),0)
                assertTrue(instrumentation.uiAutomation.injectInputEvent(event,true));event.recycle()
            }
            var changed=false;val deadline=System.currentTimeMillis()+5000
            while(!changed&&System.currentTimeMillis()<deadline){delay(100);val current=instrumentation.uiAutomation.takeScreenshot();changed=current.getPixel(sample.x,sample.y)!=before;current.recycle()}
            assertTrue("Native video input must change actual source pixels",changed)
            compose.activityRule.scenario.onActivity{stream.nativeMode(false)}
            compose.waitUntil(10000){!stream.state.value.nativeVideo&&stream.state.value.frames>=2&&stream.state.value.phase.startsWith("实时连接")}
            assertEquals("Compatibility switch must retain desktop lease",lease,stream.state.value.lease)
            compose.activityRule.scenario.onActivity{stream.nativeMode(true)}
            compose.waitUntil(45000){stream.state.value.nativeVideo&&stream.state.value.frames>=60}
            assertEquals(lease,stream.state.value.lease)
            // A canceled same-generation receiver must never close its replacement.
            compose.activityRule.scenario.onActivity{repeat(4){stream.nativeMode(false);stream.nativeMode(true)}}
            compose.waitUntil(45000){stream.state.value.nativeVideo&&stream.state.value.frames>=12}
            assertEquals("Rapid video toggles must retain desktop lease",lease,stream.state.value.lease)
            compose.activityRule.scenario.moveToState(androidx.lifecycle.Lifecycle.State.CREATED)
            assertFalse("Background activity must stop native video",stream.state.value.nativeVideo)
            assertEquals("Background pause retains selected lease",lease,stream.state.value.lease)
            compose.activityRule.scenario.moveToState(androidx.lifecycle.Lifecycle.State.RESUMED)
            compose.waitUntil(45000){stream.state.value.nativeVideo&&stream.state.value.frames>=12}
            assertEquals("Resume must reconnect the selected desktop without reopening its chat",lease,stream.state.value.lease)
            val presets=org.json.JSONArray()
            for((quality,width) in listOf(1 to 1920,2 to 1280,3 to 854)){
                compose.activityRule.scenario.onActivity{stream.quality(quality)}
                compose.waitUntil(45000){stream.state.value.nativeVideo&&stream.state.value.videoWidth==width&&stream.state.value.frames>=12}
                assertEquals("Manual quality must preserve the selected lease",lease,stream.state.value.lease)
                val count=stream.state.value.frames;val began=android.os.SystemClock.elapsedRealtime();delay(5000)
                val rate=(stream.state.value.frames-count)*1000.0/(android.os.SystemClock.elapsedRealtime()-began)
                assertTrue("Manual quality must remain usable, quality=$quality fps=$rate",rate>=8)
                presets.put(JSONObject().put("quality",quality).put("width",width).put("decodedFps",rate))
            }
            File(context.filesDir,"product-native-video-result.json").writeText(JSONObject().put("presets",presets).put("decodedFps",fps).put("changingCompositorPixels",changing)
                .put("touch",true).put("sameLeaseSwitch",true).put("sourceWidth",3440).put("sourceHeight",1440).toString())
            println("PRODUCT_NATIVE_VIDEO compositor=true touch=true source=3440x1440 sameLeaseSwitch=true")
        }finally{compose.activityRule.scenario.onActivity{stream.close()};scope.cancel()}
    }
}
