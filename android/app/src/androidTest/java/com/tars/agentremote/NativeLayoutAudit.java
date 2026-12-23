package com.tars.agentremote;

import static org.junit.Assert.*;

import android.text.Layout;
import android.view.*;
import android.widget.*;

/** Audits actual measured text, including labels present in accessibility but visually clipped. */
final class NativeLayoutAudit {
  static int check(View view) {
    if (view.getVisibility() != View.VISIBLE
        || view.getImportantForAccessibility()
            == View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS) return 0;
    int count = 0;
    if (view instanceof FrameLayout) {
      View toolbar = view.findViewWithTag("fullscreen-toolbar"),
          editor = view.findViewWithTag("fullscreen-editor");
      if (toolbar != null && editor != null && toolbar.isShown() && editor.isShown()) {
        android.graphics.Rect a = new android.graphics.Rect(), b = new android.graphics.Rect();
        toolbar.getGlobalVisibleRect(a);
        editor.getGlobalVisibleRect(b);
        assertFalse("Fullscreen editor overlaps toolbar", android.graphics.Rect.intersects(a, b));
      }
    }
    if (view instanceof EditText && view.hasFocus()) {
      WindowInsets insets = view.getRootWindowInsets();
      if (insets != null && insets.isVisible(WindowInsets.Type.ime())) {
        android.graphics.Rect visible = new android.graphics.Rect();
        float density = view.getResources().getDisplayMetrics().density;
        assertTrue(
            "Focused input is hidden by keyboard/navigation", view.getGlobalVisibleRect(visible));
        assertTrue(
            "Focused input has no usable visible height",
            visible.height() >= Math.min(view.getHeight(), Math.round(48 * density)));
        assertTrue(
            "Focused input has no usable visible width",
            visible.width() >= Math.min(view.getWidth(), Math.round(96 * density)));
      }
    }
    if (view instanceof TextView && !(view instanceof EditText)) {
      TextView text = (TextView) view;
      Layout layout = text.getLayout();
      if (layout != null && text.getText().length() > 0) {
        String name = text.getText().toString();
        int height =
            text.getHeight() - text.getCompoundPaddingTop() - text.getCompoundPaddingBottom();
        assertTrue(
            "Vertically clipped text: "
                + name
                + " layout="
                + layout.getHeight()
                + " space="
                + height,
            layout.getHeight() <= height + 1);
        if (text instanceof Button) {
          count++;
          int width =
              text.getWidth() - text.getCompoundPaddingLeft() - text.getCompoundPaddingRight();
          for (int i = 0; i < layout.getLineCount(); i++) {
            assertEquals("Ellipsized button: " + name, 0, layout.getEllipsisCount(i));
            assertTrue("Horizontally clipped button: " + name, layout.getLineWidth(i) <= width + 1);
          }
          assertTrue(
              "Button touch height below 48dp: " + name,
              text.getHeight() >= Math.round(48 * text.getResources().getDisplayMetrics().density));
        }
      }
    }
    if (view instanceof NativeActions) {
      ViewGroup group = (ViewGroup) view;
      for (int i = 0; i < group.getChildCount(); i++) {
        View child = group.getChildAt(i);
        if (child.getVisibility() != View.VISIBLE) continue;
        if (i > 0) {
          View first = group.getChildAt(0);
          if (first.getVisibility() == View.VISIBLE) {
            assertEquals("Toolbar buttons differ in width", first.getWidth(), child.getWidth());
            assertEquals("Toolbar buttons differ in height", first.getHeight(), child.getHeight());
          }
        }
        assertTrue(
            "Action outside toolbar",
            child.getLeft() >= 0
                && child.getRight() <= group.getWidth()
                && child.getTop() >= 0
                && child.getBottom() <= group.getHeight());
        for (int j = 0; j < i; j++) {
          View other = group.getChildAt(j);
          if (other.getVisibility() == View.VISIBLE)
            assertFalse(
                "Actions overlap",
                android.graphics.Rect.intersects(
                    new android.graphics.Rect(
                        child.getLeft(), child.getTop(), child.getRight(), child.getBottom()),
                    new android.graphics.Rect(
                        other.getLeft(), other.getTop(), other.getRight(), other.getBottom())));
        }
      }
    }
    if (view instanceof ViewGroup) {
      ViewGroup group = (ViewGroup) view;
      for (int i = 0; i < group.getChildCount(); i++) count += check(group.getChildAt(i));
    }
    return count;
  }
}
