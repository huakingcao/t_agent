package com.tars.agentremote;

import android.net.Uri;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.json.*;

/** All network and document work runs off the UI thread. No TLS bypass or raw model key. */
final class WorkspaceClient implements AutoCloseable {
  static final class Failure extends IOException {
    final int status;
    boolean taskNotStarted;

    Failure(int status, String message) {
      super(message);
      this.status = status;
    }
  }

  static final class Response {
    final byte[] bytes;
    final String type;

    Response(byte[] bytes, String type) {
      this.bytes = bytes;
      this.type = type;
    }
  }

  static final class Scope implements AutoCloseable {
    private final Set<HttpURLConnection> active = ConcurrentHashMap.newKeySet();
    volatile boolean closed;

    void add(HttpURLConnection connection) throws IOException {
      active.add(connection);
      if (closed) {
        connection.disconnect();
        throw new IOException("预览已关闭");
      }
    }

    void remove(HttpURLConnection connection) {
      active.remove(connection);
    }

    public void close() {
      closed = true;
      for (HttpURLConnection connection : active) connection.disconnect();
      active.clear();
    }
  }

  final String endpoint;
  final NativeStore store;
  private final Set<HttpURLConnection> connections = ConcurrentHashMap.newKeySet();
  private volatile boolean closed;

  WorkspaceClient(String endpoint, NativeStore store) {
    this.endpoint = endpoint;
    this.store = store;
  }

  static String query(String value) {
    return Uri.encode(value);
  }

  Object json(String path, JSONObject payload) throws Exception {
    byte[] bytes = request(path, payload, null, 8 * 1024 * 1024).bytes;
    try {
      Object value = new JSONTokener(new String(bytes, StandardCharsets.UTF_8)).nextValue();
      if (!(value instanceof JSONObject) && !(value instanceof JSONArray))
        throw new JSONException("Expected structured response");
      return value;
    } catch (JSONException invalid) {
      throw new Failure(0, "开发机返回了无效数据，请刷新重试；未自动重发任务");
    }
  }

  Object recovery(String path, JSONObject payload, String token) throws Exception {
    return new JSONTokener(
            new String(
                request("control/api/" + path, payload, token, 65536).bytes,
                StandardCharsets.UTF_8))
        .nextValue();
  }

  void pair(String token) throws Exception {
    try {
      request("api/login", new JSONObject().put("token", token), null, 65536);
    } catch (Failure error) {
      if (error.status != 0 && error.status != 502 && error.status != 503 && error.status != 504)
        throw error;
      JSONObject service = (JSONObject) recovery("status", null, token);
      if (!service.optBoolean("ok"))
        recovery(
            "restart",
            new JSONObject()
                .put("requestId", java.util.UUID.randomUUID().toString())
                .put("reason", "manual"),
            token);
      Thread.sleep(1500);
      request("api/login", new JSONObject().put("token", token), null, 65536);
    }
  }

  Response request(String path, JSONObject payload, String bearer, int maxBytes) throws Exception {
    return request(path, payload, bearer, maxBytes, null);
  }

  Response request(String path, JSONObject payload, String bearer, int maxBytes, Scope scope)
      throws Exception {
    if (closed) throw new Failure(0, "连接已关闭");
    if (path.startsWith("/") || path.contains("\r") || path.contains("\n"))
      throw new Failure(0, "请求地址无效");
    HttpURLConnection connection = (HttpURLConnection) new URL(endpoint + path).openConnection();
    connections.add(connection);
    try {
      if (closed) throw new Failure(0, "连接已关闭");
      if (scope != null) scope.add(connection);
      connection.setInstanceFollowRedirects(false);
      connection.setConnectTimeout(10000);
      connection.setReadTimeout(payload == null ? 20000 : 120000);
      connection.setRequestProperty("Accept", "application/json");
      String cookie = store.cookie();
      if (!cookie.isEmpty()) connection.setRequestProperty("Cookie", cookie);
      if (bearer != null) connection.setRequestProperty("Authorization", "Bearer " + bearer);
      if (payload != null) {
        connection.setRequestMethod("POST");
        connection.setRequestProperty("Content-Type", "application/json");
        connection.setDoOutput(true);
        byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
        connection.setFixedLengthStreamingMode(bytes.length);
        try (OutputStream stream = connection.getOutputStream()) {
          stream.write(bytes);
        }
      }
      int status = connection.getResponseCode();
      byte[] bytes;
      try (InputStream input =
          status >= 200 && status < 300
              ? connection.getInputStream()
              : connection.getErrorStream()) {
        bytes = read(input, status >= 200 && status < 300 ? maxBytes : 8192);
      }
      if (status < 200 || status >= 300) {
        String message = status == 401 ? "配对已过期，请重新连接开发机" : "开发机请求失败（" + status + "）";
        boolean taskNotStarted = false;
        try {
          JSONObject failure = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
          taskNotStarted = failure.optBoolean("taskNotStarted");
          message = failure.optString("error", message);
        } catch (Exception ignored) {
        }
        Failure failure = new Failure(status, message);
        failure.taskNotStarted = taskNotStarted;
        throw failure;
      }
      if (path.equals("api/login")) {
        String header = connection.getHeaderField("Set-Cookie");
        if (header == null || !header.startsWith("happy_core=")) throw new Failure(0, "配对响应无效");
        store.cookie(header.split(";", 2)[0]);
      }
      return new Response(
          bytes,
          connection.getContentType() == null
              ? "application/octet-stream"
              : connection.getContentType());
    } catch (Failure error) {
      throw error;
    } catch (IOException error) {
      throw new Failure(0, "无法连接开发机，请检查 Tailscale；未自动重发任务");
    } finally {
      connections.remove(connection);
      if (scope != null) scope.remove(connection);
      connection.disconnect();
    }
  }

  static byte[] read(InputStream input, int limit) throws IOException {
    if (input == null) return new byte[0];
    ByteArrayOutputStream output = new ByteArrayOutputStream();
    byte[] buffer = new byte[16384];
    int size;
    while ((size = input.read(buffer)) != -1) {
      if (output.size() + size > limit) throw new IOException("数据超过客户端安全上限");
      output.write(buffer, 0, size);
    }
    return output.toByteArray();
  }

  @Override
  public void close() {
    closed = true;
    for (HttpURLConnection connection : connections) connection.disconnect();
    connections.clear();
  }
}
