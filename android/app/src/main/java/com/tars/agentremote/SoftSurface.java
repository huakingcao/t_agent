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
    private final Paint paint=new Paint(Paint.ANTI_ALIAS_FLAG);
    private final float density;
    private final boolean inset;
    SoftSurface(float density,boolean inset){this.density=density;this.inset=inset;}
    @Override public void draw(Canvas canvas){
        float margin=6*density,radius=14*density;
        RectF rect=new RectF(getBounds());rect.inset(margin,margin);
        paint.setStyle(Paint.Style.FILL);paint.setColor(inset?Color.rgb(224,233,237):Color.rgb(237,240,245));
        if(!inset){
            paint.setShadowLayer(5*density,-3*density,-3*density,Color.argb(210,255,255,255));canvas.drawRoundRect(rect,radius,radius,paint);
            paint.setShadowLayer(5*density,3*density,3*density,Color.argb(145,190,199,210));canvas.drawRoundRect(rect,radius,radius,paint);
        }
        paint.clearShadowLayer();canvas.drawRoundRect(rect,radius,radius,paint);
        paint.setStyle(Paint.Style.STROKE);paint.setStrokeWidth(density);paint.setColor(inset?Color.rgb(192,208,216):Color.argb(190,255,255,255));canvas.drawRoundRect(rect,radius,radius,paint);
    }
    @Override public void setAlpha(int alpha){paint.setAlpha(alpha);invalidateSelf();}
    @Override public void setColorFilter(ColorFilter filter){paint.setColorFilter(filter);invalidateSelf();}
    @Override public int getOpacity(){return PixelFormat.TRANSLUCENT;}
}
