package com.tars.agent.mobile

import android.graphics.Point
import android.graphics.Rect
import android.view.MotionEvent
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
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
    @Test fun compatibilityColdStartCanEnableNativeOnSameLease()=runBlocking{
        require(InstrumentationRegistry.getArguments().getString("ownedDesktopFixture")==":98")
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val file=File(if(android.os.Build.VERSION.SDK_INT==30)context.filesDir else context.getExternalFilesDir(null),"product-media-credentials.json")
        val config=JSONObject(file.readText());file.delete()
        require(config.getString("endpoint")=="http://127.0.0.1:3106/")
        val host=HostGateway(context,config.getString("endpoint"));host.pair(config.getString("token"))
        val preferences=context.getSharedPreferences("desktop-preferences-v1",0)
        val key="native:${host.endpoint}";val previous=preferences.all[key]
        preferences.edit().putBoolean(key,false).commit()
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
        val stream=DesktopStream(host,scope,context)
        var viewport:DesktopViewport?=null
        fun locate(view:android.view.View):DesktopViewport? {
            if(view is DesktopViewport)return view
            if(view is android.view.ViewGroup)for(index in 0 until view.childCount){locate(view.getChildAt(index))?.let{return it}}
            return null
        }
        try{
            compose.activityRule.scenario.onActivity{activity->activity.setContent{AgentTheme{DesktopScreen(stream,true,{})}}}
            compose.waitUntil(45000){stream.inputReady&&stream.state.value.frames>=3}
            assertFalse(stream.state.value.nativeVideo)
            val lease=stream.state.value.lease
            compose.runOnUiThread{stream.nativeMode(true)}
            compose.waitUntil(45000){stream.state.value.nativeVideo&&stream.state.value.frames>=12}
            compose.activityRule.scenario.onActivity{viewport=locate(it.window.decorView)}
            compose.waitUntil(15000){(viewport?.renderedVideoFrames ?: 0)>=3}
            assertEquals("Presentation change must retain the selected desktop",lease,stream.state.value.lease)
            assertTrue(stream.inputReady)
        }finally{
            compose.runOnUiThread{stream.close()};scope.cancel()
            preferences.edit().apply{if(previous is Boolean)putBoolean(key,previous)else remove(key)}.commit()
        }
    }
    private enum class RendererFault{CREATION,STALLED,TERMINATED}
    @Test fun failedRendererFallsBackWithPixelsAndInput()=rendererFailureRecovers(RendererFault.CREATION)
    @Test fun stalledRendererFallsBackWithPixelsAndInput()=rendererFailureRecovers(RendererFault.STALLED)
    @Test fun terminatedRendererFallsBackWithPixelsAndInput()=rendererFailureRecovers(RendererFault.TERMINATED)
    private fun rendererFailureRecovers(fault:RendererFault)=runBlocking{
        require(InstrumentationRegistry.getArguments().getString("ownedDesktopFixture")==":98")
        val instrumentation=InstrumentationRegistry.getInstrumentation();val context=instrumentation.targetContext
        val credentials=File(if(android.os.Build.VERSION.SDK_INT==30)context.filesDir else context.getExternalFilesDir(null),"product-media-credentials.json")
        val config=JSONObject(credentials.readText());credentials.delete()
        require(config.getString("endpoint")=="http://127.0.0.1:3106/")
        val host=HostGateway(context,config.getString("endpoint"));host.pair(config.getString("token"))
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main);val stream=DesktopStream(host,scope,context)
        val failures=java.util.concurrent.atomic.AtomicInteger();var viewport:DesktopViewport?=null
        var surface:NativeVideoSurface?=null
        try{
            compose.activityRule.scenario.onActivity{activity->
                activity.setContent{AgentTheme{androidx.compose.ui.viewinterop.AndroidView(
                    factory={DesktopViewport(it){app,egl,failure->
                        failures.incrementAndGet()
                        when(fault){
                            RendererFault.CREATION->throw IllegalStateException("OWNED_RENDERER_FAILURE")
                            RendererFault.STALLED->object:NativeVideoSurface(app,egl,failure){override fun onFrame(frame:org.webrtc.VideoFrame){/* Intentionally stalled test renderer. */}}
                            RendererFault.TERMINATED->NativeVideoSurface(app,egl,failure).also{surface=it}
                        }
                    }.also{view->viewport=view;view.bind(stream)}},
                    modifier=androidx.compose.ui.Modifier.fillMaxSize(),onRelease={it.dispose()})}}
                stream.startIfIdle()
            }
            var nativeLease:String?=null
            if(fault!=RendererFault.CREATION){
                compose.waitUntil(15000){stream.state.value.nativeVideo&&stream.state.value.frames>=3}
                nativeLease=stream.state.value.lease
                if(fault==RendererFault.TERMINATED){
                    compose.waitUntil(10000){viewport!!.renderedVideoFrames>=10}
                    // Release a real running EGL renderer and its rendering thread,
                    // while leaving the peer/decoder alive for watchdog recovery.
                    compose.runOnUiThread{surface!!.release()}
                }
                val decoded=stream.state.value.frames
                val presented=viewport!!.renderedVideoFrames
                if(fault==RendererFault.STALLED)assertEquals("Injected stalled Surface must never present a frame",0L,presented)
                delay(1200)
                assertTrue("Decoder must continue while the injected Surface presents no frames",stream.state.value.frames>decoded)
                assertEquals("Stopped Surface must not present further native frames",presented,viewport!!.renderedVideoFrames)
            }
            compose.waitUntil(45000){stream.state.value.mediaFallback&&stream.state.value.frames>=2&&stream.inputReady}
            assertEquals("原生视频显示不可用",stream.state.value.mediaError)
            assertEquals(1,failures.get());assertFalse(stream.state.value.nativeVideo)
            val lease=stream.state.value.lease;assertNotNull(lease)
            if(fault!=RendererFault.CREATION)assertEquals("Stopped rendering must recover on the existing desktop",nativeLease,lease)
            val bounds=Rect();compose.activityRule.scenario.onActivity{assertTrue(viewport!!.getGlobalVisibleRect(bounds))}
            val source=stream.state.value;val fit=minOf(bounds.width().toFloat()/source.width,bounds.height().toFloat()/source.height)
            fun point(x:Int,y:Int)=Point((bounds.left+(bounds.width()-source.width*fit)/2+x*fit).toInt(),(bounds.top+(bounds.height()-source.height*fit)/2+y*fit).toInt())
            val tap=point(500,400);val probe=point(450,380)
            delay(500)
            val before=instrumentation.uiAutomation.takeScreenshot();val color=before.getPixel(probe.x,probe.y);before.recycle()
            val now=android.os.SystemClock.uptimeMillis()
            for(action in listOf(MotionEvent.ACTION_DOWN,MotionEvent.ACTION_UP)){
                if(action==MotionEvent.ACTION_UP)delay(50)
                val event=MotionEvent.obtain(now,android.os.SystemClock.uptimeMillis(),action,tap.x.toFloat(),tap.y.toFloat(),0)
                event.source=android.view.InputDevice.SOURCE_TOUCHSCREEN
                try{assertTrue(instrumentation.uiAutomation.injectInputEvent(event,true))}finally{event.recycle()}
            }
            withTimeout(10000){
                while(true){delay(100);val shot=instrumentation.uiAutomation.takeScreenshot();val changed=shot.getPixel(probe.x,probe.y)!=color;shot.recycle();if(changed)break}
            }
            assertEquals(lease,stream.state.value.lease);assertEquals("Failed display creation must not loop",1,failures.get())
        }finally{compose.activityRule.scenario.onActivity{stream.close()};scope.cancel()}
    }
    @Test fun wrongFingerprintFallsBackWithoutNativePixels()=runBlocking {
        require(InstrumentationRegistry.getArguments().getString("ownedDesktopFixture")==":98")
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val file=File(if(android.os.Build.VERSION.SDK_INT==30)context.filesDir else context.getExternalFilesDir(null),"product-media-credentials.json")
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
        val arguments=InstrumentationRegistry.getArguments()
        val windows=arguments.getString("ownedWindowsHost")=="tars-agent-acceptance-windows"
        require(arguments.getString("ownedDesktopFixture")==if(windows)"windows-console" else ":98")
        val instrumentation=InstrumentationRegistry.getInstrumentation()
        val context=instrumentation.targetContext
        val file=File(if(android.os.Build.VERSION.SDK_INT==30)context.filesDir else context.getExternalFilesDir(null),"product-media-credentials.json")
        val config=JSONObject(file.readText());file.delete()
        val endpoint=config.getString("endpoint")
        val privateNetwork=InstrumentationRegistry.getArguments().getString("authorizedTemporaryNode")=="tars-agent-acceptance-android"
        val ubuntu=InstrumentationRegistry.getArguments().getString("ownedUbuntuHost")=="tars-agent-acceptance-ubuntu"
        require(!windows||privateNetwork)
        require(endpoint=="http://127.0.0.1:3106/"&&!windows || privateNetwork&&(endpoint=="https://tars-system-product-name.tail83106a.ts.net:8443/"&&!windows || ubuntu&&endpoint=="https://tars-agent-acceptance-ubuntu.tail83106a.ts.net/" || windows&&endpoint=="https://tars-agent-acceptance-windows.tail83106a.ts.net/"))
        val sourceWidth=if(windows)requireNotNull(arguments.getString("ownedSourceWidth")).toInt() else if(ubuntu)arguments.getString("ownedSourceWidth")?.toInt()?:1920 else 3440
        val sourceHeight=if(windows)requireNotNull(arguments.getString("ownedSourceHeight")).toInt() else if(ubuntu)arguments.getString("ownedSourceHeight")?.toInt()?:1080 else 1440
        require(sourceWidth in 800..4096&&sourceHeight in 600..2160)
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
            assertEquals("Verify owned source geometry before mapping compositor pixels",sourceWidth,stream.state.value.width)
            assertEquals("Verify owned source geometry before mapping compositor pixels",sourceHeight,stream.state.value.height)
            val media=host.json("api/remote/media?lease=${java.net.URLEncoder.encode(stream.state.value.lease,"UTF-8")}") as JSONObject
            if(!media.optBoolean("audio")){
                val receiver=requireNotNull(stream.video)
                val peer=NativeVideo::class.java.getDeclaredField("peer").apply{isAccessible=true}.get(receiver) as org.webrtc.PeerConnection
                assertFalse("Video-only computer must not create an audio receiver",peer.transceivers.any{it.mediaType==org.webrtc.MediaStreamTrack.MediaType.MEDIA_TYPE_AUDIO})
                compose.activityRule.scenario.onActivity{stream.audio(true,1f)}
                assertEquals("电脑端尚未支持声音，请更新电脑端",stream.state.value.audioStatus)
                assertTrue("Enabling unavailable audio must preserve desktop video",stream.state.value.nativeVideo)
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
            val scale=minOf(bounds.width()/sourceWidth.toFloat(),bounds.height()/sourceHeight.toFloat())
            fun point(x:Int,y:Int)=Point((bounds.left+(bounds.width()-sourceWidth*scale)/2+x*scale).toInt(),(bounds.top+(bounds.height()-sourceHeight*scale)/2+y*scale).toInt())
            val startFrames=stream.state.value.frames;val start=android.os.SystemClock.elapsedRealtime()
            val first=instrumentation.uiAutomation.takeScreenshot();delay(10000);val second=instrumentation.uiAutomation.takeScreenshot()
            val fps=(stream.state.value.frames-startFrames)*1000.0/(android.os.SystemClock.elapsedRealtime()-start)
            assertTrue("Native stream must sustain >=8 decoded fps on this isolated link, fps=$fps",fps>=8)
            var changing=0
            for(y in 274..326 step 2)for(x in 274..326 step 2){val pixel=point(x,y)
                if(first.getPixel(pixel.x,pixel.y)!=second.getPixel(pixel.x,pixel.y))changing++}
            first.recycle();second.recycle();assertTrue("Actual compositor desktop pixels must change",changing>30)
            println("PRODUCT_VIDEO_SUSTAINED decodedFps=$fps changingCompositorPixels=$changing")
            // Media elapsed time above is real. Advance only Compose's test clock
            // so the five-second toolbar timer also completes on fast receivers.
            compose.mainClock.advanceTimeBy(5100);compose.waitForIdle()
            compose.onNodeWithContentDescription("展开桌面工具").performClick()
            compose.waitUntil(5000){compose.onAllNodesWithContentDescription("桌面键盘").fetchSemanticsNodes().isNotEmpty()}
            compose.onNodeWithContentDescription("桌面键盘").performClick()
            compose.onNodeWithText("电脑原始输入").assertExists()
            assertEquals("Native sheet must stay in the same Activity window",1,android.view.inspector.WindowInspector.getGlobalWindowViews().size)
            compose.onNodeWithText("收起面板").performClick();compose.waitForIdle();delay(350)
            val lease=stream.state.value.lease
            assertNotNull(lease);assertEquals(sourceWidth,stream.state.value.width);assertEquals(sourceHeight,stream.state.value.height)
            val sample=point(450,380)
            val shot=instrumentation.uiAutomation.takeScreenshot()
            val before=shot.getPixel(sample.x,sample.y);shot.recycle()
            assertTrue("Compositor must show source window pixels",android.graphics.Color.red(before)>20)
            val tap=point(500,400);val now=android.os.SystemClock.uptimeMillis()
            println("PRODUCT_POINTER_DIAGNOSTIC bounds=$bounds tap=$tap inputReady=${stream.inputReady} phase=${stream.state.value.phase} error=${stream.state.value.error}")
            for(action in listOf(MotionEvent.ACTION_DOWN,MotionEvent.ACTION_UP)){
                if(action==MotionEvent.ACTION_UP)Thread.sleep(70)
                val event=MotionEvent.obtain(now,android.os.SystemClock.uptimeMillis(),action,tap.x.toFloat(),tap.y.toFloat(),0)
                event.source=android.view.InputDevice.SOURCE_TOUCHSCREEN
                assertTrue(instrumentation.uiAutomation.injectInputEvent(event,true));event.recycle()
            }
            var changed=false;val deadline=System.currentTimeMillis()+5000
            while(!changed&&System.currentTimeMillis()<deadline){delay(100);val current=instrumentation.uiAutomation.takeScreenshot();changed=current.getPixel(sample.x,sample.y)!=before;current.recycle()}
            println("PRODUCT_POINTER_AFTER source=${viewport!!.sourceAt((tap.x-bounds.left).toFloat(),(tap.y-bounds.top).toFloat())} inputReady=${stream.inputReady} error=${stream.state.value.error}")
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
            // 16:9 1920x1080 fits the 480px height bound at 852 even pixels;
            // the ultrawide fixture fits the 854px width bound instead.
            fun expectedWidth(maximumWidth:Int,maximumHeight:Int):Int {
                val fit=minOf(1.0,maximumWidth.toDouble()/sourceWidth,maximumHeight.toDouble()/sourceHeight)
                return maxOf(2,(sourceWidth*fit).toInt()/2*2)
            }
            for((quality,width) in listOf(1 to expectedWidth(1920,1080),2 to expectedWidth(1280,720),3 to expectedWidth(854,480))){
                compose.activityRule.scenario.onActivity{stream.quality(quality)}
                try{compose.waitUntil(45000){stream.state.value.nativeVideo&&stream.state.value.videoWidth==width&&stream.state.value.frames>=12}}
                catch(error:Throwable){throw AssertionError("Manual quality=$quality expectedWidth=$width actual=${stream.state.value}",error)}
                assertEquals("Manual quality must preserve the selected lease",lease,stream.state.value.lease)
                val count=stream.state.value.frames;val rendered=viewport!!.renderedVideoFrames;val began=android.os.SystemClock.elapsedRealtime();delay(5000)
                val rate=(stream.state.value.frames-count)*1000.0/(android.os.SystemClock.elapsedRealtime()-began)
                val renderRate=(viewport!!.renderedVideoFrames-rendered)*1000.0/(android.os.SystemClock.elapsedRealtime()-began)
                assertTrue("Manual quality must remain usable, quality=$quality fps=$rate",rate>=8)
                assertTrue("Video must actually render, quality=$quality fps=$renderRate",renderRate>=8)
                if(quality==1&&!privateNetwork)assertTrue("Healthy 1080p-class video must render >=28fps: $renderRate",renderRate>=28)
                presets.put(JSONObject().put("quality",quality).put("width",width).put("decodedFps",rate).put("renderedFps",renderRate))
            }
            File(context.filesDir,"product-native-video-result.json").writeText(JSONObject().put("presets",presets).put("decodedFps",fps).put("changingCompositorPixels",changing)
                .put("platform",if(windows)"windows" else if(ubuntu)"ubuntu" else "owned-local").put("touch",true).put("sameLeaseSwitch",true).put("sourceWidth",sourceWidth).put("sourceHeight",sourceHeight).toString())
            println("PRODUCT_NATIVE_VIDEO compositor=true touch=true source=${sourceWidth}x${sourceHeight} sameLeaseSwitch=true")
        }catch(error:Throwable){
            runCatching {
                val failure=instrumentation.uiAutomation.takeScreenshot()
                try{File(context.filesDir,"product-native-functional-failure.png").outputStream().use {
                    failure.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)
                }}finally{failure.recycle()}
            }
            throw error
        }finally{compose.activityRule.scenario.onActivity{stream.close()};scope.cancel()}
    }
}
