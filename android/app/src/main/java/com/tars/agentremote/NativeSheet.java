package com.tars.agentremote;

import android.app.Dialog;
import android.content.DialogInterface;
import android.graphics.Color;
import android.os.Build;
import android.view.*;
import android.widget.*;

/** Native overlays share the Activity window; desktop pixels use a separate SurfaceView. */
final class NativeSheet extends Dialog {
  private final MainActivity owner;
  private final LinearLayout panel;
  private final FrameLayout overlay, host, holder;
  private final ScrollView scroll;
  private boolean showing;
  private DialogInterface.OnDismissListener dismissed;

  NativeSheet(MainActivity owner, LinearLayout panel) {
    super(owner, R.style.AwrDialog);
    this.owner = owner;
    this.panel = panel;
    host = owner.findViewById(android.R.id.content);
    NativeUi ui = owner.ui;
    overlay = new FrameLayout(owner);
    overlay.setBackgroundColor(owner.hasSheets() ? Color.TRANSPARENT : Color.argb(72, 37, 52, 68));
    overlay.setFocusableInTouchMode(true);
    holder = new FrameLayout(owner);
    scroll = new ScrollView(owner);
    scroll.setFillViewport(false);
    scroll.addView(panel);
    holder.addView(scroll, new FrameLayout.LayoutParams(-1, -2));
    overlay.addView(holder, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));
    overlay.setOnClickListener(v -> cancel());
    holder.setOnClickListener(v -> {});
    holder.setOnApplyWindowInsetsListener(
        (v, insets) -> {
          if (Build.VERSION.SDK_INT >= 30) {
            android.graphics.Insets bars =
                insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
            v.setPadding(
                ui.dp(12) + bars.left,
                ui.dp(12) + bars.top,
                ui.dp(12) + bars.right,
                ui.dp(12) + bars.bottom);
          } else
            v.setPadding(
                ui.dp(12) + insets.getSystemWindowInsetLeft(),
                ui.dp(12) + insets.getSystemWindowInsetTop(),
                ui.dp(12) + insets.getSystemWindowInsetRight(),
                ui.dp(12) + insets.getSystemWindowInsetBottom());
          return insets;
        });
  }

  View panel() {
    return panel;
  }

  void fillViewport() {
    scroll.setFillViewport(true);
    holder.setLayoutParams(new FrameLayout.LayoutParams(-1, -1, Gravity.BOTTOM));
    scroll.setLayoutParams(new FrameLayout.LayoutParams(-1, -1));
  }

  void accessibility(boolean visible) {
    overlay.setImportantForAccessibility(
        visible
            ? View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
            : View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
  }

  @Override
  public void setOnDismissListener(DialogInterface.OnDismissListener listener) {
    dismissed = listener;
  }

  @Override
  public void show() {
    if (showing) return;
    showing = true;
    owner.sheetOpened(this);
    host.addView(overlay, new FrameLayout.LayoutParams(-1, -1));
    overlay.requestApplyInsets();
    overlay.requestFocus();
  }

  @Override
  public boolean isShowing() {
    return showing;
  }

  @Override
  public void cancel() {
    owner.dismiss(this, panel);
  }

  @Override
  public void dismiss() {
    if (!showing) return;
    showing = false;
    panel.animate().cancel();
    View focus = owner.getCurrentFocus();
    if (focus instanceof EditText) {
      android.view.inputmethod.InputMethodManager keyboard =
          (android.view.inputmethod.InputMethodManager)
              owner.getSystemService(android.content.Context.INPUT_METHOD_SERVICE);
      if (keyboard != null) keyboard.hideSoftInputFromWindow(focus.getWindowToken(), 0);
      focus.clearFocus();
      host.setFocusableInTouchMode(true);
      host.requestFocus();
    }
    host.removeView(overlay);
    owner.sheetClosed(this);
    if (dismissed != null) dismissed.onDismiss(this);
  }
}
