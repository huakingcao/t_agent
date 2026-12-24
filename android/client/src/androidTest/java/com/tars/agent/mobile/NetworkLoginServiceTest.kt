package com.tars.agent.mobile

import android.app.ActivityManager
import android.content.Intent
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import com.tars.agent.mobile.network.NetworkLoginService
import com.tars.agent.mobile.network.EmbeddedNetwork
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class NetworkLoginServiceTest {
    @Test fun loginForegroundServiceCanBeCancelledWithoutLeavingDuplicateService()=runBlocking {
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val scenario=ActivityScenario.launch<AgentActivity>(Intent(context,AgentActivity::class.java))
        val intent=Intent(context,NetworkLoginService::class.java)
        val manager=context.getSystemService(ActivityManager::class.java)
        fun services()=manager.getRunningServices(100).filter {it.service.className==NetworkLoginService::class.java.name}
        val network=EmbeddedNetwork.get(context)
        val alreadyJoined=network.status().optJSONObject("CurrentTailnet")!=null
        try {
            repeat(2){context.startForegroundService(intent)}
            val deadline=System.nanoTime()+5_000_000_000L
            while(services().isEmpty()&&!alreadyJoined&&System.nanoTime()<deadline)Thread.sleep(20)
            assertTrue("Repeated starts cannot create duplicate services",services().size<=1)
            if(!alreadyJoined)assertEquals(1,services().size)
            context.startService(Intent(intent).setAction("cancel"))
            val stopped=System.nanoTime()+5_000_000_000L
            while(services().isNotEmpty()&&System.nanoTime()<stopped)Thread.sleep(20)
            assertTrue(services().isEmpty())
            assertFalse(network.state.value.loginInProgress)
            if(alreadyJoined){assertNotNull("Existing login must not be revoked",network.status().optJSONObject("CurrentTailnet"));assertNull(network.state.value.loginUrl)}
        }finally{context.stopService(intent);scenario.close()}
    }
}
