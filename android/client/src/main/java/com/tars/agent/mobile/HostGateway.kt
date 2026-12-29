package com.tars.agent.mobile

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.security.KeyStore
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class HostFailure(val status: Int, val notStarted: Boolean, message: String) : IOException(message)

/** Workstation identity is deliberately independent of the phone model module. */
class HostGateway @JvmOverloads constructor(context: Context, private val fixedEndpoint: String? = null, httpClient: OkHttpClient? = null) {
    private val preferences = context.getSharedPreferences("mobile-host-v3", 0)
    val client = httpClient ?: OkHttpClient.Builder().connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS).writeTimeout(30, TimeUnit.SECONDS)
        .followRedirects(false).followSslRedirects(false).pingInterval(15, TimeUnit.SECONDS).build()
    private val powerClient by lazy { client.newBuilder().retryOnConnectionFailure(false).callTimeout(20,TimeUnit.SECONDS).build() }
    var endpoint: String
        get() = fixedEndpoint ?: preferences.getString("endpoint", DEFAULT_HOST)!!
        private set(value) { check(preferences.edit().putString("endpoint", value).commit()) }
    companion object {
        private val keyLock=Any()
        private val recoveryLock=Any()
        const val DEFAULT_HOST = "https://tars-system-product-name.tail83106a.ts.net/"
    }
    private fun key(): SecretKey = synchronized(keyLock) {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val alias = "mobile-workstation-v3"
        if (!store.containsAlias(alias)) KeyGenerator.getInstance("AES", "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
            generateKey()
        }
        store.getKey(alias, null) as SecretKey
    }
    fun cookie(): String {
        val raw = preferences.getString("cookie:$endpoint", "")!!
        if (raw.isEmpty()) return ""
        return try {
            val parts = raw.split(':')
            Cipher.getInstance("AES/GCM/NoPadding").run {
                init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)))
                String(doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), Charsets.UTF_8)
            }
        } catch (e: Exception) { throw IOException("开发机配对身份无法解密，请重新配对") }
    }
    private fun saveCookie(value: String) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        val encoded = Base64.encodeToString(cipher.iv, Base64.NO_WRAP) + ":" +
            Base64.encodeToString(cipher.doFinal(value.toByteArray()), Base64.NO_WRAP)
        check(preferences.edit().putString("cookie:$endpoint", encoded).commit())
    }
    fun changeHost(value: String) {
        check(fixedEndpoint == null) { "固定电脑连接不能更改目标，请添加新电脑" }
        val url = java.net.URI(value.trim())
        require(url.userInfo == null && url.query == null && url.fragment == null && (url.path.isNullOrEmpty() || url.path == "/")) { "请输入完整工作机根地址" }
        require((url.scheme == "https" && url.host?.endsWith(".ts.net") == true) ||
            (BuildConfig.OWNED_FIXTURES_ENABLED && url.scheme == "http" && url.host == "127.0.0.1")) { "工作机必须使用Tailscale HTTPS地址" }
        endpoint = value.trim().trimEnd('/') + "/"
    }
    private suspend fun <T> execute(request: Request, read: (Response)->T): T {
        // DNS failed before any HTTP request was dispatched. Retry this stage only:
        // a VPN netmap refresh can briefly precede Android's resolver update.
        for (attempt in 0..4) {
            try { return executeOnce(request, read) }
            catch (error: java.net.UnknownHostException) {
                if (attempt == 4) throw IOException("无法解析工作机地址，请检查应用内 VPN 和工作机在线状态", error)
                kotlinx.coroutines.delay(750L shl attempt)
            }
        }
        error("DNS retry exhausted")
    }
    private suspend fun <T> executeOnce(request: Request, read: (Response)->T): T = suspendCancellableCoroutine { continuation ->
        val call=(if(request.url.encodedPath.startsWith("/power/"))powerClient else client).newCall(request)
        continuation.invokeOnCancellation {call.cancel()}
        call.enqueue(object:Callback {
            override fun onFailure(call:Call,error:IOException){if(continuation.isActive)continuation.resumeWithException(error)}
            override fun onResponse(call:Call,response:Response){
                response.use {
                    if(!continuation.isActive)return
                    try {val value=read(it);if(continuation.isActive)continuation.resume(value)}
                    catch(error:Exception){if(continuation.isActive)continuation.resumeWithException(error)}
                }
            }
        })
    }
    suspend fun pair(token: String) = withContext(Dispatchers.IO) {
        val request = Request.Builder().url(endpoint + "api/login")
            .post(JSONObject().put("token", token).toString().toRequestBody("application/json".toMediaType())).build()
        execute(request) { response ->
            if (!response.isSuccessful) throw HostFailure(response.code, false, "工作台配对失败，请检查密钥和地址")
            val cookie = response.header("Set-Cookie")?.substringBefore(';') ?: throw IOException("工作台未返回配对身份")
            require(cookie.matches(Regex("happy_core=[a-f0-9]{64}"))) { "工作台身份格式错误" }
            saveCookie(cookie)
        }
    }
    suspend fun json(path: String, body: JSONObject? = null): Any = withContext(Dispatchers.IO) {
        val request = Request.Builder().url(endpoint + path).header("Cookie", cookie())
        body?.let { request.post(it.toString().toRequestBody("application/json".toMediaType())) }
        execute(request.build()) { response ->
            val stream = response.body?.byteStream() ?: throw IOException("工作台返回为空")
            val bytes = stream.readBounded(8 * 1024 * 1024)
            val value = try { org.json.JSONTokener(String(bytes, Charsets.UTF_8)).nextValue() }
            catch (e: Exception) { throw IOException("工作台返回格式错误，可重试读取") }
            if (!response.isSuccessful) throw HostFailure(response.code, (value as? JSONObject)?.optBoolean("taskNotStarted") == true,
                (value as? JSONObject)?.optString("error", "工作台请求失败（${response.code}）") ?: "工作台请求失败（${response.code}）")
            value
        }
    }
    /** Recovery stays on this computer's independent authenticated controller. */
    suspend fun recovery(operation: String, body: JSONObject? = null, token: String = ""): JSONObject = withContext(Dispatchers.IO) {
        require(operation in listOf("status", "restart")) { "恢复操作无效" }
        require(token.isBlank() || token.matches(Regex("[a-f0-9]{64}"))) { "工作台配对密钥格式错误" }
        val request = Request.Builder().url(endpoint + "control/api/" + operation)
        if (token.isNotBlank()) request.header("Authorization", "Bearer " + token) else request.header("Cookie", cookie())
        body?.let { request.post(it.toString().toRequestBody("application/json".toMediaType())) }
        execute(request.build()) { response ->
            val bytes = response.body?.byteStream()?.readBounded(64 * 1024) ?: throw IOException("恢复服务返回为空")
            val result = try { JSONObject(String(bytes, Charsets.UTF_8)) }
                catch (error: Exception) { throw IOException("恢复服务返回格式错误") }
            if (!response.isSuccessful) throw HostFailure(response.code, false,
                if (response.code == 401) "恢复服务需要重新认证，请输入当前电脑的工作台配对密钥" else result.optString("error", "恢复服务请求失败"))
            result
        }
    }
    fun recoveryRequestId(): String? = preferences.getString("recovery:$endpoint", null)
    fun recoveryRequestId(value: String?) = synchronized(recoveryLock) { check(preferences.edit().putString("recovery:$endpoint", value).commit()) }
    fun beginRecoveryRequest(): String = synchronized(recoveryLock) {
        val existing = recoveryRequestId()
        if (existing != null) {
            require(existing.matches(Regex("[\\w-]{16,80}"))) { "原恢复请求记录损坏，请保留记录后检查应用数据" }
            existing
        } else java.util.UUID.randomUUID().toString().also { recoveryRequestId(it) }
    }
    fun finishRecoveryRequest(expected: String) = synchronized(recoveryLock) {
        if (recoveryRequestId() == expected) recoveryRequestId(null)
    }
    suspend fun power(operation:String,body:JSONObject?=null):JSONObject=withContext(Dispatchers.IO){
        require(operation in listOf("status","restart") || operation.matches(Regex("receipt\\?requestId=[a-zA-Z0-9_-]{16,80}"))){"电脑电源操作无效"}
        val request=Request.Builder().url(endpoint+"power/api/"+operation).header("Cookie",cookie())
        body?.let{request.post(it.toString().toRequestBody("application/json".toMediaType()))}
        execute(request.build()){response->
            val bytes=response.body?.byteStream()?.readBounded(65536) ?: throw IOException("电脑电源服务返回为空")
            val value=try{JSONObject(String(bytes,Charsets.UTF_8))}catch(error:Exception){throw IOException("未连接到 1.1.2 独立电源服务，请升级电脑端")}
            if(!response.isSuccessful)throw HostFailure(response.code,false,when(response.code){
                401->"电脑配对已失效，请恢复配对后再操作"
                404,502,503->"独立电源服务不可用，请确认电脑端已升级至 1.1.2 且组网在线"
                else->value.optString("error","电脑电源请求失败")
            })
            value
        }
    }
    fun powerPending():JSONObject?=preferences.getString("power:$endpoint",null)?.let{JSONObject(it)}
    fun powerPending(value:JSONObject?)=synchronized(recoveryLock){check(preferences.edit().putString("power:$endpoint",value?.toString()).commit()){"无法保存电脑重启记录，未发送新请求"}}
    fun beginPowerRequest(bootId:String):JSONObject=synchronized(recoveryLock){
        check(powerPending()==null){"已有待确认重启，请先查询结果"}
        JSONObject().put("requestId",java.util.UUID.randomUUID().toString()).put("bootId",bootId)
            .put("confirmation","RESTART_COMPUTER").put("createdAt",System.currentTimeMillis()).also{powerPending(it)}
    }
    fun finishPowerRequest(expected:String)=synchronized(recoveryLock){if(powerPending()?.optString("requestId")==expected)powerPending(null)}
    suspend fun bytes(path: String, limit: Int = 24 * 1024 * 1024): ByteArray = withContext(Dispatchers.IO) {
        execute(Request.Builder().url(endpoint + path).header("Cookie", cookie()).build()) { response ->
            if (!response.isSuccessful) {
                val message=try{
                    val raw=response.body?.byteStream()?.readBounded(64*1024)?.toString(Charsets.UTF_8)
                    raw?.let{JSONObject(it).optString("error").takeIf{value->value.isNotBlank()}?.take(1000)}
                }catch(_:Exception){null}
                throw HostFailure(response.code,false,message ?: "文件下载失败（${response.code}）")
            }
            response.body!!.byteStream().readBounded(limit)
        }
    }
    fun draft(id: String) = preferences.getString("draft:$endpoint:$id", "")!!
    fun draft(id: String, value: String) { preferences.edit().putString("draft:$endpoint:$id", value).apply() }
    fun checkpoint(){check(preferences.edit().commit()){ "电脑工作状态保存失败" }}
    fun pending(): JSONObject? = preferences.getString("pending:$endpoint", null)?.let { JSONObject(it) }
    fun pending(value: JSONObject?) { check(preferences.edit().putString("pending:$endpoint", value?.toString()).commit()) }
}

fun java.io.InputStream.readBounded(limit: Int): ByteArray {
    val output = java.io.ByteArrayOutputStream()
    val buffer = ByteArray(8192)
    while (true) { val n = read(buffer); if (n < 0) return output.toByteArray()
        if (output.size() + n > limit) throw IOException("返回内容超过读取限制")
        output.write(buffer, 0, n)
    }
}
fun q(value: String): String = java.net.URLEncoder.encode(value, "UTF-8")
