package com.tars.agent.mobile

import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.VpnService
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import com.tars.agent.mobile.network.EmbeddedNetwork
import com.tars.agent.mobile.network.EmbeddedVpnService
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File

/** Authorized disposable emulator node; real TLS/DNS/private routes, no host UI mutations. */
class EmbeddedPrivateNetworkPocTest {
    private fun awaitCondition(message: String, condition: () -> Boolean) {
        val deadline = System.nanoTime() + 60_000_000_000L
        while (!condition() && System.nanoTime() < deadline) Thread.sleep(100)
        assertTrue(message, condition())
    }

    @Test fun workstationAccessAndServiceRecovery() = runBlocking {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        require(InstrumentationRegistry.getArguments().getString("authorizedTemporaryNode") ==
            "tars-agent-acceptance-android") { "Explicit temporary-node authorization required" }
        val context = instrumentation.targetContext
        val network = EmbeddedNetwork.get(context)
        network.initialize().await()
        if(network.status().optString("BackendState")=="NeedsLogin"){
            network.login().join()
            awaitCondition("Existing temporary node login must be resumable"){!network.state.value.loginUrl.isNullOrEmpty()}
            File(context.getExternalFilesDir(null),"embedded-auth-poc.json").writeText(JSONObject().put("url",network.state.value.loginUrl).toString())
            println("PRIVATE_VPN_STAGE awaitingExistingNodeLogin")
            val loginDeadline=System.nanoTime()+180_000_000_000L
            while(network.status().optString("BackendState")=="NeedsLogin"&&System.nanoTime()<loginDeadline)Thread.sleep(500)
        }
        assertEquals("tars-agent-acceptance-android", network.getDeviceName())
        assertNull("Own emulator VPN permission must be granted", VpnService.prepare(context))
        val credentials = File(context.getExternalFilesDir(null), "private-network-acceptance.json")
        val config = JSONObject(credentials.readText())
        val endpoint = config.getString("endpoint")
        val uri = java.net.URI(endpoint)
        require(uri.scheme == "https" && uri.host.endsWith(".ts.net") && uri.port == -1)
        val host = HostGateway(context, endpoint)
        val service = Intent(context, EmbeddedVpnService::class.java)
        val scenario = ActivityScenario.launch<AgentActivity>(Intent(context, AgentActivity::class.java))
        try {
            context.startForegroundService(service)
            try{awaitCondition("Authenticated core must establish an actual Android tunnel") {
                network.state.value.vpnActive && network.state.value.serviceReady
            }}catch(error:AssertionError){val snapshot=network.state.value;println("PRIVATE_VPN_FAILURE phase=${snapshot.phase} ready=${snapshot.serviceReady} active=${snapshot.vpnActive} error=${snapshot.error} backend=${network.status().optString("BackendState")}");throw error}
            println("PRIVATE_VPN_STAGE established")
            awaitCondition("Core must finish authenticated startup"){runBlocking {network.status().optString("BackendState")=="Running"}}
            val status = network.status()
            assertEquals("Running", status.getString("BackendState"))
            assertTrue(status.getJSONArray("TailscaleIPs").length() > 0)
            val connectivity = context.getSystemService(ConnectivityManager::class.java)
            assertTrue("System must expose the app-owned VPN route", connectivity.allNetworks.any {
                connectivity.getNetworkCapabilities(it)?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true
            })
            val resolved = java.net.InetAddress.getAllByName(uri.host)
            println("PRIVATE_VPN_STAGE dnsResolved")
            assertTrue("MagicDNS must resolve through embedded VPN", resolved.any {
                it.hostAddress?.startsWith("100.") == true || it.hostAddress?.startsWith("fd7a:") == true
            })
            host.pair(config.getString("token"))
            println("PRIVATE_VPN_STAGE paired")
            credentials.delete()
            assertTrue(host.json("api/status") is JSONObject)
            assertTrue(host.json("api/codex/threads") is JSONObject)
            assertTrue(host.json("api/models") is JSONObject)
            context.startService(Intent(service).setAction("stop"))
            awaitCondition("Manual stop must release the tunnel and core registration") {
                !network.state.value.vpnActive && !network.state.value.serviceReady
            }
            context.startForegroundService(service)
            awaitCondition("Fresh service must restore the authenticated private tunnel") {
                network.state.value.vpnActive && network.state.value.serviceReady
            }
            awaitCondition("Restarted core must finish startup"){runBlocking {network.status().optString("BackendState")=="Running"}}
            assertEquals("Running", network.status().getString("BackendState"))
            assertTrue("Saved workstation identity must survive VPN restart", host.json("api/status") is JSONObject)
            if(InstrumentationRegistry.getArguments().getString("testNetworkSwitch")=="true"){
                fun shell(command:String)=instrumentation.uiAutomation.executeShellCommand(command).use {android.os.ParcelFileDescriptor.AutoCloseInputStream(it).bufferedReader().readText()}
                val wifiWasOn=shell("settings get global wifi_on").trim()=="1"
                try {
                    shell("svc wifi disable")
                    awaitCondition("Wi-Fi route must actually disappear before the recovery request"){
                        connectivity.allNetworks.none {connectivity.getNetworkCapabilities(it)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)==true}
                    }
                    assertTrue("Cellular underlay must be present",connectivity.allNetworks.any {connectivity.getNetworkCapabilities(it)?.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)==true})
                    val deadline=System.nanoTime()+60_000_000_000L
                    var accessed=false
                    while(!accessed&&System.nanoTime()<deadline){accessed=runCatching {host.json("api/status") is JSONObject}.getOrDefault(false);if(!accessed)Thread.sleep(500)}
                    assertTrue("Private HTTPS must recover after Wi-Fi to cellular switch",accessed)
                    assertTrue(network.state.value.vpnActive)
                    println("PRIVATE_VPN_STAGE wifiToCellularRecovered")
                }finally{if(wifiWasOn)shell("svc wifi enable")}
            }
            println("EMBEDDED_PRIVATE_NETWORK_POC realVpn=true magicDns=true verifiedTls=true history=true models=true stopRestart=true")
        } finally {
            credentials.delete()
            scenario.close()
        }
    }
}
