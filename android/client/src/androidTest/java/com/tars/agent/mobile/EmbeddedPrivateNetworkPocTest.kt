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
            awaitCondition("Authenticated core must establish an actual Android tunnel") {
                network.state.value.vpnActive && network.state.value.serviceReady
            }
            val status = network.status()
            assertEquals("Running", status.getString("BackendState"))
            assertTrue(status.getJSONArray("TailscaleIPs").length() > 0)
            val connectivity = context.getSystemService(ConnectivityManager::class.java)
            assertTrue("System must expose the app-owned VPN route", connectivity.allNetworks.any {
                connectivity.getNetworkCapabilities(it)?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true
            })
            val resolved = java.net.InetAddress.getAllByName(uri.host)
            assertTrue("MagicDNS must resolve through embedded VPN", resolved.any {
                it.hostAddress?.startsWith("100.") == true || it.hostAddress?.startsWith("fd7a:") == true
            })
            host.pair(config.getString("token"))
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
            assertEquals("Running", network.status().getString("BackendState"))
            assertTrue("Saved workstation identity must survive VPN restart", host.json("api/status") is JSONObject)
            println("EMBEDDED_PRIVATE_NETWORK_POC realVpn=true magicDns=true verifiedTls=true history=true models=true stopRestart=true")
        } finally {
            credentials.delete()
            scenario.close()
        }
    }
}
