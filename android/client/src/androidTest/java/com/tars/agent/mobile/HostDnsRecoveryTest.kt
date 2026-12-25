package com.tars.agent.mobile

import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.IOException
import java.net.UnknownHostException
import java.util.concurrent.atomic.AtomicInteger

class HostDnsRecoveryTest {
 @Test fun dnsRecoveryDoesNotReplayAmbiguousRequests()=runBlocking {
  val context=InstrumentationRegistry.getInstrumentation().targetContext
  val attempts=AtomicInteger();val dispatched=AtomicInteger();var originalBody:String?=null
  val client=OkHttpClient.Builder().addInterceptor {chain->
   if(attempts.incrementAndGet()<=2)throw UnknownHostException("owned DNS refresh")
   dispatched.incrementAndGet();originalBody=chain.request().body?.let{val buffer=okio.Buffer();it.writeTo(buffer);buffer.readUtf8()}
   Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(200).message("OK").body("{\"accepted\":true}".toResponseBody("application/json".toMediaType())).build()
  }.build()
  val body=JSONObject().put("requestId","owned-dns-recovery").put("prompt","owned marker")
  assertTrue((HostGateway(context,"https://owned.tail1234.ts.net/",client).json("api/tasks",body) as JSONObject).getBoolean("accepted"))
  assertEquals(3,attempts.get());assertEquals(1,dispatched.get());assertEquals(body.toString(),originalBody)
  val ambiguous=AtomicInteger();val failure=OkHttpClient.Builder().addInterceptor {ambiguous.incrementAndGet();throw IOException("reply lost after dispatch")}.build()
  try{HostGateway(context,"https://owned.tail1234.ts.net/",failure).json("api/tasks",body);fail("Lost reply must remain ambiguous")}catch(expected:IOException){assertEquals("reply lost after dispatch",expected.message)}
  assertEquals(1,ambiguous.get())
 }
 @Test fun cancellingDnsRecoveryStopsEveryRetry()=runBlocking {
  val attempts=AtomicInteger();val client=OkHttpClient.Builder().addInterceptor{attempts.incrementAndGet();throw UnknownHostException("owned temporary DNS")}.build()
  val context=InstrumentationRegistry.getInstrumentation().targetContext
  val job=launch{HostGateway(context,"https://owned.tail1234.ts.net/",client).json("api/status")}
  withTimeout(3000){while(attempts.get()==0)delay(10)};job.cancelAndJoin();val stopped=attempts.get();delay(1000);assertEquals(stopped,attempts.get())
 }
}
