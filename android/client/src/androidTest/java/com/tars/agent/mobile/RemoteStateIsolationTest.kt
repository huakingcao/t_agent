package com.tars.agent.mobile

import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import org.junit.Assert.*
import org.junit.Test
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/** Own loopback protocol fixture: controlled late responses and real HTTP calls. */
class RemoteStateIsolationTest {
    private class Fixture(val onRequest:(String,String)->Unit={_,_->},val response: (String) -> String) : AutoCloseable {
        val socket=ServerSocket(0,8,java.net.InetAddress.getByName("127.0.0.1"))
        val workers=Executors.newFixedThreadPool(4)
        val accepting=Thread {
            try {while(!socket.isClosed){val client=socket.accept();workers.submit {serve(client)}}}
            catch(_:java.net.SocketException){}
        }.apply {start()}
        val endpoint="http://127.0.0.1:${socket.localPort}/"
        private fun serve(client:Socket){client.use {
            it.soTimeout=10000
            val input=it.getInputStream().bufferedReader()
            val path=input.readLine().split(' ')[1]
            var line:String
            var length=0
            while(true){line=input.readLine() ?: return;if(line.isEmpty())break
                if(line.startsWith("Content-Length:",true))length=line.substringAfter(':').trim().toInt()}
            require(length in 0..100000)
            var remaining=length
            val buffer=CharArray(8192)
            val body=StringBuilder()
            while(remaining>0){val count=input.read(buffer,0,minOf(buffer.size,remaining));require(count>0);body.append(buffer,0,count);remaining-=count}
            onRequest(path,body.toString())
            val bytes=response(path).toByteArray(Charsets.UTF_8)
            it.getOutputStream().apply {
                write("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n".toByteArray());write(bytes);flush()
            }
        }}
        override fun close(){socket.close();workers.shutdownNow();accepting.join(1000);workers.awaitTermination(2,TimeUnit.SECONDS)}
    }
    @Test fun lateHistoryAndModelRepliesCannotOverwriteNewSelection()=runBlocking {
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
        val historyEntered=CountDownLatch(1);val releaseHistory=CountDownLatch(1)
        val modelEntered=CountDownLatch(1);val releaseModel=CountDownLatch(1)
        Fixture {path->when {
            path.contains("thread/old")-> {historyEntered.countDown();check(releaseHistory.await(5,TimeUnit.SECONDS));"{\"thread\":{\"id\":\"old\"}}"}
            path.contains("thread/new")->"{\"thread\":{\"id\":\"new\"}}"
            path.contains("directory=old")-> {modelEntered.countDown();check(releaseModel.await(5,TimeUnit.SECONDS));"{\"models\":[{\"id\":\"old-model\"}]}"}
            else->"{\"models\":[{\"id\":\"new-model\"}]}"
        }}.use {fixture->
            try {
                val remote=RemoteTasks(HostGateway(context,fixture.endpoint),scope)
                val old=remote.history("old");assertTrue(historyEntered.await(5,TimeUnit.SECONDS))
                val newer=remote.history("new");newer.join()
                assertEquals("new",remote.state.value.history!!.getJSONObject("thread").getString("id"))
                assertTrue("Old request is still active",remote.state.value.busy)
                releaseHistory.countDown();old.join()
                assertEquals("new",remote.state.value.history!!.getJSONObject("thread").getString("id"))
                val oldCatalog=remote.models("old");assertTrue(modelEntered.await(5,TimeUnit.SECONDS))
                remote.models("new").join();releaseModel.countDown();oldCatalog.join()
                assertEquals("new-model",remote.state.value.models.single().getString("id"))
                remote.invalidateModels();assertTrue(remote.state.value.models.isEmpty())
                assertFalse(remote.state.value.busy)
            }finally{releaseHistory.countDown();releaseModel.countDown();scope.cancel()}
        }
    }
    @Test fun rapidDuplicateCreateSubmitsOneRequest()=runBlocking {
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
        val submitted=CountDownLatch(1);val release=CountDownLatch(1);val count=AtomicInteger()
        Fixture {path->when {
            path=="/api/tasks"->{count.incrementAndGet();submitted.countDown();check(release.await(5,TimeUnit.SECONDS));"{\"threadId\":\"created\"}"}
            path.startsWith("/api/models")->"{\"models\":[{\"id\":\"model\"}]}"
            else->"{\"threads\":[],\"pinnedThreads\":[]}"
        }}.use {fixture->
            val host=HostGateway(context,fixture.endpoint)
            try {
                val remote=RemoteTasks(host,scope);remote.models("directory").join()
                val first=remote.create("directory","work","model","")
                val second=remote.create("directory","work","model","")
                assertTrue(submitted.await(5,TimeUnit.SECONDS));second.join()
                assertEquals(1,count.get());assertNotNull(host.pending())
                release.countDown();first.join();assertNull(host.pending());assertEquals(1,count.get())
                assertNull(remote.state.value.error)
            }finally{release.countDown();host.pending(null);scope.cancel()}
        }
    }
    @Test fun liveHistoryRefreshPreservesOlderPagesAndRejectsLateSelection()=runBlocking{
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
        val reads=AtomicInteger();val version=AtomicInteger(1)
        val entered=CountDownLatch(1);val release=CountDownLatch(1)
        val block=java.util.concurrent.atomic.AtomicBoolean(false)
        Fixture {path->
            reads.incrementAndGet()
            val id=if(path.contains("/new"))"new" else "old"
            if(block.get()&&id=="old"){entered.countDown();check(release.await(5,TimeUnit.SECONDS))}
            "{\"thread\":{\"id\":\"$id\"},\"version\":${version.get()}}"
        }.use{fixture->
            val remote=RemoteTasks(HostGateway(context,fixture.endpoint),scope)
            try{
                remote.history("old").join();version.set(2)
                remote.refreshLatest("old")
                assertEquals(2,remote.state.value.history!!.getInt("version"))
                assertFalse(remote.state.value.busy)
                remote.history("old","older-page").join()
                val count=reads.get();version.set(3);remote.refreshLatest("old")
                assertEquals("Older pagination must not be silently replaced",count,reads.get())
                assertEquals(2,remote.state.value.history!!.getInt("version"));assertTrue(remote.state.value.historyOlder)
                remote.history("old").join();assertFalse(remote.state.value.historyOlder)
                block.set(true)
                val refresh=async(Dispatchers.Default){remote.refreshLatest("old")}
                assertTrue(entered.await(5,TimeUnit.SECONDS))
                remote.history("new").join();release.countDown();refresh.await()
                assertEquals("new",remote.state.value.history!!.getJSONObject("thread").getString("id"))
            }finally{release.countDown();scope.cancel()}
        }
    }
    @Test fun recoveredReceiptRequiresThreadAndOffersTheAcceptedTask()=runBlocking{
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
        val mode=AtomicInteger(0)
        Fixture {path->
            if(path.startsWith("/api/tasks/receipt")){
                when(mode.get()){
                    2->"{\"phase\":\"accepted\",\"result\":{\"threadId\":\"recovered-owned-thread\"}}"
                    1->"{\"phase\":\"accepted\",\"result\":{\"threadId\":null}}"
                    else->"{\"phase\":\"accepted\",\"result\":{}}"
                }
            }else "{\"threads\":[],\"pinnedThreads\":[]}"
        }.use{fixture->
            val host=HostGateway(context,fixture.endpoint)
            val remote=RemoteTasks(host,scope)
            val request=org.json.JSONObject().put("requestId","owned-recovered-receipt").put("prompt","OWNED_DRAFT")
            try{
                host.pending(request);host.draft("new","OWNED_DRAFT")
                remote.receipt(false).join()
                assertNotNull("Incomplete success must retain its deduplication receipt",host.pending())
                assertNull(remote.state.value.createdThreadId)
                mode.set(1);remote.receipt(false).join()
                assertNotNull("JSON null is not the string thread ID null",host.pending());assertNull(remote.state.value.createdThreadId)
                mode.set(2);remote.receipt(false).join()
                assertNull(host.pending());assertEquals("",host.draft("new"))
                assertEquals("recovered-owned-thread",remote.state.value.createdThreadId)
                assertEquals(request.toString(),remote.state.value.createdRequest!!.toString())
                assertNull(remote.state.value.error)
            }finally{host.pending(null);host.draft("new","");scope.cancel()}
        }
    }
    @Test fun cancellingReadClosesTheActualHttpSocket()=runBlocking {
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val server=ServerSocket(0,1,java.net.InetAddress.getByName("127.0.0.1"))
        val received=CountDownLatch(1);val disconnected=CountDownLatch(1)
        val worker=Thread {
            try{server.accept().use {client->
                client.soTimeout=5000
                val input=client.getInputStream().bufferedReader()
                while(true){val line=input.readLine() ?: break;if(line.isEmpty())break}
                received.countDown()
                try {if(input.read()==-1)disconnected.countDown()}catch(_:java.net.SocketException){disconnected.countDown()}
            }}catch(_:java.io.IOException){}
        }.apply {start()}
        try {
            val host=HostGateway(context,"http://127.0.0.1:${server.localPort}/")
            val reading=launch(Dispatchers.Default){host.json("api/status")}
            assertTrue(received.await(5,TimeUnit.SECONDS));reading.cancelAndJoin()
            assertTrue("Cancellation must close the connection without waiting 60 seconds",disconnected.await(2,TimeUnit.SECONDS))
        }finally{server.close();worker.join(6000)}
    }
    @Test fun desktopCloseCarriesControllerAndSequenceAfterOwnerCancellation()=runBlocking {
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
        val opened=java.util.concurrent.atomic.AtomicReference<org.json.JSONObject>()
        val closed=java.util.concurrent.atomic.AtomicReference<org.json.JSONObject>()
        val closedLatch=CountDownLatch(1)
        Fixture(onRequest={path,body->
            if(path=="/api/remote/open")opened.set(org.json.JSONObject(body))
            if(path=="/api/remote/close"){closed.set(org.json.JSONObject(body));closedLatch.countDown()}
        }) {path->if(path=="/api/remote/open")"{\"threadId\":\"desktop\",\"lease\":\"owned-lease\",\"password\":\"private\"}" else "{}"}.use {fixture->
            val desktop=DesktopStream(HostGateway(context,fixture.endpoint),scope)
            try {
                desktop.open("desktop")
                withTimeout(5000){while(desktop.state.value.lease==null)delay(10)}
                desktop.close();scope.cancel()
                assertTrue("Cleanup must outlive the cancelled UI scope",closedLatch.await(5,TimeUnit.SECONDS))
                assertEquals(opened.get().getString("controllerId"),closed.get().getString("controllerId"))
                assertEquals(opened.get().getLong("seq"),closed.get().getLong("seq"))
                assertEquals("owned-lease",closed.get().getString("lease"))
            }finally{desktop.close();scope.cancel()}
        }
    }
}
