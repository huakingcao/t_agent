package com.tars.agent.mobile.local

import androidx.activity.compose.setContent
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import com.tars.agent.mobile.*
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger

/** Real native UI, foreground phone harness and local file; model response is a protocol fixture. */
class NativePhoneTaskTest {
 @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
 @Test fun nativePhoneTaskApprovesAndWritesLocallyWithoutWorkstation(){
  val context=InstrumentationRegistry.getInstrumentation().targetContext
  val preferences=context.getSharedPreferences("phone-model-v2",0);val original=preferences.getString("profiles",null)
  val agent=PhoneAgent(context);val engine=agent.engine;val filename="native-phone-${UUID.randomUUID()}.txt";val calls=AtomicInteger()
  var id:String?=null
  val vm=AgentViewModel(compose.activity.application)
  try{
   engine.providers.save("deepseek","deepseek-flash","NATIVE_PHONE_FIXTURE_KEY")
   LocalAgentEngine.testFactory=LocalAgentEngine.ApiFactory {object:LocalModelApi(){
    override fun complete(profile:JSONObject,messages:JSONArray,tools:JSONArray?,callback:Delta):JSONObject{
     assertEquals("NATIVE_PHONE_FIXTURE_KEY",profile.getString("key"))
     val answer=JSONObject().put("role","assistant").put("content","").put("reasoning_content","Phone fixture reasoning")
     if(calls.incrementAndGet()==1)answer.put("tool_calls",JSONArray().put(JSONObject().put("id","native-write").put("type","function")
      .put("function",JSONObject().put("name","write_file").put("arguments",JSONObject().put("path",filename).put("text","NATIVE_PHONE_LOCAL_FILE").toString()))))
     else answer.put("content","NATIVE_PHONE_UI_OK")
     callback.changed(answer);return answer
    }
   }}
   compose.activityRule.scenario.onActivity{it.setContent{AgentTheme{AgentRoot(vm)}}}
   compose.onNode(hasText("手机") and hasClickAction()).performClick()
   compose.waitUntil(5000){vm.phone.state.value.profiles.any{it.optString("id")=="deepseek"}}
   compose.onNode(hasText("新建 · deepseek / deepseek-flash") and hasClickAction()).performScrollTo().performClick()
   compose.waitUntil(5000){vm.phone.state.value.selected!=null&&!vm.phone.state.value.busy}
   id=vm.phone.state.value.selected!!.getString("id")
   compose.onNodeWithText("手机本地任务输入").performTextReplacement("Write the owned fixture local file")
   compose.onNodeWithText("发送手机任务").assertIsEnabled().performClick()
   try { compose.waitUntil(10000){vm.phone.state.value.approval!=null} }
   catch (failure:Throwable) {
    val state=vm.phone.state.value
    println("PHONE_APPROVAL_FAILURE busy=${state.busy} phase=${state.selected?.optString("phase")} error=${state.error} taskError=${state.selected?.optString("error")} calls=${calls.get()} running=${engine.runs.containsKey(id)}")
    throw failure
   }
   assertFalse(engine.resolve(filename,false).exists())
   compose.onNodeWithText("批准").performClick()
   compose.waitUntil(10000){vm.phone.state.value.selected?.optString("phase")=="completed"}
   compose.onNodeWithText("NATIVE_PHONE_UI_OK").assertExists()
   assertEquals("NATIVE_PHONE_LOCAL_FILE",engine.resolve(filename,true).readText());assertEquals(2,calls.get())
   assertEquals("",vm.phone.draft(id!!));assertNull(vm.phone.state.value.approval)
   val history=engine.getSession(id!!)
   repeat(20){index->history.getJSONArray("messages").put(JSONObject().put("role","assistant").put("content","NATIVE_PHONE_UI_READ_$index\n"+"phone native history ".repeat(20)))}
   engine.update(history)
   compose.waitUntil(5000){compose.onAllNodes(hasText("NATIVE_PHONE_UI_READ_19",substring=true)).fetchSemanticsNodes().isNotEmpty()}
   compose.onNode(hasScrollAction()).performTouchInput{swipeDown()}
   compose.waitUntil(5000){compose.onAllNodesWithText("回到最新消息").fetchSemanticsNodes().size==1}
   val late=engine.getSession(id!!);late.getJSONArray("messages").put(JSONObject().put("role","assistant").put("content","NATIVE_PHONE_UI_LATE"));engine.update(late)
   compose.waitUntil(5000){vm.phone.state.value.selected.toString().contains("NATIVE_PHONE_UI_LATE")}
   compose.onNodeWithText("NATIVE_PHONE_UI_LATE").assertDoesNotExist()
   compose.onNodeWithText("回到最新消息").performClick()
   compose.waitUntil(5000){compose.onAllNodesWithText("NATIVE_PHONE_UI_LATE").fetchSemanticsNodes().size==1}
   compose.onNodeWithText("手机模型、权限与文件").performClick()
   compose.onNodeWithText("只读").performScrollTo().performClick()
   compose.waitUntil(5000){vm.phone.state.value.selected?.optString("permission")=="read"}
   compose.onNodeWithText("关闭").performScrollTo().performClick()
   println("NATIVE_PHONE_UI foregroundHarness=true actualLocalWrite=true explicitApproval=true protocolFixture=true noWorkstationKey=true")
  }finally{
   LocalAgentEngine.testFactory=null
   id?.let{engine.stop(it);engine.memory.remove(it);engine.file(it).delete();vm.phone.draft(it,"")}
   engine.resolve(filename,false).delete();preferences.edit().putString("profiles",original).commit()
   vm.desktop.close()
  }
 }
}
