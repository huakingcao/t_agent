package com.tars.agentremote;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.net.*;
import android.os.*;
import android.text.*;
import android.view.*;
import android.view.animation.*;
import android.widget.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

/** Durable native task composition and explicit receipt recovery. */
final class NativeTaskComposer {
  private final MainActivity host;

  NativeTaskComposer(MainActivity host) {
    this.host = host;
  }

  private boolean dialogShowing(View panel) { return panel.isAttachedToWindow(); }

  void open() {
    if (host.status == null) {
      host.pair();
      return;
    }
    LinearLayout panel = host.ui.column();
    host.ui.add(panel, host.ui.title("发起新任务"));
    EditText path =
        host.ui.field(
            "工作目录",
            host.store.get("taskDirectory").isEmpty()
                ? host.rootDirectory()
                : host.store.get("taskDirectory"),
            false);
    EditText prompt = host.ui.field("任务内容", host.store.get("taskDraft"), true);
    host.ui.add(panel, path);
    host.ui.add(panel, prompt);
    host.ui.add(panel, host.ui.button("创建工作目录", () -> {
      WorkspaceClient client = host.api;
      String directory = path.getText().toString().trim();
      host.work(() -> (JSONObject) client.json("api/directories", new JSONObject().put("path", directory)),
        value -> { if(dialogShowing(panel) && client == host.api) host.toast("目录已就绪，请重新读取目录模型"); },
        error -> host.toast(error.getMessage()));
    }));
    host.watch(prompt, text -> host.store.put("taskDraft", text));
    host.watch(path, text -> host.store.put("taskDirectory", text));
    Button models = host.ui.button("读取本机模型…", () -> {}), efforts = host.ui.button("思考强度", () -> {});
    models.setEnabled(false);
    host.ui.add(panel, models);
    host.ui.add(panel, efforts);
    TextView result = host.ui.text("", 14);
    host.ui.add(panel, result);
    Dialog dialog = host.sheet(panel);
    final JSONObject[] catalog = {null};
    final String[] chosen = {host.store.get("taskModel"), host.store.get("taskEffort")};
    Button submit = host.ui.button("创建任务", () -> {});
    submit.setEnabled(false);
    host.ui.add(panel, submit);
    host.ui.add(panel, host.ui.button("关闭", () -> host.dismiss(dialog, panel)));
    Runnable selectEffort =
        () -> {
          JSONArray rows = catalog[0].optJSONArray("models");
          JSONObject model = null;
          for (int i = 0; i < rows.length(); i++)
            if (rows.optJSONObject(i).optString("id").equals(chosen[0]))
              model = rows.optJSONObject(i);
          if (model == null) return;
          JSONArray options = model.optJSONArray("efforts");
          List<String> values = new ArrayList<>();
          if (options != null)
            for (int i = 0; i < options.length(); i++) values.add(options.optString(i));
          host.choice(
              "思考强度",
              values,
              value -> {
                chosen[1] = value;
                host.store.put("taskEffort", value);
                efforts.setText(value);
              });
        };
    efforts.setEnabled(false);
    efforts.setOnClickListener(v -> { if (catalog[0] != null) selectEffort.run(); });
    models.setOnClickListener(
        v -> {
          if(catalog[0] == null) { host.toast("请先读取目录模型");return; }
          JSONArray rows = catalog[0].optJSONArray("models");
          List<String> values = new ArrayList<>();
          for (int i = 0; i < rows.length(); i++) values.add(rows.optJSONObject(i).optString("id"));
          host.choice(
              "本机模型",
              values,
              value -> {
                chosen[0] = value;
                chosen[1] = "";
                host.store.put("taskModel", value);
                host.store.put("taskEffort", "");
                models.setText(value);
                efforts.setText("默认思考强度");
              });
        });
    Runnable load =
        () -> {
          models.setEnabled(false);
          efforts.setEnabled(false);
          catalog[0] = null;
          submit.setEnabled(false);
          WorkspaceClient client = host.api;
          String directory = path.getText().toString();
          host.work(
              () ->
                  (JSONObject)
                      client.json("api/models?directory=" + WorkspaceClient.query(directory), null),
              data -> {
                if (!dialog.isShowing()
                    || client != host.api
                    || !directory.equals(path.getText().toString())) return;
                catalog[0] = data;
                JSONArray rows = data.optJSONArray("models");
                boolean found = false;
                for (int i = 0; i < rows.length(); i++)
                  if (rows.optJSONObject(i).optString("id").equals(chosen[0])) found = true;
                if (!found) chosen[0] = data.optString("defaultModel");
                if (chosen[1].isEmpty()) chosen[1] = data.optString("defaultEffort");
                models.setText(chosen[0]);
                efforts.setText(chosen[1]);
                models.setEnabled(true);
                efforts.setEnabled(true);
                submit.setEnabled(host.store.pending() == null);
              },
              error -> {
                result.setText(error.getMessage());
                models.setText("重新读取模型");
                models.setEnabled(false);
              });
        };
    host.ui.add(panel, host.ui.button("重新读取目录模型", load));
    final Runnable[] check = {null};
    check[0] =
        () -> {
          JSONObject pending = host.store.pending();
          if (pending == null) {
            submit.setEnabled(catalog[0] != null);
            return;
          }
          submit.setEnabled(false);
          result.setText("原请求尚未确认，先核查回执。不会自动重发。");
          String request = pending.optString("requestId");
          WorkspaceClient client = host.api;
          host.work(
              () ->
                  (JSONObject)
                      client.json(
                          "api/tasks/receipt?requestId=" + WorkspaceClient.query(request), null),
              receipt -> {
                if (client != host.api) return;
                JSONObject accepted = receipt.optJSONObject("result");
                if (accepted != null) {
                  host.store.complete(request);
                  result.setText("原任务已接收，可继续创建新任务");
                  submit.setText("创建任务");
                  submit.setEnabled(catalog[0] != null);
                  String id = accepted.optString("threadId");
                  if (!id.isEmpty())
                    host.ui.add(
                        panel,
                        host.ui.button(
                            "打开原任务",
                            () -> {
                              host.dismiss(dialog, panel);
                              host.openChat(id);
                            }));
                } else if (receipt.optBoolean("taskNotStarted")) {
                  host.store.release(request);
                  result.setText("原请求未创建任务，草稿已保留；可修改后创建新任务");
                  submit.setText("创建任务");
                  submit.setEnabled(catalog[0] != null);
                } else if (!receipt.optBoolean("found")) {
                  result.setText("原请求未记录。可使用同一请求 ID 重试原内容。");
                  submit.setText("重试原请求");
                  submit.setEnabled(catalog[0] != null);
                } else result.setText("原请求已记录，结果待确认，请查看会话列表。");
              },
              error -> result.setText(error.getMessage()));
        };
    host.ui.add(panel, host.ui.button("核查原请求", () -> check[0].run()));
    host.ui.add(panel, host.ui.button("解除失败请求并保留草稿", () -> {
      JSONObject pending = host.store.pending();
      if (pending == null) { result.setText("没有待确认请求，可创建新任务"); return; }
      String id = pending.optString("requestId");
      NativeStore original = host.store;
      WorkspaceClient client = host.api;
      host.work(() -> (JSONObject) client.json("api/tasks/release", new JSONObject().put("requestId", id)),
        value -> {
          original.release(id);
          if (!dialog.isShowing() || client != host.api) return;
          result.setText("旧请求已解除，草稿保留；使用当前目录和内容创建新任务");
          submit.setText("创建任务");submit.setEnabled(catalog[0] != null);
        }, error -> { if(dialog.isShowing()) result.setText(error.getMessage()); });
    }));
    submit.setOnClickListener(
        v -> {
          try {
            JSONObject pending = host.store.pending();
            JSONObject request =
                pending != null
                    ? pending
                    : new JSONObject()
                        .put("directory", path.getText().toString())
                        .put("prompt", prompt.getText().toString())
                        .put("model", chosen[0])
                        .put("effort", chosen[1])
                        .put("requestId", UUID.randomUUID().toString());
            if (pending != null && (!pending.optString("directory").equals(path.getText().toString())
                || !pending.optString("prompt").equals(prompt.getText().toString())
                || !pending.optString("model").equals(chosen[0]) || !pending.optString("effort").equals(chosen[1]))) {
              result.setText("当前草稿与原请求不同。先核查或解除失败请求，再提交当前草稿。");return;
            }
            if (request.optString("prompt").trim().isEmpty()) {
              result.setText("请输入任务内容");
              return;
            }
            host.store.put("pending", request.toString());
            submit.setEnabled(false);
            String requestId = request.optString("requestId");
            NativeStore original = host.store;
            WorkspaceClient client = host.api;
            host.work(
                () -> {
                  JSONObject accepted = (JSONObject) client.json("api/tasks", request);
                  original.complete(requestId);
                  return accepted;
                },
                accepted -> {
                  if (client != host.api || !dialog.isShowing()) return;
                  result.setText("任务已由开发机接收 · " + accepted.optString("model"));
                  String id = accepted.optString("threadId");
                  if (!id.isEmpty())
                    host.ui.add(
                        panel,
                        host.ui.button(
                            "打开任务会话",
                            () -> {
                              host.dismiss(dialog, panel);
                              host.openChat(id);
                            }));
                  submit.setText("任务已提交");
                },
                error -> {
                  if (error instanceof WorkspaceClient.Failure && ((WorkspaceClient.Failure)error).taskNotStarted) {
                    original.release(requestId);
                    if (dialog.isShowing() && client == host.api) {
                      result.setText(error.getMessage() + "\n任务未创建，草稿已保留。修改后可重新创建。");
                      submit.setText("创建任务");submit.setEnabled(catalog[0] != null);
                    }
                  } else if (dialog.isShowing()) result.setText(error.getMessage() + "\n请核查原请求，勿重复创建。");
                });
          } catch (Exception error) {
            host.toast(error.getMessage());
          }
        });
    host.present(dialog, panel);
    host.watch(path, value -> { catalog[0] = null; models.setEnabled(false); efforts.setEnabled(false); submit.setEnabled(false); models.setText("目录已变更，请重新读取模型"); });
    load.run();
    if (host.store.pending() != null) result.setText("存在未确认的任务请求，请先核查原请求。");
  }
}
