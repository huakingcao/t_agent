package com.tars.agent.mobile

import androidx.activity.compose.setContent
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File

/** Real RTCP loss feedback from packet drops in an owned emulator, never injected policy values. */
class NativeVideoQualityTest {
 @Test fun actualPacketLossLowersAndHealthyLinkRestoresDimensions()=runBlocking{
  val instrumentation=InstrumentationRegistry.getInstrumentation()
  require(InstrumentationRegistry.getArguments().getString("ownedDesktopFixture")==":98")
  fun shell(command:String)=instrumentation.uiAutomation.executeShellCommand(command).use{android.os.ParcelFileDescriptor.AutoCloseInputStream(it).bufferedReader().readText()}
  require(shell("getprop ro.kernel.qemu").trim()=="1")
  val context=instrumentation.targetContext
  val file=File(if(android.os.Build.VERSION.SDK_INT==30)context.filesDir else context.getExternalFilesDir(null),"product-media-credentials.json")
  val config=JSONObject(file.readText());file.delete()
  require(config.getString("endpoint")=="http://127.0.0.1:3106/")
  val host=HostGateway(context,config.getString("endpoint"));host.pair(config.getString("token"))
  val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main);val stream=DesktopStream(host,scope,context)
  val preferences=context.getSharedPreferences("desktop-preferences-v1",0)
  val qualityKey="quality:${host.endpoint}";val nativeKey="native:${host.endpoint}"
  val originalQuality=preferences.all[qualityKey];val originalNative=preferences.all[nativeKey]
  val scenario=ActivityScenario.launch(AgentActivity::class.java);var chain=false;var hooked=false;val shaped=mutableListOf<String>()
  val result=JSONObject();val start=android.os.SystemClock.elapsedRealtime()
  suspend fun statistics()=host.json("api/remote/media/stats?lease=${q(stream.state.value.lease ?: "")}")
  suspend fun width(condition:(Int)->Boolean,timeout:Long)=withTimeout(timeout){while(!stream.state.value.nativeVideo||!condition(stream.state.value.videoWidth))delay(100);stream.state.value.videoWidth}
  try{
   // This case exercises automatic RTCP adaptation. A previously saved manual
   // preset must remain valid product behavior, not change this test's mode.
   stream.quality(0);stream.nativeMode(true)
   scenario.onActivity{it.setContent{AgentTheme{DesktopScreen(stream,true,{})}}}
   val initial=width({it>=1280},45000);val lease=stream.state.value.lease
   result.put("initialWidth",initial)
   for(iface in listOf("eth0","wlan0")){
    val previous=shell("su 0 tc qdisc show dev $iface");require(previous.contains("qdisc pfifo_fast 0:")||previous.contains("qdisc noqueue 0:")){"Owned emulator has unexpected root queue"};result.put("previousQueue-$iface",previous)
    val shape=shell("su 0 tc qdisc replace dev $iface root handle 7a1a: netem delay 450ms rate 2mbit");require(shape.isBlank()){shape};shaped.add(iface)
   }
   val create=shell("su 0 iptables -w 5 -N TARS_NATIVE_QUALITY");require(create.isBlank()){create};chain=true
   val add=shell("su 0 iptables -w 5 -A TARS_NATIVE_QUALITY -p udp ! --sport 53 -m statistic --mode random --probability 0.15 -j DROP");require(add.isBlank()){add}
   val hook=shell("su 0 iptables -w 5 -I INPUT 1 -j TARS_NATIVE_QUALITY");require(hook.isBlank()){hook};hooked=true
   try{val lower=width({it in 1..854},90000);result.put("lossWidth",lower)}
   finally{result.put("lossStatistics",statistics());result.put("lossCounters",shell("su 0 iptables -w 5 -L TARS_NATIVE_QUALITY -v -n"));result.put("lastVideoWidth",stream.state.value.videoWidth)}
   val counters=shell("su 0 iptables -w 5 -L TARS_NATIVE_QUALITY -v -n");result.put("dropCounters",counters)
   assertTrue("Actual UDP packets must be dropped",Regex("(?m)^\\s*[1-9][0-9]*\\s+[0-9]+\\s+DROP").containsMatchIn(counters))
   val remove=shell("su 0 iptables -w 5 -D INPUT -j TARS_NATIVE_QUALITY");require(remove.isBlank()){remove};hooked=false
   for(iface in shaped.toList()){
    result.put("queueCounters-$iface",shell("su 0 tc -s qdisc show dev $iface"))
    val unshape=shell("su 0 tc qdisc del dev $iface root handle 7a1a:");require(unshape.isBlank()){unshape};shaped.remove(iface)
   }
   result.put("restoredWidth",width({it>=1280},90000));result.put("restoredStatistics",statistics());assertEquals(lease,stream.state.value.lease)
   assertEquals(0,stream.state.value.quality);assertNull(stream.state.value.mediaError)
   println("NATIVE_QUALITY actualDroppedUdp=true receivedResolutionChange=true sameLease=true")
  }finally{
   result.put("durationMs",android.os.SystemClock.elapsedRealtime()-start)
   File(context.filesDir,"product-native-quality.json").writeText(result.toString())
   if(hooked)shell("su 0 iptables -w 5 -D INPUT -j TARS_NATIVE_QUALITY")
   if(chain){shell("su 0 iptables -w 5 -F TARS_NATIVE_QUALITY");shell("su 0 iptables -w 5 -X TARS_NATIVE_QUALITY")}
   for(iface in shaped)shell("su 0 tc qdisc del dev $iface root handle 7a1a:")
   scenario.onActivity{stream.close()};scenario.close();scope.cancel()
   preferences.edit().apply {
    if(originalQuality is Int)putInt(qualityKey,originalQuality)else remove(qualityKey)
    if(originalNative is Boolean)putBoolean(nativeKey,originalNative)else remove(nativeKey)
   }.commit()
  }
 }
}
