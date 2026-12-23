package com.tars.agentremote;

import android.content.Context;
import android.graphics.drawable.GradientDrawable;
import android.view.*;
import android.widget.*;

/** Shared AWR tokens, accessible touch sizes and reusable native layout primitives. */
final class NativeUi {
  final Context context;

  NativeUi(Context context) {
    this.context = context;
  }

  int dp(float value) {
    return Math.round(value * context.getResources().getDisplayMetrics().density);
  }

  GradientDrawable surface(int color, int radius) {
    GradientDrawable drawable = new GradientDrawable();
    drawable.setColor(color);
    drawable.setCornerRadius(dp(radius));
    return drawable;
  }

  TextView text(String value, int size) {
    TextView text = new TextView(context);
    text.setText(value);
    text.setTypeface(NativeFonts.face(context, size <= 14 ? 300 : 400));
    text.setTextColor(AwrPalette.INK);
    text.setTextSize(size);
    text.setPadding(dp(4), dp(6), dp(4), dp(6));
    return text;
  }

  TextView title(String value) {
    TextView text = text(value, 21);
    text.setTypeface(NativeFonts.face(context, 700));
    return text;
  }

  Button button(String value, Runnable action) {
    Button button = new Button(context);
    button.setText(value);
    button.setTypeface(NativeFonts.face(context, 500));
    button.setTextColor(AwrPalette.INK);
    button.setTextSize(14);
    button.setAllCaps(false);
    button.setMinHeight(dp(48));
    button.setMinWidth(0);
    button.setMinimumWidth(0);
    button.setPadding(dp(12), dp(8), dp(12), dp(8));
    button.setBackground(
        new SoftSurface(context.getResources().getDisplayMetrics().density, false));
    button.setOnClickListener(v -> action.run());
    return button;
  }

  EditText field(String hint, String value, boolean multiline) {
    EditText field = new EditText(context);
    field.setHint(hint);
    field.setContentDescription(hint);
    field.setText(value);
    field.setTypeface(NativeFonts.face(context, 400));
    field.setTextColor(AwrPalette.INK);
    field.setTextSize(16);
    field.setImeOptions(
        field.getImeOptions()
            | android.view.inputmethod.EditorInfo.IME_FLAG_NO_EXTRACT_UI
            | android.view.inputmethod.EditorInfo.IME_FLAG_NO_FULLSCREEN);
    field.setPadding(dp(14), dp(12), dp(14), dp(12));
    field.setBackground(surface(AwrPalette.INSET, 16));
    field.setSingleLine(!multiline);
    if (multiline) {
      field.setMinLines(3);
      field.setMaxLines(7);
      field.setGravity(Gravity.TOP);
      field.setInputType(
          android.text.InputType.TYPE_CLASS_TEXT
              | android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE
              | android.text.InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
    }
    return field;
  }

  LinearLayout column() {
    LinearLayout panel = new LinearLayout(context);
    panel.setOrientation(LinearLayout.VERTICAL);
    panel.setPadding(dp(16), dp(12), dp(16), dp(12));
    return panel;
  }

  LinearLayout card() {
    LinearLayout panel = column();
    panel.setBackground(new SoftSurface(context.getResources().getDisplayMetrics().density, false));
    return panel;
  }

  void add(LinearLayout panel, View child) {
    LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(-1, -2);
    layout.topMargin = dp(8);
    panel.addView(child, layout);
  }

  LinearLayout actions() {
    LinearLayout panel = new NativeActions(context);
    panel.setGravity(Gravity.CENTER_VERTICAL);
    return panel;
  }

  void action(LinearLayout panel, Button button) {
    LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(-2, -2);
    layout.setMargins(dp(3), dp(4), dp(3), dp(4));
    panel.addView(button, layout);
  }

  ScrollView scroll(LinearLayout body) {
    ScrollView scroll = new ScrollView(context);
    scroll.setFillViewport(true);
    scroll.setClipToPadding(false);
    scroll.addView(body);
    return scroll;
  }
}
