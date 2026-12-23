package com.tars.agentremote;

import static org.junit.Assert.*;

import android.app.*;
import android.content.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.*;
import java.lang.reflect.*;
import org.junit.Test;

public class NativeProcessDeathTest {
  private final Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
  private final String endpoint =
      InstrumentationRegistry.getArguments().getString("nativeEndpoint", "http://127.0.0.1:3101/");

  private MainActivity launch() {
    MainActivity.testEndpoint = endpoint;
    Intent launch = new Intent(instrumentation.getTargetContext(), MainActivity.class);
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    return (MainActivity) instrumentation.startActivitySync(launch);
  }

  private android.view.accessibility.AccessibilityNodeInfo node(String text) throws Exception {
    long end = System.currentTimeMillis() + 30000;
    while (System.currentTimeMillis() < end) {
      var root = instrumentation.getUiAutomation().getRootInActiveWindow();
      if (root != null)
        for (var node : root.findAccessibilityNodeInfosByText(text))
          if (text.contentEquals(node.getText())) return node;
      Thread.sleep(100);
    }
    throw new AssertionError("Native state missing: " + text);
  }

  private void write(String file) throws Exception {
    try (FileOutputStream output =
        new FileOutputStream(new File(instrumentation.getTargetContext().getFilesDir(), file))) {
      output.write(
          String.valueOf(android.os.Process.myPid())
              .getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }
  }

  @Test
  public void prepare() throws Exception {
    NativeStore store = new NativeStore(instrumentation.getTargetContext(), endpoint);
    store.cookie(InstrumentationRegistry.getArguments().getString("pairCookie"));
    store.put("taskDraft", "NATIVE_PROCESS_DRAFT 🧩");
    store.remove("pending");
    MainActivity activity = launch();
    node("开发机在线");
    write("native-prepared-pid.txt");
  }

  @Test
  public void verify() throws Exception {
    NativeStore store = new NativeStore(instrumentation.getTargetContext(), endpoint);
    assertFalse(store.cookie().isEmpty());
    assertEquals("NATIVE_PROCESS_DRAFT 🧩", store.get("taskDraft"));
    assertNull(store.pending());
    MainActivity activity = launch();
    try {
      node("开发机在线");
      assertTrue(
          node("发起新任务")
              .performAction(android.view.accessibility.AccessibilityNodeInfo.ACTION_CLICK));
      node("NATIVE_PROCESS_DRAFT 🧩");
      write("native-verified-pid.txt");
    } finally {
      instrumentation.runOnMainSync(activity::finish);
      MainActivity.testEndpoint = null;
    }
  }

  @Test
  public void preparePending() throws Exception {
    NativeStore store = new NativeStore(instrumentation.getTargetContext(), endpoint);
    store.cookie(InstrumentationRegistry.getArguments().getString("pairCookie"));
    store.put(
        "pending",
        new org.json.JSONObject()
            .put("requestId", "native-process-pending")
            .put("prompt", "NEVER_RESUBMIT")
            .put("directory", "/fixture")
            .toString());
    store.put("taskDraft", "NEW_UNSENT_DRAFT");
    MainActivity activity = launch();
    node("开发机在线");
    write("native-prepared-pid.txt");
  }

  @Test
  public void verifyPending() throws Exception {
    NativeStore store = new NativeStore(instrumentation.getTargetContext(), endpoint);
    assertEquals("native-process-pending", store.pending().optString("requestId"));
    assertEquals("NEW_UNSENT_DRAFT", store.get("taskDraft"));
    MainActivity activity = launch();
    try {
      node("开发机在线");
      assertTrue(
          node("发起新任务")
              .performAction(android.view.accessibility.AccessibilityNodeInfo.ACTION_CLICK));
      node("NEW_UNSENT_DRAFT");
      node("存在未确认的任务请求，请先核查原请求。");
      assertFalse(node("创建任务").isEnabled());
      write("native-verified-pid.txt");
    } finally {
      instrumentation.runOnMainSync(activity::finish);
      MainActivity.testEndpoint = null;
    }
  }
}
