package com.tars.agent.mobile

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import java.io.File

/** Test-only task service. Does not create a Codex chat or touch the real desktop. */
class RemoteTaskInteractionTest {
    @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
    @Test fun remoteHistoryPaginationAndTaskDraftUseWorkstationModel()=runBlocking {
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        require(InstrumentationRegistry.getArguments().getString("ownedDesktopFixture")==":98")
        val credentials=File(context.getExternalFilesDir(null),"desktop-interaction-credentials.json")
        val config=JSONObject(credentials.readText());credentials.delete()
        val host=HostGateway(context);val previous=host.endpoint
        try{
            host.changeHost("http://127.0.0.1:3101/");host.pair(config.getString("token"))
            host.json("__test/mode?value=normal")
            compose.onNodeWithText("进入开发机任务").performScrollTo().performClick()
            compose.waitUntil(10000){compose.onAllNodesWithText("Native fixture chat").fetchSemanticsNodes().size==1}
            compose.onNodeWithText("查看开发机任务").performScrollTo().performClick()
            compose.waitUntil(10000){compose.onAllNodesWithText("NATIVE_RECORD_OK").fetchSemanticsNodes().size==1}
            compose.onNodeWithText("读取更早的记录").performScrollTo().performClick()
            compose.waitUntil(10000){compose.onAllNodesWithText("NATIVE_OLDER_RECORD_OK").fetchSemanticsNodes().size==1}
            compose.onNodeWithText("NATIVE_RECORD_OK").assertDoesNotExist()
            compose.onNodeWithText("返回最新记录").performScrollTo().performTouchInput{click()}
            compose.waitUntil(10000){compose.onAllNodesWithText("NATIVE_RECORD_OK").fetchSemanticsNodes().size==1}
            compose.onNodeWithText("开发机",substring=false).performClick()
            compose.onNodeWithText("新建开发机任务").performScrollTo().performClick()
            compose.onNodeWithText("开发机工作目录").performTextReplacement("/owned-task-fixture")
            // The previous history request can still be completing when the sheet opens.
            // Inject the model action only once the actual button accepts touch.
            compose.waitUntil(5000){runCatching{compose.onNodeWithText("读取当前目录模型").assertIsEnabled()}.isSuccess}
            compose.onNodeWithText("读取当前目录模型").performScrollTo().performClick()
            compose.waitUntil(5000){compose.onAllNodesWithText("native-test").fetchSemanticsNodes().size==1}
            compose.onNodeWithText("native-test").performScrollTo().performClick()
            compose.onNodeWithText("思考强度：low").performScrollTo().performClick()
            compose.onNodeWithText("开发机任务内容").performScrollTo().performTextReplacement("NEW_CLIENT_FIXTURE_TASK")
            compose.onNode(hasText("创建开发机任务") and hasClickAction()).performScrollTo().performClick()
            compose.waitUntil(10000){compose.onAllNodesWithText("开发机已接收任务：native-fixture-thread").fetchSemanticsNodes().size==1}
            val stats=host.json("__test/stats") as JSONObject
            assertEquals(1,stats.getInt("creates"));assertEquals("NEW_CLIENT_FIXTURE_TASK",stats.getString("lastPrompt"))
            assertNull(host.pending())
            // Completion must reveal the actionable receipt without forcing the
            // user to scroll back through the model/settings form.
            compose.waitUntil(5000){runCatching{compose.onNodeWithText("打开已创建任务").assertIsDisplayed()}.isSuccess}
            compose.onNodeWithText("打开已创建任务").performTouchInput{click()}
            compose.waitUntil(10000){compose.onAllNodesWithText("NATIVE_RECORD_OK").fetchSemanticsNodes().size==1}
            compose.onNodeWithText("电脑原始输入框").assertExists()
            println("REMOTE_TASK_INTERACTION structuredHistory=true pagination=true workstationModels=true explicitEffort=true fixtureCreateCount=1; actual Codex task execution not claimed")
        }finally{credentials.delete();host.pending(null);host.draft("directory","");host.draft("new","");host.changeHost(previous)}
    }
}
