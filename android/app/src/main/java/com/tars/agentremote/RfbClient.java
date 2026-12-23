package com.tars.agentremote;

import android.content.Context;
import android.graphics.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.zip.Inflater;
import javax.crypto.Cipher;
import javax.crypto.spec.SecretKeySpec;

/** Native RFB 3.8. Raw, CopyRect, Hextile and Zlib decoding on a dedicated reader. */
final class RfbClient implements AutoCloseable {
  interface Listener {
    void frame();

    void failed(String message);
  }

  private final Object lock = new Object();
  private final Listener listener;
  private volatile NativeSocket socket;
  private volatile boolean closed;
  private int width, height;
  private int[] pixels, committed;
  private long frames;
  private volatile boolean finishedHandshake;
  final RemoteQuality quality = new RemoteQuality();
  private int pixelBytes = 4, appliedProfile;

  RfbClient(Listener listener) {
    this.listener = listener;
  }

  void connect(Context context, String endpoint, String lease, String cookie, String password) {
    Thread thread =
        new Thread(
            () -> {
              Inflater inflater = new Inflater();
              try {
                NativeSocket channel = new NativeSocket(context, endpoint, lease, cookie);
                socket = channel;
                if (closed) {
                  channel.close();
                  return;
                }
                DataInputStream input = new DataInputStream(channel);
                byte[] protocol = new byte[12];
                input.readFully(protocol);
                String version = new String(protocol, StandardCharsets.US_ASCII);
                if (!version.startsWith("RFB 003.")) throw new IOException("桌面协议不受支持");
                int minor = Integer.parseInt(version.substring(8, 11));
                if (minor < 7) throw new IOException("VNC 服务需要启用 RFB 3.7 或更新协议");
                channel.send("RFB 003.008\n".getBytes(StandardCharsets.US_ASCII));
                int count = input.readUnsignedByte();
                if (count == 0) throw new IOException("VNC 认证不可用");
                byte[] methods = new byte[count];
                input.readFully(methods);
                boolean vnc = false;
                for (byte method : methods) if (method == 2) vnc = true;
                if (!vnc) throw new IOException("VNC 服务未提供密码认证");
                channel.send(new byte[] {2});
                byte[] challenge = new byte[16];
                input.readFully(challenge);
                byte[] key = new byte[8], pass = password.getBytes(StandardCharsets.ISO_8859_1);
                for (int i = 0; i < Math.min(8, pass.length); i++)
                  key[i] = (byte) (Integer.reverse(pass[i] & 255) >>> 24);
                Cipher cipher = Cipher.getInstance("DES/ECB/NoPadding");
                cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "DES"));
                channel.send(cipher.doFinal(challenge));
                Arrays.fill(key, (byte) 0);
                Arrays.fill(pass, (byte) 0);
                if (input.readInt() != 0) throw new IOException("VNC 密码认证失败");
                channel.send(new byte[] {1});
                int w = input.readUnsignedShort(), h = input.readUnsignedShort();
                byte[] format = new byte[16];
                input.readFully(format);
                int nameLength = input.readInt();
                if (nameLength < 0 || nameLength > 65536) throw new IOException("桌面名称过长");
                byte[] name = new byte[nameLength];
                input.readFully(name);
                resize(w, h);
                configure(channel);
                finishedHandshake = true;
                request(false);
                while (!closed) {
                  int type = input.readUnsignedByte();
                  if (type == 0) {
                    long updateStart = android.os.SystemClock.elapsedRealtime(),
                        startBytes = channel.received();
                    input.readUnsignedByte();
                    int rectangles = input.readUnsignedShort();
                    boolean changed = false;
                    java.util.List<int[]> dirty = new java.util.ArrayList<>();
                    for (int i = 0; i < rectangles; i++) {
                      int x = input.readUnsignedShort(),
                          y = input.readUnsignedShort(),
                          rw = input.readUnsignedShort(),
                          rh = input.readUnsignedShort(),
                          encoding = input.readInt();
                      if (encoding == -224) break;
                      if (encoding == -223) {
                        resize(rw, rh);
                        dirty.clear();
                        continue;
                      }
                      check(x, y, rw, rh);
                      if (encoding == 0) raw(input, x, y, rw, rh);
                      else if (encoding == 1) {
                        int sx = input.readUnsignedShort(), sy = input.readUnsignedShort();
                        copy(x, y, rw, rh, sx, sy);
                      } else if (encoding == 5) hextile(input, x, y, rw, rh);
                      else if (encoding == 6) {
                        int length = input.readInt();
                        if (length < 0 || length > 32 * 1024 * 1024)
                          throw new IOException("桌面压缩块过大");
                        byte[] compressed = new byte[length];
                        input.readFully(compressed);
                        int expected = Math.multiplyExact(Math.multiplyExact(rw, rh), pixelBytes);
                        byte[] decoded = new byte[expected];
                        if (inflater.finished()) inflater.reset();
                        inflater.setInput(compressed);
                        int at = 0;
                        while (at < expected) {
                          int n = inflater.inflate(decoded, at, expected - at);
                          if (n == 0) throw new IOException("桌面压缩数据不完整");
                          at += n;
                        }
                        if (inflater.getRemaining() != 0) {
                          byte[] padding = new byte[16];
                          while (!inflater.needsInput() && inflater.inflate(padding) > 0)
                            throw new IOException("桌面压缩数据超出矩形");
                        }
                        raw(new DataInputStream(new ByteArrayInputStream(decoded)), x, y, rw, rh);
                      } else throw new IOException("不支持的桌面编码：" + encoding);
                      dirty.add(new int[] {x, y, rw, rh});
                      changed = true;
                    }
                    if (changed) {
                      synchronized (lock) {
                        for (int[] rect : dirty)
                          for (int row = 0; row < rect[3]; row++) {
                            int offset = (rect[1] + row) * width + rect[0];
                            System.arraycopy(pixels, offset, committed, offset, rect[2]);
                          }
                        frames++;
                      }
                      listener.frame();
                    }
                    quality.sample(
                        channel.received() - startBytes,
                        android.os.SystemClock.elapsedRealtime() - updateStart);
                    boolean reconfigure = appliedProfile != quality.active();
                    if (reconfigure) configure(channel);
                    long delay =
                        quality.interval()
                            - (android.os.SystemClock.elapsedRealtime() - updateStart);
                    if (delay > 0) Thread.sleep(delay);
                    request(!reconfigure);
                  } else if (type == 2) {
                    /* bell */
                  } else if (type == 3) {
                    input.skipBytes(3);
                    int n = input.readInt();
                    if (n < 0 || n > 1024 * 1024) throw new IOException("桌面剪贴板过大");
                    byte[] ignored = new byte[n];
                    input.readFully(ignored);
                  } else throw new IOException("未知桌面消息：" + type);
                }
              } catch (Exception error) {
                if (!closed)
                  listener.failed(error.getMessage() == null ? "桌面连接中断" : error.getMessage());
              } finally {
                inflater.end();
                NativeSocket channel = socket;
                if (channel != null) channel.close();
              }
            },
            "tars-native-rfb");
    thread.start();
  }

  private void configure(NativeSocket channel) throws IOException {
    appliedProfile = quality.active();
    pixelBytes = quality.bpp() / 8;
    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
    DataOutputStream out = new DataOutputStream(bytes);
    out.writeInt(0);
    out.writeByte(pixelBytes * 8);
    out.writeByte(pixelBytes == 2 ? 16 : 24);
    out.writeByte(0);
    out.writeByte(1);
    out.writeShort(pixelBytes == 2 ? 31 : 255);
    out.writeShort(pixelBytes == 2 ? 63 : 255);
    out.writeShort(pixelBytes == 2 ? 31 : 255);
    out.writeByte(pixelBytes == 2 ? 11 : 16);
    out.writeByte(pixelBytes == 2 ? 5 : 8);
    out.writeByte(0);
    out.write(new byte[3]);
    channel.send(bytes.toByteArray());
    bytes.reset();
    int[] encodings = {6, 5, 1, 0, -223, -224, -256 + quality.compression()};
    out.writeByte(2);
    out.writeByte(0);
    out.writeShort(encodings.length);
    for (int value : encodings) out.writeInt(value);
    channel.send(bytes.toByteArray());
  }

  private void resize(int w, int h) throws IOException {
    if (w <= 0 || h <= 0 || (long) w * h > 16 * 1024 * 1024) throw new IOException("桌面尺寸超过客户端上限");
    if ((long) w * h * 12 > Runtime.getRuntime().maxMemory() * .65)
      throw new IOException("工作机画面超过手机内存预算，请降低分辨率");
    synchronized (lock) {
      width = w;
      height = h;
      pixels = new int[w * h];
      committed = new int[w * h];
      Arrays.fill(pixels, 0xffedf0f5);
      Arrays.fill(committed, 0xffedf0f5);
    }
  }

  private void check(int x, int y, int w, int h) throws IOException {
    if (w <= 0 || h <= 0 || x + w > width || y + h > height) throw new IOException("桌面矩形越界");
  }

  private int color(DataInputStream input) throws IOException {
    if (pixelBytes == 2) {
      int value = input.readUnsignedByte() | (input.readUnsignedByte() << 8);
      int r = (value >> 11) & 31, g = (value >> 5) & 63, b = value & 31;
      return 0xff000000 | ((r * 255 / 31) << 16) | ((g * 255 / 63) << 8) | (b * 255 / 31);
    }
    int b = input.readUnsignedByte(), g = input.readUnsignedByte(), r = input.readUnsignedByte();
    input.readUnsignedByte();
    return 0xff000000 | r << 16 | g << 8 | b;
  }

  private void raw(DataInputStream input, int x, int y, int w, int h) throws IOException {
    int[] row = new int[w];
    for (int dy = 0; dy < h; dy++) {
      for (int dx = 0; dx < w; dx++) row[dx] = color(input);
      synchronized (lock) {
        System.arraycopy(row, 0, pixels, (y + dy) * width + x, w);
      }
    }
  }

  private void fill(int x, int y, int w, int h, int color) {
    synchronized (lock) {
      for (int dy = 0; dy < h; dy++)
        Arrays.fill(pixels, (y + dy) * width + x, (y + dy) * width + x + w, color);
    }
  }

  private void copy(int x, int y, int w, int h, int sx, int sy) throws IOException {
    check(sx, sy, w, h);
    synchronized (lock) {
      for (int dy = y > sy ? h - 1 : 0; y > sy ? dy >= 0 : dy < h; dy += y > sy ? -1 : 1)
        System.arraycopy(pixels, (sy + dy) * width + sx, pixels, (y + dy) * width + x, w);
    }
  }

  private void hextile(DataInputStream input, int x, int y, int w, int h) throws IOException {
    int bg = 0, fg = 0;
    for (int ty = 0; ty < h; ty += 16)
      for (int tx = 0; tx < w; tx += 16) {
        int tw = Math.min(16, w - tx), th = Math.min(16, h - ty), mask = input.readUnsignedByte();
        if ((mask & 1) != 0) {
          raw(input, x + tx, y + ty, tw, th);
          continue;
        }
        if ((mask & 2) != 0) bg = color(input);
        if ((mask & 4) != 0) fg = color(input);
        fill(x + tx, y + ty, tw, th, bg);
        if ((mask & 8) != 0) {
          int n = input.readUnsignedByte();
          for (int i = 0; i < n; i++) {
            int c = (mask & 16) != 0 ? color(input) : fg,
                xy = input.readUnsignedByte(),
                wh = input.readUnsignedByte(),
                rx = xy >> 4,
                ry = xy & 15,
                rw = (wh >> 4) + 1,
                rh = (wh & 15) + 1;
            if (rx + rw > tw || ry + rh > th) throw new IOException("桌面分块越界");
            fill(x + tx + rx, y + ty + ry, rw, rh, c);
          }
        }
      }
  }

  private void request(boolean incremental) throws IOException {
    NativeSocket channel = socket;
    if (channel == null) return;
    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
    DataOutputStream out = new DataOutputStream(bytes);
    out.writeByte(3);
    out.writeByte(incremental ? 1 : 0);
    out.writeShort(0);
    out.writeShort(0);
    out.writeShort(width);
    out.writeShort(height);
    channel.send(bytes.toByteArray());
  }

  int width() {
    synchronized (lock) {
      return width;
    }
  }

  int height() {
    synchronized (lock) {
      return height;
    }
  }

  long frames() {
    synchronized (lock) {
      return frames;
    }
  }

  long viewport(Bitmap target, int x, int y) {
    synchronized (lock) {
      if (committed == null) return frames;
      int w = Math.min(target.getWidth(), width - x), h = Math.min(target.getHeight(), height - y);
      if (w > 0 && h > 0) target.setPixels(committed, y * width + x, width, 0, 0, w, h);
      return frames;
    }
  }

  int pixel(int x, int y) {
    synchronized (lock) {
      return committed[y * width + x];
    }
  }

  void pointer(int x, int y, int buttons) throws IOException {
    if (!finishedHandshake || closed) throw new IOException("桌面尚未连接");
    x = Math.max(0, Math.min(width - 1, x));
    y = Math.max(0, Math.min(height - 1, y));
    socket.send(
        new byte[] {5, (byte) buttons, (byte) (x >> 8), (byte) x, (byte) (y >> 8), (byte) y});
  }

  void key(int code, boolean down) throws IOException {
    if (socket == null || closed) return;
    socket.send(
        new byte[] {
          4,
          (byte) (down ? 1 : 0),
          0,
          0,
          (byte) (code >> 24),
          (byte) (code >> 16),
          (byte) (code >> 8),
          (byte) code
        });
  }

  @Override
  public void close() {
    closed = true;
    NativeSocket channel = socket;
    if (channel != null) channel.close();
    synchronized (lock) {
      pixels = null;
      committed = null;
    }
  }
}
