package com.tars.agentremote;

import android.content.Context;
import android.graphics.*;
import android.view.*;
import java.util.concurrent.*;

/** Native raster Canvas producer; desktop uploads do not occupy the UI renderer's GL context. */
final class NativeDesktopView extends SurfaceView implements SurfaceHolder.Callback {
  private volatile RfbClient client;
  private final ExecutorService painter =
      Executors.newSingleThreadExecutor(r -> new Thread(r, "tars-desktop-surface"));
  private final java.util.concurrent.atomic.AtomicBoolean queued =
      new java.util.concurrent.atomic.AtomicBoolean();
  private final java.util.concurrent.atomic.AtomicBoolean dirty =
      new java.util.concurrent.atomic.AtomicBoolean();
  private volatile boolean ready, disposed;
  private volatile PaintState state;
  private volatile Runnable firstFrame;
  private RfbClient bitmapSource, presentedSource;

  private static final class PaintState {
    final RfbClient source;
    final float scale, x, y;
    final int width, height;

    PaintState(RfbClient source, float scale, float x, float y, int width, int height) {
      this.source = source;
      this.scale = scale;
      this.x = x;
      this.y = y;
      this.width = width;
      this.height = height;
    }
  }

  void firstFrame(Runnable callback) {
    firstFrame = callback;
  }

  @Override
  public void surfaceCreated(SurfaceHolder holder) {
    ready = true;
    invalidate();
  }

  @Override
  public void surfaceChanged(SurfaceHolder holder, int format, int width, int height) {
    ready = true;
    invalidate();
  }

  @Override
  public void surfaceDestroyed(SurfaceHolder holder) {
    ready = false;
  }

  @Override
  public void invalidate() {
    if (painter == null || dirty == null || disposed) return;
    if (client != null && client.width() > 0) {
      if (fit)
        scale =
            Math.min(getWidth() / (float) client.width(), getHeight() / (float) client.height());
      if (scale > 0) clamp();
    }
    state = new PaintState(client, scale, originX, originY, getWidth(), getHeight());
    dirty.set(true);
    queuePaint();
  }

  private void queuePaint() {
    if (!ready || disposed || !queued.compareAndSet(false, true)) return;
    try {
      painter.execute(
          () -> {
            try {
              while (ready && !disposed && dirty.getAndSet(false)) render(state);
            } finally {
              queued.set(false);
              if (dirty.get() && ready && !disposed) queuePaint();
            }
          });
    } catch (RejectedExecutionException ignored) {
      queued.set(false);
    }
  }

  private void render(PaintState frame) {
    if (frame == null
        || frame.width <= 0
        || frame.height <= 0
        || !getHolder().getSurface().isValid()) return;
    if (frame.source == null || frame.source.frames() == 0) {
      Canvas blank = null;
      try {
        blank = getHolder().lockCanvas();
        if (blank == null) return;
        blank.drawColor(AwrPalette.BACKGROUND);
      } catch (IllegalStateException | IllegalArgumentException unavailable) {
      } finally {
        if (blank != null)
          try {
            getHolder().unlockCanvasAndPost(blank);
          } catch (Exception ignored) {
          }
      }
      return;
    }
    if (frame.source != client) return;
    RfbClient source = frame.source;
    int x = Math.max(0, (int) frame.x), y = Math.max(0, (int) frame.y);
    int w = Math.min(source.width() - x, Math.max(1, (int) Math.ceil(frame.width / frame.scale)));
    int h = Math.min(source.height() - y, Math.max(1, (int) Math.ceil(frame.height / frame.scale)));
    if (w <= 0 || h <= 0) return;
    if (bitmap == null || bitmap.getWidth() != w || bitmap.getHeight() != h) {
      if (bitmap != null) bitmap.recycle();
      bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
      bitmapFrame = -1;
    }
    if (bitmapSource != source || bitmapFrame != source.frames() || bitmapX != x || bitmapY != y) {
      bitmapFrame = source.viewport(bitmap, x, y);
      bitmapSource = source;
      bitmapX = x;
      bitmapY = y;
    }
    Canvas canvas = null;
    boolean posted = false;
    try {
      canvas = getHolder().lockCanvas();
      if (canvas == null) return;
      canvas.drawColor(AwrPalette.BACKGROUND);
      destination.set(0, 0, w * frame.scale, h * frame.scale);
      canvas.drawBitmap(bitmap, null, destination, paint);
      getHolder().unlockCanvasAndPost(canvas);
      canvas = null;
      posted = true;
    } catch (IllegalStateException | IllegalArgumentException unavailable) {
      // Surface replacement during rotation/fullscreen is normal; next callback repaints it.
    } finally {
      if (canvas != null)
        try {
          getHolder().unlockCanvasAndPost(canvas);
        } catch (Exception ignored) {
        }
    }
    if (!posted || frame.source != client || disposed) return;
    if (presentedSource != source || bitmapFrame != lastFrame) {
      long now = android.os.SystemClock.elapsedRealtime();
      if (lastPaintAt != 0) maxPaintGap = Math.max(maxPaintGap, now - lastPaintAt);
      lastPaintAt = now;
      lastFrame = bitmapFrame;
      presentedSource = source;
      presentedFrames++;
      Runnable callback = firstFrame;
      if (callback != null) {
        firstFrame = null;
        post(callback);
      }
    }
  }

  private Bitmap bitmap;
  private final RectF destination = new RectF();
  private final Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG);
  private float scale = 1, originX, originY, lastX, lastY;
  private final float density;
  private long bitmapFrame = -1;
  private int bitmapX = -1, bitmapY = -1;
  private boolean pan, fit, pressed;
  private final ScaleGestureDetector pinch;
  private final NativeInputQueue input =
      new NativeInputQueue(
          message -> {
            inputError = message;
            RfbClient source = client;
            if (source != null) source.close();
            post(
                () -> {
                  if (this.failure != null) this.failure.accept(message);
                });
          });
  private volatile String inputError;
  private volatile long presentedFrames, maxPaintGap;
  private long lastFrame, lastPaintAt;

  long presentedFrames() {
    return presentedFrames;
  }

  long maxPaintGap() {
    return maxPaintGap;
  }

  private java.util.function.Consumer<String> failure;

  void failure(java.util.function.Consumer<String> callback) {
    failure = callback;
  }

  NativeDesktopView(Context context) {
    super(context);
    getHolder().setFormat(PixelFormat.RGBA_8888);
    getHolder().addCallback(this);
    density = context.getResources().getDisplayMetrics().density;
    scale = density;
    setContentDescription("开发机原始桌面");
    setFocusable(true);
    pinch =
        new ScaleGestureDetector(
            context,
            new ScaleGestureDetector.SimpleOnScaleGestureListener() {
              @Override
              public boolean onScale(ScaleGestureDetector detector) {
                float before = scale;
                scale =
                    Math.max(
                        .1f * density, Math.min(4 * density, scale * detector.getScaleFactor()));
                originX += detector.getFocusX() / before - detector.getFocusX() / scale;
                originY += detector.getFocusY() / before - detector.getFocusY() / scale;
                fit = false;
                clamp();
                invalidate();
                return true;
              }
            });
  }

  void bind(RfbClient client) {
    this.client = client;
    invalidate();
  }

  void pan(boolean value) {
    if (value != pan && pressed) {
      pointer(lastX, lastY, 0);
      pressed = false;
    }
    pan = value;
  }

  boolean pan() {
    return pan;
  }

  boolean fitted() {
    return fit;
  }

  void fit() {
    fit = !fit;
    if (fit && client != null && client.width() > 0) {
      scale = Math.min(getWidth() / (float) client.width(), getHeight() / (float) client.height());
      originX = originY = 0;
    } else scale = density;
    clamp();
    invalidate();
  }

  void position(float x, float y, float zoom) {
    fit = false;
    originX = x;
    originY = y;
    scale = zoom * density;
    clamp();
    invalidate();
  }

  private void clamp() {
    if (client == null) return;
    originX = Math.max(0, Math.min(originX, Math.max(0, client.width() - getWidth() / scale)));
    originY = Math.max(0, Math.min(originY, Math.max(0, client.height() - getHeight() / scale)));
  }

  @Override
  protected void onSizeChanged(int w, int h, int oldw, int oldh) {
    if (fit && client != null && client.width() > 0)
      scale = Math.min(w / (float) client.width(), h / (float) client.height());
    clamp();
  }

  private void pointer(float x, float y, int buttons) {
    pointer(x, y, buttons, false);
  }

  private void pointer(float x, float y, int buttons, boolean move) {
    RfbClient source = client;
    if (source == null) return;
    int dx = (int) (originX + x / scale), dy = (int) (originY + y / scale);
    input.enqueue(
        () -> {
          try {
            if (source != client) return;
            source.pointer(dx, dy, buttons);
          } catch (Exception error) {
            throw new IllegalStateException(error);
          }
        },
        move);
  }

  @Override
  public boolean onTouchEvent(MotionEvent event) {
    if (client == null || client.frames() == 0) return true;
    pinch.onTouchEvent(event);
    if (event.getPointerCount() > 1) {
      if (pressed) {
        pointer(lastX, lastY, 0);
        pressed = false;
      }
      return true;
    }
    float x = event.getX(), y = event.getY();
    switch (event.getActionMasked()) {
      case MotionEvent.ACTION_DOWN:
        lastX = x;
        lastY = y;
        getParent().requestDisallowInterceptTouchEvent(true);
        if (!pan) {
          pressed = true;
          pointer(x, y, 1);
        }
        return true;
      case MotionEvent.ACTION_MOVE:
        if (pan) {
          originX += (lastX - x) / scale;
          originY += (lastY - y) / scale;
          clamp();
          invalidate();
        } else if (pressed && !pinch.isInProgress()) pointer(x, y, 1, true);
        lastX = x;
        lastY = y;
        return true;
      case MotionEvent.ACTION_UP:
        if (pressed) {
          pointer(x, y, 0);
          pressed = false;
        }
        performClick();
        getParent().requestDisallowInterceptTouchEvent(false);
        return true;
      case MotionEvent.ACTION_CANCEL:
        if (pressed) {
          pointer(x, y, 0);
          pressed = false;
        }
        getParent().requestDisallowInterceptTouchEvent(false);
        return true;
    }
    return true;
  }

  @Override
  public boolean performClick() {
    super.performClick();
    return true;
  }

  void press(int code) {
    RfbClient source = client;
    if (source != null && source.frames() > 0)
      input.enqueue(
          () -> {
            try {
              if (source != client) return;
              source.key(code, true);
              source.key(code, false);
            } catch (Exception error) {
              throw new IllegalStateException(error);
            }
          },
          false);
  }

  void shortcut(int code) {
    RfbClient source = client;
    if (source == null || source.frames() == 0) return;
    input.enqueue(
        () -> {
          if (source != client) return;
          try {
            source.key(0xffe3, true);
            try {
              source.key(code, true);
              source.key(code, false);
            } finally {
              source.key(0xffe3, false);
            }
          } catch (Exception error) {
            throw new IllegalStateException(error);
          }
        },
        false);
  }

  void wheel(int button) {
    if (client == null || client.frames() == 0) return;
    pointer(lastX, lastY, button);
    pointer(lastX, lastY, 0);
  }

  String inputError() {
    return inputError;
  }

  void dispose() {
    if (disposed) return;
    disposed = true;
    ready = false;
    firstFrame = null;
    input.close();
    client = null;
    painter.execute(
        () -> {
          if (bitmap != null) {
            bitmap.recycle();
            bitmap = null;
          }
        });
    painter.shutdown();
  }
}
