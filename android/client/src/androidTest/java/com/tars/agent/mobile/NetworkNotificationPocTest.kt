package com.tars.agent.mobile
import com.tars.agent.mobile.network.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class NetworkNotificationPocTest {
 @Test fun jsonNullDoesNotBecomeALoginUrlOrError() {
  val initial=NetworkState(phase="NeedsLogin")
  val next=reduceNetworkNotification(initial,JSONObject().put("BrowseToURL",JSONObject.NULL).put("State",JSONObject.NULL).put("ErrMessage",JSONObject.NULL))
  assertNull(next.loginUrl);assertNull(next.error);assertEquals("NeedsLogin",next.phase)
  val pending=reduceNetworkNotification(initial,JSONObject().put("BrowseToURL","https://login.tailscale.com/a/test-poc"))
  assertNotNull(pending.loginUrl)
  assertEquals(pending.loginUrl,reduceNetworkNotification(pending,JSONObject().put("State","Starting")).loginUrl)
  assertNull(reduceNetworkNotification(pending,JSONObject().put("BrowseToURL",JSONObject.NULL)).loginUrl)
  for(url in listOf("null","http://login.tailscale.com/a/x","https://not-tailscale.com/a/x")) {
   val rejected=reduceNetworkNotification(initial,JSONObject().put("BrowseToURL",url))
   assertNull(rejected.loginUrl);assertNotNull(rejected.error)
  }
 }
}
