package com.tars.agentremote;

import android.content.Context;
import android.view.View;
import android.widget.LinearLayout;
import java.util.ArrayList;
import java.util.List;

/** Equal cells within each toolbar; changes column count rather than clipping labels. */
final class NativeActions extends LinearLayout {
  private final List<View> visible = new ArrayList<>();
  private int columns, cellWidth, cellHeight;

  NativeActions(Context context) {
    super(context);
  }

  @Override
  protected void onMeasure(int widthSpec, int heightSpec) {
    visible.clear();
    int width = MeasureSpec.getSize(widthSpec),
        available = Math.max(1, width - getPaddingLeft() - getPaddingRight()),
        required = 1;
    for (int i = 0; i < getChildCount(); i++) {
      View child = getChildAt(i);
      if (child.getVisibility() == GONE) continue;
      visible.add(child);
      LayoutParams p = (LayoutParams) child.getLayoutParams();
      child.measure(
          MeasureSpec.makeMeasureSpec(
              Math.max(1, available - p.leftMargin - p.rightMargin), MeasureSpec.AT_MOST),
          MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
      required = Math.max(required, child.getMeasuredWidth() + p.leftMargin + p.rightMargin);
    }
    columns = Math.max(1, Math.min(visible.size(), available / required));
    cellWidth = available / columns;
    cellHeight = 0;
    for (View child : visible) {
      LayoutParams p = (LayoutParams) child.getLayoutParams();
      child.measure(
          MeasureSpec.makeMeasureSpec(
              Math.max(1, cellWidth - p.leftMargin - p.rightMargin), MeasureSpec.EXACTLY),
          MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
      cellHeight = Math.max(cellHeight, child.getMeasuredHeight() + p.topMargin + p.bottomMargin);
    }
    for (View child : visible) {
      LayoutParams p = (LayoutParams) child.getLayoutParams();
      child.measure(
          MeasureSpec.makeMeasureSpec(
              Math.max(1, cellWidth - p.leftMargin - p.rightMargin), MeasureSpec.EXACTLY),
          MeasureSpec.makeMeasureSpec(
              Math.max(1, cellHeight - p.topMargin - p.bottomMargin), MeasureSpec.EXACTLY));
    }
    int rows = (visible.size() + columns - 1) / columns;
    setMeasuredDimension(
        resolveSize(width, widthSpec),
        resolveSize(getPaddingTop() + getPaddingBottom() + rows * cellHeight, heightSpec));
  }

  @Override
  protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
    boolean rtl = getLayoutDirection() == LAYOUT_DIRECTION_RTL;
    for (int i = 0; i < visible.size(); i++) {
      View child = visible.get(i);
      LayoutParams p = (LayoutParams) child.getLayoutParams();
      int column = i % columns, row = i / columns;
      int l =
          rtl
              ? getWidth() - getPaddingRight() - (column + 1) * cellWidth + p.leftMargin
              : getPaddingLeft() + column * cellWidth + p.leftMargin;
      int t = getPaddingTop() + row * cellHeight + p.topMargin;
      child.layout(l, t, l + child.getMeasuredWidth(), t + child.getMeasuredHeight());
    }
  }
}
