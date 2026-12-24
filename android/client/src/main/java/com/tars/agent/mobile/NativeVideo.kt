package com.tars.agent.mobile

import android.content.Context
import com.tars.agent.mobile.network.EmbeddedNetwork
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import org.json.JSONArray
import org.json.JSONObject
import org.webrtc.*
import java.io.IOException
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** A receiver belongs to one desktop lease, with no credentials or target shared across computers. */
class NativeVideo(private val context:Context,private val host:HostGateway,private val lease:String,private val quality:Int,
    private val current:()->Boolean,private val frameReady:()->Unit):AutoCloseable {
    companion object { private val sharedEgl by lazy {EglBase.create()} }
    val egl get()=sharedEgl
    private val sinkLock=Any()
    private val sinks=mutableSetOf<VideoSink>()
    @Volatile var width=0;private set
    @Volatile var height=0;private set
    private val firstFrame=CompletableDeferred<Unit>()
    private val relay=VideoSink {frame->
        synchronized(sinkLock){if(!closed.get()&&current()){width=frame.buffer.width;height=frame.buffer.height;sinks.forEach {it.onFrame(frame)};firstFrame.complete(Unit);frameReady()}}
    }
    fun addSink(sink:VideoSink){synchronized(sinkLock){if(!closed.get())sinks.add(sink)}}
    fun removeSink(sink:VideoSink){synchronized(sinkLock){sinks.remove(sink)}}
    private val closed=AtomicBoolean(false)
    private val scope=CoroutineScope(SupervisorJob()+Dispatchers.IO)
    private var factory:PeerConnectionFactory?=null
    private var peer:PeerConnection?=null
    private var track:VideoTrack?=null
    private var peerId:String?=null
    private val candidates=CopyOnWriteArrayList<IceCandidate>()
    private val gathered=CompletableDeferred<Unit>()
    private val terminal=Channel<String>(Channel.CONFLATED)
    fun renderingFailed(){if(!closed.get())terminal.trySend("原生视频显示不可用")}
    private fun requireCurrent(){if(closed.get()||!current())throw CancellationException("桌面已切换")}
    suspend fun run(){
        try {
            requireCurrent()
            PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(context.applicationContext).createInitializationOptions())
            val options=PeerConnectionFactory.Options().apply {disableNetworkMonitor=true}
            factory=PeerConnectionFactory.builder().setOptions(options)
                .setVideoDecoderFactory(DefaultVideoDecoderFactory(egl.eglBaseContext)).createPeerConnectionFactory()
            peer=factory!!.createPeerConnection(PeerConnection.RTCConfiguration(emptyList()).apply {
                bundlePolicy=PeerConnection.BundlePolicy.MAXBUNDLE
            },object:PeerConnection.Observer {
                override fun onSignalingChange(value:PeerConnection.SignalingState){}
                override fun onIceConnectionChange(value:PeerConnection.IceConnectionState){}
                override fun onIceConnectionReceivingChange(value:Boolean){}
                override fun onIceGatheringChange(value:PeerConnection.IceGatheringState){if(value==PeerConnection.IceGatheringState.COMPLETE)gathered.complete(Unit)}
                override fun onIceCandidate(value:IceCandidate){candidates.add(value)}
                override fun onIceCandidatesRemoved(value:Array<out IceCandidate>){}
                override fun onAddStream(value:MediaStream){}
                override fun onRemoveStream(value:MediaStream){}
                override fun onDataChannel(value:DataChannel){value.close();value.dispose()}
                override fun onRenegotiationNeeded(){}
                override fun onAddTrack(receiver:RtpReceiver,streams:Array<out MediaStream>){
                    val video=receiver.track() as? VideoTrack ?: return
                    synchronized(sinkLock){if(!closed.get()&&current()){track=video;video.addSink(relay)}}
                }
                override fun onConnectionChange(value:PeerConnection.PeerConnectionState){
                    if(value==PeerConnection.PeerConnectionState.FAILED||value==PeerConnection.PeerConnectionState.CLOSED)terminal.trySend("原生视频连接中断")
                }
            }) ?: throw IOException("手机无法创建原生视频连接")
            val transceiver=peer!!.addTransceiver(MediaStreamTrack.MediaType.MEDIA_TYPE_VIDEO,RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.RECV_ONLY))
                ?: throw IOException("手机无法创建视频接收通道")
            val hardware=HardwareVideoDecoderFactory(egl.eglBaseContext).supportedCodecs.map{it.name.uppercase(java.util.Locale.ROOT)}.toSet()
            val supported=factory!!.getRtpReceiverCapabilities(MediaStreamTrack.MediaType.MEDIA_TYPE_VIDEO).codecs
            // Prefer actual hardware decoders. Without one, libvpx VP8 avoids
            // forcing a platform H264 decoder that may be absent or software-only.
            fun rank(name:String):Int=when(name.uppercase(java.util.Locale.ROOT)){
                "H264"->if("H264" in hardware)0 else 3
                "VP8"->if("VP8" in hardware)1 else 2
                else->4
            }
            transceiver.setCodecPreferences(supported.sortedBy{rank(it.name)}).throwError()
            val offer=withTimeout(15000){createOffer()}
            withTimeout(15000){setDescription(true,offer);gathered.await()}
            requireCurrent()
            // Derive this node's actual addresses on every connection; never use a test node IP.
            val privateHost=java.net.URI(host.endpoint).host?.endsWith(".ts.net")==true
            val addresses=if(privateHost){
                val status=EmbeddedNetwork.get(context).status()
                status.optJSONArray("TailscaleIPs")?.let {array->(0 until array.length()).map {array.getString(it)}.toSet()} ?: emptySet()
            }else emptySet()
            if(privateHost&&addresses.isEmpty())throw IOException("内嵌VPN尚未就绪")
            fun accepted(line:String)=!privateHost||line.split(' ').getOrNull(4) in addresses
            val exported=candidates.filter {accepted(it.sdp)}
            if(exported.isEmpty())throw IOException("当前网络没有可用的视频地址")
            val sdp=peer!!.localDescription.description.lineSequence().filter {!it.startsWith("a=candidate:")||accepted(it.removePrefix("a=candidate:"))}.joinToString("\r\n")+"\r\n"
            val answer=host.json("api/remote/media/offer",JSONObject().put("lease",lease).put("quality",quality).put("type","offer").put("sdp",sdp)
                .put("candidates",JSONArray(exported.map {JSONObject().put("candidate",it.sdp).put("sdpMid",it.sdpMid).put("sdpMLineIndex",it.sdpMLineIndex)}))) as JSONObject
            peerId=answer.getString("peerId")
            requireCurrent()
            require(answer.getString("type")=="answer"){"视频协商结果无效"}
            withTimeout(15000){setDescription(false,SessionDescription(SessionDescription.Type.ANSWER,answer.getString("sdp")))}
            withTimeout(15000){kotlinx.coroutines.selects.select<Unit>{
                firstFrame.onAwait{Unit};terminal.onReceive{throw IOException(it)}
            }}
            throw IOException(terminal.receive())
        }catch(e:TimeoutCancellationException){throw IOException("原生视频协商超时，可使用兼容画面")}
        finally{close()}
    }
    private suspend fun createOffer():SessionDescription=suspendCancellableCoroutine {continuation->
        peer!!.createOffer(object:SdpObserver {
            override fun onCreateSuccess(value:SessionDescription){if(continuation.isActive)continuation.resume(value)}
            override fun onCreateFailure(value:String){if(continuation.isActive)continuation.resumeWithException(IOException("视频请求创建失败"))}
            override fun onSetSuccess(){};override fun onSetFailure(value:String){}
        },MediaConstraints())
    }
    private suspend fun setDescription(local:Boolean,value:SessionDescription):Unit=suspendCancellableCoroutine {continuation->
        val observer=object:SdpObserver {
            override fun onCreateSuccess(value:SessionDescription){};override fun onCreateFailure(value:String){}
            override fun onSetSuccess(){if(continuation.isActive)continuation.resume(Unit)}
            override fun onSetFailure(value:String){if(continuation.isActive)continuation.resumeWithException(IOException("视频协商失败"))}
        }
        if(local)peer!!.setLocalDescription(observer,value)else peer!!.setRemoteDescription(observer,value)
    }
    override fun close(){
        if(!closed.compareAndSet(false,true))return
        synchronized(sinkLock){sinks.clear()}
        track?.removeSink(relay)
        terminal.close()
        // Detach renderers before disposing their track/factory and EGL context.
        peer?.close();peer?.dispose();peer=null;track=null;factory?.dispose();factory=null
        peerId?.let {id->scope.launch {try {withTimeout(5000){host.json("api/remote/media/close",JSONObject().put("lease",lease).put("peerId",id))}}
            catch(_:Exception){}finally{scope.cancel()}}} ?: scope.cancel()
        // One application EGL root is shared by receiver renderers; each viewport releases its own EGL renderer.
    }

}
