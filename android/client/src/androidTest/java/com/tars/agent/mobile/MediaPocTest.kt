package com.tars.agent.mobile

import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.core.app.ActivityScenario
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import org.json.JSONArray
import org.junit.Assert.*
import org.junit.Test
import org.webrtc.*
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

/** Actual native H264 receiver, isolated desktop pixels and bidirectional DataChannel. */
class MediaPocTest {
 @Test fun nativeWebRtcReceivesIsolatedDesktopAndDataChannel() = runMedia(false)
 @Test fun wrongPeerFingerprintCannotReceiveDesktopOrControl() = runMedia(true)
 @Test fun nativeSurfacePresentsChangingIsolatedDesktopPixels() {
  val context=InstrumentationRegistry.getInstrumentation().targetContext
  val scenario=ActivityScenario.launch<MediaSurfacePocActivity>(android.content.Intent(context,MediaSurfacePocActivity::class.java))
  val rendered=CountDownLatch(1);var renderer:SurfaceViewRenderer?=null
  val bounds=android.graphics.Rect()
  try {
   runMedia(false,prepare={egl->scenario.onActivity {activity->
    renderer=activity.renderer
    activity.renderer.init(egl,object:RendererCommon.RendererEvents {
     override fun onFirstFrameRendered(){rendered.countDown()}
     override fun onFrameResolutionChanged(width:Int,height:Int,rotation:Int){}
    })
   }},attach={track->track.addSink(renderer!!)},verify={
    assertTrue("Decoded video must reach a native render surface",rendered.await(5,TimeUnit.SECONDS))
    scenario.onActivity {renderer!!.getGlobalVisibleRect(bounds)}
    val automation=InstrumentationRegistry.getInstrumentation().uiAutomation
    val first=automation.takeScreenshot()!!
    Thread.sleep(320)
    val second=automation.takeScreenshot()!!
    java.io.File(context.getExternalFilesDir(null),"media-poc-surface.png").outputStream().use {second.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)}
    val scale=minOf(bounds.width()/1280f,bounds.height()/720f)
    val left=bounds.left+(bounds.width()-1280*scale)/2f
    val top=bounds.top+(bounds.height()-720*scale)/2f
    fun point(x:Int,y:Int)=android.graphics.Point((left+x*scale).toInt(),(top+y*scale).toInt())
    val background=point(500,400);val outside=point(30,30)
    println("MEDIA_SURFACE_DIAGNOSTIC bounds=$bounds screenshot=${second.width}x${second.height} background=${second.getPixel(background.x,background.y)} outside=${second.getPixel(outside.x,outside.y)}")
    assertTrue("Actual compositor must show the isolated desktop window",android.graphics.Color.red(second.getPixel(background.x,background.y))>20)
    assertTrue("Letterbox/source background must remain dark",android.graphics.Color.red(second.getPixel(outside.x,outside.y))<25)
    var changed=0
    for(y in 272..328 step 2)for(x in 272..328 step 2){val p=point(x,y);if(first.getPixel(p.x,p.y)!=second.getPixel(p.x,p.y))changed++}
    assertTrue("Native compositor must contain changing desktop pixels, changed=$changed",changed>50)
    first.recycle();second.recycle()
    println("NATIVE_MEDIA_POC compositorChangingPixels=$changed surfaceBounds=$bounds")
   })
  }finally{scenario.close()}
 }
 private fun runMedia(wrongFingerprint:Boolean,prepare:(EglBase.Context)->Unit={},attach:(VideoTrack)->Unit={},verify:()->Unit={}) {
  val context=InstrumentationRegistry.getInstrumentation().targetContext
  val arguments=InstrumentationRegistry.getArguments()
  val endpoint=arguments.getString("mediaEndpoint","http://127.0.0.1:3104")!!.trimEnd('/')
  val privateNetwork=arguments.getString("authorizedTemporaryNode")=="tars-agent-acceptance-android"
  val uri=java.net.URI(endpoint)
  require(uri.host=="127.0.0.1" || privateNetwork&&uri.scheme=="https"&&uri.host==HostGateway.DEFAULT_HOST.let {java.net.URI(it).host}) {"Media PoC requires owned signalling"}
  if(privateNetwork){
   val network=com.tars.agent.mobile.network.EmbeddedNetwork.get(context)
   kotlinx.coroutines.runBlocking {network.initialize().await()}
   assertNull(android.net.VpnService.prepare(context))
   context.startForegroundService(android.content.Intent(context,com.tars.agent.mobile.network.EmbeddedVpnService::class.java))
   val deadline=System.nanoTime()+60_000_000_000L
   while(!network.state.value.vpnActive&&System.nanoTime()<deadline)Thread.sleep(50)
   assertTrue("Private video requires the real app-owned VPN",network.state.value.vpnActive)
   kotlinx.coroutines.runBlocking {
    val deadline=System.nanoTime()+60_000_000_000L
    while(network.status().optString("BackendState")!="Running"&&System.nanoTime()<deadline)Thread.sleep(100)
    assertEquals("Running",network.status().optString("BackendState"))
   }
  }
  java.net.DatagramSocket().use { socket ->
   socket.soTimeout=5000
   val marker="TARS_UDP_POC".toByteArray()
   val host=InstrumentationRegistry.getArguments().getString("mediaHost","10.0.2.2")
   socket.send(java.net.DatagramPacket(marker,marker.size,java.net.InetAddress.getByName(host),InstrumentationRegistry.getArguments().getString("mediaUdpPort","3105")!!.toInt()))
   val reply=java.net.DatagramPacket(ByteArray(100),100);socket.receive(reply)
   assertEquals("TARS_UDP_POC",String(reply.data,0,reply.length))
  }
  PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(context).createInitializationOptions())
  val egl=EglBase.create()
  prepare(egl.eglBaseContext)
  val options=PeerConnectionFactory.Options().apply {if(privateNetwork)disableNetworkMonitor=true}
  val factory=PeerConnectionFactory.builder().setOptions(options).setVideoDecoderFactory(DefaultVideoDecoderFactory(egl.eglBaseContext))
   .setVideoEncoderFactory(DefaultVideoEncoderFactory(egl.eglBaseContext,true,true)).createPeerConnectionFactory()
  val frames=AtomicInteger();val width=AtomicInteger();val echo=CountDownLatch(1);val gathered=CountDownLatch(1)
  val candidates=java.util.concurrent.CopyOnWriteArrayList<IceCandidate>()
  val firstCandidate=CountDownLatch(1)
  val failed=CountDownLatch(1)
  var channel:DataChannel?=null
  val configuration=PeerConnection.RTCConfiguration(emptyList()).apply {bundlePolicy=PeerConnection.BundlePolicy.MAXBUNDLE
  }
  val peer=factory.createPeerConnection(configuration,object:PeerConnection.Observer {
   override fun onSignalingChange(state:PeerConnection.SignalingState){}
   override fun onIceConnectionChange(state:PeerConnection.IceConnectionState){println("MEDIA_ICE_STATE $state")}
   override fun onConnectionChange(state:PeerConnection.PeerConnectionState){if(state==PeerConnection.PeerConnectionState.FAILED)failed.countDown()}
   override fun onIceConnectionReceivingChange(value:Boolean){}
   override fun onIceGatheringChange(state:PeerConnection.IceGatheringState){if(state==PeerConnection.IceGatheringState.COMPLETE)gathered.countDown()}
   override fun onIceCandidate(candidate:IceCandidate){candidates.add(candidate);firstCandidate.countDown()}
   override fun onIceCandidatesRemoved(candidates:Array<out IceCandidate>){}
   override fun onAddStream(stream:MediaStream){}
   override fun onRemoveStream(stream:MediaStream){}
   override fun onDataChannel(value:DataChannel){}
   override fun onRenegotiationNeeded(){}
   override fun onAddTrack(receiver:RtpReceiver,streams:Array<out MediaStream>){
    (receiver.track() as? VideoTrack)?.let {track->track.addSink {frame->width.set(frame.buffer.width);frames.incrementAndGet()};attach(track)}
   }
  })!!
  fun set(local:Boolean,description:SessionDescription) {
   val done=CountDownLatch(1);val error=AtomicReference<String>()
   val observer=object:SdpObserver {override fun onCreateSuccess(sdp:SessionDescription){};override fun onCreateFailure(value:String){error.set(value);done.countDown()};override fun onSetSuccess(){done.countDown()};override fun onSetFailure(value:String){error.set(value);done.countDown()}}
   if(local)peer.setLocalDescription(observer,description)else peer.setRemoteDescription(observer,description)
   assertTrue("SDP application timed out",done.await(20,TimeUnit.SECONDS));assertNull(error.get())
  }
  try {
   peer.addTransceiver(MediaStreamTrack.MediaType.MEDIA_TYPE_VIDEO,RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.RECV_ONLY))
   channel=peer.createDataChannel("agent-input-poc",DataChannel.Init())
   val current=channel
   channel.registerObserver(object:DataChannel.Observer {
    override fun onBufferedAmountChange(amount:Long){}
    override fun onStateChange(){if(current.state()==DataChannel.State.OPEN)current.send(DataChannel.Buffer(java.nio.ByteBuffer.wrap("TARS_MEDIA_POC".toByteArray()),false))}
    override fun onMessage(buffer:DataChannel.Buffer){val data=ByteArray(buffer.data.remaining());buffer.data.get(data);if(String(data)=="TARS_MEDIA_POC")echo.countDown()}
   })
   val offered=CountDownLatch(1);val offer=AtomicReference<SessionDescription>();val error=AtomicReference<String>()
   peer.createOffer(object:SdpObserver {
    override fun onCreateSuccess(sdp:SessionDescription){offer.set(sdp);offered.countDown()}
    override fun onCreateFailure(value:String){error.set(value);offered.countDown()}
    override fun onSetSuccess(){};override fun onSetFailure(value:String){}
   },MediaConstraints())
   assertTrue(offered.await(20,TimeUnit.SECONDS));assertNull(error.get());set(true,offer.get());assertTrue(firstCandidate.await(20,TimeUnit.SECONDS));assertTrue(gathered.await(20,TimeUnit.SECONDS))
   val exported=if(privateNetwork)candidates.filter {it.sdp.contains(" 100.107.92.73 ")}else candidates
   val offeredSdp=if(privateNetwork)peer.localDescription.description.lineSequence().filter { !it.startsWith("a=candidate:")||it.contains(" 100.107.92.73 ") }.joinToString("\r\n")+"\r\n" else peer.localDescription.description
   val body=JSONObject().put("sdp",offeredSdp).put("type","offer")
    .put("candidates",JSONArray(exported.map {JSONObject().put("candidate",it.sdp).put("sdpMid",it.sdpMid).put("sdpMLineIndex",it.sdpMLineIndex)}))
   assertTrue("Native ICE gathering must produce candidates",candidates.isNotEmpty())
   if(privateNetwork){println("PRIVATE_MEDIA_CANDIDATES count=${exported.size} privateOnly=true")
    assertTrue("VPN must contribute a private ICE candidate",candidates.any {it.sdp.contains(" 100.107.92.73 ")||it.sdp.contains(" fd7a:")})}
   val response=OkHttpClient.Builder().callTimeout(30,TimeUnit.SECONDS).build().newCall(Request.Builder().url("$endpoint/offer")
    .post(body.toString().toRequestBody("application/json".toMediaType())).build()).execute().use {assertTrue(it.isSuccessful);JSONObject(it.body!!.string())}
   assertTrue("Actual answer must negotiate H264",response.getString("sdp").contains("H264"))
   val mappings=response.getString("sdp").lineSequence().filter {it.startsWith("a=rtpmap:")}.toList()
   assertTrue("Answer must contain exclusively H264 mappings: $mappings",mappings.isNotEmpty()&&mappings.all {it.contains(" H264/90000")})
   val answer=if(wrongFingerprint)response.getString("sdp").replace(Regex("(?m)(a=fingerprint:[^ ]+ )([A-Fa-f0-9:]+)")) {it.groupValues[1]+it.groupValues[2].replace(Regex("[A-Fa-f0-9]"),"0")}else response.getString("sdp")
   set(false,SessionDescription(SessionDescription.Type.ANSWER,answer))
   if(wrongFingerprint){
    assertTrue("Wrong fingerprint must fail the transport",failed.await(15,TimeUnit.SECONDS))
    assertEquals("Untrusted peer must not deliver desktop frames",0,frames.get())
    assertEquals("Untrusted peer must not accept control",1L,echo.count)
    println("NATIVE_MEDIA_POC wrongFingerprintRejected=true frames=0 controlEcho=false")
    return
   }
   assertTrue("Bidirectional DataChannel failed; decoded frames=${frames.get()}",echo.await(25,TimeUnit.SECONDS))
   val deadline=System.currentTimeMillis()+15000;while(frames.get()<60&&System.currentTimeMillis()<deadline)Thread.sleep(100)
   assertTrue("Native receiver did not decode desktop frames: ${frames.get()}",frames.get()>=60);assertEquals(1280,width.get())
   val statsReady=CountDownLatch(1);val mime=AtomicReference<String>()
   peer.getStats {report->
    val inbound=report.statsMap.values.firstOrNull {it.type=="inbound-rtp"&&(it.members["kind"]=="video"||it.members["mediaType"]=="video")}
    mime.set(report.statsMap[inbound?.members?.get("codecId")]?.members?.get("mimeType")?.toString());statsReady.countDown()
   }
   assertTrue(statsReady.await(5,TimeUnit.SECONDS));assertEquals("video/H264",mime.get())
   val health=OkHttpClient().newCall(Request.Builder().url("$endpoint/health").build()).execute().use {JSONObject(it.body!!.string())}
   assertTrue("Media packets must fit private-network MTU",health.getInt("maximumDatagram") in 1..1200)
   verify()
   println("NATIVE_MEDIA_POC H264 decodedFrames=${frames.get()} width=${width.get()} dataChannelEcho=true privateVpn=$privateNetwork; no DERP or sustained-performance claim")
  }finally{channel?.dispose();peer.close();peer.dispose();factory.dispose();egl.release()}
 }
}
