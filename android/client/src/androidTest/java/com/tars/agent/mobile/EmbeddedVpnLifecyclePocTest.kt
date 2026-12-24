package com.tars.agent.mobile

import android.app.ActivityManager
import android.content.Intent
import android.net.VpnService
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import com.tars.agent.mobile.network.EmbeddedNetwork
import com.tars.agent.mobile.network.EmbeddedVpnService
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

/** Own emulator only. No account login, node registration or real VPN traffic. */
class EmbeddedVpnLifecyclePocTest {
    private fun shell(command:String):String = InstrumentationRegistry.getInstrumentation().uiAutomation
        .executeShellCommand(command).use {android.os.ParcelFileDescriptor.AutoCloseInputStream(it).bufferedReader().readText()}
    private fun awaitCondition(message:String, condition:()->Boolean) {
        val deadline=System.nanoTime()+10_000_000_000L
        while(!condition() && System.nanoTime()<deadline)Thread.sleep(50)
        assertTrue(message,condition())
    }
    @Test fun serviceStopDestroyRestartAndPermissionDenial() = runBlocking {
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val network=EmbeddedNetwork.get(context)
        network.initialize().await()
        val operation="appops get ${context.packageName} ACTIVATE_VPN"
        val previous=shell(operation)
        val mode=Regex("ACTIVATE_VPN: (allow|ignore|deny|default)").find(previous)?.groupValues?.get(1) ?: "default"
        val scenario=ActivityScenario.launch<AgentActivity>(Intent(context,AgentActivity::class.java))
        val intent=Intent(context,EmbeddedVpnService::class.java)
        val manager=context.getSystemService(ActivityManager::class.java)
        fun running()=manager.getRunningServices(100).any {it.service.className==EmbeddedVpnService::class.java.name}
        try {
            shell("appops set ${context.packageName} ACTIVATE_VPN allow")
            assertNull("Own emulator permission must be prepared",VpnService.prepare(context))
            repeat(2){context.startForegroundService(intent)}
            awaitCondition("Official Go core must register the app-owned service"){network.state.value.serviceReady && running()}
            assertFalse("An unjoined node must not falsely report a traffic tunnel",network.state.value.vpnActive)
            context.startService(Intent(intent).setAction("stop"))
            awaitCondition("Manual stop must release both Android service and Go registration"){!running()&&!network.state.value.serviceReady}
            context.startForegroundService(intent)
            awaitCondition("Restart must register a fresh service"){running()&&network.state.value.serviceReady}
            context.stopService(intent)
            awaitCondition("System service destruction must release Go registration"){!running()&&!network.state.value.serviceReady}
            context.startForegroundService(intent)
            awaitCondition("Service must start after system destruction"){running()&&network.state.value.serviceReady}
            context.startService(Intent(intent).setAction("stop"))
            awaitCondition("Final manual stop must clean up"){!running()&&!network.state.value.serviceReady}
            shell("appops set ${context.packageName} ACTIVATE_VPN ignore")
            assertNotNull("Denied VPN permission must require consent again",VpnService.prepare(context))
            assertFalse(network.state.value.vpnActive)
            assertTrue(network.status().has("BackendState"))
            println("EMBEDDED_VPN_POC serviceStartStopDestroyRestart=true permissionDenial=true noNodeJoined=true noTrafficClaim=true")
        } finally {
            context.stopService(intent)
            shell("appops set ${context.packageName} ACTIVATE_VPN $mode")
            scenario.close()
        }
    }
}
