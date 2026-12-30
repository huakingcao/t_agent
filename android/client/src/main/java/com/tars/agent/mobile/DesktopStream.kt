package com.tars.agent.mobile

import android.graphics.Bitmap
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import okhttp3.*
import okio.ByteString
import okio.ByteString.Companion.toByteString
import org.json.JSONObject
import java.io.*
import java.util.UUID
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.zip.Inflater
import javax.crypto.Cipher
import javax.crypto.spec.SecretKeySpec

data class DesktopState(val phase: String = "尚未连接", val width: Int = 0, val height: Int = 0,
    val audioEnabled:Boolean=true,val audioVolume:Float=1f,val audioStatus:String="",val systemDesktop:Boolean=false, val frames: Long = 0, val nativeVideo:Boolean = false, val videoWidth:Int=0, val videoHeight:Int=0, val mediaFallback:Boolean=false, val mediaError:String?=null, val error: String? = null, val lastDisconnect:String?=null, val quality: Int = 0, val lease: String? = null)

/** Lease owner: reconnects the same desktop, never silently opens a previously selected chat. */
class DesktopStream(private val host: HostGateway, private val scope: CoroutineScope, private val context:android.content.Context?=null) {
    private val settings=context?.getSharedPreferences("desktop-preferences-v1",0)
    private val preferenceKey=host.endpoint
    private val mutable = MutableStateFlow(DesktopState(audioEnabled=settings?.getBoolean("audio:$preferenceKey",true) ?: true,audioVolume=settings?.getFloat("audio-volume:$preferenceKey",1f) ?: 1f,quality=(settings?.getInt("quality:$preferenceKey",0) ?: 0).coerceIn(0,3)))
    val state = mutable.asStateFlow()
    private val connections=kotlinx.coroutines.sync.Mutex()
    private var generation = 0
    private val controllerId=UUID.randomUUID().toString()
    private var selectionSeq=0L
    private var requestedSeq=0L
    private var lease: String? = null
    private var password = ""
    private var task = "desktop"
    private var attempt: Job? = null
    private var decoder: RfbDecoder? = null
    @Volatile var video:NativeVideo?=null;private set
    private var videoJob:Job?=null
    private var qualityJob:Job?=null
    private val videoSerial=java.util.concurrent.atomic.AtomicLong(0)
    private var suspended=false
    private var allowNative=settings?.getBoolean("native:$preferenceKey",true) ?: true
    private var nativeCapable=false
    private var nativeAudioCapable=false
    @Volatile private var videoFrames=0L
    @Volatile private var videoUpdateAt=0L
    var onFrame: (() -> Unit)? = null
    val inputReady get()=decoder?.authenticated==true&&state.value.frames>0&&state.value.error==null
    val bitmap: Bitmap? get() = decoder?.bitmap
    fun paint(draw: (Bitmap) -> Unit) {val current=decoder ?: return;synchronized(current){current.bitmap?.takeUnless{it.isRecycled}?.let(draw)}}
    fun startIfIdle(){if(requestedSeq==0L)open("desktop")}
    fun retry(){open(task)}
    fun open(id: String) {
        close()
        task = id
        val current = ++generation
        val seq=++selectionSeq
        requestedSeq=seq
        attempt = scope.launch {
            mutable.value = state.value.copy(phase = "连接工作机…",frames=0,width=0,height=0,error=null,quality = state.value.quality)
            try {
                val result = host.json("api/remote/open", JSONObject().put("id", id).put("controllerId", controllerId).put("seq", seq)) as JSONObject
                require(result.getString("threadId") == id) { "远程桌面目标不一致" }
                mutable.update{it.copy(systemDesktop=result.optString("executionOwner")=="system")}
                val granted = result.getString("lease")
                if (current != generation) { release(granted,seq); return@launch }
                lease = granted
                password = result.getString("password")
                // Capabilities belong to the computer, not the saved presentation mode.
                // A compatibility-only cold start must still be able to enable video/audio.
                val media=if(context!=null)runCatching{host.json("api/remote/media?lease=${q(granted)}") as JSONObject}.getOrNull() else null
                if(current!=generation)return@launch
                nativeCapable=media?.optBoolean("enabled")==true
                nativeAudioCapable=media?.optBoolean("audio")==true
                if(current==generation&&!suspended)connect(current)
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { if(current==generation)mutable.update { it.copy(phase = "连接失败", error = e.message) } }
        }
    }
    private suspend fun connect(current:Int){
        connections.lock()
        try{if(current==generation&&!suspended)connectLocked(current)}finally{connections.unlock()}
    }
    private suspend fun connectLocked(current: Int) {
        val pauses = longArrayOf(0, 1000, 2000, 4000, 8000, 15000)
        for ((index, pause) in pauses.withIndex()) {
            delay(pause)
            if (current != generation||suspended) return
            if(video?.canRetain!=true)stopVideo()
            decoder?.close()
            mutable.update { it.copy(phase = if (index == 0) "加载实时画面…" else "正在重连（$index/5）", error = null, lease = lease,frames=0,width=0,height=0) }
            val next = RfbDecoder(host, lease!!, password, state.value.quality,nativeCapable&&allowNative) { frame ->
                if (current == generation) {
                    mutable.update { it.copy(phase = if(it.nativeVideo)"原生视频 · $task" else if(it.mediaFallback)"兼容画面 · $task" else if(frame.inputOnly)"准备原生视频…" else "实时连接 · $task", width = frame.width, height = frame.height, frames = if(it.nativeVideo||frame.inputOnly)it.frames else frame.frames, error = null) }
                    onFrame?.invoke()
                }
            }
            decoder = next
            startVideo(current,next)
            try { withContext(Dispatchers.IO) { next.run() }; return }
            catch (e: CancellationException) { next.close(); throw e }
            catch (e: Exception) {
                if (current != generation) return
                mutable.update { it.copy(error = e.message ?: "桌面连接中断",lastDisconnect=e.message ?: "桌面连接中断") }
            }
        }
        mutable.update { it.copy(phase = "连接未恢复，请重新打开当前桌面") }
    }
    private fun startVideo(current:Int,rfb:RfbDecoder){
        if(!allowNative||!nativeCapable||suspended)return
        if(video?.canRetain==true)return
        val app=context ?: return
        val key=lease ?: return
        val serial=videoSerial.incrementAndGet()
        fun ownsReceiver()=current==generation&&serial==videoSerial.get()&&!suspended
        videoJob=scope.launch {
            var receiver:NativeVideo?=null
            try {
                withTimeout(30000){state.first {it.width>0&&it.height>0}}
                if(!ownsReceiver())return@launch
                val next=NativeVideo(app,host,key,state.value.quality,::ownsReceiver,state.value.audioEnabled,state.value.audioVolume,{status->
                    if(ownsReceiver())mutable.update{it.copy(audioStatus=status)}
                },nativeAudioCapable) {
                    if(ownsReceiver()&&allowNative){
                        decoder?.pauseUpdates(true);videoFrames++
                        val now=android.os.SystemClock.elapsedRealtime()
                        if(!state.value.nativeVideo||now-videoUpdateAt>=250){videoUpdateAt=now;mutable.update{it.copy(nativeVideo=true,frames=videoFrames,videoWidth=receiver?.width ?: 0,videoHeight=receiver?.height ?: 0,phase="原生视频 · $task",mediaFallback=false,mediaError=null,error=null)};onFrame?.invoke()}
                    }
                }
                receiver=next;video=next;onFrame?.invoke()
                withContext(Dispatchers.IO){next.run()}
            }catch(e:CancellationException){throw e}
            catch(e:Exception){if(ownsReceiver()){mutable.update{it.copy(nativeVideo=false,mediaFallback=true,mediaError=e.message,phase="兼容画面 · $task")};decoder?.pauseUpdates(false);onFrame?.invoke()}}
            finally {
                receiver?.close()
                if(ownsReceiver()&&video===receiver){video=null;onFrame?.invoke()}
            }
        }
    }
    /** Backgrounding retains the selected lease without replaying a chat-open request. */
    fun suspendTransport(){
        if(suspended)return
        suspended=true
        if(lease!=null){++generation;attempt?.cancel();decoder?.close();decoder=null;stopVideo()
            mutable.update{it.copy(phase="桌面已暂停，返回后恢复",frames=0,error=null)}}
    }
    fun resumeTransport(){
        if(!suspended)return
        suspended=false
        if(lease!=null){val current=++generation;attempt?.cancel();attempt=scope.launch{connect(current)}}
    }
    fun nativeMode(enabled:Boolean){
        settings?.edit()?.putBoolean("native:$preferenceKey",enabled)?.apply()
        allowNative=enabled
        val retained=video?.takeIf{it.canRetain}
        if(retained!=null){
            qualityJob?.cancel();qualityJob=null;videoFrames=0;videoUpdateAt=0
            mutable.update{it.copy(nativeVideo=false,frames=if(enabled)0 else decoder?.frames ?: 0,phase=if(enabled)"准备原生视频…" else "实时连接 · $task")}
            retained.setQuality(state.value.quality);retained.setPresentation(enabled)
            decoder?.pauseUpdates(false)
            if(!enabled&&decoder?.quality!=state.value.quality&&lease!=null){
                val current=generation;attempt?.cancel();decoder?.close();attempt=scope.launch{connect(current)}
            }
            onFrame?.invoke();return
        }
        stopVideo();decoder?.pauseUpdates(false)
        if(enabled)decoder?.let{startVideo(generation,it)}
        onFrame?.invoke()
    }
    private fun stopVideo(){qualityJob?.cancel();qualityJob=null;videoSerial.incrementAndGet();videoFrames=0;videoUpdateAt=0;videoJob?.cancel();videoJob=null;video?.close();video=null;mutable.update{it.copy(nativeVideo=false,videoWidth=0,videoHeight=0,mediaFallback=false,mediaError=null)}}
    fun audio(enabled:Boolean,volume:Float=state.value.audioVolume){
        require(volume.isFinite()&&volume in 0f..1f)
        val changed=enabled!=state.value.audioEnabled
        if(changed)video?.setAudioEnabled(enabled)
        video?.audioVolume(volume)
        settings?.edit()?.putBoolean("audio:$preferenceKey",enabled)?.putFloat("audio-volume:$preferenceKey",volume)?.apply()
        mutable.update{it.copy(audioEnabled=enabled,audioVolume=volume,audioStatus=if(!enabled)"电脑声音已关闭" else if(nativeCapable&&!nativeAudioCapable)"电脑端尚未支持声音，请更新电脑端" else if(changed)"电脑声音连接中" else it.audioStatus)}
    }
    fun quality(value: Int) {
        require(value in 0..3)
        settings?.edit()?.putInt("quality:$preferenceKey",value)?.apply()
        mutable.update { it.copy(quality = value) }
        qualityJob?.cancel()
        val selected=generation
        qualityJob=scope.launch {
            if(!allowNative&&video?.setQuality(value)==true){
                // Compatibility image transport may reconnect; the parked
                // native media/audio device remains owned by this desktop.
                attempt?.cancel();decoder?.close()
                if(lease!=null)attempt=scope.launch{connect(selected)}
                return@launch
            }
            // Wait for the current offer if it is still negotiating. Updating
            // capture dimensions does not tear down the Opus track or decoder.
            if(allowNative&&nativeCapable&&!suspended){
                withTimeoutOrNull(30000){state.first{it.nativeVideo||it.mediaFallback||it.error!=null}}
                if(selected!=generation||suspended)return@launch
                if(video?.setQuality(value)==true)return@launch
            }
            if(selected!=generation||suspended)return@launch
            // Older workstations and compatibility RFB keep their existing path.
            val current=++generation
            attempt?.cancel();stopVideo();decoder?.close()
            if(lease!=null)attempt=scope.launch{connect(current)}
        }
    }
    fun pointer(x:Int,y:Int,mask:Int){if(decoder?.authenticated==true&&(mask==0||inputReady))decoder?.pointer(x,y,mask)}
    fun key(code:Int,down:Boolean){if(decoder?.authenticated!=true||down&&!inputReady){if(down)mutable.update{it.copy(error="请等待桌面画面连接完成")};return};decoder?.key(code,down)}
    fun press(code: Int) { key(code, true); key(code, false) }
    fun chord(modifier:Int,code:Int)=chord(listOf(modifier),code)
    fun chord(modifiers:List<Int>,code:Int){RemoteKeyComposer(::key).press(code,modifiers)}
    fun paste(text: String):Job {
        val current=generation;val target=task;val capturedLease=lease
        return scope.launch {
        try {
            if(current!=generation||!inputReady)throw IOException("请等待当前桌面画面连接完成")
            val result = host.json("api/remote/text", JSONObject().put("lease", capturedLease ?: throw IOException("请先连接当前桌面")).put("text", text)) as JSONObject
            require(result.optString("threadId") == target) { "输入会话目标不一致" }
            if(current==generation)mutable.update { it.copy(error = null, phase = "文字已输入电脑当前焦点") }
        } catch(e:CancellationException){throw e}
        catch (e: Exception) { if(current==generation)mutable.update { it.copy(error = e.message) } }
        }
    }
    suspend fun resolutions() = host.json("api/desktop/display") as JSONObject
    suspend fun resolution(mode:JSONObject):JSONObject {val result=host.json("api/desktop/display",mode) as JSONObject;decoder?.refreshGeometry();return result}
    suspend fun confirmResolution(id: String) = host.json("api/desktop/display/confirm", JSONObject().put("id", id))
    private suspend fun release(value: String?,seq:Long) { runCatching { withTimeout(5000){
        val request=JSONObject().put("controllerId",controllerId).put("seq",seq)
        value?.let {request.put("lease",it)}
        host.json("api/remote/close",request)
    } } }
    fun close() {
        ++generation; attempt?.cancel(); stopVideo();decoder?.close(); decoder = null
        val value=lease;val seq=requestedSeq;lease=null;requestedSeq=0
        if(seq>0)scope.launch(NonCancellable+Dispatchers.IO) {release(value,seq)}
        mutable.update {it.copy(phase="尚未连接",lease=null,width=0,height=0,frames=0,nativeVideo=false,videoWidth=0,videoHeight=0,mediaFallback=false,mediaError=null,error=null)}
    }
}

/** Streaming binary RFB implementation; no screenshot HTTP loop, no old client dependency. */
internal class RfbDecoder(private val host: HostGateway, private val lease: String, private val password: String,
    val quality: Int, initiallyInputOnly:Boolean=false, private val notifyFrame: (RfbDecoder) -> Unit) : AutoCloseable {
    private val incoming = ArrayBlockingQueue<ByteArray>(1024)
    private val incomingBytes=java.util.concurrent.atomic.AtomicLong(0)
    private val ended = AtomicBoolean(false)
    @Volatile private var paused=initiallyInputOnly
    val inputOnly get()=paused
    @Synchronized fun pauseUpdates(value:Boolean){val previous=paused;if(previous==value)return;paused=value
        socket?.send(JSONObject().put("type","native-video").put("active",value).toString())
        if(previous&&!value&&!ended.get()&&width>0)request(false)}
    private var socket: WebSocket? = null
    @Volatile private var error: String? = null
    @Volatile var bitmap: Bitmap? = null; private set
    @Volatile var authenticated=false;private set
    var width = 0; private set
    var height = 0; private set
    var frames = 0L; private set
    private var pixels = IntArray(0)
    private var bpp = 2
    private val inflater = Inflater()
    private var interval = if (quality == 3) 125L else if (quality == 1) 33L else 66L
    private val inflaterClosed = AtomicBoolean(false)
    private var slowSamples = 0
    private var fastSamples = 0
    private val input = DataInputStream(BufferedInputStream(object : InputStream() {
        private var buffer = ByteArray(0); private var position = 0
        override fun read(): Int { val one = ByteArray(1); return if (read(one, 0, 1) < 0) -1 else one[0].toInt() and 255 }
        override fun read(target: ByteArray, offset: Int, length: Int): Int {
            if (length == 0) return 0
            var waitingSince=android.os.SystemClock.elapsedRealtime()
            while (position == buffer.size) {
                if (ended.get()) throw EOFException(error ?: "远程连接已关闭")
                // A video receiver can pause RFB while a read is already waiting.
                // Recheck mode every second instead of retaining a stale 35s poll.
                val received=incoming.poll(1, TimeUnit.SECONDS)
                if(received==null){
                    val now=android.os.SystemClock.elapsedRealtime()
                    if(paused&&authenticated){
                        waitingSince=now
                        if(now-geometryAt>=5000){geometryAt=now;requestGeometry()}
                        continue
                    }
                    if(now-waitingSince<35_000L)continue
                    throw IOException(if(authenticated)"桌面连接超时" else "桌面认证握手超时")
                }
                waitingSince=android.os.SystemClock.elapsedRealtime()
                incomingBytes.addAndGet(-received.size.toLong())
                buffer = received
                position = 0
            }
            val n = minOf(length, buffer.size - position); buffer.copyInto(target, offset, position, position + n); position += n; return n
        }
    }, 65536))
    fun run() {
        val url = host.endpoint.replaceFirst("https:", "wss:").replaceFirst("http:", "ws:") + "api/remote/socket?lease=${q(lease)}"
        socket = host.client.newWebSocket(Request.Builder().url(url).header("Cookie", host.cookie()).header("Origin", host.endpoint.trimEnd('/')).build(), object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                val retained=incomingBytes.addAndGet(bytes.size.toLong())
                if (bytes.size > 8 * 1024 * 1024 || retained>24*1024*1024 || !incoming.offer(bytes.toByteArray())) {
                    incomingBytes.addAndGet(-bytes.size.toLong());error = "桌面数据积压超过限制"; close()
                }
            }
            override fun onMessage(webSocket: WebSocket, text: String) { error = "桌面协议返回了非二进制数据"; close() }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) { error = if (response?.code == 401) "配对身份已过期" else "桌面网络连接中断"+(response?.code?.let{"（$it）"} ?: ""); ended.set(true); incoming.offer(ByteArray(0)) }
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) { ended.set(true); incoming.offer(ByteArray(0)) }
        })
        try {
            handshake();authenticated=true;notifyFrame(this)
            if(paused){socket?.send(JSONObject().put("type","native-video").put("active",true).toString());requestGeometry()}else request(false)
            while (!ended.get()) when (input.readUnsignedByte()) {
                0 -> update()
                2 -> Unit // Bell.
                3 -> { input.skipBytes(3); val length = input.readInt(); require(length in 0..1048576); input.readFully(ByteArray(length)) }
                else -> throw IOException("不支持的远程桌面消息")
            }
            throw IOException(error ?: "桌面连接中断")
        } finally { close();synchronized(this){bitmap?.recycle();bitmap=null} }
    }
    private fun send(write: DataOutputStream.() -> Unit) {
        if (ended.get()) return
        val bytes = ByteArrayOutputStream(); DataOutputStream(bytes).use { write.invoke(it) }
        val current = socket ?: throw IOException("桌面连接尚未就绪")
        if (current.queueSize() > 1024 * 1024 || !current.send(bytes.toByteArray().toByteString())) { error = "输入传输积压，请重新连接"; close() }
    }
    private fun handshake() {
        val version = ByteArray(12); input.readFully(version)
        require(String(version).startsWith("RFB 003.")) { "工作机桌面协议不支持" }
        send { writeBytes("RFB 003.008\n") }
        val count = input.readUnsignedByte(); require(count in 1..32) { "工作机拒绝了桌面连接" }
        val methods = ByteArray(count); input.readFully(methods)
        require(methods.contains(2)) { "工作机没有密码认证" }
        send { writeByte(2) }
        val challenge = ByteArray(16); input.readFully(challenge)
        val key = ByteArray(8); password.toByteArray(Charsets.ISO_8859_1).take(8).forEachIndexed { index, byte ->
            key[index] = (Integer.reverse(byte.toInt() and 255) ushr 24).toByte()
        }
        val cipher = Cipher.getInstance("DES/ECB/NoPadding").apply { init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "DES")) }
        send { write(cipher.doFinal(challenge)) }
        require(input.readInt() == 0) { "远程桌面密码认证失败" }
        send { writeByte(1) }
        resize(input.readUnsignedShort(), input.readUnsignedShort())
        input.readFully(ByteArray(16))
        val nameLength = input.readInt(); require(nameLength in 0..65536); input.readFully(ByteArray(nameLength))
        bpp = if (quality == 1) 4 else 2
        send {
            writeByte(0); write(ByteArray(3)); writeByte(bpp * 8); writeByte(if (bpp == 4) 24 else 16); writeByte(0); writeByte(1)
            writeShort(if (bpp == 4) 255 else 31); writeShort(if (bpp == 4) 255 else 63); writeShort(if (bpp == 4) 255 else 31)
            writeByte(if (bpp == 4) 16 else 11); writeByte(if (bpp == 4) 8 else 5); writeByte(0); write(ByteArray(3))
        }
        val encodings = intArrayOf(6, 5, 1, 0, -223, -256 + if (quality == 3) 9 else 3)
        send { writeByte(2); writeByte(0); writeShort(encodings.size); encodings.forEach { writeInt(it) } }
    }
    private fun resize(w: Int, h: Int) {
        require(w in 1..8192 && h in 1..8192 && w.toLong() * h <= 16 * 1024 * 1024) { "远程分辨率超过手机安全上限" }
        width = w; height = h; pixels = IntArray(w * h)
        synchronized(this) { bitmap?.recycle(); bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888) }
    }
    fun refreshGeometry(){if(authenticated&&width>0&&!ended.get()){if(paused)requestGeometry()else request(false)}}
    private fun requestGeometry(){if(!authenticated||width<=0||ended.get())return;send{writeByte(3);writeByte(0);writeShort(0);writeShort(0);writeShort(1);writeShort(1)}}
    private var geometryAt=0L
    private fun request(incremental: Boolean) = send { writeByte(3); writeByte(if (incremental) 1 else 0); writeShort(0); writeShort(0); writeShort(width); writeShort(height) }
    private fun pixel(stream: DataInputStream): Int {
        var value = stream.readUnsignedByte() or (stream.readUnsignedByte() shl 8)
        if (bpp == 4) value = value or (stream.readUnsignedByte() shl 16) or (stream.readUnsignedByte() shl 24)
        return if (bpp == 4) (value and 0xffffff) or (0xff shl 24)
        else (0xff shl 24) or (((value ushr 11) and 31) * 255 / 31 shl 16) or (((value ushr 5) and 63) * 255 / 63 shl 8) or ((value and 31) * 255 / 31)
    }
    private fun raw(x: Int, y: Int, w: Int, h: Int, stream: DataInputStream = input) {
        for (row in y until y + h) for (column in x until x + w) pixels[row * width + column] = pixel(stream)
    }
    private fun fill(x: Int, y: Int, w: Int, h: Int, color: Int) { for (row in y until y + h) java.util.Arrays.fill(pixels, row * width + x, row * width + x + w, color) }
    private fun hextile(x: Int, y: Int, w: Int, h: Int) {
        var background = 0; var foreground = 0
        for (ty in y until y + h step 16) for (tx in x until x + w step 16) {
            val tw = minOf(16, x + w - tx); val th = minOf(16, y + h - ty); val flags = input.readUnsignedByte()
            require(flags and 0xe0 == 0)
            if (flags and 1 != 0) { raw(tx, ty, tw, th); continue }
            if (flags and 2 != 0) background = pixel(input)
            if (flags and 4 != 0) foreground = pixel(input)
            fill(tx, ty, tw, th, background)
            if (flags and 8 != 0) repeat(input.readUnsignedByte()) {
                val color = if (flags and 16 != 0) pixel(input) else foreground
                val xy = input.readUnsignedByte(); val wh = input.readUnsignedByte()
                val sx = xy ushr 4; val sy = xy and 15; val sw = (wh ushr 4) + 1; val sh = (wh and 15) + 1
                require(sx + sw <= tw && sy + sh <= th); fill(tx + sx, ty + sy, sw, sh, color)
            }
        }
    }
    private fun update() {
        input.readUnsignedByte(); val rectangles = input.readUnsignedShort(); require(rectangles <= 4096)
        val began = System.nanoTime(); var changed = false
        repeat(rectangles) {
            val x = input.readUnsignedShort(); val y = input.readUnsignedShort(); val w = input.readUnsignedShort(); val h = input.readUnsignedShort(); val encoding = input.readInt()
            if (encoding == -223) { resize(w, h); changed = true; return@repeat }
            require(w > 0 && h > 0 && x + w <= width && y + h <= height) { "远程图块坐标无效" }
            when (encoding) {
                0 -> raw(x, y, w, h)
                1 -> {
                    val sx = input.readUnsignedShort(); val sy = input.readUnsignedShort(); require(sx + w <= width && sy + h <= height)
                    val rows = if (y > sy) (h - 1 downTo 0) else (0 until h)
                    for (row in rows) System.arraycopy(pixels, (sy + row) * width + sx, pixels, (y + row) * width + x, w)
                }
                5 -> hextile(x, y, w, h)
                6 -> {
                    val length = input.readInt(); require(length in 1..8 * 1024 * 1024); val packed = ByteArray(length); input.readFully(packed)
                    val decoded = ByteArray(w * h * bpp); inflater.setInput(packed); var position = 0
                    while (position < decoded.size) { val n = inflater.inflate(decoded, position, decoded.size - position); if (n == 0) throw IOException("桌面压缩图块不完整"); position += n }
                    raw(x, y, w, h, DataInputStream(ByteArrayInputStream(decoded)))
                }
                else -> throw IOException("工作机使用了未支持的桌面编码：$encoding")
            }
            changed = true
        }
        if (changed) {
            synchronized(this) { bitmap!!.setPixels(pixels, 0, width, 0, 0, width, height) }
            frames++; notifyFrame(this)
            if (quality == 0) {
                val elapsed = (System.nanoTime() - began) / 1000000
                if (elapsed > 150) { slowSamples++; fastSamples = 0 } else if (elapsed < 45) { fastSamples++; slowSamples = 0 }
                if (slowSamples >= 3) { interval = minOf(125, interval + 33); slowSamples = 0 }
                if (fastSamples >= 12) { interval = maxOf(33, interval - 16); fastSamples = 0 }
            }
        }
        if(!paused){Thread.sleep(interval);request(true)}
    }
    private val pressedKeys=mutableSetOf<Int>()
    private var pointerX=0;private var pointerY=0;private var pointerMask=0
    @Synchronized fun pointer(x: Int, y: Int, mask: Int) {pointerX=x;pointerY=y;pointerMask=mask; if (width > 0) send { writeByte(5); writeByte(mask); writeShort(x.coerceIn(0, width - 1)); writeShort(y.coerceIn(0, height - 1)) } }
    @Synchronized fun key(code: Int, down: Boolean) {if(down)pressedKeys.add(code)else pressedKeys.remove(code)
        send { writeByte(4); writeByte(if (down) 1 else 0); writeShort(0); writeInt(code) }}
    @Synchronized override fun close() { if (!ended.get()) {
        // Best-effort release before transport teardown; lease expiry also closes the server-side VNC client.
        val output=ByteArrayOutputStream();DataOutputStream(output).use {bytes->
            for(code in pressedKeys){bytes.writeByte(4);bytes.writeByte(0);bytes.writeShort(0);bytes.writeInt(code)}
            if(pointerMask!=0){bytes.writeByte(5);bytes.writeByte(0);bytes.writeShort(pointerX.coerceIn(0,65535));bytes.writeShort(pointerY.coerceIn(0,65535))}
        }
        if(output.size()>0&&socket?.queueSize()?.let{it<1024*1024}==true)socket?.send(output.toByteArray().toByteString())
        pressedKeys.clear();pointerMask=0
    };if (ended.compareAndSet(false, true)) { socket?.close(1000,"desktop closed"); incoming.offer(ByteArray(0)) }; if(inflaterClosed.compareAndSet(false,true)) inflater.end() }
}
