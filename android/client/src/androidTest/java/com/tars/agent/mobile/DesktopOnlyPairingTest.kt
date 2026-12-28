package com.tars.agent.mobile

import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import org.junit.Assert.*
import org.junit.Test
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/** Pairing remains usable when a remote Windows computer has no Codex. */
class DesktopOnlyPairingTest {
 @Test fun authenticatedDesktopSurvivesReconnectWithoutRequestingCodex()=runBlocking {
  val server=ServerSocket(0,16,InetAddress.getByName("127.0.0.1"))
  val connected=AtomicBoolean(false);val threadRequests=AtomicInteger();val requests=AtomicInteger()
  val cookie="happy_core="+"a".repeat(64)
  val worker=Thread {
   try{while(!server.isClosed)server.accept().use {socket->
    val reader=socket.getInputStream().bufferedReader();val line=reader.readLine() ?: return@use
    val route=line.split(' ')[1];var length=0;var authorized=false
    while(true){val header=reader.readLine() ?: break;if(header.isEmpty())break
     if(header.startsWith("Content-Length:",true))length=header.substringAfter(':').trim().toInt()
     if(header.startsWith("Cookie:",true)&&header.substringAfter(':').trim()==cookie)authorized=true
    }
    repeat(length){reader.read()};requests.incrementAndGet()
    val status:Int;val body:String;var extra=""
    when {
     route=="/api/login"->{status=200;body="{\"ok\":true}";extra="Set-Cookie: $cookie; HttpOnly; Path=/\r\n"}
     !authorized->{status=401;body="{\"error\":\"Unauthenticated owned fixture\"}"}
     route=="/api/status"->{status=200;body="{\"desktop\":{\"available\":true},\"codexApp\":{\"connected\":${connected.get()}}}"}
     route=="/api/codex/threads"->{threadRequests.incrementAndGet();status=200;body="{\"threads\":[{\"id\":\"owned-chat\",\"kind\":\"codex\",\"hostId\":\"local\"}]}"}
     else->{status=404;body="{}"}
    }
    val bytes=body.toByteArray();socket.getOutputStream().apply{write(("HTTP/1.1 $status OK\r\nContent-Type: application/json\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n"+extra+"\r\n").toByteArray());write(bytes);flush()}
   }}catch(_:java.net.SocketException){if(!server.isClosed)throw IllegalStateException("Owned fixture socket failed")}
  }.apply{isDaemon=true;start()}
  val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
  val context=InstrumentationRegistry.getInstrumentation().targetContext
  val endpoint="http://127.0.0.1:${server.localPort}/"
  try{
   val remote=RemoteTasks(HostGateway(context,endpoint),scope)
   remote.pair("owned-test-key").join();assertTrue(remote.state.value.online);assertNull(remote.state.value.error)
   assertEquals("开发机已配对",remote.state.value.result);assertEquals(0,threadRequests.get())
   val restored=RemoteTasks(HostGateway(context,endpoint),scope)
   restored.connect().join();assertTrue(restored.state.value.online);assertNull(restored.state.value.error)
   assertEquals(0,threadRequests.get());assertTrue(restored.state.value.threads.isEmpty())
   connected.set(true);restored.connect().join();assertNull(restored.state.value.error)
   assertEquals(1,threadRequests.get());assertEquals("owned-chat",restored.state.value.threads.single().getString("id"))
   connected.set(false);restored.connect().join();assertTrue(restored.state.value.online)
   assertTrue(restored.state.value.threads.isEmpty());assertEquals(1,threadRequests.get());assertTrue(requests.get()>=6)
  }finally{scope.cancel();server.close();worker.join(2000)}
 }
}
