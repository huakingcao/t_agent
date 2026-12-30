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
    /** Diagnostic control: distinguish emulator output failure from WebRTC. */
    @Test fun ownedPlatformOutputReopensWithoutWebRtc() {
        require(InstrumentationRegistry.getArguments().getString("ownedAudioFixture")=="private-pulse")
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val manager=context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val original=manager.getStreamVolume(AudioManager.STREAM_MUSIC)
        val stage=File(context.getExternalFilesDir(null),"audio-stage.json")
        try {
            manager.setStreamVolume(AudioManager.STREAM_MUSIC,manager.getStreamMaxVolume(AudioManager.STREAM_MUSIC),0)
            repeat(3){iteration->
                val output=android.media.AudioTrack.Builder()
                    .setAudioAttributes(android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_MEDIA).build())
                    .setAudioFormat(android.media.AudioFormat.Builder().setSampleRate(48000).setChannelMask(android.media.AudioFormat.CHANNEL_OUT_STEREO).setEncoding(android.media.AudioFormat.ENCODING_PCM_16BIT).build())
                    .setBufferSizeInBytes(19200).setTransferMode(android.media.AudioTrack.MODE_STREAM).build()
                try {
                    assertEquals(android.media.AudioTrack.STATE_INITIALIZED,output.state)
                    stage.writeText(JSONObject().put("stage","platform-$iteration").toString())
                    output.play()
                    repeat(60){packet->
                        val pcm=ShortArray(9600){index->
                            val frame=packet*4800+index/2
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
        val credentials=File(context.getExternalFilesDir(null),"product-media-credentials.json")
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
        val credentials=File(context.getExternalFilesDir(null),"product-media-credentials.json")
        val config=JSONObject(credentials.readText());credentials.delete()
        require(config.getString("endpoint")=="http://127.0.0.1:3106/")
        val host=HostGateway(context,config.getString("endpoint"));host.pair(config.getString("token"))
        val manager=context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val originalVolume=manager.getStreamVolume(AudioManager.STREAM_MUSIC)
        manager.setStreamVolume(AudioManager.STREAM_MUSIC,manager.getStreamMaxVolume(AudioManager.STREAM_MUSIC),0)
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
        val stream=DesktopStream(host,scope,context)
        val stage=File(context.getExternalFilesDir(null),"audio-stage.json")
        suspend fun measure(name:String){
            stage.writeText(JSONObject().put("stage",name).put("lease",stream.state.value.lease).toString())
            delay(6500)
        }
        try {
            compose.activityRule.scenario.onActivity { activity->
                activity.setContent {AgentTheme {DesktopScreen(stream,false,{})}}
                stream.audio(true,1f);stream.nativeMode(true);stream.startIfIdle()
            }
            compose.waitUntil(30000){stream.state.value.nativeVideo&&stream.state.value.frames>10&&stream.state.value.audioStatus=="电脑声音已连接"}
            val lease=stream.state.value.lease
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
