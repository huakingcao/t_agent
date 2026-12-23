package com.tars.agentremote;

import android.content.Context;
import android.graphics.Typeface;
import android.util.SparseArray;

/** Bundled, memory-mapped CJK typography. No font network or OEM font dependency. */
final class NativeFonts {
  private static final SparseArray<Typeface> faces = new SparseArray<>();

  static synchronized Typeface face(Context context, int weight) {
    Typeface cached = faces.get(weight);
    if (cached != null) return cached;
    String name =
        weight == 700 ? "Bold" : weight == 500 ? "Medium" : weight == 300 ? "Light" : "Regular";
    Typeface font =
        new Typeface.Builder(context.getAssets(), "fonts/NotoSansCJK-" + name + ".ttc")
            .setTtcIndex(2)
            .setWeight(weight)
            .setFallback("sans-serif")
            .build();
    if (font == null) throw new IllegalStateException("Bundled font unavailable");
    faces.put(weight, font);
    return font;
  }
}
