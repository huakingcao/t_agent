package com.tars.agent.mobile
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

/** Two different computer records and immutable transports, never two aliases of one live socket. */
class MultipleWorkstationsPocTest {
 @Test fun independentComputerIdentityDraftAndPending() {
  val context=InstrumentationRegistry.getInstrumentation().targetContext
  val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
  val registry=WorkstationRegistry(context,scope)
  val marker=java.util.UUID.randomUUID().toString().take(8)
  val a=registry.add("Computer A $marker","https://a-$marker.tail83106a.ts.net/")
  val b=registry.add("Computer B $marker","https://b-$marker.tail83106a.ts.net/")
  try {
   val sa=registry.session(a.id);val sb=registry.session(b.id)
   assertNotEquals(sa.host.endpoint,sb.host.endpoint)
   sa.host.draft("new","A draft");sb.host.draft("new","B draft")
   sa.host.pending(JSONObject().put("requestId","pending-a-$marker"))
   assertEquals("A draft",sa.host.draft("new"));assertEquals("B draft",sb.host.draft("new"));assertNull(sb.host.pending())
   try {sa.host.changeHost(b.endpoint);fail("Fixed host must not retarget")}catch(expected:IllegalStateException){}
   assertEquals(a.endpoint,sa.host.endpoint)
   try {registry.add("Duplicate",a.endpoint);fail("Duplicate endpoint must reject")}catch(expected:IllegalArgumentException){}
   registry.rename(a.id,"Renamed A");assertEquals("Renamed A",registry.devices.value.first {it.id==a.id}.name)
   registry.default(b.id);assertEquals(b.id,registry.default())
   registry.remove(a.id);assertTrue(registry.devices.value.any {it.id==b.id});assertEquals(b.endpoint,sb.host.endpoint)
  }finally {registry.remove(a.id);registry.remove(b.id);registry.close();scope.cancel()}
 }
 @Test fun twoComputersSurviveRegistryRecreation() {
  val context=InstrumentationRegistry.getInstrumentation().targetContext
  val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
  val preferences=context.getSharedPreferences("workstations-v1",0)
  val original=preferences.getString("devices",null);val selected=preferences.getString("default",null)
  try {
   preferences.edit().remove("devices").remove("default").commit()
   val first=WorkstationRegistry(context,scope)
   val ubuntu=first.add("Ubuntu","https://ubuntu.tail83106a.ts.net/")
   val windows=first.add("Windows","https://windows.tail83106a.ts.net/")
   first.default(windows.id);first.close()
   val restored=WorkstationRegistry(context,scope)
   assertNull(restored.error.value)
   assertEquals(listOf(ubuntu,windows),restored.devices.value)
   assertEquals(windows.id,restored.default())
   restored.close()
  } finally {preferences.edit().putString("devices",original).putString("default",selected).commit();scope.cancel()}
 }
 @Test fun damagedComputerRecordsAreBoundedAndRecoverable(){
  val context=InstrumentationRegistry.getInstrumentation().targetContext
  val preferences=context.getSharedPreferences("workstations-v1",0)
  val original=preferences.getString("devices",null);val backup=preferences.getString("devices-before-repair",null);val selected=preferences.getString("default",null)
  val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
  try{
   val valid=JSONObject().put("id","valid-record").put("name","Valid computer").put("endpoint","https://valid.tail83106a.ts.net/")
   val damaged=org.json.JSONArray().put(valid).put(JSONObject().put("id","bad").put("name","Bad computer").put("endpoint","https://outside.example/")).put(valid)
   preferences.edit().putString("devices",damaged.toString()).putString("default","missing-record").commit()
   val registry=WorkstationRegistry(context,scope)
   assertEquals(1,registry.devices.value.size);assertNotNull(registry.error.value);assertNull(registry.default())
   try{registry.add("New computer","https://new.tail83106a.ts.net/");fail("Damaged state must be repaired before overwriting")}catch(_:IllegalStateException){}
   registry.repair();assertNull(registry.error.value);assertEquals(damaged.toString(),preferences.getString("devices-before-repair",null))
   val restored=WorkstationRegistry(context,scope);assertEquals("valid-record",restored.devices.value.single().id);assertNull(restored.error.value)
   registry.close();restored.close()
   for(raw in listOf("{broken","x".repeat(256*1024+1),org.json.JSONArray(List(51){valid}).toString())){
    preferences.edit().putString("devices",raw).commit()
    val invalid=WorkstationRegistry(context,scope);assertTrue(invalid.devices.value.isEmpty());assertNotNull(invalid.error.value)
    invalid.repair();assertEquals(raw,preferences.getString("devices-before-repair",null));assertNull(invalid.error.value);invalid.close()
   }
  }finally{preferences.edit().putString("devices",original).putString("devices-before-repair",backup).putString("default",selected).commit();scope.cancel()}
 }

}
