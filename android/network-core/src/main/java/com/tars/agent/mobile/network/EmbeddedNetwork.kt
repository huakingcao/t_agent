package com.tars.agent.mobile.network

import android.content.Context
import android.net.*
import android.os.*
import android.security.keystore.*
import android.util.Base64
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import libtailscale.*
import org.json.*
import java.io.File
import java.net.NetworkInterface
import java.security.KeyStore
import java.util.Collections
import javax.crypto.*
import javax.crypto.spec.GCMParameterSpec

data class NetworkState(val phase: String = "未启动内嵌网络", val loginUrl: String? = null,
    val vpnActive: Boolean = false, val error: String? = null, val status: JSONObject? = null, val serviceReady: Boolean = false,
    val loginInProgress: Boolean = false)

/** A cached tailnet survives revoked/expired node credentials and is not proof of authentication. */
fun needsNetworkLogin(status: JSONObject): Boolean = status.optJSONObject("CurrentTailnet")==null ||
    status.optString("BackendState") in listOf("NeedsLogin","NeedsMachineAuth") || status.optString("AuthURL").isNotBlank()

fun reduceNetworkNotification(state: NetworkState, notify: JSONObject): NetworkState {
    val url = if(notify.has("BrowseToURL")) (notify.opt("BrowseToURL") as? String)?.takeIf {it.isNotBlank()} else state.loginUrl
    val valid = url?.let {runCatching {java.net.URI(it)}.getOrNull()?.let {uri->
        uri.scheme=="https" && (uri.host=="login.tailscale.com" || uri.host=="console.tailscale.com")
    } == true}
    val error = if(url!=null && valid!=true) "官方网络核心返回了无效的登录地址"
        else if(notify.has("ErrMessage")) (notify.opt("ErrMessage") as? String)?.takeIf {it.isNotBlank()} else state.error
    val phase = notify.opt("State")?.takeUnless {it===JSONObject.NULL}?.let {"内嵌网络状态 · $it"} ?: state.phase
    return state.copy(loginUrl=url?.takeIf {valid==true},phase=phase,error=error)
}

/** Official Go backend with product-owned UI and independent encrypted node state. */
class EmbeddedNetwork private constructor(private val context: Context) : AppContext {
    companion object {
        @Volatile private var instance: EmbeddedNetwork? = null
        fun get(context: Context): EmbeddedNetwork = instance ?: synchronized(this) {
            instance ?: EmbeddedNetwork(context.applicationContext).also { instance = it }
        }
    }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val mutable = MutableStateFlow(NetworkState())
    val state = mutable.asStateFlow()
    private val preferences = context.getSharedPreferences("embedded-tailnet-identity-v1", 0)
    private val connectivity = context.getSystemService(ConnectivityManager::class.java)
    @Volatile private var physical: Network? = null
    private var application: libtailscale.Application? = null
    private var notifications: NotificationManager? = null
    private var monitor: ConnectivityManager.NetworkCallback? = null
    private var initializing: Deferred<Unit>? = null
    private val vpnOperations = Mutex()
    @Volatile private var vpnIdentity: String? = null
    fun requestVpn(service: libtailscale.IPNService, isClosed: () -> Boolean): Job = scope.launch {
        vpnOperations.withLock {
            try {
                ready()
                if (isClosed()) return@withLock
                vpnIdentity = service.id()
                wantRunning(true)
                if (!isClosed()) {
                    Libtailscale.requestVPN(service)
                    if(!isClosed())mutable.update {it.copy(serviceReady=true)}
                }
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { failure(e.message ?: "内嵌VPN启动失败"); service.close() }
        }
    }
    // This cleanup belongs to the core scope, so Service.onDestroy cannot cancel it.
    fun releaseVpn(service: libtailscale.IPNService, stopNetwork: Boolean = false): Job = scope.launch {
        vpnOperations.withLock {
            if (stopNetwork && (vpnIdentity == null || vpnIdentity == service.id()) && application != null) {
                runCatching { call("PATCH", "prefs", JSONObject().put("WantRunningSet",true).put("WantRunning",false)) }
                    .onFailure { failure(it.message ?: "网络停止失败") }
            }
            if (application != null) runCatching { Libtailscale.serviceDisconnect(service) }
                .onFailure { failure(it.message ?: "VPN释放失败") }
            if (vpnIdentity == service.id()) { vpnIdentity = null; vpn(false); mutable.update {it.copy(serviceReady=false)} }
        }
    }
    fun vpn(serviceId: String, active: Boolean) { if (vpnIdentity == serviceId) vpn(active) }
    @Synchronized fun initialize(): Deferred<Unit> {
        // A failed attempt must be retryable, without starting a second Go backend.
        if(initializing?.isCancelled == true) initializing = null
        initializing?.let { return it }
        return scope.async {
            try {
                mutable.update { it.copy(phase = "启动内嵌Tailscale核心…", error = null) }
                val directory = File(context.filesDir, "embedded-tailnet").apply { mkdirs() }
                val drop = File(context.filesDir, "network-inbox").apply { mkdirs() }
                val next = application ?: Libtailscale.start(directory.path, drop.path, false, this@EmbeddedNetwork)
                application = next
                next.setClientLoggingEnabled(false)
                if(notifications == null) notifications = next.watchNotifications(0) { bytes ->
                    val notify = JSONObject(String(bytes, Charsets.UTF_8))
                    mutable.update { reduceNetworkNotification(it,notify) }
                }
                if(monitor == null) installNetworkMonitor()
                call("POST", "start", JSONObject())
                refreshNow()
                Unit
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) {
                mutable.update { it.copy(phase = "内嵌核心启动失败", error = e.message) }; throw e
            }
        }.also { initializing = it }
    }
    private suspend fun ready() { initialize().await() }
    suspend fun status(): JSONObject { ready(); return refreshNow() }
    suspend fun deviceName(value: String) {
        require(value.matches(Regex("[A-Za-z0-9][A-Za-z0-9-]{0,62}"))) {"网络设备名称无效"}
        ready();call("PATCH","prefs",JSONObject().put("HostnameSet",true).put("Hostname",value))
        check(preferences.edit().putString("device-name",value).commit()) {"设备名称保存失败"}
    }
    suspend fun requestLogin() {
        ready(); mutable.update { it.copy(loginUrl=null,phase = "等待账号登录…", error = null) }
        call("POST", "login-interactive", null);refreshNow()
    }
    fun login() = scope.launch { requestLogin() }
    fun loginProgress(value: Boolean) { mutable.update {it.copy(loginInProgress=value)} }
    suspend fun wantRunning(value: Boolean) { ready(); call("PATCH", "prefs", JSONObject().put("WantRunningSet", true).put("WantRunning", value)) }
    private fun refreshNow(): JSONObject {
        val result = call("GET", "status", null)
        val authenticated=!needsNetworkLogin(result)
        mutable.update {
            val url=result.optString("AuthURL")
            val next=if(url.isNotBlank())reduceNetworkNotification(it,JSONObject().put("BrowseToURL",url)) else it
            next.copy(status = result, phase = result.optString("BackendState", "内嵌核心已启动"),
                loginUrl=if(authenticated)null else next.loginUrl)
        }
        return result
    }
    fun vpn(active: Boolean) { mutable.update { it.copy(vpnActive = active, phase = if(active)"内嵌VPN已连接" else "内嵌VPN已断开") } }
    fun failure(message: String) { mutable.update { it.copy(error = message) } }
    private fun call(method: String, endpoint: String, json: JSONObject?): JSONObject {
        val bytes = json?.toString()?.toByteArray()
        val stream = bytes?.let { value -> object : libtailscale.InputStream {
            var consumed = false
            override fun read(): ByteArray? = if(consumed)null else value.also { consumed=true }
            override fun close() {}
        } }
        val result = application!!.callLocalAPI(15000, method, "/localapi/v0/$endpoint", stream)
        require(result.statusCode() in 200..299) { "内嵌网络请求失败（${result.statusCode()}）" }
        val body = result.bodyBytes() ?: ByteArray(0)
        return if(body.isEmpty())JSONObject() else JSONObject(String(body,Charsets.UTF_8))
    }
    private fun installNetworkMonitor() {
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) = publish()
            override fun onLost(network: Network) = publish()
            override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) = publish()
            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) = publish()
        }
        monitor = callback
        connectivity.registerNetworkCallback(NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN).build(), callback)
        publish()
    }
    @Synchronized private fun publish() {
        val candidates = connectivity.allNetworks.filter { network -> connectivity.getNetworkCapabilities(network)?.let {
            it.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN) && it.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        } == true }
        physical = candidates.sortedByDescending { network -> connectivity.getNetworkCapabilities(network)?.let {
            (if(it.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED))2 else 0)+(if(it.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED))1 else 0)
        } ?: 0 }.firstOrNull()
        val network = physical; val links = network?.let { connectivity.getLinkProperties(it) }
        val gateway = links?.routes?.firstOrNull { it.isDefaultRoute && it.gateway != null }?.gateway?.hostAddress ?: ""
        val dns = links?.dnsServers?.joinToString(" ") { it.hostAddress ?: "" } ?: ""
        Libtailscale.onAndroidNetworkChanged(links?.interfaceName ?: "", network?.networkHandle ?: 0, gateway, dns + "\n" + (links?.domains ?: ""))
    }
    @Synchronized private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }; val alias="embedded-tailnet-key-v1"
        if(!store.containsAlias(alias))KeyGenerator.getInstance("AES","AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());generateKey()
        }
        return store.getKey(alias,null) as SecretKey
    }
    override fun encryptToPref(name: String, value: String) {
        val cipher=Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE,key()) }
        val encoded=Base64.encodeToString(cipher.iv,Base64.NO_WRAP)+":"+Base64.encodeToString(cipher.doFinal(value.toByteArray()),Base64.NO_WRAP)
        check(preferences.edit().putString(name,encoded).commit()) { "网络身份保存失败" }
    }
    override fun decryptFromPref(name: String): String {
        val raw=preferences.getString(name,"")!!;if(raw.isEmpty())return ""
        val parts=raw.split(':');return Cipher.getInstance("AES/GCM/NoPadding").run {
            init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,Base64.decode(parts[0],Base64.NO_WRAP)))
            String(doFinal(Base64.decode(parts[1],Base64.NO_WRAP)),Charsets.UTF_8)
        }
    }
    override fun getStateStoreKeysJSON() = JSONArray(preferences.all.keys.filter { it.startsWith("statestore-") }.map { it.removePrefix("statestore-") }).toString()
    override fun getDeviceName() = preferences.getString("device-name",null) ?: "HkAagent-${Build.MODEL}"
    override fun getOSVersion() = Build.VERSION.RELEASE
    override fun getSDKInt() = Build.VERSION.SDK_INT.toLong()
    override fun getInstallSource() = "HkAagent integrated client"
    override fun shouldUseGoogleDNSFallback() = false
    override fun isChromeOS() = false
    override fun isClientLoggingEnabled() = false
    override fun log(tag: String, line: String) { /* Keep auth URLs and node secrets out of application logs. */ }
    override fun getInterfacesAsJson(): String {
        val result=JSONArray()
        for(n in Collections.list(NetworkInterface.getNetworkInterfaces()))runCatching {
            val addresses=JSONArray();n.interfaceAddresses.forEach { a->addresses.put(JSONObject().put("ip",a.address.hostAddress).put("prefixLen",a.networkPrefixLength.toInt())) }
            result.put(JSONObject().put("name",n.name).put("index",n.index).put("mtu",n.mtu).put("up",n.isUp)
                .put("broadcast",n.supportsMulticast()).put("loopback",n.isLoopback).put("pointToPoint",n.isPointToPoint).put("multicast",n.supportsMulticast()).put("addrs",addresses))
        }
        return result.toString()
    }
    override fun bindSocketToNetwork(fd: Int): Boolean = runCatching {
        val network=physical ?: return false
        android.os.ParcelFileDescriptor.fromFd(fd).use { network.bindSocket(it.fileDescriptor) };true
    }.getOrDefault(false)
    override fun getSyspolicyStringValue(key: String): String = throw java.io.FileNotFoundException("Policy not configured")
    override fun getSyspolicyBooleanValue(key: String): Boolean = throw java.io.FileNotFoundException("Policy not configured")
    override fun getSyspolicyStringArrayJSONValue(key: String): String = throw java.io.FileNotFoundException("Policy not configured")
    override fun getUserCACertsPEM() = ByteArray(0)
    override fun hardwareAttestationKeySupported() = false
    override fun hardwareAttestationKeyCreate(): String = throw UnsupportedOperationException()
    override fun hardwareAttestationKeyRelease(id: String) { throw UnsupportedOperationException() }
    override fun hardwareAttestationKeyPublic(id: String): ByteArray = throw UnsupportedOperationException()
    override fun hardwareAttestationKeySign(id: String,data: ByteArray): ByteArray = throw UnsupportedOperationException()
    override fun hardwareAttestationKeyLoad(id: String) { throw UnsupportedOperationException() }
}
