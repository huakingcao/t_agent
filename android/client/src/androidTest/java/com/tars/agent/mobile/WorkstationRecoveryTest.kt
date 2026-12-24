package com.tars.agent.mobile

import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.unit.dp
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import java.io.File

class WorkstationRecoveryTest {
 @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
 private fun tap(label:String){compose.onNodeWithText(label).performScrollTo().assertIsDisplayed().performTouchInput{click()};compose.waitForIdle()}
 @Test fun confirmedRestartAndLostReceiptRemainComputerScoped()=runBlocking {
  val instrumentation=InstrumentationRegistry.getInstrumentation()
  require(InstrumentationRegistry.getArguments().getString("ownedRecoveryFixture")=="true")
  val credentials=File(instrumentation.targetContext.getExternalFilesDir(null),"native-recovery-credentials.json")
  val token=JSONObject(credentials.readText()).getString("token");credentials.delete()
  val host=HostGateway(instrumentation.targetContext,"http://127.0.0.1:3136/")
  val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
  try{
   compose.activityRule.scenario.onActivity{it.setContent{AgentTheme{
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){WorkstationRecoveryPanel(host)}
   }}}
   tap("查看工作服务状态")
   compose.waitUntil(5000){compose.onAllNodesWithText("恢复服务需要重新认证，请输入当前电脑的工作台配对密钥").fetchSemanticsNodes().isNotEmpty()}
   assertEquals(0,(host.json("__test/count") as JSONObject).getInt("restarts"))
   compose.onNodeWithText("恢复配对密钥").performTextReplacement(token)
   tap("查看工作服务状态")
   compose.waitUntil(5000){compose.onAllNodesWithText("工作服务不可用，可尝试重启").fetchSemanticsNodes().isNotEmpty()}
   tap("重启工作服务");tap("取消重启")
   assertEquals(0,(host.json("__test/count") as JSONObject).getInt("restarts"))
   tap("重启工作服务");tap("确认重启工作服务")
   compose.waitUntil(5000){compose.onAllNodesWithText("工作服务已重启，请重新连接当前电脑").fetchSemanticsNodes().isNotEmpty()}
   assertEquals(1,(host.json("__test/count") as JSONObject).getInt("restarts"))
   assertEquals(1,android.view.inspector.WindowInspector.getGlobalWindowViews().count{it.isShown})
   host.json("__test/drop-next")
   val recovery=WorkstationRecovery(host,scope)
   val first=recovery.restart(token)
   val concurrent=WorkstationRecovery(HostGateway(instrumentation.targetContext,host.endpoint),scope).restart(token)
   joinAll(first,concurrent)
   assertNotNull(recovery.state.value.error)
   val uncertain=host.recoveryRequestId();assertNotNull(uncertain)
   assertEquals(2,(host.json("__test/count") as JSONObject).getInt("restarts"))
   host.json("__test/restore")
   val afterRestart=WorkstationRecovery(HostGateway(instrumentation.targetContext,host.endpoint),scope)
   afterRestart.restart(token).join()
   assertNull(afterRestart.state.value.error);assertNull(host.recoveryRequestId())
   assertEquals(2,(host.json("__test/count") as JSONObject).getInt("restarts"))
   val other=HostGateway(instrumentation.targetContext,"http://127.0.0.1:3138/")
   assertNull("Another computer must not inherit this controller's receipt",other.recoveryRequestId())
   afterRestart.inspect("f".repeat(64)).join();assertNotNull(afterRestart.state.value.error)
   assertEquals(2,(host.json("__test/count") as JSONObject).getInt("restarts"))
   host.pair(token)
   val remote=RemoteTasks(host,scope)
   repeat(3){remote.connect().join()}
   assertFalse(remote.state.value.online)
   assertEquals("A healthy computer must not be restarted because the phone cannot reach its main route",2,(host.json("__test/count") as JSONObject).getInt("restarts"))
   host.json("__test/unhealthy")
   repeat(2){remote.connect().join()}
   assertEquals("Fewer than three failed connections must not start recovery",2,(host.json("__test/count") as JSONObject).getInt("restarts"))
   remote.connect().join()
   assertEquals(3,(host.json("__test/count") as JSONObject).getInt("restarts"))
   host.json("__test/paused")
   repeat(3){remote.connect().join()}
   assertEquals("Intentional maintenance pause must not be undone",3,(host.json("__test/count") as JSONObject).getInt("restarts"))
  }finally{host.recoveryRequestId(null);scope.cancel();credentials.delete()}
 }
}
