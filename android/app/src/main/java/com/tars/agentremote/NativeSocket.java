package com.tars.agentremote;

import android.content.Context;
import android.util.Base64;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import javax.net.ssl.*;

/** Bounded RFC 6455 binary transport, with verified TLS and HTTP CONNECT proxy support. */
final class NativeSocket extends InputStream {
  private Socket socket;
  private InputStream input;
  private OutputStream output;
  private final SecureRandom random = new SecureRandom();
  private long remaining;
  private int opcode;
  private long received;

  long received() {
    return received;
  }

  private boolean fragmented;
  private volatile boolean closed;
  private java.util.concurrent.ScheduledExecutorService heartbeat;

  NativeSocket(Context context, String endpoint, String lease, String cookie) throws Exception {
    try {
      URI base = new URI(endpoint);
      boolean tls = "https".equals(base.getScheme());
      String host = base.getHost();
      int port = base.getPort() < 0 ? (tls ? 443 : 80) : base.getPort();
      String proxy = null;
      int proxyPort = -1;
      if (!host.equals("127.0.0.1") && !host.equals("localhost")) {
        ProxySelector selector = ProxySelector.getDefault();
        java.util.List<java.net.Proxy> routes = selector == null ? null : selector.select(base);
        if (routes != null && !routes.isEmpty()) {
          java.net.Proxy route = routes.get(0);
          if (route.type() == java.net.Proxy.Type.HTTP
              && route.address() instanceof InetSocketAddress) {
            InetSocketAddress address = (InetSocketAddress) route.address();
            proxy = address.getHostString();
            proxyPort = address.getPort();
          } else if (route.type() != java.net.Proxy.Type.DIRECT) {
            throw new IOException("请使用 HTTP CONNECT 代理或直连工作机");
          }
        }
      }
      socket = new Socket();
      socket.connect(
          new InetSocketAddress(proxy == null ? host : proxy, proxy == null ? port : proxyPort),
          10000);
      socket.setSoTimeout(30000);
      socket.setTcpNoDelay(true);
      input = new BufferedInputStream(socket.getInputStream(), 64 * 1024);
      output = socket.getOutputStream();
      if (proxy != null) {
        output.write(
            ("CONNECT "
                    + host
                    + ":"
                    + port
                    + " HTTP/1.1\r\nHost: "
                    + host
                    + ":"
                    + port
                    + "\r\n\r\n")
                .getBytes(StandardCharsets.US_ASCII));
        output.flush();
        String status = line();
        if (!status.contains(" 200 ")) throw new IOException("远程代理连接失败");
        headers();
      }
      if (tls) {
        SSLSocket secure =
            (SSLSocket)
                ((SSLSocketFactory) SSLSocketFactory.getDefault())
                    .createSocket(socket, host, port, true);
        SSLParameters parameters = secure.getSSLParameters();
        parameters.setEndpointIdentificationAlgorithm("HTTPS");
        secure.setSSLParameters(parameters);
        secure.startHandshake();
        socket = secure;
        input = new BufferedInputStream(socket.getInputStream(), 64 * 1024);
        output = socket.getOutputStream();
      }
      String authority = host + (base.getPort() < 0 ? "" : ":" + port);
      byte[] nonce = new byte[16];
      random.nextBytes(nonce);
      String key = Base64.encodeToString(nonce, Base64.NO_WRAP);
      output.write(
          ("GET "
                  + base.getPath()
                  + "api/remote/socket?lease="
                  + WorkspaceClient.query(lease)
                  + " HTTP/1.1\r\nHost: "
                  + authority
                  + "\r\nOrigin: "
                  + base.getScheme()
                  + "://"
                  + authority
                  + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: "
                  + key
                  + "\r\nSec-WebSocket-Version: 13\r\nCookie: "
                  + cookie
                  + "\r\n\r\n")
              .getBytes(StandardCharsets.US_ASCII));
      output.flush();
      if (!line().contains(" 101 ")) throw new IOException("远程连接租约已失效，请重新打开当前会话");
      String accept = null;
      for (String header : headers()) {
        int separator = header.indexOf(':');
        if (separator > 0
            && header.substring(0, separator).equalsIgnoreCase("Sec-WebSocket-Accept"))
          accept = header.substring(separator + 1).trim();
      }
      String expected =
          Base64.encodeToString(
              MessageDigest.getInstance("SHA-1")
                  .digest(
                      (key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
                          .getBytes(StandardCharsets.US_ASCII)),
              Base64.NO_WRAP);
      if (!expected.equals(accept)) throw new IOException("远程握手校验失败");
      heartbeat =
          java.util.concurrent.Executors.newSingleThreadScheduledExecutor(
              r -> {
                Thread thread = new Thread(r, "tars-websocket-heartbeat");
                thread.setDaemon(true);
                return thread;
              });
      heartbeat.scheduleWithFixedDelay(
          () -> {
            try {
              frame(9, new byte[0]);
            } catch (IOException error) {
              close();
            }
          },
          10,
          10,
          java.util.concurrent.TimeUnit.SECONDS);
    } catch (Exception error) {
      close();
      throw error;
    }
  }

  private String line() throws IOException {
    ByteArrayOutputStream buffer = new ByteArrayOutputStream();
    for (int i = 0; i < 8192; i++) {
      int value = input.read();
      if (value < 0) throw new EOFException();
      if (value == 10) return buffer.toString("US-ASCII").replace("\r", "");
      buffer.write(value);
    }
    throw new IOException("远程响应头过长");
  }

  private java.util.List<String> headers() throws IOException {
    java.util.List<String> values = new java.util.ArrayList<>();
    int total = 0;
    for (; ; ) {
      String header = line();
      if (header.isEmpty()) return values;
      total += header.length();
      if (total > 32768) throw new IOException("远程响应头过长");
      values.add(header);
    }
  }

  synchronized void send(byte[] data) throws IOException {
    frame(2, data);
  }

  private synchronized void frame(int type, byte[] data) throws IOException {
    if (closed) throw new EOFException();
    if (data.length > 4 * 1024 * 1024) throw new IOException("远程输入过大");
    ByteArrayOutputStream header = new ByteArrayOutputStream();
    header.write(128 | type);
    int length = data.length;
    if (length < 126) header.write(128 | length);
    else if (length <= 65535) {
      header.write(128 | 126);
      header.write(length >> 8);
      header.write(length);
    } else {
      header.write(128 | 127);
      for (int i = 7; i >= 0; i--) header.write((int) ((long) length >> (i * 8)));
    }
    byte[] mask = new byte[4];
    random.nextBytes(mask);
    header.write(mask);
    byte[] encoded = data.clone();
    for (int i = 0; i < length; i++) encoded[i] ^= mask[i % 4];
    header.write(encoded);
    output.write(header.toByteArray());
    output.flush();
  }

  private int byteValue() throws IOException {
    int value = input.read();
    if (value < 0) throw new EOFException();
    return value;
  }

  private void next() throws IOException {
    while (remaining == 0) {
      int first = byteValue(), second = byteValue();
      boolean fin = (first & 128) != 0;
      int type = first & 15;
      if ((first & 112) != 0 || (second & 128) != 0) throw new IOException("远程帧格式错误");
      long size = second & 127;
      if (size == 126) size = (byteValue() << 8) | byteValue();
      else if (size == 127) {
        size = 0;
        for (int i = 0; i < 8; i++) size = (size << 8) | byteValue();
      }
      if (size < 0 || size > 8 * 1024 * 1024) throw new IOException("远程帧超过上限");
      if (type >= 8) {
        if (!fin || size > 125) throw new IOException("远程控制帧错误");
        byte[] data = new byte[(int) size];
        new DataInputStream(input).readFully(data);
        if (type == 8) throw new EOFException("远程连接已关闭");
        if (type == 9) frame(10, data);
        else if (type != 10) throw new IOException("未知控制帧");
        continue;
      }
      if (type == 2) {
        if (fragmented) throw new IOException("远程分帧错误");
        opcode = type;
        fragmented = !fin;
      } else if (type == 0 && fragmented) {
        if (fin) fragmented = false;
      } else throw new IOException("远程只接受二进制画面");
      remaining = size;
    }
  }

  @Override
  public int read() throws IOException {
    next();
    int value = byteValue();
    remaining--;
    received++;
    return value;
  }

  @Override
  public int read(byte[] buffer, int offset, int length) throws IOException {
    if (length == 0) return 0;
    next();
    int count = input.read(buffer, offset, (int) Math.min(length, remaining));
    if (count < 0) throw new EOFException();
    remaining -= count;
    received += count;
    return count;
  }

  @Override
  public void close() {
    closed = true;
    if (heartbeat != null) heartbeat.shutdownNow();
    try {
      if (socket != null) socket.close();
    } catch (IOException ignored) {
    }
  }
}
