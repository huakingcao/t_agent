package com.tars.agent.mobile

import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.VpnService
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import com.tars.agent.mobile.network.EmbeddedNetwork
import com.tars.agent.mobile.network.EmbeddedVpnService
import kotlinx.coroutines.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File

/** Real installed Ubuntu host and the authorized Android node; no Codex account fixture. */
class EmbeddedUbuntuNetworkTest {
    @Test fun verifiedUbuntuHttpsAndAndroidTunnelRestart()=runBlocking {
        val arguments=InstrumentationRegistry.getArguments()
        require(arguments.getString("authorizedTemporaryNode")=="tars-agent-acceptance-android")
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val credentials=File(context.getExternalFilesDir(null),"private-network-acceptance.json")
        val config=JSONObject(credentials.readText());credentials.delete()
        require(config.getString("endpoint")=="https://tars-agent-acceptance-ubuntu.tail83106a.ts.net/")
        val network=EmbeddedNetwork.get(context);network.initialize().await()
        assertEquals("tars-agent-acceptance-android",network.getDeviceName())
        assertNull("Owned emulator VPN permission must already be granted",VpnService.prepare(context))
        val scenario=ActivityScenario.launch<AgentActivity>(Intent(context,AgentActivity::class.java))
        val service=Intent(context,EmbeddedVpnService::class.java)
        val host=HostGateway(context,config.getString("endpoint"))
        suspend fun ready(){try{withTimeout(60000){while(!network.state.value.vpnActive||!network.state.value.serviceReady||network.status().optString("BackendState")!="Running")delay(100)}}catch(error:TimeoutCancellationException){
            val current=network.state.value
            throw AssertionError("Ubuntu VPN readiness: active=${current.vpnActive} service=${current.serviceReady} phase=${current.phase} backend=${current.status?.optString("BackendState")} error=${current.error}",error)
        }}
        try {
            context.startForegroundService(service);ready()
            val manager=context.getSystemService(ConnectivityManager::class.java)
            assertTrue("Android must expose a real VPN transport",manager.allNetworks.any {manager.getNetworkCapabilities(it)?.hasTransport(NetworkCapabilities.TRANSPORT_VPN)==true})
            assertTrue("TLS verifies the Ubuntu endpoint",(host.json("api/health") as JSONObject).getBoolean("ok"))
            host.pair(config.getString("token"))
            assertTrue("Application pairing and authenticated Ubuntu status",host.json("api/status") is JSONObject)
            val originalIp=network.status().getJSONArray("TailscaleIPs").toString()
            context.startService(Intent(service).setAction("stop"))
            withTimeout(15000){while(network.state.value.vpnActive||network.state.value.serviceReady)delay(100)}
            context.startForegroundService(service);ready()
            assertEquals("Restart must preserve Android node identity",originalIp,network.status().getJSONArray("TailscaleIPs").toString())
            assertTrue("Verified Ubuntu access survives tunnel restart",host.json("api/status") is JSONObject)
            println("UBUNTU_ANDROID_NETWORK verifiedTls=true realVpn=true paired=true restart=true identityPreserved=true")
        }finally{credentials.delete();scenario.close()}
    }
}
