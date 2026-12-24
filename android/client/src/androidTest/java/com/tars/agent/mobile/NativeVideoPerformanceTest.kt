package com.tars.agent.mobile

import android.graphics.Rect
import android.view.MotionEvent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.activity.compose.setContent
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File

/** Uses the production Android frame clock. Compose test clocks must not drive performance samples. */
class NativeVideoPerformanceTest {
    @Test fun sustainedVideoAndPhysicalSheets()=runBlocking {
        val instrumentation=InstrumentationRegistry.getInstrumentation()
        require(InstrumentationRegistry.getArguments().getString("ownedDesktopFixture")==":98")
        val context=instrumentation.targetContext
        val credentials=File(context.getExternalFilesDir(null),"product-media-credentials.json")
        val config=JSONObject(credentials.readText());credentials.delete()
        val endpoint=config.getString("endpoint")
        val privateNetwork=InstrumentationRegistry.getArguments().getString("authorizedTemporaryNode")=="tars-agent-acceptance-android"
        require(endpoint=="http://127.0.0.1:3106/"||privateNetwork&&endpoint=="https://tars-system-product-name.tail83106a.ts.net:8443/")
        if(privateNetwork){
            val network=com.tars.agent.mobile.network.EmbeddedNetwork.get(context);network.initialize().await()
            assertEquals("tars-agent-acceptance-android",network.getDeviceName())
            assertNull(android.net.VpnService.prepare(context))
            context.startForegroundService(android.content.Intent(context,com.tars.agent.mobile.network.EmbeddedVpnService::class.java))
            withTimeout(60000){while(!network.state.value.vpnActive||network.status().optString("BackendState")!="Running")delay(100)}
        }
        val host=HostGateway(context,endpoint);host.pair(config.getString("token"))
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
        val stream=DesktopStream(host,scope,context)
        val scenario=ActivityScenario.launch(AgentActivity::class.java)
        fun find(node:AccessibilityNodeInfo?,name:String):Rect? {
            if(node==null)return null
            if(node.contentDescription?.toString()==name||node.text?.toString()==name){
                val bounds=Rect();node.getBoundsInScreen(bounds)
                if(node.isVisibleToUser&&!bounds.isEmpty)return bounds
            }
            for(i in 0 until node.childCount){val child=node.getChild(i);try{find(child,name)?.let{return it}}finally{child?.recycle()}}
            return null
        }
        fun bounds(name:String):Rect? {instrumentation.uiAutomation.clearCache();val root=instrumentation.uiAutomation.rootInActiveWindow;try{return find(root,name)}finally{root?.recycle()}}
        suspend fun visible(name:String):Rect=try{withTimeout(5000){var result:Rect?=null;while(result==null){result=bounds(name);if(result==null)delay(20)};result}}catch(error:TimeoutCancellationException){throw AssertionError("Visible control not found: $name",error)}
        suspend fun gone(name:String)=try{withTimeout(5000){while(bounds(name)!=null)delay(20)}}catch(error:TimeoutCancellationException){throw AssertionError("Hidden control is still exposed: $name",error)}
        suspend fun tap(name:String){val area=visible(name);val now=android.os.SystemClock.uptimeMillis()
            for(action in listOf(MotionEvent.ACTION_DOWN,MotionEvent.ACTION_UP)){
                if(action==MotionEvent.ACTION_UP)delay(35)
                val event=MotionEvent.obtain(now,android.os.SystemClock.uptimeMillis(),action,area.exactCenterX(),area.exactCenterY(),0)
                event.source=android.view.InputDevice.SOURCE_TOUCHSCREEN
                try{assertTrue(instrumentation.uiAutomation.injectInputEvent(event,true))}finally{event.recycle()}
            }
        }
        fun shell(command:String)=instrumentation.uiAutomation.executeShellCommand(command).use{
            android.os.ParcelFileDescriptor.AutoCloseInputStream(it).bufferedReader().readText()}
        suspend fun cycle(){tap("展开桌面工具");visible("桌面键盘");delay(220);tap("桌面键盘");visible("电脑原始输入");delay(400)
            assertEquals(1,android.view.inspector.WindowInspector.getGlobalWindowViews().size)
            tap("返回桌面");gone("电脑原始输入");delay(220)
        }
        try {
            scenario.onActivity{it.setContent{AgentTheme{DesktopScreen(stream,true,{})}}}
            withTimeout(45000){while(!stream.state.value.nativeVideo||stream.state.value.frames<60)delay(50)}
            gone("收起桌面工具");cycle()
            val viewport=Rect()
            scenario.onActivity{activity->
                fun view(node:android.view.View):DesktopViewport? {
                    if(node is DesktopViewport)return node
                    if(node is android.view.ViewGroup)for(i in 0 until node.childCount)view(node.getChildAt(i))?.let{return it}
                    return null
                }
                assertTrue(view(activity.window.decorView)!!.getGlobalVisibleRect(viewport))
            }
            val source=stream.state.value
            val fit=minOf(viewport.width().toFloat()/source.width,viewport.height().toFloat()/source.height)
            fun point(x:Int,y:Int)=android.graphics.Point((viewport.left+(viewport.width()-source.width*fit)/2+x*fit).toInt(),
                (viewport.top+(viewport.height()-source.height*fit)/2+y*fit).toInt())
            val first=instrumentation.uiAutomation.takeScreenshot()
            shell("dumpsys gfxinfo com.tars.agentremote reset")
            val begin=android.os.SystemClock.elapsedRealtime();val frames=stream.state.value.frames
            repeat(8){cycle()}
            val duration=android.os.SystemClock.elapsedRealtime()-begin
            val fps=(stream.state.value.frames-frames)*1000.0/duration
            val second=instrumentation.uiAutomation.takeScreenshot()
            var changing=0
            for(y in 274..326 step 2)for(x in 274..326 step 2){val p=point(x,y);if(first.getPixel(p.x,p.y)!=second.getPixel(p.x,p.y))changing++}
            first.recycle();second.recycle()
            val graphics=shell("dumpsys gfxinfo com.tars.agentremote")
            fun percentile(name:String)=Regex(name+" percentile: ([0-9.]+)ms").find(graphics)?.groupValues?.get(1)?.toDouble()
            val p50=percentile("50th");val p95=percentile("95th");val p99=percentile("99th")
            val jank=Regex("Janky frames: [0-9]+ \\(([0-9.]+)%\\)").find(graphics)?.groupValues?.get(1)?.toDouble()
            File(context.filesDir,"product-native-video-gfx.txt").writeText(graphics)
            File(context.filesDir,"product-native-video-framestats.txt").writeText(shell("dumpsys gfxinfo com.tars.agentremote framestats"))
            File(context.filesDir,"product-native-video-performance.json").writeText(JSONObject().put("p50",p50).put("p95",p95)
                .put("p99",p99).put("jankyPercent",jank).put("decodedFps",fps).put("changingCompositorPixels",changing)
                .put("durationMs",duration).put("physicalSheetCycles",8).put("frameClock","production Android Choreographer").toString())
            assertNotNull(p50);assertNotNull(p95);assertNotNull(p99);assertNotNull(jank)
            assertTrue("P50 must be <=17ms: $p50",p50!!<=17);assertTrue("P95 must be <=25ms: $p95",p95!!<=25)
            assertTrue("P99 must be <=34ms: $p99",p99!!<=34);assertTrue("Jank must be <=15%: $jank",jank!!<=15)
            assertTrue("Video must continue at >=8 decoded fps during physical sheet interaction: $fps",fps>=8)
            assertTrue("Actual source compositor pixels must change during interaction: $changing",changing>30)

            val sustained=InstrumentationRegistry.getArguments().getString("sustainedDurationMs")?.toLongOrNull() ?: 0L
            require(sustained==0L||sustained in 120000L..600000L)
            if(sustained>0){
                val info=android.os.Debug.MemoryInfo();android.os.Debug.getMemoryInfo(info);val initialPss=info.totalPss
                val start=android.os.SystemClock.elapsedRealtime();val startFrames=stream.state.value.frames
                var maximumPss=initialPss;var samples=0;var previousFrames=startFrames;var stalls=0
                while(android.os.SystemClock.elapsedRealtime()-start<sustained){
                    delay(5000);samples++
                    val current=stream.state.value.frames;if(current<=previousFrames)stalls++;previousFrames=current
                    android.os.Debug.getMemoryInfo(info);maximumPss=maxOf(maximumPss,info.totalPss)
                    if(samples%6==0)cycle()
                }
                val elapsed=android.os.SystemClock.elapsedRealtime()-start
                val sustainedFps=(stream.state.value.frames-startFrames)*1000.0/elapsed
                android.os.Debug.getMemoryInfo(info)
                File(context.filesDir,"product-native-sustained.json").writeText(JSONObject().put("durationMs",elapsed).put("decodedFps",sustainedFps)
                    .put("samples",samples).put("stalledSamples",stalls).put("initialPssKb",initialPss).put("finalPssKb",info.totalPss).put("maximumPssKb",maximumPss).toString())
                assertEquals("Continuous source must not stall for a full 5-second sample",0,stalls)
                assertTrue("Sustained source decoding must remain >=8fps",sustainedFps>=8)
                assertTrue("Sustained memory growth must be <=64MiB",info.totalPss-initialPss<=65536)
                assertTrue("Native process peak memory must remain <=512MiB",maximumPss<=524288)
            }

        }catch(error:Throwable){
            val failure=instrumentation.uiAutomation.takeScreenshot()
            File(context.filesDir,"native-physical-failure.png").outputStream().use{failure.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)};failure.recycle()
            throw error
        }finally{scenario.onActivity{stream.close()};scenario.close();scope.cancel()}
    }
}
