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
import kotlin.coroutines.resume

/** Uses the production Android frame clock. Compose test clocks must not drive performance samples. */
class NativeVideoPerformanceTest {
    @OptIn(androidx.compose.runtime.InternalComposeTracingApi::class)
    @Test fun sustainedVideoAndPhysicalSheets()=runBlocking {
        val instrumentation=InstrumentationRegistry.getInstrumentation()
        val acceptanceRunId=InstrumentationRegistry.getArguments().getString("acceptanceRunId") ?: "manual-diagnostic"
        val traceComposition=InstrumentationRegistry.getArguments().getString("traceComposition")=="true"
        if(traceComposition)androidx.compose.runtime.Composer.setTracer(object:androidx.compose.runtime.CompositionTracer{
            override fun isTraceInProgress()=android.os.Trace.isEnabled()
            override fun traceEventStart(key:Int,dirty1:Int,dirty2:Int,info:String){android.os.Trace.beginSection(info.take(127))}
            override fun traceEventEnd(){android.os.Trace.endSection()}
        })
        require(InstrumentationRegistry.getArguments().getString("ownedDesktopFixture")==":98")
        val context=instrumentation.targetContext
        val audioAcceptance=InstrumentationRegistry.getArguments().getString("ownedAudioFixture")=="private-pulse"
        val audioManager=context.getSystemService(android.content.Context.AUDIO_SERVICE) as android.media.AudioManager
        val originalVolume=audioManager.getStreamVolume(android.media.AudioManager.STREAM_MUSIC)
        val credentials=File(if(android.os.Build.VERSION.SDK_INT==30)context.filesDir else context.getExternalFilesDir(null),"product-media-credentials.json")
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
        val frameThread=android.os.HandlerThread("owned-frame-metrics").apply{start()}
        val frameSamples=java.util.Collections.synchronizedList(mutableListOf<Long>())
        val frameTimestamps=java.util.Collections.synchronizedList(mutableListOf<Long>())
        val stages=java.util.Collections.synchronizedList(mutableListOf<List<Long>>())
        val droppedMetrics=java.util.concurrent.atomic.AtomicInteger(0)
        val recording=java.util.concurrent.atomic.AtomicBoolean(false)
        val frameListener=android.view.Window.OnFrameMetricsAvailableListener { _,metrics,dropped ->
            if(recording.get()&&frameSamples.size<10000){
                droppedMetrics.addAndGet(dropped)
                frameSamples.add(metrics.getMetric(android.view.FrameMetrics.TOTAL_DURATION))
                frameTimestamps.add(metrics.getMetric(android.view.FrameMetrics.INTENDED_VSYNC_TIMESTAMP))
                stages.add(listOf(android.view.FrameMetrics.UNKNOWN_DELAY_DURATION,android.view.FrameMetrics.INPUT_HANDLING_DURATION,
                    android.view.FrameMetrics.ANIMATION_DURATION,android.view.FrameMetrics.LAYOUT_MEASURE_DURATION,
                    android.view.FrameMetrics.DRAW_DURATION,android.view.FrameMetrics.SYNC_DURATION,
                    android.view.FrameMetrics.COMMAND_ISSUE_DURATION,android.view.FrameMetrics.SWAP_BUFFERS_DURATION,
                    android.view.FrameMetrics.GPU_DURATION).map{metrics.getMetric(it)})
            }
        }
        scenario.onActivity{it.window.addOnFrameMetricsAvailableListener(frameListener,android.os.Handler(frameThread.looper))}
        fun find(node:AccessibilityNodeInfo?,name:String):Rect? {
            if(node==null)return null
            if(android.os.Build.VERSION.SDK_INT<33&&!node.refresh())return null
            if(node.contentDescription?.toString()==name||node.text?.toString()==name){
                val bounds=Rect();node.getBoundsInScreen(bounds)
                if(node.isVisibleToUser&&!bounds.isEmpty)return bounds
            }
            for(i in 0 until node.childCount){val child=node.getChild(i);try{find(child,name)?.let{return it}}finally{child?.recycle()}}
            return null
        }
        fun bounds(name:String):Rect? {if(android.os.Build.VERSION.SDK_INT>=33)instrumentation.uiAutomation.clearCache();val root=instrumentation.uiAutomation.rootInActiveWindow;try{return find(root,name)}finally{root?.recycle()}}
        suspend fun visible(name:String):Rect=try{withTimeout(5000){var result:Rect?=null;while(result==null){result=bounds(name);if(result==null)delay(100)};result}}catch(error:TimeoutCancellationException){throw AssertionError("Visible control not found: $name",error)}
        suspend fun gone(name:String)=try{withTimeout(5000){while(bounds(name)!=null)delay(100)}}catch(error:TimeoutCancellationException){throw AssertionError("Hidden control is still exposed: $name",error)}
        suspend fun tap(name:String){val area=visible(name);val now=android.os.SystemClock.uptimeMillis()
            for(action in listOf(MotionEvent.ACTION_DOWN,MotionEvent.ACTION_UP)){
                if(action==MotionEvent.ACTION_UP)delay(35)
                val event=MotionEvent.obtain(now,android.os.SystemClock.uptimeMillis(),action,area.exactCenterX(),area.exactCenterY(),0)
                event.source=android.view.InputDevice.SOURCE_TOUCHSCREEN
                try{assertTrue(instrumentation.uiAutomation.injectInputEvent(event,true))}finally{event.recycle()}
            }
        }
        suspend fun scrollTo(name:String){
            repeat(8){
                if(bounds(name)!=null)return
                val size=context.resources.displayMetrics
                val x=size.widthPixels*.65f;val start=size.heightPixels*.82f;val end=size.heightPixels*.36f
                val began=android.os.SystemClock.uptimeMillis()
                for(step in 0..12){val action=if(step==0)MotionEvent.ACTION_DOWN else if(step==12)MotionEvent.ACTION_UP else MotionEvent.ACTION_MOVE
                    val event=MotionEvent.obtain(began,android.os.SystemClock.uptimeMillis(),action,x,start+(end-start)*step/12,0)
                    event.source=android.view.InputDevice.SOURCE_TOUCHSCREEN
                    try{assertTrue(instrumentation.uiAutomation.injectInputEvent(event,true))}finally{event.recycle()}
                    delay(20)
                }
                delay(200)
            }
            visible(name)
        }
        fun shell(command:String)=instrumentation.uiAutomation.executeShellCommand(command).use{
            android.os.ParcelFileDescriptor.AutoCloseInputStream(it).bufferedReader().readText()}
        suspend fun cycle(){tap("展开桌面工具");visible("桌面键盘");delay(220);tap("桌面键盘");visible("电脑原始输入");delay(400)
            assertEquals(1,android.view.inspector.WindowInspector.getGlobalWindowViews().size)
            scrollTo("收起面板");tap("收起面板");gone("电脑原始输入");delay(220)
        }
        val telemetryFile=File(context.filesDir,"product-native-environment.jsonl")
        telemetryFile.writeText("")
        val telemetry=scope.launch(Dispatchers.IO){
            var sample=0
            while(isActive){
                val state=stream.state.value
                val row=JSONObject().put("runId",acceptanceRunId).put("utcMs",System.currentTimeMillis())
                    .put("elapsedMs",android.os.SystemClock.elapsedRealtime()).put("nanoTime",System.nanoTime())
                    .put("processCpuMs",android.os.Process.getElapsedCpuTime()).put("decodedFrames",state.frames)
                    .put("nativeVideo",state.nativeVideo).put("videoWidth",state.videoWidth).put("videoHeight",state.videoHeight)
                if(sample++%5==0&&state.lease!=null){
                    val started=android.os.SystemClock.elapsedRealtime()
                    val stats=withTimeoutOrNull(1500){try{host.json("api/remote/media/stats?lease=${java.net.URLEncoder.encode(state.lease,"UTF-8")}") as JSONObject}catch(e:CancellationException){throw e}catch(_:Exception){null}}
                    row.put("statsRequestMs",android.os.SystemClock.elapsedRealtime()-started)
                    row.put("sourceStats",stats?:JSONObject.NULL)
                    // Acceptance-only introspection: no production sampling loop or payload logging.
                    val receiver=stream.video
                    if(audioAcceptance&&receiver!=null){
                        // Owned generated tone only; retain aggregate levels, never PCM.
                        val policy=NativeVideo::class.java.getDeclaredField("audioOutput").apply{isAccessible=true}.get(receiver)
                        val policyState=JSONObject()
                        synchronized(policy){
                            for(name in listOf("focused","muted","closed","volume"))policyState.put(name,policy.javaClass.getDeclaredField(name).apply{isAccessible=true}.get(policy))
                            val received=policy.javaClass.getDeclaredField("track").apply{isAccessible=true}.get(policy) as? org.webrtc.AudioTrack
                            policyState.put("trackEnabled",received?.enabled())
                        }
                        row.put("phoneAudioPolicy",policyState)
                        val module=NativeVideo::class.java.getDeclaredField("audioModule").apply{isAccessible=true}.get(receiver)
                        if(module!=null){
                            val output=module.javaClass.getDeclaredField("audioOutput").apply{isAccessible=true}.get(module)
                            val buffer=output.javaClass.getDeclaredField("byteBuffer").apply{isAccessible=true}.get(output) as? java.nio.ByteBuffer
                            val track=output.javaClass.getDeclaredField("audioTrack").apply{isAccessible=true}.get(output) as? android.media.AudioTrack
                            val mute=output.javaClass.getDeclaredField("speakerMute").apply{isAccessible=true}.getBoolean(output)
                            val sample=buffer?.asReadOnlyBuffer()?.order(java.nio.ByteOrder.LITTLE_ENDIAN)?.apply{clear()}
                            var energy=0.0;var count=0
                            if(sample!=null)while(sample.remaining()>=2){val value=sample.short.toDouble();energy+=value*value;count++}
                            row.put("phonePlayout",JSONObject().put("speakerMute",mute).put("bufferRms",kotlin.math.sqrt(energy/maxOf(1,count)))
                                .put("sampleRate",track?.sampleRate).put("playState",track?.playState).put("headFrames",track?.playbackHeadPosition)
                                .put("underruns",track?.underrunCount).put("bufferFrames",track?.bufferSizeInFrames))
                        }
                    }
                    val peer=receiver?.let{org.webrtc.PeerConnection::class.java.cast(
                        NativeVideo::class.java.getDeclaredField("peer").apply{isAccessible=true}.get(it))}
                    val receiveStats=peer?.let{connection->withTimeoutOrNull(1500){suspendCancellableCoroutine<org.json.JSONArray>{continuation->
                        connection.getStats{report->
                            val accepted=report.statsMap.values.filter{it.type in listOf("inbound-rtp","candidate-pair","transport")}
                            val safe=accepted.map{stat->
                                val fields=JSONObject().put("type",stat.type)
                                for(name in listOf("kind","mediaType","packetsReceived","packetsLost","jitter","bytesReceived","framesDecoded","framesDropped","totalDecodeTime","totalAudioEnergy","totalSamplesDuration","totalSamplesReceived","concealedSamples","silentConcealedSamples","jitterBufferDelay","jitterBufferEmittedCount","currentRoundTripTime","availableIncomingBitrate","state","nominated"))
                                    stat.members[name]?.let{fields.put(name,it)}
                                fields
                            }
                            if(continuation.isActive)continuation.resume(org.json.JSONArray(safe))
                        }
                    }}}
                    row.put("receiverStats",receiveStats?:JSONObject.NULL)
                }
                telemetryFile.appendText(row.toString()+"\n")
                delay(2000)
            }
        }
        try {
            if(audioAcceptance){
                audioManager.setStreamVolume(android.media.AudioManager.STREAM_MUSIC,audioManager.getStreamMaxVolume(android.media.AudioManager.STREAM_MUSIC),0)
                stream.audio(true,1f)
            }
            scenario.onActivity{it.setContent{AgentTheme{DesktopScreen(stream,true,{})}}}
            withTimeout(45000){while(!stream.state.value.nativeVideo||stream.state.value.frames<60)delay(50)}
            if(audioAcceptance)withTimeout(30000){while(stream.state.value.audioStatus!="电脑声音已连接")delay(100)}
            gone("收起桌面工具");cycle()
            val viewport=Rect()
            var desktopViewport:DesktopViewport?=null
            scenario.onActivity{activity->
                fun view(node:android.view.View):DesktopViewport? {
                    if(node is DesktopViewport)return node
                    if(node is android.view.ViewGroup)for(i in 0 until node.childCount)view(node.getChildAt(i))?.let{return it}
                    return null
                }
                desktopViewport=view(activity.window.decorView)
                assertTrue(desktopViewport!!.getGlobalVisibleRect(viewport))
            }
            val source=stream.state.value
            val mediaStats=host.json("api/remote/media/stats?lease=${java.net.URLEncoder.encode(source.lease,"UTF-8")}") as JSONObject
            val selectedCodec=mediaStats.getJSONArray("streams").getJSONObject(0).getString("codec")
            assertTrue("A real supported codec must be negotiated",selectedCodec in listOf("video/H264","video/VP8"))
            val fit=minOf(viewport.width().toFloat()/source.width,viewport.height().toFloat()/source.height)
            fun point(x:Int,y:Int)=android.graphics.Point((viewport.left+(viewport.width()-source.width*fit)/2+x*fit).toInt(),
                (viewport.top+(viewport.height()-source.height*fit)/2+y*fit).toInt())
            val first=instrumentation.uiAutomation.takeScreenshot()
            shell("dumpsys gfxinfo com.tars.agentremote reset")
            recording.set(true)
            android.os.Trace.beginAsyncSection("Tars eight physical sheet cycles",1)
            val begin=android.os.SystemClock.elapsedRealtime();val frames=stream.state.value.frames
            val presentedAtStart=desktopViewport!!.renderedVideoFrames
            repeat(8){cycle()}
            recording.set(false)
            android.os.Trace.endAsyncSection("Tars eight physical sheet cycles",1)
            val duration=android.os.SystemClock.elapsedRealtime()-begin
            val fps=(stream.state.value.frames-frames)*1000.0/duration
            val presentedFps=(desktopViewport!!.renderedVideoFrames-presentedAtStart)*1000.0/duration
            val second=instrumentation.uiAutomation.takeScreenshot()
            var changing=0
            for(y in 274..326 step 2)for(x in 274..326 step 2){val p=point(x,y);if(first.getPixel(p.x,p.y)!=second.getPixel(p.x,p.y))changing++}
            first.recycle();second.recycle()
            val graphics=shell("dumpsys gfxinfo com.tars.agentremote")
            fun percentile(name:String)=Regex(name+" percentile: ([0-9.]+)ms").find(graphics)?.groupValues?.get(1)?.toDouble()
            val p50=percentile("50th");val p95=percentile("95th");val p99=percentile("99th")
            val jank=Regex("Janky frames: [0-9]+ \\(([0-9.]+)%\\)").find(graphics)?.groupValues?.get(1)?.toDouble()
            val exact=synchronized(frameSamples){frameSamples.toList().sorted()}
            assertTrue("Collect the complete interaction, not only the gfxinfo ring tail",exact.size>=100)
            fun exactPercentile(p:Double)=exact[(kotlin.math.ceil(exact.size*p).toInt()-1).coerceIn(0,exact.lastIndex)]/1_000_000.0
            val exactP95=exactPercentile(.95);val exactP99=exactPercentile(.99)
            val longFramePercent=exact.count{it>33_300_000L}*100.0/exact.size
            File(context.filesDir,"product-native-frame-metrics.json").writeText(JSONObject()
                .put("runId",acceptanceRunId).put("codec",selectedCodec).put("scope","all eight physical sheet cycles; Window FrameMetrics TOTAL_DURATION")
                .put("stageColumns",org.json.JSONArray(listOf("unknownDelay","input","animation","layout","draw","sync","commandIssue","swapBuffers","gpu")))
                .put("stageDurationsNs",org.json.JSONArray(synchronized(stages){stages.toList()}))
                .put("chronologicalDurationsNs",org.json.JSONArray(synchronized(frameSamples){frameSamples.toList()}))
                .put("intendedVsyncTimestampsNs",org.json.JSONArray(synchronized(frameTimestamps){frameTimestamps.toList()}))
                .put("droppedMetrics",droppedMetrics.get())
                .put("durationsNs",org.json.JSONArray(exact)).put("p95Ms",exactP95).put("p99Ms",exactP99)
                .put("above33_3msPercent",longFramePercent).toString())
            File(context.filesDir,"product-native-video-gfx.txt").writeText(graphics)
            File(context.filesDir,"product-native-video-framestats.txt").writeText(shell("dumpsys gfxinfo com.tars.agentremote framestats"))
            File(context.filesDir,"product-native-video-performance.json").writeText(JSONObject().put("runId",acceptanceRunId).put("p50",p50).put("p95",p95)
                .put("p99",p99).put("jankyPercent",jank).put("decodedFps",fps).put("renderedFps",presentedFps).put("changingCompositorPixels",changing)
                .put("durationMs",duration).put("physicalSheetCycles",8).put("frameClock","production Android Choreographer").toString())
            assertNotNull(p50);assertNotNull(p95);assertNotNull(p99);assertNotNull(jank)
            assertTrue("P50 must be <=17ms: $p50",p50!!<=17);assertTrue("P95 must be <=25ms: $p95",p95!!<=25)
            assertTrue("P99 must be <=34ms: $p99",p99!!<=34);assertTrue("Jank must be <=15%: $jank",jank!!<=15)
            assertTrue("Video must continue at >=8 decoded fps during physical sheet interaction: $fps",fps>=8)
            assertTrue("Actual native presentation must continue at >=8fps during physical sheet interaction: $presentedFps",presentedFps>=8)
            assertTrue("Actual source compositor pixels must change during interaction: $changing",changing>30)
            val sustained=InstrumentationRegistry.getArguments().getString("sustainedDurationMs")?.toLongOrNull() ?: 0L
            require(sustained==0L||sustained in 120000L..600000L)
            if(sustained>0){
                val info=android.os.Debug.MemoryInfo();android.os.Debug.getMemoryInfo(info);val initialPss=info.totalPss
                val start=android.os.SystemClock.elapsedRealtime();val startFrames=stream.state.value.frames
                val startPresented=desktopViewport!!.renderedVideoFrames
                var maximumPss=initialPss;var samples=0;var previousFrames=startFrames;var stalls=0
                var previousPresented=startPresented;var presentationStalls=0;var nativeLost=0
                while(android.os.SystemClock.elapsedRealtime()-start<sustained){
                    delay(5000);samples++
                    val current=stream.state.value.frames;if(current<=previousFrames)stalls++;previousFrames=current
                    val presented=desktopViewport!!.renderedVideoFrames;if(presented<=previousPresented)presentationStalls++;previousPresented=presented
                    if(!stream.state.value.nativeVideo)nativeLost++
                    android.os.Debug.getMemoryInfo(info);maximumPss=maxOf(maximumPss,info.totalPss)
                    if(samples%6==0)cycle()
                }
                val elapsed=android.os.SystemClock.elapsedRealtime()-start
                val sustainedFps=(stream.state.value.frames-startFrames)*1000.0/elapsed
                val presentedFps=(desktopViewport!!.renderedVideoFrames-startPresented)*1000.0/elapsed
                android.os.Debug.getMemoryInfo(info)
                maximumPss=maxOf(maximumPss,info.totalPss)
                File(context.filesDir,"product-native-sustained.json").writeText(JSONObject().put("runId",acceptanceRunId).put("durationMs",elapsed).put("decodedFps",sustainedFps)
                    .put("renderedFps",presentedFps).put("presentationStalls",presentationStalls).put("nativeLostSamples",nativeLost)
                    .put("samples",samples).put("stalledSamples",stalls).put("initialPssKb",initialPss).put("finalPssKb",info.totalPss).put("maximumPssKb",maximumPss).toString())
                assertEquals("Continuous source must not stall for a full 5-second sample",0,stalls)
                assertEquals("Actual native presentation must not stall for a full 5-second sample",0,presentationStalls)
                assertEquals("Native endurance cannot silently become compatibility-mode endurance",0,nativeLost)
                assertTrue("Sustained source decoding must remain >=8fps",sustainedFps>=8)
                assertTrue("Sustained actual native presentation must remain >=8fps",presentedFps>=8)
                assertTrue("Sustained memory growth must be <=64MiB",info.totalPss-initialPss<=65536)
                assertTrue("Native process peak memory must remain <=512MiB",maximumPss<=524288)
            }

            // Preserve every strict interaction threshold. Collect independent
            // endurance evidence first when requested, even if interaction timing fails.
            assertTrue("Exact interaction P95 must be <=16.7ms: $exactP95",exactP95<=16.7)
            assertEquals("FrameMetrics callbacks must not silently drop interaction evidence",0,droppedMetrics.get())
            assertTrue("Exact interaction P99 must be <=33.3ms: $exactP99",exactP99<=33.3)
            assertTrue("Frames >33.3ms must be <=1%: $longFramePercent",longFramePercent<=1.0)

        }catch(error:Throwable){
            val failure=instrumentation.uiAutomation.takeScreenshot()
            File(context.filesDir,"native-physical-failure.png").outputStream().use{failure.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)};failure.recycle()
            throw error
        }finally{telemetry.cancelAndJoin();recording.set(false);scenario.onActivity{it.window.removeOnFrameMetricsAvailableListener(frameListener);stream.close()};frameThread.quitSafely();scenario.close();scope.cancel()
            if(audioAcceptance)audioManager.setStreamVolume(android.media.AudioManager.STREAM_MUSIC,originalVolume,0)
            if(traceComposition)androidx.compose.runtime.Composer.setTracer(null)
        }
    }
}
