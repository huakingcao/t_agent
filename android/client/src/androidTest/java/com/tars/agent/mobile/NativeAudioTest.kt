package com.tars.agent.mobile

import android.content.Context
import android.media.AudioManager
import androidx.activity.compose.setContent
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import java.io.File

/** Host harness independently records the emulator's private output monitor. */
class NativeAudioTest {
    @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
    /** Independent platform PCM while the same native video changes size. */
    @Test fun ownedPlatformOutputDuringVideoQuality()=runBlocking {
        require(InstrumentationRegistry.getArguments().getString("ownedAudioFixture")=="private-pulse")
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val file=File(if(android.os.Build.VERSION.SDK_INT==30)context.filesDir else context.getExternalFilesDir(null),"product-media-credentials.json")
        val config=JSONObject(file.readText());file.delete()
        require(config.getString("endpoint")=="http://127.0.0.1:3106/")
        val host=HostGateway(context,config.getString("endpoint"));host.pair(config.getString("token"))
        val manager=context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val original=manager.getStreamVolume(AudioManager.STREAM_MUSIC)
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
        val stream=DesktopStream(host,scope,context)
        val stage=File(context.getExternalFilesDir(null),"audio-stage.json")
        val output=android.media.AudioTrack.Builder()
            .setAudioAttributes(android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_MEDIA).setContentType(android.media.AudioAttributes.CONTENT_TYPE_MOVIE).build())
            .setAudioFormat(android.media.AudioFormat.Builder().setSampleRate(48000).setChannelMask(android.media.AudioFormat.CHANNEL_OUT_STEREO).setEncoding(android.media.AudioFormat.ENCODING_PCM_16BIT).build())
            .setBufferSizeInBytes(19200).setTransferMode(android.media.AudioTrack.MODE_STREAM).build()
        val running=java.util.concurrent.atomic.AtomicBoolean(true)
        val writer=Thread {
            val pcm=ShortArray(96000){index->(10000*kotlin.math.sin(2*Math.PI*(if(index%2==0)619 else 997)*(index/2)/48000)).toInt().toShort()}
            while(running.get())for(offset in 0 until pcm.size step 9600){
                if(!running.get())break
                if(output.write(pcm,offset,9600,android.media.AudioTrack.WRITE_BLOCKING)<0)return@Thread
            }
        }
        suspend fun measure(name:String){stage.writeText(JSONObject().put("stage",name).put("platformHead",output.playbackHeadPosition).toString());delay(6500)}
        try {
            manager.setStreamVolume(AudioManager.STREAM_MUSIC,manager.getStreamMaxVolume(AudioManager.STREAM_MUSIC),0)
            compose.activityRule.scenario.onActivity{activity->activity.setContent{AgentTheme{DesktopScreen(stream,true,{})}};stream.audio(false);stream.nativeMode(true);stream.startIfIdle()}
            compose.waitUntil(30000){stream.state.value.nativeVideo&&stream.state.value.frames>10}
            output.play();writer.start();measure("platform-before")
            for(quality in listOf(1,2,3)){
                val old=stream.video
                val s=stream.state.value;val width=when(quality){1->1920;2->1280;else->854}
                val expected=maxOf(2,(s.width*minOf(1.0,width.toDouble()/s.width)).toInt()/2*2)
                compose.runOnUiThread{stream.quality(quality)}
                compose.waitUntil(45000){stream.state.value.videoWidth==expected}
                assertSame(old,stream.video);measure("platform-quality-$quality")
            }
            compose.runOnUiThread{stream.nativeMode(false)};measure("platform-compatibility")
            compose.runOnUiThread{stream.nativeMode(true)}
            compose.waitUntil(30000){stream.state.value.nativeVideo};measure("platform-reopened")
            assertTrue(output.playbackHeadPosition>0)
            running.set(false);output.stop();writer.join(3000);assertFalse(writer.isAlive)
            measure("platform-closed");stage.writeText(JSONObject().put("stage","complete").toString())
        } finally {
            running.set(false);if(output.playState==android.media.AudioTrack.PLAYSTATE_PLAYING)output.stop()
            if(writer.isAlive)writer.join(3000);output.release()
            compose.runOnUiThread{stream.close()};scope.cancel();manager.setStreamVolume(AudioManager.STREAM_MUSIC,original,0)
        }
    }
    /** Diagnostic control: distinguish emulator output failure from WebRTC. */
    @Test fun ownedPlatformOutputReopensWithoutWebRtc() {
        require(InstrumentationRegistry.getArguments().getString("ownedAudioFixture")=="private-pulse")
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val manager=context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val original=manager.getStreamVolume(AudioManager.STREAM_MUSIC)
        val matchReceiver=InstrumentationRegistry.getArguments().getString("ownedReceiverAudioFormat")=="true"
        val continuous=InstrumentationRegistry.getArguments().getString("ownedContinuousAudio")=="true"
        val stage=File(context.getExternalFilesDir(null),"audio-stage.json")
        try {
            manager.setStreamVolume(AudioManager.STREAM_MUSIC,manager.getStreamMaxVolume(AudioManager.STREAM_MUSIC),0)
            repeat(if(continuous)1 else 3){iteration->
                val output=android.media.AudioTrack.Builder()
                    .setAudioAttributes(android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_MEDIA).setContentType(if(matchReceiver)android.media.AudioAttributes.CONTENT_TYPE_MOVIE else android.media.AudioAttributes.CONTENT_TYPE_UNKNOWN).build())
                    .setAudioFormat(android.media.AudioFormat.Builder().setSampleRate(48000).setChannelMask(android.media.AudioFormat.CHANNEL_OUT_STEREO).setEncoding(android.media.AudioFormat.ENCODING_PCM_16BIT).build())
                    .setBufferSizeInBytes(if(matchReceiver)17440 else 19200).setTransferMode(android.media.AudioTrack.MODE_STREAM).build()
                try {
                    assertEquals(android.media.AudioTrack.STATE_INITIALIZED,output.state)
                    stage.writeText(JSONObject().put("stage","platform-$iteration").toString())
                    output.play()
                    val samples=if(matchReceiver)480 else 4800
                    repeat((if(continuous)2880000 else 288000)/samples){packet->
                        val pcm=ShortArray(samples*2){index->
                            val frame=packet*samples+index/2
                            (10000*kotlin.math.sin(2*Math.PI*(if(index%2==0)619 else 997)*frame/48000)).toInt().toShort()
                        }
                        assertEquals(pcm.size,output.write(pcm,0,pcm.size,android.media.AudioTrack.WRITE_BLOCKING))
                    }
                    assertTrue(output.playbackHeadPosition>0)
                } finally {output.stop();output.release()}
                stage.writeText(JSONObject().put("stage","platform-silent-$iteration").toString())
                Thread.sleep(2000)
            }
            stage.writeText(JSONObject().put("stage","complete").toString())
        } finally {manager.setStreamVolume(AudioManager.STREAM_MUSIC,original,0)}
    }
    /** The host verifies that its generated paused player never receives play. */
    @Test fun remoteCaptureNeverResumesPausedDesktopPlayer()=runBlocking {
        require(InstrumentationRegistry.getArguments().getString("ownedAudioFixture")=="private-pulse")
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val credentials=File(if(android.os.Build.VERSION.SDK_INT==30)context.filesDir else context.getExternalFilesDir(null),"product-media-credentials.json")
        val config=JSONObject(credentials.readText());credentials.delete()
        require(config.getString("endpoint")=="http://127.0.0.1:3106/")
        val host=HostGateway(context,config.getString("endpoint"));host.pair(config.getString("token"))
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
        val stream=DesktopStream(host,scope,context)
        val stage=File(context.getExternalFilesDir(null),"audio-stage.json")
        suspend fun measure(name:String){
            stage.writeText(JSONObject().put("stage",name).toString());delay(6500)
        }
        try {
            compose.activityRule.scenario.onActivity{activity->
                activity.setContent{AgentTheme{DesktopScreen(stream,false,{})}}
                stream.audio(true,1f);stream.nativeMode(true);stream.startIfIdle()
            }
            compose.waitUntil(30000){stream.state.value.nativeVideo&&stream.state.value.frames>10}
            measure("paused-connected")
            compose.runOnUiThread{stream.audio(false)}
            measure("paused-muted")
            compose.runOnUiThread{stream.audio(true,1f)}
            measure("paused-enabled")
            compose.runOnUiThread{stream.suspendTransport()}
            measure("paused-suspended")
            compose.runOnUiThread{stream.resumeTransport()}
            compose.waitUntil(30000){stream.state.value.nativeVideo&&stream.state.value.frames>10}
            measure("paused-reconnected")
            compose.runOnUiThread{stream.close()}
            measure("paused-closed")
            stage.writeText(JSONObject().put("stage","complete").toString())
        } finally {
            compose.runOnUiThread{stream.close()};scope.cancel()
        }
    }
    @Test fun systemOutputPlaybackVolumeMuteAndLifetime()=runBlocking {
        require(InstrumentationRegistry.getArguments().getString("ownedAudioFixture")=="private-pulse")
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val credentials=File(if(android.os.Build.VERSION.SDK_INT==30)context.filesDir else context.getExternalFilesDir(null),"product-media-credentials.json")
        val config=JSONObject(credentials.readText());credentials.delete()
        require(config.getString("endpoint")=="http://127.0.0.1:3106/")
        val host=HostGateway(context,config.getString("endpoint"));host.pair(config.getString("token"))
        val manager=context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val originalVolume=manager.getStreamVolume(AudioManager.STREAM_MUSIC)
        manager.setStreamVolume(AudioManager.STREAM_MUSIC,manager.getStreamMaxVolume(AudioManager.STREAM_MUSIC),0)
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
        val stream=DesktopStream(host,scope,context)
        val fullscreen=InstrumentationRegistry.getArguments().getString("ownedFullscreenAudio")=="true"
        val stage=File(context.getExternalFilesDir(null),"audio-stage.json")
        suspend fun measure(name:String){
            stage.writeText(JSONObject().put("stage",name).put("lease",stream.state.value.lease).toString())
            delay(6500)
        }
        try {
            compose.activityRule.scenario.onActivity { activity->
                activity.setContent {AgentTheme {DesktopScreen(stream,fullscreen,{})}}
                stream.audio(true,1f);stream.nativeMode(true);stream.startIfIdle()
            }
            compose.waitUntil(30000){stream.state.value.nativeVideo&&stream.state.value.frames>10&&stream.state.value.audioStatus=="电脑声音已连接"}
            val lease=stream.state.value.lease
            if(InstrumentationRegistry.getArguments().getString("ownedRepeatedMedia")=="true"){
                val rapid=InstrumentationRegistry.getArguments().getString("ownedRapidMedia")=="true"
                if(!rapid)measure("before-recreation")
                // Change actual receive dimensions without replacing the audio
                // receiver. Independent output sampling remains mandatory.
                for(quality in listOf(1,2,3)){
                    val previous=stream.video
                    val source=stream.state.value
                    val bound=when(quality){1->1920 to 1080;2->1280 to 720;else->854 to 480}
                    val fit=minOf(1.0,bound.first.toDouble()/source.width,bound.second.toDouble()/source.height)
                    val expectedWidth=maxOf(2,(source.width*fit).toInt()/2*2)
                    compose.runOnUiThread{stream.quality(quality)}
                    compose.waitUntil(45000){stream.state.value.videoWidth==expectedWidth&&stream.state.value.nativeVideo&&stream.state.value.frames>12&&stream.state.value.audioStatus=="电脑声音已连接"}
                    assertSame("Quality must not replace the audio receiver",previous,stream.video)
                    assertEquals(lease,stream.state.value.lease)
                    if(rapid)delay(200)else measure("quality-$quality")
                }
                val receiverBeforeCompatibility=stream.video
                compose.runOnUiThread{stream.nativeMode(false)}
                compose.waitUntil(10000){!stream.state.value.nativeVideo}
                compose.runOnUiThread{stream.quality(2)}
                compose.waitUntil(30000){stream.inputReady&&stream.state.value.frames>2}
                assertSame("Compatibility quality must preserve media",receiverBeforeCompatibility,stream.video)
                if(!rapid)measure("compatibility")
                compose.runOnUiThread{stream.nativeMode(true)}
                compose.waitUntil(45000){stream.state.value.nativeVideo&&stream.state.value.frames>12&&stream.state.value.audioStatus=="电脑声音已连接"}
                assertSame("Compatibility must preserve the healthy media receiver",receiverBeforeCompatibility,stream.video)
                assertEquals(lease,stream.state.value.lease)
                if(!rapid)measure("reopened")
            }
            measure("playing")
            val receiver=stream.video
            compose.runOnUiThread{stream.audio(true,.20f)}
            assertSame("Volume must not recreate the video receiver",receiver,stream.video)
            measure("quiet")
            compose.runOnUiThread{stream.audio(false)}
            compose.waitUntil(30000){stream.state.value.nativeVideo&&stream.state.value.frames>10}
            assertSame("Muting must preserve the video receiver",receiver,stream.video)
            assertEquals(lease,stream.state.value.lease)
            measure("muted")
            compose.runOnUiThread{stream.audio(true,1f)}
            compose.waitUntil(30000){stream.state.value.nativeVideo&&stream.state.value.audioStatus=="电脑声音已连接"}
            assertSame("Unmuting must preserve the video receiver",receiver,stream.video)
            measure("resumed")
            compose.runOnUiThread{stream.suspendTransport()}
            measure("suspended")
            compose.runOnUiThread{stream.resumeTransport()}
            compose.waitUntil(30000){stream.state.value.nativeVideo&&stream.state.value.audioStatus=="电脑声音已连接"}
            measure("foreground")
            compose.runOnUiThread{stream.close()}
            measure("closed")
            val restored=DesktopStream(host,scope,context)
            assertTrue(restored.state.value.audioEnabled)
            assertEquals(1f,restored.state.value.audioVolume)
            val other=DesktopStream(HostGateway(context,"http://127.0.0.1:3105/"),scope,context)
            assertEquals(1f,other.state.value.audioVolume)
            stage.writeText(JSONObject().put("stage","complete").toString())
        } finally {
            compose.runOnUiThread{stream.close()};scope.cancel()
            manager.setStreamVolume(AudioManager.STREAM_MUSIC,originalVolume,0)
        }
    }
}
