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
