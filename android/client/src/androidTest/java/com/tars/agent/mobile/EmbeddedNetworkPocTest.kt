package com.tars.agent.mobile
import androidx.test.platform.app.InstrumentationRegistry
import com.tars.agent.mobile.network.EmbeddedNetwork
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

/** No node is joined: validates the actual bundled Go core and its offline identity boundary. */
class EmbeddedNetworkPocTest {
 @Test fun embeddedCoreStartsWithoutSeparateTailscaleApp() = runBlocking {
  val context=InstrumentationRegistry.getInstrumentation().targetContext
  val network=EmbeddedNetwork.get(context)
  network.initialize().await()
  val status=network.status()
  assertTrue(status.has("BackendState"))
  assertTrue(status.optString("BackendState") in listOf("NeedsLogin","Stopped","NoState","Starting"))
  assertFalse(network.state.value.vpnActive)
  assertNull(network.state.value.error)
  network.encryptToPref("prototype-private-value","DO_NOT_LOG_PROTOTYPE_SECRET")
  assertEquals("DO_NOT_LOG_PROTOTYPE_SECRET",network.decryptFromPref("prototype-private-value"))
  assertFalse(context.getSharedPreferences("embedded-tailnet-identity-v1",0).getString("prototype-private-value","")!!.contains("PROTOTYPE_SECRET"))
 }
}
