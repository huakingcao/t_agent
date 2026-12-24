package com.tars.agent.mobile

import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test

/** First-entry and independent phone flow only. Does not establish full product UI acceptance. */
class NativeEntryLayoutTest {
    @get:Rule val compose=createAndroidComposeRule<AgentActivity>()
    private fun checkText(){
        val nodes=compose.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsActions.GetTextLayoutResult),useUnmergedTree=true).fetchSemanticsNodes()
        assertTrue(nodes.isNotEmpty())
        for(node in nodes){
            val layouts=mutableListOf<TextLayoutResult>()
            node.config[SemanticsActions.GetTextLayoutResult].action?.invoke(layouts)
            // Paragraph width can be the incoming maxWidth while Text measures to its glyph width.
            // Check actual visible line extents, allowing only one physical pixel of integer rounding.
            for(layout in layouts){
                val clipped=layout.multiParagraph.didExceedMaxLines||(0 until layout.lineCount).any {line->
                    layout.isLineEllipsized(line)||layout.getLineLeft(line)<-1f||layout.getLineRight(line)>layout.size.width+1f||layout.getLineBottom(line)>layout.size.height+1f
                }
                assertFalse("Visible glyph clipping: ${layout.layoutInput.text.text}; size=${layout.size}; lines=${layout.lineCount}; bounds=${node.boundsInRoot}",clipped)
            }
        }
    }
    @Test fun narrowEntryAndLargeFontPhoneSettingsRemainOperable(){
        compose.activityRule.scenario.onActivity {activity->activity.setContent {AgentTheme {
            androidx.compose.material3.Text("故意裁切的中文按钮",Modifier.width(48.dp).height(12.dp),style=androidx.compose.material3.MaterialTheme.typography.headlineMedium)
        }}}
        compose.waitForIdle()
        var rejected=false
        try{checkText()}catch(_:AssertionError){rejected=true}
        assertTrue("Negative control must detect actual Chinese text clipping",rejected)
        for(fontScale in listOf(1f,2f)){
            compose.activityRule.scenario.onActivity {activity->activity.setContent {
                val density=LocalDensity.current.density
                CompositionLocalProvider(LocalDensity provides Density(density,fontScale)){
                    AgentTheme {Box(Modifier.width(320.dp).fillMaxHeight()){AgentRoot()}}
                }
            }}
            compose.waitForIdle();checkText()
            val nav= listOf("工作台","开发机","桌面","手机").map {label->compose.onNode(hasText(label) and hasClickAction()).fetchSemanticsNode().boundsInRoot}
            assertTrue("Navigation cells must have equal widths",nav.maxOf {it.width}-nav.minOf {it.width}<1.5f)
            val density=compose.activity.resources.displayMetrics.density
            nav.forEach {assertTrue("Navigation touch height must be >=48dp",it.height>=48*density)}
            compose.onNode(hasScrollAction()).performScrollToNode(hasText("进入手机 Agent"))
            compose.onNodeWithText("进入手机 Agent").performClick()
            compose.onNodeWithText("手机模型与 Key").performClick()
            compose.onNodeWithText("手机独立模型与 Key").assertIsDisplayed()
            assertEquals("Product sheet must remain in one native window",1,android.view.inspector.WindowInspector.getGlobalWindowViews().count {it.isShown})
            val providers=listOf("DeepSeek","GLM").map {label->compose.onNode(hasText(label) and hasClickAction()).fetchSemanticsNode().boundsInRoot}
            assertEquals("Provider buttons must have equal widths",providers[0].width,providers[1].width,1.5f)
            assertEquals("Provider buttons must have equal heights",providers[0].height,providers[1].height,1.5f)
            checkText()
            compose.onNodeWithText("推理强度").performScrollTo().assertIsDisplayed()
            checkText()
            compose.onNodeWithText("关闭思考",substring=true).performScrollTo().performClick()
            compose.onNodeWithText("已选 · 关闭思考").assertExists()
            compose.onNodeWithText("保存手机 Key").performScrollTo().assertIsDisplayed()
            checkText()
            compose.mainClock.advanceTimeBy(500);compose.waitForIdle()
            val shot=InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot()!!
            java.io.File(compose.activity.getExternalFilesDir(null),"new-entry-320-font-$fontScale.png").outputStream().use {shot.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)}
            shot.recycle()
            compose.onNodeWithText("关闭").performScrollTo().performClick()
            compose.onNode(hasText("工作台") and hasClickAction()).performClick()
            compose.onNodeWithText("三个独立工作空间").assertIsDisplayed()
        }
    }
}
