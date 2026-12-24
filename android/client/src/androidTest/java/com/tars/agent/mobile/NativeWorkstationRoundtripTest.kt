package com.tars.agent.mobile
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

/** Authorized marker-only real Codex task. Never opens or operates the user's desktop. */
class NativeWorkstationRoundtripTest{
 @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
 @Test fun actualWorkstationTaskFromNativeCreateScreen()=runBlocking{
  require(InstrumentationRegistry.getArguments().getString("ownedMarkerTask")=="true")
  val context=InstrumentationRegistry.getInstrumentation().targetContext
  val file=File(context.getExternalFilesDir(null),"native-workstation-credentials.json")
  val config=JSONObject(file.readText());file.delete()
  require(config.getString("endpoint")=="https://tars-system-product-name.tail83106a.ts.net/")
  val network=com.tars.agent.mobile.network.EmbeddedNetwork.get(context);network.initialize().await()
  assertEquals("tars-agent-acceptance-android",network.getDeviceName());assertNull(android.net.VpnService.prepare(context))
  context.startForegroundService(android.content.Intent(context,com.tars.agent.mobile.network.EmbeddedVpnService::class.java))
  withTimeout(60000){while(!network.state.value.vpnActive||network.status().optString("BackendState")!="Running")delay(100)}
  val host=HostGateway(context);val previous=host.endpoint
  val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
  val directory=config.getString("directory");val marker=config.getString("marker")
  require(marker=="NEW_NATIVE_PHONE_TASK_OK")
  var created:String?=null
  try{
   host.changeHost(config.getString("endpoint"));host.pair(config.getString("token"))
   val vm=AgentViewModel(compose.activity.application)
   compose.activityRule.scenario.onActivity{it.setContent{AgentTheme{AgentRoot(vm)}}}
   val existing=host.json("api/codex/thread/${q(config.getString("existingThread"))}") as JSONObject
   assertEquals(config.getString("existingThread"),existing.getJSONObject("thread").getString("id"))
   assertTrue(existing.getJSONArray("turns").length()>0)
   compose.onNodeWithText("进入开发机任务").performScrollTo().performClick()
   compose.waitUntil(30000){compose.onAllNodesWithText("新建开发机任务").fetchSemanticsNodes().size==1}
   compose.onNodeWithText("新建开发机任务").performScrollTo().performClick()
   compose.onNodeWithText("开发机工作目录").performTextReplacement(directory)
   compose.onNodeWithText("读取当前目录模型").performScrollTo().performClick()
   compose.waitUntil(30000){compose.onAllNodesWithText("gpt-6.1-sol").fetchSemanticsNodes().size==1}
   compose.onNodeWithText("gpt-6.1-sol").performScrollTo().performClick()
   // The catalog's default option carries the visible selected prefix.
   compose.onNodeWithText("思考强度：low",substring=true).performScrollTo().performClick()
   compose.onNodeWithText("开发机任务内容").performScrollTo().performTextReplacement("专用手机原生页面验收任务。只回复 $marker。不要调用任何工具、不读取修改文件、不操作桌面、不发送外部消息。")
   compose.onNode(hasText("创建开发机任务") and hasClickAction()).performScrollTo().performClick()
   compose.waitUntil(60000){vm.remote.state.value.createdRequest!=null}
   val status=vm.remote.state.value.result ?: throw AssertionError("Native task receipt missing")
   created=status.substringAfter("开发机已接收任务：")
   require(created!!.matches(Regex("[\\w-]{10,100}")))
   File(context.filesDir,"native-workstation-created.json").writeText(JSONObject().put("id",created).toString())
   withTimeout(90000){
    while(true){val data=host.json("api/codex/thread/${q(created!!)}") as JSONObject
     val turns=data.optJSONArray("turns").objects()
     if(turns.any{turn->turn.optJSONArray("items").objects().any{it.optString("type")=="agentMessage"&&it.optString("text").contains(marker)}})break
     if(turns.any{it.optString("status")=="failed"})throw AssertionError("Actual workstation marker task failed")
     delay(1000)
    }
   }
   assertNull(host.pending());assertEquals("gpt-6.1-sol",vm.remote.state.value.createdRequest!!.getString("model"))
   println("NATIVE_WORKSTATION_ROUNDTRIP actualExecution=true originalCatalog=true nativeCreate=true originalHistory=true noDesktopNavigation=true")
  }finally{scope.cancel();host.changeHost(previous)}
 }
}
