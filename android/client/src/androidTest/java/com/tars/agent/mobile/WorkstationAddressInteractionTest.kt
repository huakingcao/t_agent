package com.tars.agent.mobile

import androidx.activity.compose.setContent
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.lifecycle.viewModelScope
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.cancel
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.json.JSONObject
import java.util.UUID

/** Settings must select immutable computer sessions rather than retarget a live transport. */
class WorkstationAddressInteractionTest {
    @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
    @Test fun settingsSavesAndSwitchesIndependentComputerRecords(){
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val preferences=context.getSharedPreferences("workstations-v1",0)
        val original=preferences.getString("devices",null)
        val selected=preferences.getString("default",null)
        preferences.edit().putString("devices","[]").remove("default").commit()
        val vm=AgentViewModel(compose.activity.application)
        val marker=UUID.randomUUID().toString().take(8)
        val a="https://settings-a-$marker.tail83106a.ts.net/"
        val b="https://settings-b-$marker.tail83106a.ts.net/"
        try{
            compose.activityRule.scenario.onActivity{it.setContent{AgentTheme{AgentRoot(vm)}}}
            fun save(address:String){
                compose.onNodeWithContentDescription("连接与设置").performClick()
                compose.onNodeWithText("开发机HTTPS地址").performTextReplacement(address)
                compose.onNodeWithText("保存工作机地址").performScrollTo().performClick()
                compose.waitUntil(5000){vm.selected.value?.host?.endpoint==address}
                compose.onNodeWithText("保存工作机地址").assertDoesNotExist()
            }
            save(a)
            val first=vm.selected.value!!
            first.host.draft("new","COMPUTER_A_DRAFT")
            first.host.pending(JSONObject().put("requestId","owned-settings-$marker"))
            save(b)
            val second=vm.selected.value!!
            assertNotEquals(first.record.id,second.record.id)
            assertEquals(a,first.host.endpoint)
            assertEquals("COMPUTER_A_DRAFT",first.host.draft("new"))
            assertEquals("",second.host.draft("new"));assertNull(second.host.pending())
            save(a)
            assertSame(first,vm.selected.value)
            assertEquals(2,vm.registry.devices.value.size)
            assertEquals(first.record.id,vm.registry.default())
            assertEquals("owned-settings-$marker",first.host.pending()!!.getString("requestId"))
            val restored=WorkstationRegistry(context,vm.viewModelScope)
            try{assertEquals(first.record.id,restored.default());assertEquals(2,restored.devices.value.size)}finally{restored.close()}
        }finally{
            vm.registry.devices.value.toList().forEach {record->
                vm.registry.session(record.id).host.let{it.draft("new","");it.pending(null)}
                vm.registry.remove(record.id)
            }
            vm.desktop.close();vm.registry.close();vm.viewModelScope.cancel()
            preferences.edit().putString("devices",original).putString("default",selected).commit()
        }
    }
}
