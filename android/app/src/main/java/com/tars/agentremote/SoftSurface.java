package com.tars.agentremote;

import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.RectF;
import android.graphics.drawable.Drawable;

/** Native counterpart of the reference's raised surface and inset selected state. */
final class SoftSurface extends Drawable {
  private static final android.util.LruCache<String, android.graphics.Bitmap> SURFACES =
      new android.util.LruCache<String, android.graphics.Bitmap>(8 * 1024 * 1024) {
        @Override
        protected int sizeOf(String key, android.graphics.Bitmap bitmap) {
          return bitmap.getAllocationByteCount();
        }
      };
  private android.graphics.Bitmap cache;
  private final Paint composite = new Paint(Paint.FILTER_BITMAP_FLAG);
  private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
  private final float density;
  private final boolean inset;

  SoftSurface(float density, boolean inset) {
    this.density = density;
    this.inset = inset;
  }

  @Override
  protected void onBoundsChange(android.graphics.Rect bounds) {
    cache = null;
  }

  @Override
  public void draw(Canvas canvas) {
    int width = getBounds().width(), height = getBounds().height();
    if (width < 1 || height < 1) return;
    if (cache == null) {
      String key = width + ":" + height + ":" + density + ":" + inset;
      cache = SURFACES.get(key);
      if (cache == null) {
        cache =
            android.graphics.Bitmap.createBitmap(
                width, height, android.graphics.Bitmap.Config.ARGB_8888);
        drawSurface(new Canvas(cache), width, height);
        if (cache.getAllocationByteCount() <= 2 * 1024 * 1024) SURFACES.put(key, cache);
      }
    }
    canvas.drawBitmap(cache, getBounds().left, getBounds().top, composite);
  }

  private void drawSurface(Canvas canvas, int width, int height) {
    float margin = 6 * density, radius = 14 * density;
    RectF rect = new RectF(0, 0, width, height);
    rect.inset(margin, margin);
    paint.setStyle(Paint.Style.FILL);
    paint.setColor(inset ? AwrPalette.INSET : AwrPalette.BACKGROUND);
    if (!inset) {
      paint.setShadowLayer(5 * density, -3 * density, -3 * density, Color.argb(210, 255, 255, 255));
      canvas.drawRoundRect(rect, radius, radius, paint);
      paint.setShadowLayer(5 * density, 3 * density, 3 * density, Color.argb(145, 190, 199, 210));
      canvas.drawRoundRect(rect, radius, radius, paint);
    }
    paint.clearShadowLayer();
    canvas.drawRoundRect(rect, radius, radius, paint);
    paint.setStyle(Paint.Style.STROKE);
    paint.setStrokeWidth(density);
    paint.setColor(inset ? Color.rgb(192, 208, 216) : Color.argb(190, 255, 255, 255));
    canvas.drawRoundRect(rect, radius, radius, paint);
  }

  @Override
  public void setAlpha(int alpha) {
    composite.setAlpha(alpha);
    invalidateSelf();
  }

  @Override
  public void setColorFilter(ColorFilter filter) {
    composite.setColorFilter(filter);
    invalidateSelf();
  }

  @Override
  public int getOpacity() {
    return PixelFormat.TRANSLUCENT;
  }
}
