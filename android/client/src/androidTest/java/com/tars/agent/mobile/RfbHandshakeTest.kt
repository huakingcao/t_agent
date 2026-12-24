package com.tars.agent.mobile

import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import org.junit.Assert.*
import org.junit.Test

/** A delayed authenticated RFB fixture must receive no geometry packets before ServerInit. */
class RfbHandshakeTest {
 @Test fun delayedHandshakeKeepsInputOnlyRefreshOutOfAuthentication()=runBlocking{
  require(InstrumentationRegistry.getArguments().getString("ownedSlowRfb")=="true")
  val context=InstrumentationRegistry.getInstrumentation().targetContext
  val host=HostGateway(context,"http://127.0.0.1:3132/")
  var ready=false
  val decoder=RfbDecoder(host,"slow-fixture","fixture-password",0,true){frame->
   if(frame.frames>0){ready=true;frame.close()}
  }
  val started=android.os.SystemClock.elapsedRealtime()
  try{withContext(Dispatchers.IO){decoder.run()}}catch(_:java.io.IOException){}
  assertTrue("Delayed authenticated fixture must produce a decoded frame",ready)
  assertTrue("Fixture must delay beyond the old 5-second geometry timer",android.os.SystemClock.elapsedRealtime()-started>=6000)
  val events=host.json("events") as org.json.JSONObject
  assertEquals(0,events.getInt("premature"));assertTrue(events.getBoolean("authenticated"));assertTrue(events.getBoolean("geometry"))
 }
}
