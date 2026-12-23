package com.tars.agentremote;

import android.graphics.*;
import android.view.*;
import android.webkit.*;
import android.widget.FrameLayout;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;

/** Compatibility only: RFB decodes in WebView; visible pixels use native raster Canvas. */
final class LegacyFrameBridge {
  final SurfaceView surface;
  final AtomicLong presented = new AtomicLong();
  private final LegacyActivity owner;
  private final FrameLayout host;
  private final WebView browser;
  private final ExecutorService worker = Executors.newSingleThreadExecutor();
  private volatile Frame pending;
  private volatile boolean closed;
  private boolean draining;
  private volatile boolean enabled;
  private volatile long generation;
  private volatile long pageId;
  private volatile long placedGeneration = -1;
  private volatile double placedX, placedY, placedWidth, placedHeight;
  private final Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG);

  private record Frame(
      String png, double x, double y, double width, double height, long generation) {}

  LegacyFrameBridge(LegacyActivity owner, WebView browser) {
    this.owner = owner;
    this.browser = browser;
    host = owner.findViewById(android.R.id.content);
    surface = new SurfaceView(owner);
    surface.getHolder().setFormat(PixelFormat.RGBA_8888);
    surface.setVisibility(View.GONE);
    surface.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
    browser.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> placedGeneration = -1);
    host.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> placedGeneration = -1);
  }

  @JavascriptInterface
  public synchronized void frame(
      String png, double x, double y, double width, double height, long page) {
    if (closed
        || !enabled
        || page != pageId
        || png == null
        || png.length() > 6 * 1024 * 1024
        || !png.startsWith("data:image/png;base64,")
        || !Double.isFinite(x)
        || !Double.isFinite(y)
        || !Double.isFinite(width)
        || !Double.isFinite(height)
        || width < 1
        || height < 1
        || width > 8192
        || height > 8192) return;
    pending = new Frame(png, x, y, width, height, generation);
    if (!draining) {
      draining = true;
      worker.execute(this::drain);
    }
  }

  private void drain() {
    while (!closed) {
      Frame frame;
      synchronized (this) {
        frame = pending;
        pending = null;
        if (frame == null) {
          draining = false;
          return;
        }
      }
      Bitmap bitmap = null;
      try {
        byte[] bytes =
            android.util.Base64.decode(frame.png.substring(22), android.util.Base64.DEFAULT);
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
        if (bounds.outWidth < 1
            || bounds.outHeight < 1
            || (long) bounds.outWidth * bounds.outHeight > 8 * 1024 * 1024) continue;
        bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        if (bitmap == null) continue;
        boolean needsPlacement =
            placedGeneration != frame.generation
                || placedX != frame.x
                || placedY != frame.y
                || placedWidth != frame.width
                || placedHeight != frame.height;
        CountDownLatch placed = new CountDownLatch(needsPlacement ? 1 : 0);
        if (needsPlacement)
          owner.runOnUiThread(
              () -> {
                try {
                  if (closed
                      || frame.generation != generation
                      || browser.getVisibility() != View.VISIBLE) return;
                  if (surface.getParent() == null)
                    host.addView(surface, new FrameLayout.LayoutParams(1, 1));
                  int[] b = new int[2], h = new int[2];
                  browser.getLocationOnScreen(b);
                  host.getLocationOnScreen(h);
                  float density = owner.getResources().getDisplayMetrics().density;
                  int width = Math.max(1, (int) Math.round(frame.width * density)),
                      height = Math.max(1, (int) Math.round(frame.height * density));
                  FrameLayout.LayoutParams params =
                      (FrameLayout.LayoutParams) surface.getLayoutParams();
                  int left = b[0] - h[0] + (int) Math.round(frame.x * density),
                      top = b[1] - h[1] + (int) Math.round(frame.y * density);
                  if (params.width != width
                      || params.height != height
                      || params.leftMargin != left
                      || params.topMargin != top) {
                    params.width = width;
                    params.height = height;
                    params.leftMargin = left;
                    params.topMargin = top;
                    surface.setLayoutParams(params);
                  }
                  if (surface.getVisibility() != View.VISIBLE) surface.setVisibility(View.VISIBLE);
                  placedX = frame.x;
                  placedY = frame.y;
                  placedWidth = frame.width;
                  placedHeight = frame.height;
                  placedGeneration = frame.generation;
                } finally {
                  placed.countDown();
                }
              });
        if (!placed.await(2, TimeUnit.SECONDS) || closed || frame.generation != generation)
          continue;
        if (!surface.getHolder().getSurface().isValid()) {
          Thread.sleep(30);
          if (!surface.getHolder().getSurface().isValid()) continue;
        }
        Canvas canvas = null;
        try {
          canvas = surface.getHolder().lockCanvas();
          if (canvas != null) {
            canvas.drawColor(Color.BLACK);
            canvas.drawBitmap(
                bitmap, null, new Rect(0, 0, canvas.getWidth(), canvas.getHeight()), paint);
          }
        } finally {
          if (canvas != null) {
            surface.getHolder().unlockCanvasAndPost(canvas);
            presented.incrementAndGet();
          }
        }
      } catch (Exception error) {
        if (!closed) android.util.Log.w("TarsLegacyFrame", "Native compatibility frame skipped");
      } finally {
        if (bitmap != null) bitmap.recycle();
      }
    }
  }

  long pageId() {
    return pageId;
  }

  void allow(boolean allowed) {
    pageId++;
    generation++;
    pending = null;
    enabled = allowed;
    surface.setVisibility(View.GONE);
  }

  @JavascriptInterface
  public void hide(long page) {
    if (closed || page != pageId) return;
    generation++;
    pending = null;
    owner.runOnUiThread(
        () -> {
          if (page == pageId) surface.setVisibility(View.GONE);
        });
  }

  synchronized void close() {
    closed = true;
    pending = null;
    worker.shutdownNow();
    host.removeView(surface);
  }

  static final String SCRIPT =
      """
(()=>{
  if(window.__tarsNativeFrames||!window.TarsNativeFrames)return;
  window.__tarsNativeFrames=true;const page=window.__tarsNativePageId;let current,queued=false;
  const capture=()=>{
    queued=false;const c=current,screen=document.querySelector('#remote-screen');
    if(!c?.isConnected||!screen||document.querySelector('#overlay')?.hidden){TarsNativeFrames.hide(page);return;}
    const r=c.getBoundingClientRect();if(r.width>0&&r.height>0)TarsNativeFrames.frame(c.toDataURL('image/png'),r.x,r.y,r.width,r.height,page);
  };
  const attach=()=>{
    const c=document.querySelector('#remote-screen canvas');
    if(!c||document.querySelector('#overlay')?.hidden){TarsNativeFrames.hide(page);return;}
    if(c===current)return;current=c;c.style.opacity='0';
    const ctx=c.getContext('2d'),draw=ctx.drawImage;
    ctx.drawImage=function(...args){const result=draw.apply(this,args);if(!queued){queued=true;requestAnimationFrame(capture);}return result;};
  };
  new MutationObserver(attach).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']});attach();
})()
""";
}
