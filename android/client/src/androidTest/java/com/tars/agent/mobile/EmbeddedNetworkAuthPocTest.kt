package com.tars.agent.mobile
import androidx.test.platform.app.InstrumentationRegistry
import com.tars.agent.mobile.network.EmbeddedNetwork
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

/** Run only after the user authorizes the named temporary tailnet node. */
class EmbeddedNetworkAuthPocTest {
 @Test fun prepareAuthorizedTemporaryNodeLogin()=runBlocking {
  val arguments=InstrumentationRegistry.getArguments()
  require(arguments.getString("authorizedTemporaryNode")=="tars-agent-acceptance-android") {"Explicit temporary-node authorization is required"}
  val context=InstrumentationRegistry.getInstrumentation().targetContext
  val network=EmbeddedNetwork.get(context)
  network.deviceName("tars-agent-acceptance-android")
  network.login().join()
  val deadline=System.nanoTime()+30_000_000_000L
  while(network.state.value.loginUrl.isNullOrEmpty()&&System.nanoTime()<deadline){network.status();Thread.sleep(50)}
  val url=network.state.value.loginUrl
  assertNotNull("Official core must return an interactive login URL",url)
  val parsed=java.net.URI(url!!)
  println("EMBEDDED_AUTH_ORIGIN scheme=${parsed.scheme} host=${parsed.host}")
  require(parsed.scheme=="https"&&parsed.host in listOf("login.tailscale.com","console.tailscale.com")) {"Unexpected authentication origin"}
  java.io.File(context.getExternalFilesDir(null),"embedded-auth-poc.json").writeText(JSONObject().put("url",url).put("node","tars-agent-acceptance-android").toString())
  println("EMBEDDED_AUTH_POC officialLoginPrepared=true; auth URL kept in private runtime file")
  if(arguments.getString("keepLoginAlive")=="true"){
   kotlinx.coroutines.withTimeout(600000){while(network.status().optString("BackendState")!="Running")kotlinx.coroutines.delay(250)}
   assertNotNull("Approved node membership persisted before the acceptance process exits",network.status().optJSONObject("CurrentTailnet"))
  }
 }
}
