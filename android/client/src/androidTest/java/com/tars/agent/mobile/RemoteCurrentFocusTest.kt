package com.tars.agent.mobile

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

/** Actual phone controls -> authenticated product input -> disposable non-Codex editor. */
class RemoteCurrentFocusTest {
    @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
    @Test fun phoneTextTargetsClickedDesktopEditor()=runBlocking {
        val instrumentation=InstrumentationRegistry.getInstrumentation()
        require(InstrumentationRegistry.getArguments().getString("ownedDesktopFixture")==":95")
        val context=instrumentation.targetContext
        val file=File(context.getExternalFilesDir(null),"current-focus-credentials.json")
        val config=JSONObject(file.readText());file.delete()
        require(config.getString("endpoint")=="http://127.0.0.1:3107/")
        val host=HostGateway(context,config.getString("endpoint"));host.pair(config.getString("token"))
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
        val stream=DesktopStream(host,scope)
        try {
            compose.activityRule.scenario.onActivity{activity->activity.setContent{AgentTheme{
                var fullscreen by remember{mutableStateOf(true)}
                DesktopScreen(stream,fullscreen,{fullscreen=it})
            }}}
            compose.waitUntil(30000){stream.inputReady}
            val lease=stream.state.value.lease
            val bounds=android.graphics.Rect()
            compose.activityRule.scenario.onActivity{activity->
                fun find(view:android.view.View):DesktopViewport? {
                    if(view is DesktopViewport)return view
                    if(view is android.view.ViewGroup)for(i in 0 until view.childCount)find(view.getChildAt(i))?.let{return it}
                    return null
                }
                assertTrue(find(activity.window.decorView)!!.getGlobalVisibleRect(bounds))
            }
            val scale=minOf(bounds.width()/1280f,bounds.height()/800f)
            val x=bounds.left+(bounds.width()-1280*scale)/2+100*scale
            val y=bounds.top+(bounds.height()-800*scale)/2+100*scale
            val now=android.os.SystemClock.uptimeMillis()
            for(action in listOf(android.view.MotionEvent.ACTION_DOWN,android.view.MotionEvent.ACTION_UP)){
                if(action==android.view.MotionEvent.ACTION_UP)Thread.sleep(60)
                val event=android.view.MotionEvent.obtain(now,android.os.SystemClock.uptimeMillis(),action,x,y,0)
                event.source=android.view.InputDevice.SOURCE_TOUCHSCREEN
                assertTrue(instrumentation.uiAutomation.injectInputEvent(event,true));event.recycle()
            }
            compose.onNodeWithContentDescription("展开桌面工具").performTouchInput{click()}
            compose.waitUntil(3000){runCatching{compose.onNodeWithContentDescription("桌面键盘").assertIsEnabled()}.isSuccess}
            compose.onNodeWithContentDescription("桌面键盘").performTouchInput{click()}
            if(compose.onAllNodesWithText("文字输入").fetchSemanticsNodes().isNotEmpty())compose.onNodeWithText("文字输入").performTouchInput{click()}
            compose.onNodeWithText("输入电脑文字").performTextReplacement("Android 当前焦点 123\nSecond line")
            compose.onNodeWithText("填入电脑当前焦点").performScrollTo().performTouchInput{click()}
            delay(1000)
            assertNull(stream.state.value.error)
            assertEquals(lease,stream.state.value.lease)
            compose.onNodeWithText("收起面板").assertIsDisplayed().performTouchInput{click()}
            val shot=instrumentation.uiAutomation.takeScreenshot()!!
            File(context.getExternalFilesDir(null),"current-focus-phone.png").outputStream().use{shot.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)};shot.recycle()
        }finally{compose.activityRule.scenario.onActivity{it.setContent{}};stream.close();scope.cancel();file.delete()}
    }
}
