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

/** Owned Linux/Windows login-screen capture, not a substitute synthetic desktop. */
class UnattendedDesktopTest {
 @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
 @Test fun systemLoginDesktopPresentsPixelsAndAcceptsInput()=runBlocking {
  require(InstrumentationRegistry.getArguments().getString("ownedSystemDesktop")=="true")
  val context=InstrumentationRegistry.getInstrumentation().targetContext
  val input=File(context.getExternalFilesDir(null),"owned-system-desktop.json")
  val config=JSONObject(input.readText());input.delete()
  require(config.getString("endpoint")=="http://127.0.0.1:3148/")
  val host=HostGateway(context,config.getString("endpoint"));host.pair(config.getString("token"))
  val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
  val stream=DesktopStream(host,scope,context)
  val expectedSystem=config.optBoolean("system",true)
  stream.nativeMode(false)
  try{
   compose.activityRule.scenario.onActivity{activity->activity.setContent{AgentTheme{DesktopScreen(stream,true,{})}}}
   try{compose.waitUntil(30000){stream.inputReady&&stream.state.value.frames>=1}}catch(e:Throwable){println("SYSTEM_DESKTOP_STATE ${stream.state.value}");throw e}
   assertEquals("Expected actual desktop execution owner",expectedSystem,stream.state.value.systemDesktop)
   assertFalse(stream.state.value.nativeVideo)
   val lease=stream.state.value.lease
   var before:IntArray?=null
   stream.paint{bitmap->before=IntArray(bitmap.width*bitmap.height);bitmap.getPixels(before!!,0,bitmap.width,0,0,bitmap.width,bitmap.height)}
   assertNotNull(before)
   // A click focuses the real greeter, text travels via the authenticated system RFB input path.
   if(expectedSystem)stream.press(0xff09)
   delay(200)
   stream.paste(if(expectedSystem)"OWNED_PRELOGIN_INPUT" else "OWNED_USER_DESKTOP_INPUT").join();assertNull(stream.state.value.error)
   var changed=false
   repeat(50){if(!changed){delay(100);stream.paint{bitmap->val pixels=IntArray(bitmap.width*bitmap.height);bitmap.getPixels(pixels,0,bitmap.width,0,0,bitmap.width,bitmap.height);changed=!pixels.contentEquals(before!!)}}}
   assertTrue("Actual login-screen pixels must change after remote input",changed)
   stream.chord(0xffe3,97);stream.press(0xff08)
   assertEquals(lease,stream.state.value.lease)
   val image=InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot()!!
   File(context.filesDir,"owned-system-desktop.png").outputStream().use{image.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)};image.recycle()
   println("SYSTEM_DESKTOP system=$expectedSystem actualPixels=true remoteText=true sameLease=true width=${stream.state.value.width} height=${stream.state.value.height}")
  }finally{compose.activityRule.scenario.onActivity{it.setContent{}};stream.close();scope.cancel();input.delete()}
 }
}
