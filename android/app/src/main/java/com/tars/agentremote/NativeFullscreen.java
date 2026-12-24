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
  private ScrollView toolbarScroll, editorScroll;
  private ImageButton handle;
  private final android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
  private final Runnable hideControls = () -> controls(false);

  private void controls(boolean visible) {
    if (closed || toolbarScroll == null) return;
    handler.removeCallbacks(hideControls);
    toolbarScroll.setVisibility(visible ? View.VISIBLE : View.GONE);
    handle.setVisibility(editorScroll != null && editorScroll.getVisibility() == View.VISIBLE ? View.GONE : View.VISIBLE);
    handle.setTooltipText(visible ? "收起操作菜单" : "打开操作菜单");
    if (visible) handler.postDelayed(hideControls, 4500);
  }

  boolean back() {
    if (editorScroll.getVisibility() == View.VISIBLE) {
      hideKeyboard();editorScroll.setVisibility(View.GONE);overlay.requestFocus();controls(false);return true;
    }
    if (toolbarScroll.getVisibility() == View.VISIBLE) { controls(false);return true; }
    return false;
  }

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
    editorScroll = owner.ui.scroll(editor);
    editorScroll.setVisibility(View.GONE);
    Runnable returnToDesktop =
        () -> {
          hideKeyboard();
          text.clearFocus();
          overlay.requestFocus();
          editorScroll.setVisibility(View.GONE);
          controls(false);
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
              controls(false);
              handle.setVisibility(View.GONE);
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
    owner.ui.action(actions, owner.ui.button("右键", () -> viewport.wheel(4)));
    owner.ui.action(actions, owner.ui.button("向上滚动", () -> viewport.wheel(8)));
    owner.ui.action(actions, owner.ui.button("向下滚动", () -> viewport.wheel(16)));
    owner.ui.action(actions, owner.ui.button("Tab", () -> viewport.press(0xff09)));
    owner.ui.action(actions, owner.ui.button("Enter", () -> viewport.press(0xff0d)));
    owner.ui.action(actions, owner.ui.button("Esc", () -> viewport.press(0xff1b)));
    owner.ui.action(actions, owner.ui.button("画质", () -> {controls(false);owner.fullscreenQuality();}));
    owner.ui.action(actions, owner.ui.button("分辨率", () -> {controls(false);owner.fullscreenDisplay();}));
    owner.ui.add(toolbar, actions);
    owner.ui.add(toolbar, status);
    toolbarScroll = owner.ui.scroll(toolbar);
    toolbarScroll.setTag("fullscreen-controls");
    FrameLayout.LayoutParams controlsLayout = new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM);
    overlay.addView(toolbarScroll, controlsLayout);
    // One small, reachable handle replaces the persistent multi-row toolbar.
    handle = new ImageButton(owner);
    handle.setImageResource(R.drawable.ic_desktop_controls);
    handle.setPadding(owner.ui.dp(16),owner.ui.dp(12),owner.ui.dp(16),owner.ui.dp(12));
    handle.setBackground(new SoftSurface(owner.getResources().getDisplayMetrics().density,false));
    handle.setOnClickListener(v -> controls(toolbarScroll.getVisibility() != View.VISIBLE));
    handle.setContentDescription("全屏操作菜单");
    FrameLayout.LayoutParams handleLayout = new FrameLayout.LayoutParams(owner.ui.dp(64), owner.ui.dp(52), Gravity.TOP | Gravity.END);
    handleLayout.setMargins(owner.ui.dp(8), owner.ui.dp(8), owner.ui.dp(8), owner.ui.dp(8));
    overlay.addView(handle, handleLayout);
    final float[] drag = new float[4];
    final boolean[] moved = {false};
    handle.setOnTouchListener((view,event) -> {
      if(event.getActionMasked() == MotionEvent.ACTION_DOWN) {
        drag[0]=event.getRawX();drag[1]=event.getRawY();drag[2]=view.getX();drag[3]=view.getY();moved[0]=false;return true;
      }
      if(event.getActionMasked() == MotionEvent.ACTION_MOVE) {
        float dx=event.getRawX()-drag[0],dy=event.getRawY()-drag[1];
        if(Math.abs(dx)+Math.abs(dy)>owner.ui.dp(8))moved[0]=true;
        if(moved[0]) {view.setX(Math.max(0,Math.min(overlay.getWidth()-view.getWidth(),drag[2]+dx)));view.setY(Math.max(0,Math.min(overlay.getHeight()-view.getHeight(),drag[3]+dy)));}
        return true;
      }
      if(event.getActionMasked() == MotionEvent.ACTION_UP) {if(!moved[0])view.performClick();return true;}
      return event.getActionMasked() == MotionEvent.ACTION_CANCEL;
    });
    viewport.setOnTouchListener((v,event) -> { if(event.getActionMasked() == MotionEvent.ACTION_DOWN) controls(false); return false; });
    toolbarScroll.setOnTouchListener((v,event) -> { if(event.getActionMasked() == MotionEvent.ACTION_DOWN) {handler.removeCallbacks(hideControls);handler.postDelayed(hideControls,4500);} return false; });
    overlay.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob) -> {
      int maximum = Math.max(owner.ui.dp(80), (b-t)/3);
      ViewGroup.LayoutParams lp = toolbarScroll.getLayoutParams();
      int wanted = Math.min(maximum, toolbar.getMeasuredHeight());
      if(wanted > 0 && lp.height != wanted) {lp.height = wanted;toolbarScroll.setLayoutParams(lp);}
    });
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
    controls(false);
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
    handler.removeCallbacks(hideControls);
    borrowed.get(0).view.setOnTouchListener(null);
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
