package com.tars.agent.mobile

import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import org.junit.Assert.*
import org.junit.Test

/** Run prepare, force-stop the target package, then verify in a fresh instrumentation process. */
class WorkstationRestartTest {
    private val context get()=InstrumentationRegistry.getInstrumentation().targetContext
    private fun owned(){require(InstrumentationRegistry.getArguments().getString("ownedWorkstationRestart")=="true")}
    @Test fun prepare() {
        owned()
        val prefs=context.getSharedPreferences("workstations-v1",0)
        val backup=context.getSharedPreferences("owned-workstation-restart",0)
        check(backup.edit().putString("devices",prefs.getString("devices",null)).putString("default",prefs.getString("default",null)).commit())
        prefs.edit().remove("devices").remove("default").commit()
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
        try{
            val registry=WorkstationRegistry(context,scope)
            registry.add("Ubuntu restart test","https://restart-ubuntu.tail83106a.ts.net/")
            val windows=registry.add("Windows restart test","https://restart-windows.tail83106a.ts.net/")
            registry.default(windows.id)
            registry.session(windows.id).host.draft("new","WINDOWS_DRAFT_SURVIVES")
            check(backup.edit().putString("windowsId",windows.id).commit())
            registry.close()
        }finally{scope.cancel()}
    }
    @Test fun verify() {
        owned()
        val backup=context.getSharedPreferences("owned-workstation-restart",0)
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
        try{
            val registry=WorkstationRegistry(context,scope)
            assertNull(registry.error.value)
            assertEquals(2,registry.devices.value.size)
            val id=backup.getString("windowsId",null)!!
            assertEquals(id,registry.default())
            assertEquals("Windows restart test",registry.session(id).record.name)
            assertEquals("WINDOWS_DRAFT_SURVIVES",registry.session(id).host.draft("new"))
            registry.close()
        }finally{
            context.getSharedPreferences("workstations-v1",0).edit().putString("devices",backup.getString("devices",null)).putString("default",backup.getString("default",null)).commit()
            backup.edit().clear().commit();scope.cancel()
        }
    }
}
