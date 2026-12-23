package com.tars.agentremote;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.pdf.PdfRenderer;
import android.net.*;
import android.os.*;
import android.text.*;
import android.view.*;
import android.view.animation.*;
import android.widget.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

/** Bounded native text, image and PDF previews; downloads cancel with their owning sheet. */
final class NativeDocuments {
  private final MainActivity host;

  NativeDocuments(MainActivity host) {
    this.host = host;
  }

  void open(String path) {
    LinearLayout panel = host.ui.column();
    host.ui.add(panel, host.ui.title(path.substring(path.lastIndexOf('/') + 1)));
    TextView state = host.ui.text("加载中…", 14);
    host.ui.add(panel, state);
    FrameLayout frame = new FrameLayout(host);
    panel.addView(frame, new LinearLayout.LayoutParams(-1, host.ui.dp(360)));
    Dialog dialog = host.sheet(panel);
    host.ui.add(panel, host.ui.button("关闭", () -> host.dismiss(dialog, panel)));
    host.present(dialog, panel);
    WorkspaceClient client = host.api;
    WorkspaceClient.Scope scope = new WorkspaceClient.Scope();
    dialog.setOnDismissListener(
        d -> {
          host.dialogs.remove(dialog);
          if (host.activeDialog == dialog) host.activeDialog = null;
          host.cancel.execute(scope::close);
        });
    host.work(
        () ->
            client.request(
                "api/preview?path=" + WorkspaceClient.query(path),
                null,
                null,
                32 * 1024 * 1024,
                scope),
        response -> {
          if (!dialog.isShowing() || client != host.api) return;
          if (response.type.startsWith("application/pdf")) {
            pdf(response.bytes, frame, state, dialog, panel);
          } else if (response.type.startsWith("image/")) {
            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(response.bytes, 0, response.bytes.length, options);
            options.inSampleSize = 1;
            while ((long) Math.max(1, options.outWidth / options.inSampleSize)
                    * Math.max(1, options.outHeight / options.inSampleSize)
                > 4 * 1024 * 1024) options.inSampleSize *= 2;
            options.inJustDecodeBounds = false;
            Bitmap bitmap =
                BitmapFactory.decodeByteArray(response.bytes, 0, response.bytes.length, options);
            if (bitmap == null) {
              state.setText("图片无法读取");
              return;
            }
            ImageView image = new ImageView(host);
            image.setScaleType(ImageView.ScaleType.FIT_CENTER);
            image.setImageBitmap(bitmap);
            frame.addView(image, new FrameLayout.LayoutParams(-1, -1));
            state.setText("图片预览");
            dialog.setOnDismissListener(
                d -> {
                  host.dialogs.remove(dialog);
                  if (host.activeDialog == dialog) host.activeDialog = null;
                  host.cancel.execute(scope::close);
                  image.setImageDrawable(null);
                  bitmap.recycle();
                });
          } else {
            String text = new String(response.bytes, StandardCharsets.UTF_8);
            TextView view =
                host.ui.text(
                    text.length() > 200000 ? text.substring(0, 200000) + "\n…预览已截断" : text, 14);
            view.setTypeface(android.graphics.Typeface.MONOSPACE);
            view.setTextIsSelectable(true);
            ScrollView scroll = new ScrollView(host);
            scroll.addView(view);
            frame.addView(scroll);
            state.setText("文本预览");
          }
        },
        error -> {
          if (dialog.isShowing()) state.setText(error.getMessage());
        });
  }

  private void pdf(
      byte[] bytes, FrameLayout frame, TextView state, Dialog dialog, LinearLayout panel) {
    PdfSession session = new PdfSession();
    ImageView image = new ImageView(host);
    image.setScaleType(ImageView.ScaleType.FIT_CENTER);
    frame.addView(image, new FrameLayout.LayoutParams(-1, -1));
    LinearLayout actions = host.ui.actions();
    Button prev = host.ui.button("上一页", () -> {}), next = host.ui.button("下一页", () -> {});
    prev.setEnabled(false);
    next.setEnabled(false);
    host.ui.action(actions, prev);
    host.ui.action(actions, next);
    host.ui.add(panel, actions);
    final Runnable[] render = {null};
    render[0] =
        () -> {
          prev.setEnabled(false);
          next.setEnabled(false);
          int index = session.index;
          host.work(
              () -> {
                synchronized (session) {
                  if (session.closed || session.renderer == null) return null;
                  Bitmap cached = session.cache.get(index);
                  if (cached != null) return cached;
                  try (PdfRenderer.Page page = session.renderer.openPage(index)) {
                    int w = Math.min(1800, Math.max(1, page.getWidth() * 2)),
                        h =
                            Math.min(
                                2400,
                                Math.max(
                                    1, Math.round(w * (float) page.getHeight() / page.getWidth())));
                    Bitmap bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                    bitmap.eraseColor(Color.WHITE);
                    page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                    session.cache.put(index, bitmap);
                    return bitmap;
                  }
                }
              },
              bitmap -> {
                if (session.closed || !dialog.isShowing() || bitmap == null) return;
                image.setImageBitmap(bitmap);
                state.setText((index + 1) + " / " + session.renderer.getPageCount());
                prev.setEnabled(index > 0);
                next.setEnabled(index + 1 < session.renderer.getPageCount());
              },
              error -> {
                if (!session.closed) state.setText("PDF 页面不可读取");
              });
        };
    prev.setOnClickListener(
        v -> {
          session.index--;
          render[0].run();
        });
    next.setOnClickListener(
        v -> {
          session.index++;
          render[0].run();
        });
    dialog.setOnDismissListener(
        d -> {
          if (host.activeDialog == dialog) host.activeDialog = null;
          session.closed = true;
          image.setImageDrawable(null);
          host.cancel.execute(() -> session.close());
        });
    host.work(
        () -> {
          synchronized (session) {
            if (session.closed) return false;
            session.file = File.createTempFile("native-pdf-", ".pdf", host.getCacheDir());
            try (FileOutputStream output = new FileOutputStream(session.file)) {
              output.write(bytes);
            }
            session.descriptor =
                ParcelFileDescriptor.open(session.file, ParcelFileDescriptor.MODE_READ_ONLY);
            session.renderer = new PdfRenderer(session.descriptor);
            return true;
          }
        },
        ready -> {
          if (ready && dialog.isShowing()) render[0].run();
        },
        error -> {
          state.setText("PDF 页面不可读取");
          session.close();
        });
  }

  private static final class PdfSession {
    volatile boolean closed;
    File file;
    ParcelFileDescriptor descriptor;
    PdfRenderer renderer;
    int index;
    final android.util.LruCache<Integer, Bitmap> cache =
        new android.util.LruCache<Integer, Bitmap>(24 * 1024 * 1024) {
          protected int sizeOf(Integer key, Bitmap bitmap) {
            return bitmap.getAllocationByteCount();
          }
        };

    synchronized void close() {
      closed = true;
      cache.evictAll();
      try {
        if (renderer != null) renderer.close();
        if (descriptor != null) descriptor.close();
        if (file != null) file.delete();
      } catch (Exception ignored) {
      }
    }
  }
}
