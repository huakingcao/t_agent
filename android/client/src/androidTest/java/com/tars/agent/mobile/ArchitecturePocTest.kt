package com.tars.agent.mobile

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import org.junit.Rule
import org.junit.Test

/** Technical UI experiment only; explicitly not a release acceptance substitute. */
class ArchitecturePocTest {
 @get:Rule val compose = createAndroidComposeRule<AgentActivity>()
 @Test fun separateExecutionDomainsAndNativeSheets() {
  compose.onNodeWithText("三个独立工作空间").assertIsDisplayed()
  compose.onNodeWithText("进入手机 Agent").performScrollTo().performClick()
  compose.onNodeWithText("手机模型与 Key").assertIsDisplayed().performClick()
  compose.onNodeWithText("手机独立模型与 Key").assertIsDisplayed()
  compose.onNodeWithText("GLM").performClick()
  compose.onNodeWithText("glm-5.4").assertExists()
  compose.onNodeWithText("关闭").performScrollTo().performClick()
  compose.onNodeWithText("开发机").performClick()
  compose.onNodeWithText("配对开发机").assertIsDisplayed().performClick()
  compose.onNodeWithText("工作台配对密钥").assertExists()
 }
}
