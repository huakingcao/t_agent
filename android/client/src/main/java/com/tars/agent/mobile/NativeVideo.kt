package com.tars.agent.mobile

import android.content.Context
import com.tars.agent.mobile.network.EmbeddedNetwork
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import org.json.JSONArray
import org.json.JSONObject
import org.webrtc.*
import org.webrtc.audio.JavaAudioDeviceModule
import java.io.IOException
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** A receiver belongs to one desktop lease, with no credentials or target shared across computers. */
class NativeVideo(private val context:Context,private val host:HostGateway,private val lease:String,private val quality:Int,
    private val current:()->Boolean,private val audioEnabled:Boolean=false,private val audioVolume:Float=1f,private val audioStatus:(String)->Unit={},private val audioSupported:Boolean=false,private val frameReady:()->Unit):AutoCloseable {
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
    private var audioModule:JavaAudioDeviceModule?=null
    private val audioOutput=RemoteAudioOutput(context,audioVolume,audioEnabled&&audioSupported)
    @Volatile private var desiredAudio=audioEnabled
    private val audioSequence=java.util.concurrent.atomic.AtomicInteger()
    private val audioChanges=Channel<Pair<Int,Boolean>>(Channel.CONFLATED)
    @Volatile private var supportsQualityControl=false
    private val qualitySequence=java.util.concurrent.atomic.AtomicInteger()
    private data class Presentation(val sequence:Int,val quality:Int,val paused:Boolean)
    private val qualityChanges=Channel<Presentation>(Channel.CONFLATED)
    @Volatile private var desiredQuality=quality
    @Volatile private var presenting=true
    val canRetain get()=!closed.get()&&supportsQualityControl&&current()
    fun setQuality(value:Int):Boolean{
        require(value in 0..3)
        if(closed.get()||!supportsQualityControl)return false
        desiredQuality=value
        qualityChanges.trySend(Presentation(qualitySequence.incrementAndGet(),value,!presenting))
        return true
    }
    fun setPresentation(enabled:Boolean):Boolean{
        if(!canRetain)return false
        presenting=enabled
        audioOutput.enabled(enabled&&desiredAudio&&audioSupported)
        audioStatus(if(!audioSupported)"电脑端尚未支持声音，请更新电脑端" else if(!enabled)"兼容画面不播放电脑声音" else if(desiredAudio)"电脑声音连接中" else "电脑声音已关闭")
        audioChanges.trySend(audioSequence.incrementAndGet() to (enabled&&desiredAudio))
        qualityChanges.trySend(Presentation(qualitySequence.incrementAndGet(),desiredQuality,!enabled))
        return true
    }
    fun setAudioEnabled(enabled:Boolean){
        if(closed.get())return
        desiredAudio=enabled;audioOutput.enabled(enabled&&presenting&&audioSupported)
        audioChanges.trySend(audioSequence.incrementAndGet() to (enabled&&presenting))
    }
    fun silenceAudio(){audioOutput.silence()}
    fun audioVolume(value:Float){audioOutput.volume(value)}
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
            if(!audioSupported)audioStatus("电脑端尚未支持声音，请更新电脑端")
            PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(context.applicationContext).createInitializationOptions())
            val options=PeerConnectionFactory.Options().apply {disableNetworkMonitor=true}
            audioModule=JavaAudioDeviceModule.builder(context.applicationContext)
                // Match the Opus media clock and preserve desktop stereo. In
                // particular, do not inherit the emulator's 8 kHz voice default.
                .setOutputSampleRate(48000)
                .setUseStereoOutput(true)
                .setAudioAttributes(android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_MEDIA).setContentType(android.media.AudioAttributes.CONTENT_TYPE_MOVIE).build())
                .createAudioDeviceModule().also{it.setMicrophoneMute(true)}
            factory=PeerConnectionFactory.builder().setOptions(options).setAudioDeviceModule(audioModule)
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
                    val received=receiver.track()
                    if(received is AudioTrack){
                        if(audioSupported&&!closed.get()&&current())audioOutput.attach(received) else received.setEnabled(false)
                        return
                    }
                    val video=received as? VideoTrack ?: return
                    synchronized(sinkLock){if(!closed.get()&&current()){track=video;video.addSink(relay)}}
                }
                override fun onConnectionChange(value:PeerConnection.PeerConnectionState){
                    if(value==PeerConnection.PeerConnectionState.FAILED||value==PeerConnection.PeerConnectionState.CLOSED)terminal.trySend("原生视频连接中断")
                }
            }) ?: throw IOException("手机无法创建原生视频连接")
            val transceiver=peer!!.addTransceiver(MediaStreamTrack.MediaType.MEDIA_TYPE_VIDEO,RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.RECV_ONLY))
                ?: throw IOException("手机无法创建视频接收通道")
            if(audioSupported)peer!!.addTransceiver(MediaStreamTrack.MediaType.MEDIA_TYPE_AUDIO,RtpTransceiver.RtpTransceiverInit(RtpTransceiver.RtpTransceiverDirection.RECV_ONLY))
                ?: throw IOException("手机无法创建声音接收通道")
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
            val answer=host.json("api/remote/media/offer",JSONObject().put("lease",lease).put("quality",quality).put("audio",audioSupported).put("audioEnabled",desiredAudio&&audioSupported).put("type","offer").put("sdp",sdp)
                .put("candidates",JSONArray(exported.map {JSONObject().put("candidate",it.sdp).put("sdpMid",it.sdpMid).put("sdpMLineIndex",it.sdpMLineIndex)}))) as JSONObject
            peerId=answer.getString("peerId")
            supportsQualityControl=answer.optBoolean("qualityControl")
            audioStatus(if(answer.optBoolean("audio"))"电脑声音连接中" else "电脑端尚未支持声音，请更新电脑端")
            requireCurrent()
            require(answer.getString("type")=="answer"){"视频协商结果无效"}
            withTimeout(15000){setDescription(false,SessionDescription(SessionDescription.Type.ANSWER,answer.getString("sdp")))}
            withTimeout(15000){kotlinx.coroutines.selects.select<Unit>{
                firstFrame.onAwait{Unit};terminal.onReceive{throw IOException(it)}
            }}
            coroutineScope {
                val qualityController=if(supportsQualityControl)launch {
                    for((sequence,value,paused) in qualityChanges){
                        while(isActive&&sequence==qualitySequence.get()){
                            try{
                                host.json("api/remote/media/quality",JSONObject().put("lease",lease).put("peerId",peerId).put("sequence",sequence).put("quality",value).put("paused",paused))
                                break
                            }catch(e:CancellationException){throw e}catch(_:Exception){delay(1000)}
                        }
                    }
                }else null
                val controller=if(answer.optBoolean("audio"))launch {
                    audioChanges.trySend(audioSequence.incrementAndGet() to (desiredAudio&&presenting))
                    for((sequence,enabled) in audioChanges){
                        while(isActive&&sequence==audioSequence.get()){
                            try{
                                host.json("api/remote/media/audio",JSONObject().put("lease",lease).put("peerId",peerId).put("sequence",sequence).put("enabled",enabled))
                                break
                            }catch(e:CancellationException){throw e}catch(_:Exception){
                                if(current()&&!closed.get())audioStatus("声音设置同步中")
                                delay(1000)
                            }
                        }
                    }
                }else null
                val monitor=if(answer.optBoolean("audio"))launch {
                    while(isActive){
                        delay(2500)
                        try{
                            val stats=host.json("api/remote/media/stats?lease=${q(lease)}") as JSONObject
                            val status=stats.optJSONArray("streams")?.optJSONObject(0)?.optJSONObject("audio")?.optString("status")
                            if(current()&&!closed.get())audioStatus(if(!presenting)"兼容画面不播放电脑声音" else when(status){"disabled"->"电脑声音已关闭";"streaming"->"电脑声音已连接";"output-unavailable"->"电脑音频输出不可用，正在重试";else->"电脑声音连接中"})
                        }catch(e:CancellationException){throw e}catch(_:Exception){}
                    }
                } else null
                try{throw IOException(terminal.receive())}finally{monitor?.cancel();controller?.cancel();qualityController?.cancel()}
            }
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
        audioChanges.close();qualityChanges.close();audioOutput.close()
        synchronized(sinkLock){sinks.clear()}
        track?.removeSink(relay)
        terminal.close()
        // Detach renderers before disposing their track/factory and EGL context.
        peer?.close();peer?.dispose();peer=null;track=null;factory?.dispose();factory=null;audioModule?.release();audioModule=null
        peerId?.let {id->scope.launch {try {withTimeout(5000){host.json("api/remote/media/close",JSONObject().put("lease",lease).put("peerId",id))}}
            catch(_:Exception){}finally{scope.cancel()}}} ?: scope.cancel()
        // One application EGL root is shared by receiver renderers; each viewport releases its own EGL renderer.
    }

}
