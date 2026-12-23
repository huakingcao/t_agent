package com.tars.agentremote;

import static org.junit.Assert.*;

import android.app.*;
import android.content.*;
import android.os.*;
import android.view.*;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.*;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.*;
import java.lang.reflect.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.json.*;
import org.junit.Test;

/** Actual native views + isolated network/RFB. No interaction with the user's desktop. */
public class NativeClientTest {
  private final Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
  private MainActivity activity;
  private final String endpoint =
      InstrumentationRegistry.getArguments().getString("nativeEndpoint", "http://127.0.0.1:3101/");

  private Object field(String name) throws Exception {
    Field field = MainActivity.class.getDeclaredField(name);
    field.setAccessible(true);
    return field.get(activity);
  }

  private void call(String name, Class<?>[] types, Object... args) throws Exception {
    Method method = MainActivity.class.getDeclaredMethod(name, types);
    method.setAccessible(true);
    instrumentation.runOnMainSync(
        () -> {
          try {
            method.invoke(activity, args);
          } catch (Exception error) {
            throw new RuntimeException(error);
          }
        });
  }

  private void launch() throws Exception {
    MainActivity.testEndpoint = endpoint;
    NativeStore store = new NativeStore(instrumentation.getTargetContext(), endpoint);
    store.cookie(InstrumentationRegistry.getArguments().getString("pairCookie"));
    for (String key :
        new String[] {"taskModel", "taskEffort", "pending", "taskDraft", "taskDirectory"})
      store.remove(key);
    Intent launch = new Intent(instrumentation.getTargetContext(), MainActivity.class);
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    activity = (MainActivity) instrumentation.startActivitySync(launch);
    node("开发机在线");
  }

  private void finish() {
    if (activity != null) instrumentation.runOnMainSync(() -> activity.finish());
    MainActivity.testEndpoint = null;
  }

  private AccessibilityNodeInfo node(String text) throws Exception {
    long end = System.currentTimeMillis() + 45000;
    while (System.currentTimeMillis() < end) {
      AccessibilityNodeInfo root = instrumentation.getUiAutomation().getRootInActiveWindow();
      if (root != null)
        for (AccessibilityNodeInfo node : root.findAccessibilityNodeInfosByText(text))
          if (text.contentEquals(node.getText())) return node;
      Thread.sleep(100);
    }
    throw new AssertionError("Missing native UI: " + text);
  }

  private void click(String text) throws Exception {
    AccessibilityNodeInfo control = node(text);
    while (control != null && !control.isClickable()) control = control.getParent();
    assertNotNull("No clickable parent: " + text, control);
    assertTrue("Click failed: " + text, control.performAction(AccessibilityNodeInfo.ACTION_CLICK));
    Thread.sleep(100);
  }

  private EditText edit(View view, String description) {
    if (view instanceof EditText && description.contentEquals(view.getContentDescription()))
      return (EditText) view;
    if (view instanceof ViewGroup) {
      ViewGroup group = (ViewGroup) view;
      for (int i = 0; i < group.getChildCount(); i++) {
        EditText found = edit(group.getChildAt(i), description);
        if (found != null) return found;
      }
    }
    return null;
  }

  private void text(String description, String value) throws Exception {
    AtomicReference<EditText> found = new AtomicReference<>();
    instrumentation.runOnMainSync(
        () -> {
          View root;
          try {
            Dialog dialog = (Dialog) field("activeDialog");
            root =
                dialog instanceof NativeSheet
                    ? ((NativeSheet) dialog).panel()
                    : activity.getWindow().getDecorView();
          } catch (Exception error) {
            throw new RuntimeException(error);
          }
          found.set(edit(root, description));
          assertNotNull(description, found.get());
          found.get().setText(value);
        });
  }

  private void fixture(String mode) throws Exception {
    HttpURLConnection connection =
        (HttpURLConnection) new URL(endpoint + "__test/mode?value=" + mode).openConnection();
    try {
      assertEquals(200, connection.getResponseCode());
    } finally {
      connection.disconnect();
    }
  }

  private JSONObject stats() throws Exception {
    HttpURLConnection connection =
        (HttpURLConnection) new URL(endpoint + "__test/stats").openConnection();
    try (InputStream input = connection.getInputStream()) {
      return new JSONObject(
          new String(input.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8));
    } finally {
      connection.disconnect();
    }
  }

  private void noWebView(View view) {
    assertFalse("Native UI created a WebView", view instanceof android.webkit.WebView);
    if (view instanceof ViewGroup) {
      ViewGroup group = (ViewGroup) view;
      for (int i = 0; i < group.getChildCount(); i++) noWebView(group.getChildAt(i));
    }
  }

  @Test
  public void nativeKeyboardAvoidsNavigationAndClosesWithSheet() throws Exception {
    fixture("normal");
    launch();
    try {
      click("设置");
      android.view.inputmethod.InputMethodManager keyboard =
          (android.view.inputmethod.InputMethodManager)
              activity.getSystemService(Context.INPUT_METHOD_SERVICE);
      instrumentation.runOnMainSync(
          () -> {
            EditText address = edit(activity.getWindow().getDecorView(), "HTTPS 工作台地址");
            assertNotNull(address);
            address.requestFocus();
            keyboard.showSoftInput(
                address, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT);
          });
      Thread.sleep(1000);
      LinearLayout navigation = (LinearLayout) field("navigation");
      instrumentation.runOnMainSync(
          () -> {
            WindowInsets insets = activity.getWindow().getDecorView().getRootWindowInsets();
            assertTrue(
                "Test keyboard must actually be visible",
                insets.isVisible(WindowInsets.Type.ime()));
            int[] location = new int[2];
            navigation.getLocationOnScreen(location);
            assertTrue(
                "Navigation must remain above keyboard",
                location[1] + navigation.getHeight()
                    <= activity.getWindow().getDecorView().getHeight()
                        - insets.getInsets(WindowInsets.Type.ime()).bottom);
          });
      call("pair", new Class[] {});
      NativeSheet sheet = (NativeSheet) field("activeDialog");
      instrumentation.runOnMainSync(
          () -> {
            EditText key = edit(sheet.panel(), "工作台配对密钥");
            assertNotNull(key);
            key.requestFocus();
            keyboard.showSoftInput(key, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT);
          });
      Thread.sleep(500);
      click("取消");
      Thread.sleep(1000);
      instrumentation.runOnMainSync(
          () ->
              assertFalse(
                  "Closing editable sheet must hide keyboard",
                  activity
                      .getWindow()
                      .getDecorView()
                      .getRootWindowInsets()
                      .isVisible(WindowInsets.Type.ime())));
      assertNull(field("activeDialog"));
      click("桌面");
      node("开发机实时桌面");
    } finally {
      finish();
    }
  }

  @Test
  public void nativeNavigationSearchAndSettings() throws Exception {
    fixture("normal");
    launch();
    try {
      instrumentation.runOnMainSync(() -> noWebView(activity.getWindow().getDecorView()));
      click("会话");
      node("Native fixture chat");
      text("搜索会话", "unmatched");
      text("搜索会话", "Native");
      click("Native fixture chat");
      node("原始输入框");
      click("更早记录");
      node("\ncompleted\nagentMessage: NATIVE_OLDER_RECORD_OK\n\n");
      click("最新记录");
      node("更早记录");
      click("设置");
      text("HTTPS 工作台地址", "https://invalid.example/");
      click("保存工作机地址");
      node("请输入有效的 Tailscale HTTPS 地址");
      assertEquals(endpoint, field("endpoint"));
    } finally {
      finish();
    }
  }

  @Test
  public void nativeTaskSelectionAndLostReceiptNeverDuplicate() throws Exception {
    fixture("lost-response");
    launch();
    try {
      NativeStore store = (NativeStore) field("store");
      store.remove("pending");
      store.remove("taskDraft");
      click("发起新任务");
      node("native-test");
      text("任务内容", "NATIVE_TEST_REQUEST");
      click("native-test");
      node("本机模型");
      click("native-second");
      click("默认思考强度");
      click("low");
      click("创建任务");
      long end = System.currentTimeMillis() + 20000;
      while (stats().optInt("creates") != 1 && System.currentTimeMillis() < end) Thread.sleep(100);
      assertEquals(1, stats().optInt("creates"));
      click("核查原请求");
      node("原任务已接收");
      assertNull(store.pending());
      assertEquals(1, stats().optInt("creates"));
    } finally {
      finish();
      fixture("normal");
    }
  }

  @Test
  public void nativePendingReceiptRemainsBlocked() throws Exception {
    fixture("pending-receipt");
    launch();
    try {
      NativeStore store = (NativeStore) field("store");
      store.remove("pending");
      click("发起新任务");
      node("native-test");
      text("任务内容", "NATIVE_PENDING_REQUEST");
      click("创建任务");
      Thread.sleep(800);
      click("核查原请求");
      node("原请求已记录，结果待确认，请查看会话列表。");
      assertNotNull(store.pending());
      assertEquals(1, stats().optInt("creates"));
      click("关闭");
      Thread.sleep(300);
      click("发起新任务");
      click("核查原请求");
      node("原请求已记录，结果待确认，请查看会话列表。");
      assertEquals(1, stats().optInt("creates"));
      store.remove("pending");
    } finally {
      finish();
      fixture("normal");
    }
  }

  @Test
  public void nativeActivityAndEncryptedDraftRecovery() throws Exception {
    fixture("normal");
    launch();
    try {
      click("发起新任务");
      node("native-test");
      text("任务内容", "原生草稿恢复 🧩");
      NativeStore store = (NativeStore) field("store");
      assertEquals("原生草稿恢复 🧩", store.get("taskDraft"));
      assertFalse(store.get("cookie").contains("happy_core="));
      Instrumentation.ActivityMonitor monitor =
          instrumentation.addMonitor(MainActivity.class.getName(), null, false);
      instrumentation.runOnMainSync(() -> activity.recreate());
      activity = (MainActivity) monitor.waitForActivityWithTimeout(15000);
      instrumentation.removeMonitor(monitor);
      assertNotNull(activity);
      node("开发机在线");
      click("发起新任务");
      node("原生草稿恢复 🧩");
      store.remove("taskDraft");
    } finally {
      finish();
    }
  }

  @Test
  public void nativeFilesPdfMalformedAndText() throws Exception {
    fixture("normal");
    launch();
    try {
      String directory = InstrumentationRegistry.getArguments().getString("workDirectory");
      click("文件");
      node("打开目录");
      text("工作目录", directory + "/tests/fixtures");
      click("打开目录");
      call("preview", new Class[] {String.class}, directory + "/tests/fixtures/android-smoke.pdf");
      node("1 / 1");
      click("关闭");
      Thread.sleep(350);
      call("preview", new Class[] {String.class}, directory + "/tests/fixtures/unreadable.pdf");
      node("PDF 页面不可读取");
      click("关闭");
      Thread.sleep(400);
      for (File file : activity.getCacheDir().listFiles())
        assertFalse(file.getName().startsWith("native-pdf-"));
      call("preview", new Class[] {String.class}, directory + "/README.md");
      node("文本预览");
      click("关闭");
    } finally {
      finish();
    }
  }

  @Test
  public void nativeBrowserAndApprovalUseNativeSheets() throws Exception {
    fixture("normal");
    launch();
    try {
      click("桌面");
      click("浏览器标签页");
      click("Native isolated browser");
      Thread.sleep(500);
      instrumentation.runOnMainSync(() -> noWebView(activity.getWindow().getDecorView()));
      click("关闭");
      Thread.sleep(350);
      click("待确认操作");
      node("native-test-operation\n{\"readOnly\":true}");
      click("拒绝");
      Thread.sleep(500);
      click("待确认操作");
      node("当前没有待确认操作");
      click("关闭");
    } finally {
      finish();
    }
  }

  @Test
  public void nativeSlowPreviewCancelsWhenClosed() throws Exception {
    fixture("normal");
    launch();
    try {
      call("preview", new Class[] {String.class}, "native-slow-preview");
      node("加载中…");
      Thread.sleep(350);
      click("关闭");
      java.util.concurrent.ThreadPoolExecutor pool =
          (java.util.concurrent.ThreadPoolExecutor) field("workers");
      long end = System.currentTimeMillis() + 5000;
      while (pool.getActiveCount() != 0 && System.currentTimeMillis() < end) Thread.sleep(100);
      assertEquals("Closed preview download must free the worker", 0, pool.getActiveCount());
      for (File file : activity.getCacheDir().listFiles())
        assertFalse(file.getName().startsWith("native-pdf-"));
      click("刷新");
      node("开发机在线");
    } finally {
      finish();
    }
  }

  @Test
  public void nativeNetworkErrorsAndRecoveryAreActionable() throws Exception {
    fixture("normal");
    launch();
    try {
      fixture("expired");
      click("刷新");
      node("需要配对");
      click("设置");
      node("工作台配对");
      fixture("malformed");
      click("刷新");
      node("连接失败 · 重试");
      fixture("normal");
      click("刷新");
      node("开发机在线");
    } finally {
      finish();
      fixture("normal");
    }
  }

  private int visibleDesktopPixel(NativeDesktopView view) throws Exception {
    int[] location = new int[2];
    instrumentation.runOnMainSync(() -> view.getLocationOnScreen(location));
    float density = activity.getResources().getDisplayMetrics().density;
    android.graphics.Bitmap screenshot = instrumentation.getUiAutomation().takeScreenshot();
    assertNotNull("Compositor screenshot", screenshot);
    try {
      return screenshot.getPixel(
              location[0] + Math.round(170 * density), location[1] + Math.round(100 * density))
          & 0xffffff;
    } finally {
      screenshot.recycle();
    }
  }

  @Test
  public void nativeDesktopActualPixelsInputResizeAndReconnect() throws Exception {
    fixture("normal");
    launch();
    try {
      click("桌面");
      click("开发机实时桌面");
      node("实时连接 · desktop");
      Object desktop = field("desktop");
      Field source = desktop.getClass().getDeclaredField("rfb");
      source.setAccessible(true);
      RfbClient client = (RfbClient) source.get(desktop);
      assertEquals(3440, client.width());
      assertEquals(1440, client.height());
      Field fullLease = desktop.getClass().getDeclaredField("lease");
      fullLease.setAccessible(true);
      String preservedLease = (String) fullLease.get(desktop);
      click("全屏");
      node("退出全屏");
      Field fullViewport = desktop.getClass().getDeclaredField("viewport");
      fullViewport.setAccessible(true);
      NativeDesktopView expanded = (NativeDesktopView) fullViewport.get(desktop);
      assertTrue("Fullscreen expands the native viewport", expanded.getHeight() > 1500);
      assertSame(client, source.get(desktop));
      assertEquals(preservedLease, fullLease.get(desktop));
      click("输入");
      node("填入原始输入框");
      click("输入");
      click("退出全屏");
      node("全屏");
      assertSame(client, source.get(desktop));
      click("全屏");
      instrumentation.runOnMainSync(
          () ->
              activity.setRequestedOrientation(
                  android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE));
      Thread.sleep(400);
      assertTrue(
          "Fullscreen follows landscape dimensions", expanded.getWidth() > expanded.getHeight());
      call("back", new Class[] {});
      instrumentation.runOnMainSync(
          () ->
              activity.setRequestedOrientation(
                  android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT));
      Thread.sleep(400);
      node("全屏");
      assertSame(
          "Back exits fullscreen without ending desktop session", client, source.get(desktop));
      int before = client.pixel(400, 360);
      client.pointer(400, 360, 1);
      client.pointer(400, 360, 0);
      client.pointer(800, 600, 0);
      long end = System.currentTimeMillis() + 5000;
      while (client.pixel(400, 360) == before && System.currentTimeMillis() < end) Thread.sleep(50);
      assertNotEquals(before, client.pixel(400, 360));
      instrumentation.runOnMainSync(
          () -> {
            expanded.requestFocus();
            android.view.ViewParent parent = expanded.getParent();
            while (parent instanceof View) {
              if (parent instanceof ScrollView) {
                ((ScrollView) parent).scrollTo(0, 0);
                break;
              }
              parent = parent.getParent();
            }
            expanded.position(130, 200, 1);
          });
      Thread.sleep(500);
      assertEquals(
          "Actual compositor pixels match committed RFB image",
          client.pixel(300, 300) & 0xffffff,
          visibleDesktopPixel(expanded));
      Field viewport = desktop.getClass().getDeclaredField("viewport");
      viewport.setAccessible(true);
      NativeDesktopView view = (NativeDesktopView) viewport.get(desktop);
      instrumentation.runOnMainSync(
          () -> {
            view.position(130, 200, 1);
            view.fit();
            view.fit();
            activity.setRequestedOrientation(
                android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
          });
      Thread.sleep(500);
      assertEquals(3440, client.width());
      instrumentation.runOnMainSync(
          () ->
              activity.setRequestedOrientation(
                  android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT));
      Thread.sleep(31000);
      assertSame(
          "Idle desktop stays connected through native WebSocket heartbeats",
          client,
          source.get(desktop));
      Field leaseField = desktop.getClass().getDeclaredField("lease");
      leaseField.setAccessible(true);
      String originalLease = (String) leaseField.get(desktop);
      Field channelField = RfbClient.class.getDeclaredField("socket");
      channelField.setAccessible(true);
      ((NativeSocket) channelField.get(client)).close();
      long recoveryEnd = System.currentTimeMillis() + 15000;
      RfbClient replacement = client;
      while (System.currentTimeMillis() < recoveryEnd) {
        replacement = (RfbClient) source.get(desktop);
        if (replacement != client && replacement.width() == 3440) break;
        Thread.sleep(100);
      }
      assertNotSame("Disconnected socket must be replaced", client, replacement);
      assertEquals(
          "Reconnect must retain the exact session lease", originalLease, leaseField.get(desktop));
      node("实时连接 · desktop");
      click("关闭");
      Thread.sleep(400);
      assertNull("Closed view must release its session", field("desktop"));
    } finally {
      finish();
    }
  }

  @Test
  public void nativeDesktopAndSheetPerformance() throws Exception {
    fixture("normal");
    launch();
    try {
      click("桌面");
      click("开发机实时桌面");
      node("实时连接 · desktop");
      Object desktop = field("desktop");
      Field source = desktop.getClass().getDeclaredField("rfb");
      source.setAccessible(true);
      RfbClient client = (RfbClient) source.get(desktop);
      Field viewport = desktop.getClass().getDeclaredField("viewport");
      viewport.setAccessible(true);
      NativeDesktopView view = (NativeDesktopView) viewport.get(desktop);
      instrumentation.runOnMainSync(() -> view.position(130, 200, 1));
      Thread.sleep(1000);
      long start = System.nanoTime(),
          frames = view.presentedFrames(),
          decodedStart = client.frames();
      for (int i = 0; i < 14; i++) {
        if (i == 4) command("dumpsys gfxinfo com.tars.agentremote reset", null);
        call(
            "choice",
            new Class[] {String.class, List.class, java.util.function.Consumer.class},
            "原生动画验收",
            Arrays.asList("模型一", "模型二"),
            (java.util.function.Consumer<String>) value -> {});
        Thread.sleep(450);
        click("取消");
        Thread.sleep(350);
      }
      double seconds = (System.nanoTime() - start) / 1e9;
      double fps = (view.presentedFrames() - frames) / seconds;
      command("dumpsys gfxinfo com.tars.agentremote framestats", "native-animation-framestats.txt");
      try (FileOutputStream output =
          new FileOutputStream(new File(activity.getFilesDir(), "native-desktop-fps.txt"))) {
        output.write(
            ("{\"fps\":"
                    + fps
                    + ",\"seconds\":"
                    + seconds
                    + ",\"decodedFps\":"
                    + ((client.frames() - decodedStart) / seconds)
                    + "}")
                .getBytes(java.nio.charset.StandardCharsets.UTF_8));
      }
      assertTrue("Native desktop update FPS: " + fps, fps >= 8);
      instrumentation.runOnMainSync(() -> noWebView(activity.getWindow().getDecorView()));
      click("关闭");
    } finally {
      finish();
    }
  }

  @Test
  public void nativeDesktopSustainedUpdates() throws Exception {
    fixture("normal");
    launch();
    try {
      click("桌面");
      click("开发机实时桌面");
      node("实时连接 · desktop");
      Object desktop = field("desktop");
      Field target = desktop.getClass().getDeclaredField("viewport");
      target.setAccessible(true);
      NativeDesktopView view = (NativeDesktopView) target.get(desktop);
      instrumentation.runOnMainSync(() -> view.position(130, 200, 1));
      Thread.sleep(1000);
      long before = view.presentedFrames(), start = System.nanoTime();
      Runtime runtime = Runtime.getRuntime();
      long heap = runtime.totalMemory() - runtime.freeMemory();
      int previousPixel = -1, visibleChanges = 0;
      for (int sample = 0; sample < 6; sample++) {
        Thread.sleep(20000);
        int pixel = visibleDesktopPixel(view);
        if (previousPixel != -1 && pixel != previousPixel) visibleChanges++;
        previousPixel = pixel;
      }
      assertTrue("Sustained compositor pixels must visibly change", visibleChanges >= 3);
      double seconds = (System.nanoTime() - start) / 1e9,
          fps = (view.presentedFrames() - before) / seconds;
      long growth = runtime.totalMemory() - runtime.freeMemory() - heap;
      assertTrue("Native presented FPS " + fps, fps >= 8);
      assertTrue("Native paint stall " + view.maxPaintGap(), view.maxPaintGap() < 1500);
      assertTrue("Native heap growth " + growth, growth < 64 * 1024 * 1024);
      String report =
          "{\"fps\":"
              + fps
              + ",\"seconds\":"
              + seconds
              + ",\"maxGapMs\":"
              + view.maxPaintGap()
              + ",\"heapGrowth\":"
              + growth
              + "}";
      try (FileOutputStream output =
          new FileOutputStream(new File(activity.getFilesDir(), "native-soak.txt"))) {
        output.write(report.getBytes(java.nio.charset.StandardCharsets.UTF_8));
      }
      click("关闭");
    } finally {
      finish();
    }
  }

  private void command(String command, String file) throws Exception {
    try (ParcelFileDescriptor fd = instrumentation.getUiAutomation().executeShellCommand(command);
        InputStream input = new ParcelFileDescriptor.AutoCloseInputStream(fd)) {
      byte[] bytes = input.readAllBytes();
      if (file != null)
        try (FileOutputStream output =
            new FileOutputStream(
                new File(instrumentation.getTargetContext().getFilesDir(), file))) {
          output.write(bytes);
        }
    }
  }
}
