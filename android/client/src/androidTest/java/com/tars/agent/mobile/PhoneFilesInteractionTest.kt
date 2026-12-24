package com.tars.agent.mobile

import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.*
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.File
import java.util.UUID

class PhoneFilesInteractionTest {
    @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
    @Test fun importedPhoneFilePreviewAndDuplicateImportRemainIndependent()=runBlocking {
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main)
        val phone=PhoneTasks(context,scope)
        val marker="phone-file-${UUID.randomUUID()}.txt"
        val created=mutableListOf<File>()
        try{
            val first=withContext(Dispatchers.IO){File(phone.agent.importFile(marker,ByteArrayInputStream("手机独立文件测试".toByteArray())))};created.add(first)
            val second=withContext(Dispatchers.IO){File(phone.agent.importFile(marker,ByteArrayInputStream("第二份内容".toByteArray())))};created.add(second)
            assertNotEquals(first.path,second.path)
            assertEquals("手机独立文件测试",first.readText())
            try{phone.agent.importFile("oversized-${marker}",ByteArrayInputStream(ByteArray(2*1024*1024+1)));fail("Oversized import must fail")}catch(_:java.io.IOException){}
            assertFalse(File(first.parentFile,"oversized-${marker}").exists())
            try{phone.agent.read("../outside.txt");fail("Path escape must fail")}catch(_:Exception){}
            compose.activityRule.scenario.onActivity{activity->activity.setContent{AgentTheme{
                Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())){PhoneFilesPanel(phone)}
            }}}
            compose.waitUntil(5000){compose.onAllNodesWithText(marker).fetchSemanticsNodes().size==1}
            compose.onNodeWithText(marker).performScrollTo().performClick()
            compose.waitUntil(5000){compose.onAllNodesWithText("手机独立文件测试").fetchSemanticsNodes().size==1}
            compose.onNodeWithText("手机独立文件测试").performScrollTo().assertIsDisplayed()
            compose.onNodeWithText("导出所选文件").performScrollTo().assertIsEnabled()
            println("PHONE_FILES_INTERACTION imported=true duplicatePreserved=true oversizedRejected=true traversalRejected=true nativePreview=true; SAF picker interaction not yet accepted")
        }finally{compose.activityRule.scenario.onActivity{it.setContent{}};scope.cancel();created.forEach{it.delete()}}
    }
}
