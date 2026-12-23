package com.tars.agentremote;

import android.os.Build;
import android.view.*;
import android.view.inputmethod.InputMethodManager;
import android.widget.*;
import java.util.*;

/**
 * Phone-only immersive viewport. Borrows existing controls and preserves the exact live session.
 */
final class NativeFullscreen implements AutoCloseable {
  private final MainActivity owner;
  private final FrameLayout host, overlay;
  private final List<Borrowed> borrowed = new ArrayList<>();
  private final Runnable completed;
  private final int previousFlags;
  private int visibleBars, previousBehavior;
  private boolean closed;

  private static final class Borrowed {
    final View view;
    final ViewGroup parent;
    final int index;
    final ViewGroup.LayoutParams parameters;

    Borrowed(View view) {
      this.view = view;
      parent = (ViewGroup) view.getParent();
      index = parent.indexOfChild(view);
      parameters = view.getLayoutParams();
    }
  }

  NativeFullscreen(
      MainActivity owner,
      NativeDesktopView viewport,
      TextView status,
      EditText text,
      Button fill,
      Runnable completed) {
    this.owner = owner;
    this.completed = completed;
    host = owner.findViewById(android.R.id.content);
    previousFlags = owner.getWindow().getDecorView().getSystemUiVisibility();
    for (View view : new View[] {viewport, status, text, fill}) borrowed.add(new Borrowed(view));
    for (Borrowed entry : borrowed) entry.parent.removeView(entry.view);
    overlay = new FrameLayout(owner);
    overlay.setBackgroundColor(AwrPalette.BACKGROUND);
    overlay.setClickable(true);
    overlay.setFocusableInTouchMode(true);
    overlay.addView(viewport, new FrameLayout.LayoutParams(-1, -1));
    LinearLayout toolbar = owner.ui.column();
    toolbar.setTag("fullscreen-toolbar");
    toolbar.setBackground(owner.ui.surface(AwrPalette.BACKGROUND, 16));
    LinearLayout actions = owner.ui.actions();
    owner.ui.action(actions, owner.ui.button("退出全屏", this::close));
    Button size = owner.ui.button(viewport.fitted() ? "实际大小" : "适应屏幕", () -> {});
    size.setOnClickListener(
        v -> {
          viewport.fit();
          size.setText(viewport.fitted() ? "实际大小" : "适应屏幕");
        });
    owner.ui.action(actions, size);
    Button mode = owner.ui.button(viewport.pan() ? "切回操作" : "拖动画面", () -> {});
    mode.setOnClickListener(
        v -> {
          viewport.pan(!viewport.pan());
          mode.setText(viewport.pan() ? "切回操作" : "拖动画面");
        });
    owner.ui.action(actions, mode);
    LinearLayout editor = owner.ui.column();
    editor.setTag("fullscreen-editor");
    editor.setBackground(owner.ui.surface(AwrPalette.BACKGROUND, 16));
    ScrollView editorScroll = owner.ui.scroll(editor);
    editorScroll.setVisibility(View.GONE);
    Runnable returnToDesktop =
        () -> {
          hideKeyboard();
          text.clearFocus();
          overlay.requestFocus();
          editorScroll.setVisibility(View.GONE);
          toolbar.setVisibility(View.VISIBLE);
        };
    LinearLayout editorActions = owner.ui.actions();
    owner.ui.action(editorActions, owner.ui.button("返回画面", returnToDesktop));
    owner.ui.action(editorActions, owner.ui.button("退出全屏", this::close));
    owner.ui.add(editor, editorActions);
    owner.ui.add(editor, owner.ui.title("填入电脑原始输入框"));
    owner.ui.add(editor, text);
    owner.ui.add(editor, fill);
    owner.ui.action(
        actions,
        owner.ui.button(
            "输入",
            () -> {
              toolbar.setVisibility(View.GONE);
              editorScroll.setVisibility(View.VISIBLE);
              text.requestFocus();
              text.post(
                  () -> {
                    if (editorScroll.getVisibility() != View.VISIBLE) return;
                    ((InputMethodManager)
                            owner.getSystemService(android.content.Context.INPUT_METHOD_SERVICE))
                        .showSoftInput(text, InputMethodManager.SHOW_IMPLICIT);
                  });
            }));
    owner.ui.add(toolbar, actions);
    owner.ui.add(toolbar, status);
    overlay.addView(toolbar, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));
    overlay.addView(editorScroll, new FrameLayout.LayoutParams(-1, -1));
    overlay.setOnApplyWindowInsetsListener(
        (v, insets) -> {
          if (Build.VERSION.SDK_INT >= 30) {
            android.graphics.Insets safe =
                insets.getInsets(
                    WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout()
                        | WindowInsets.Type.ime());
            v.setPadding(safe.left, safe.top, safe.right, safe.bottom);
          } else
            v.setPadding(
                insets.getSystemWindowInsetLeft(),
                insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(),
                insets.getSystemWindowInsetBottom());
          return insets;
        });
    host.addView(overlay, new FrameLayout.LayoutParams(-1, -1));
    overlay.requestFocus();
    hideKeyboard();
    if (Build.VERSION.SDK_INT >= 30) {
      WindowInsetsController controller = owner.getWindow().getInsetsController();
      WindowInsets before = owner.getWindow().getDecorView().getRootWindowInsets();
      if (before != null) {
        if (before.isVisible(WindowInsets.Type.statusBars()))
          visibleBars |= WindowInsets.Type.statusBars();
        if (before.isVisible(WindowInsets.Type.navigationBars()))
          visibleBars |= WindowInsets.Type.navigationBars();
      }
      if (controller != null) {
        previousBehavior = controller.getSystemBarsBehavior();
        controller.setSystemBarsBehavior(
            WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsets.Type.systemBars());
      }
    } else
      owner
          .getWindow()
          .getDecorView()
          .setSystemUiVisibility(
              View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                  | View.SYSTEM_UI_FLAG_FULLSCREEN
                  | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                  | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                  | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                  | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    overlay.requestApplyInsets();
  }

  boolean showing() {
    return !closed;
  }

  private void hideKeyboard() {
    ((InputMethodManager) owner.getSystemService(android.content.Context.INPUT_METHOD_SERVICE))
        .hideSoftInputFromWindow(overlay.getWindowToken(), 0);
  }

  @Override
  public void close() {
    if (closed) return;
    closed = true;
    hideKeyboard();
    host.removeView(overlay);
    borrowed.sort(Comparator.comparingInt(entry -> entry.index));
    for (Borrowed entry : borrowed) {
      ((ViewGroup) entry.view.getParent()).removeView(entry.view);
      entry.parent.addView(
          entry.view, Math.min(entry.index, entry.parent.getChildCount()), entry.parameters);
    }
    if (Build.VERSION.SDK_INT >= 30) {
      WindowInsetsController controller = owner.getWindow().getInsetsController();
      if (controller != null) {
        controller.setSystemBarsBehavior(previousBehavior);
        controller.show(visibleBars);
      }
    } else owner.getWindow().getDecorView().setSystemUiVisibility(previousFlags);
    completed.run();
  }
}
