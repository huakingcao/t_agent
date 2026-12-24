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

/** Native Android workspace. No WebView is created on this client path. */
public final class MainActivity extends Activity {
  static final String DEFAULT_ENDPOINT = "https://tars-system-product-name.tail83106a.ts.net/";
  static String testEndpoint;
  NativeUi ui;
  NativeStore store;
  WorkspaceClient api;
  private final Handler handler = new Handler(Looper.getMainLooper());
  private final ExecutorService workers =
      new ThreadPoolExecutor(
          3,
          3,
          0,
          TimeUnit.MILLISECONDS,
          new ArrayBlockingQueue<>(24),
          r -> new Thread(r, "tars-workspace"),
          new ThreadPoolExecutor.AbortPolicy());
  final ExecutorService cancel =
      Executors.newSingleThreadExecutor(r -> new Thread(r, "tars-cancel"));
  private FrameLayout content;
  private TextView connection, notice;
  private LinearLayout root, navigation;
  private LinearLayout topBar;
  JSONObject status;
  private JSONArray sessions = new JSONArray();
  private String endpoint, page = "工作台", chatId, directory;
  private String renderedChat, chatCursor;
  private ScrollView chatScroll;
  private int generation, failures;
  private boolean disposed, resumed, refreshing, pairingPrompted;
  Dialog activeDialog;
  final Set<Dialog> dialogs = new LinkedHashSet<>();
  private DesktopSession desktop;
  private NativeLocalAgent localAgent;
  private String localAttachmentSession, localExportPath;

  void localContent(View view) { content.removeAllViews();content.addView(view,new FrameLayout.LayoutParams(-1,-1)); }
  void pickLocalAttachment(String id) {
    localAttachmentSession=id;
    Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE);
    startActivityForResult(intent,7001);
  }
  void exportLocalFile(String path) {
    localExportPath=path;
    Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT).setType("application/octet-stream").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,new File(path).getName());
    startActivityForResult(intent,7002);
  }
  @Override protected void onActivityResult(int code,int result,Intent data) {
    super.onActivityResult(code,result,data);
    if(result!=RESULT_OK||data==null||data.getData()==null)return;
    Uri uri=data.getData();LocalAgentEngine engine=LocalAgentEngine.get(this);
    if(code==7001) {String id=localAttachmentSession;
      work(() -> {
        String name="attachment-"+System.currentTimeMillis()+".txt";
        try(android.database.Cursor cursor=getContentResolver().query(uri,null,null,null,null)) {if(cursor!=null&&cursor.moveToFirst()){int i=cursor.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME);if(i>=0)name=cursor.getString(i);}}
        name=new File(name).getName().replaceAll("[^\\p{L}\\p{N}._-]","_");
        if(name.isEmpty()||name.equals(".")||name.equals(".."))name="attachment-"+System.currentTimeMillis()+".txt";File target=engine.resolve(name,false);if(target.exists())target=engine.resolve(System.currentTimeMillis()+"-"+name,false);int total=0;
        try(java.io.InputStream in=getContentResolver().openInputStream(uri);java.io.OutputStream out=new java.io.FileOutputStream(target)) {byte[] buffer=new byte[8192];int n;while((n=in.read(buffer))!=-1){total+=n;if(total>2*1024*1024){target.delete();throw new Exception("手机本地附件限制2MB");}out.write(buffer,0,n);}}
        return target.getPath();
      },path -> {if(localAgent!=null&&id!=null&&id.equals(localAgent.current)) localAgent.input.append("\n请读取手机本地附件："+path);toast("附件已复制到手机工作目录");},e->toast(e.getMessage()));
    } else if(code==7002) {String path=localExportPath;work(()->{File source=engine.resolve(path,true);try(java.io.InputStream in=new java.io.FileInputStream(source);java.io.OutputStream out=getContentResolver().openOutputStream(uri)){byte[] buffer=new byte[8192];int n;while((n=in.read(buffer))!=-1)out.write(buffer,0,n);}return true;},ok->toast("手机本地文件已导出"),e->toast(e.getMessage()));}
  }
  private final Runnable hideNotice =
      () -> {
        if (notice != null) notice.setVisibility(View.GONE);
      };
  private final Runnable poll =
      () -> {
        if (!resumed || disposed) return;
        if (chatId != null && chatCursor == null && page.equals("会话")) loadChat(chatId, false);
        else if (status == null && !page.equals("手机本地Agent")) refresh();
        schedulePoll();
      };

  interface Job<T> {
    T run() throws Exception;
  }

  interface Done<T> {
    void run(T result) throws Exception;
  }

  @Override
  public void onCreate(Bundle saved) {
    super.onCreate(saved);
    ui = new NativeUi(this);
    String old =
        getSharedPreferences("com.tars.agentremote.LegacyActivity", 0)
            .getString("endpoint", DEFAULT_ENDPOINT);
    endpoint =
        BuildConfig.DEBUG && testEndpoint != null
            ? testEndpoint
            : getPreferences(0).getString("endpoint", old);
    if (!validEndpoint(endpoint)) endpoint = DEFAULT_ENDPOINT;
    store = new NativeStore(this, endpoint);
    api = new WorkspaceClient(endpoint, store);
    // Preserve the previously paired device when upgrading from the hybrid client.
    if (store.cookie().isEmpty()
        && new File(getApplicationInfo().dataDir, "app_webview").isDirectory()) {
      String cookie = null;
      try {
        cookie = android.webkit.CookieManager.getInstance().getCookie(endpoint);
      } catch (Exception unavailable) {
        /* Native fresh pairing works without a system WebView provider. */
      }
      if (cookie != null) {
        java.util.regex.Matcher match =
            java.util.regex.Pattern.compile("(?:^|;\\s*)(happy_core=[a-f0-9]{64})(?:;|$)")
                .matcher(cookie);
        if (match.find())
          try {
            store.cookie(match.group(1));
          } catch (Exception ignored) {
          }
      }
    }
    if (saved != null) {
      page = saved.getString("page", "工作台");
      chatId = saved.getString("chatId");
      directory = saved.getString("directory");
    }
    getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
    root = new LinearLayout(this);
    root.setOrientation(LinearLayout.VERTICAL);
    root.setBackgroundColor(AwrPalette.BACKGROUND);
    root.setOnApplyWindowInsetsListener(
        (view, insets) -> {
          if (Build.VERSION.SDK_INT >= 30) {
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars());
            Insets ime = insets.getInsets(WindowInsets.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
            android.util.DisplayMetrics metrics = getResources().getDisplayMetrics();
            boolean compactIme =
                ime.bottom > 0
                    && (metrics.widthPixels > metrics.heightPixels
                        || getResources().getConfiguration().fontScale >= 1.6f);
            int visibility = compactIme ? View.GONE : View.VISIBLE;
            if (topBar != null) topBar.setVisibility(visibility);
            if (connection != null) connection.setVisibility(visibility);
            if (navigation != null) navigation.setVisibility(visibility);
          } else
            view.setPadding(
                insets.getSystemWindowInsetLeft(),
                insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(),
                insets.getSystemWindowInsetBottom());
          return insets;
        });
    LinearLayout bar = new LinearLayout(this);
    topBar = bar;
    bar.setGravity(Gravity.CENTER_VERTICAL);
    bar.setPadding(ui.dp(12), ui.dp(4), ui.dp(8), ui.dp(4));
    bar.addView(ui.title("Tars Agent"), new LinearLayout.LayoutParams(0, -2, 1));
    bar.addView(ui.button("刷新", this::refresh));
    bar.addView(ui.button("设置", this::settings));
    root.addView(bar);
    connection = ui.text("连接中…", 13);
    connection.setContentDescription("开发机连接状态");
    connection.setPadding(ui.dp(16), 0, ui.dp(16), ui.dp(6));
    connection.setOnClickListener(
        v -> {
          if (store.cookie().isEmpty()) pair();
          else refresh();
        });
    root.addView(connection);
    notice = ui.text("", 14);
    notice.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
    notice.setBackground(ui.surface(AwrPalette.INSET, 12));
    notice.setVisibility(View.GONE);
    root.addView(notice);
    content = new FrameLayout(this);
    root.addView(content, new LinearLayout.LayoutParams(-1, 0, 1));
    navigation = ui.actions();
    for (String name : new String[] {"工作台", "会话", "文件", "桌面", "本地"})
      ui.action(navigation, ui.button(name, () -> navigate(name.equals("本地")?"手机本地Agent":name)));
    root.addView(navigation);
    setContentView(root);
    if (Build.VERSION.SDK_INT >= 33)
      getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::back);
    render();
    refresh();
  }

  private boolean validEndpoint(String value) {
    try {
      Uri uri = Uri.parse(value);
      String host = uri.getHost();
      if (host == null
          || uri.getUserInfo() != null
          || uri.getQuery() != null
          || uri.getFragment() != null
          || !(uri.getPath() == null || uri.getPath().equals("/"))) return false;
      if (BuildConfig.DEBUG
          && "http".equals(uri.getScheme())
          && (host.equals("127.0.0.1") || host.equals("localhost"))) return true;
      return "https".equals(uri.getScheme()) && host.endsWith(".ts.net");
    } catch (Exception error) {
      return false;
    }
  }

  <T> void work(Job<T> job, Done<T> done, Done<Exception> error) {
    try {
      workers.execute(
          () -> {
            try {
              T result = job.run();
              handler.post(
                  () -> {
                    if (disposed) return;
                    try {
                      done.run(result);
                    } catch (Exception e) {
                      toast("返回内容暂时无法显示，请刷新重试");
                    }
                  });
            } catch (Exception exception) {
              handler.post(
                  () -> {
                    if (disposed) return;
                    try {
                      error.run(exception);
                    } catch (Exception e) {
                      toast("操作结果暂时无法显示，请刷新重试");
                    }
                  });
            }
          });
    } catch (RejectedExecutionException errorBusy) {
      try {
        error.run(new java.io.IOException("正在处理其他请求，请稍后重试"));
      } catch (Exception ignored) {
        toast("正在处理其他请求，请稍后重试");
      }
    }
  }

  void toast(String text) {
    if (disposed) return;
    notice.setText(text == null ? "操作失败，请重试" : text);
    notice.setVisibility(View.VISIBLE);
    handler.removeCallbacks(hideNotice);
    handler.postDelayed(hideNotice, 5500);
  }

  private void show(View view) {
    content.removeAllViews();
    if (view instanceof LinearLayout) {
      LinearLayout body = (LinearLayout) view;
      for (int i = 0; i < body.getChildCount(); i++) {
        View child = body.getChildAt(i);
        LinearLayout.LayoutParams params = (LinearLayout.LayoutParams) child.getLayoutParams();
        if (params.weight > 0 && params.height == 0) params.height = ui.dp(96);
      }
      view = ui.scroll(body);
    }
    content.addView(view, new FrameLayout.LayoutParams(-1, -1));
  }

  private void navigate(String name) {
    if(localAgent!=null)localAgent.dispose();
    generation++;
    chatId = null;
    page = name;
    closeDialog();
    if(name.equals("手机本地Agent")&&localAgent!=null&&localAgent.current!=null)localAgent.open(localAgent.current);else render();
    if (name.equals("会话")) loadSessions();
    if (name.equals("文件") && status != null) files(directory == null ? rootDirectory() : directory);
  }

  private void render() {
    if(page.equals("手机本地Agent")) {if(localAgent==null)localAgent=new NativeLocalAgent(this);if(localAgent.current==null)localAgent.list();return;}
    if (page.equals("设置")) {
      renderSettings();
      return;
    }
    if (page.equals("工作台")) {
      home();
      return;
    }
    if (status == null) {
      LinearLayout panel = ui.column();
      ui.add(panel, ui.title("连接你的开发机"));
      ui.add(panel, ui.text("手机只负责远程接入，任务和工具都在电脑执行。", 16));
      ui.add(
          panel,
          ui.button(
              store.cookie().isEmpty() ? "工作台配对" : "重试连接",
              () -> {
                if (store.cookie().isEmpty()) pair();
                else refresh();
              }));
      show(ui.scroll(panel));
      return;
    }
    if (page.equals("会话")) {
      if (chatId != null) loadChat(chatId, true);
      else renderSessions();
    } else if (page.equals("文件")) files(directory == null ? rootDirectory() : directory);
    else if (page.equals("桌面")) tools();
  }

  private void refresh() {
    if (refreshing || disposed) return;
    refreshing = true;
    connection.setText("连接中…");
    int current = generation;
    WorkspaceClient client = api;
    work(
        () -> (JSONObject) client.json("api/status", null),
        result -> {
          refreshing = false;
          if (client != api) return;
          status = result;
          failures = 0;
          connection.setText(
              result.optJSONObject("codexApp") != null
                      && result.optJSONObject("codexApp").optBoolean("connected")
                  ? "开发机在线"
                  : "已配对 · Codex 未连接");
          if (current == generation && !page.equals("手机本地Agent")) render();
          if (page.equals("工作台") || page.equals("会话")) loadSessions();
        },
        error -> {
          refreshing = false;
          if (client != api) return;
          status = null;
          failures++;
          connection.setText(
              error instanceof WorkspaceClient.Failure
                      && ((WorkspaceClient.Failure) error).status == 401
                  ? "需要配对"
                  : "连接失败 · 重试");
          if (current == generation && !page.equals("手机本地Agent")) render();
          if (!page.equals("手机本地Agent")) toast(error.getMessage());
          if (failures >= 3 && !store.cookie().isEmpty()) recover(false, null);
        });
  }

  String rootDirectory() {
    JSONArray roots = status == null ? null : status.optJSONArray("roots");
    return roots != null && roots.length() > 0 ? roots.optString(0) : "";
  }

  private void home() {
    LinearLayout body = ui.column();
    ui.add(body, ui.title("三个工作空间"));
    ui.add(body,ui.button("手机本地 Agent · DeepSeek / GLM",()->navigate("手机本地Agent")));
    ui.add(body, ui.text("开发机任务 · 远程桌面 · 手机本地Agent，执行环境与Key独立", 14));
    LinearLayout hero = ui.card();
    ui.add(hero, ui.title("从这里，开始下一项工作"));
    ui.add(hero, ui.text("保留原有 Codex 会话、模型、权限与本机技能。", 16));
    ui.add(
        hero,
        ui.button(
            "发起新任务",
            () -> {
              if (status == null) {
                if (store.cookie().isEmpty()) pair();
                else refresh();
              } else newTask();
            }));
    ui.add(body, hero);
    for (String[] item :
        new String[][] {{"已有工作", "会话"}, {"文件预览", "文件"}, {"电脑与浏览器", "桌面"}, {"连接与恢复", "设置"}})
      ui.add(body, ui.button(item[0], () -> navigate(item[1])));
    ui.add(body, ui.title("最近的工作"));
    for (int i = 0; i < Math.min(4, sessions.length()); i++) {
      JSONObject session = sessions.optJSONObject(i);
      if (session != null)
        ui.add(
            body,
            ui.button(
                session.optString("title", "未命名会话"), () -> openChat(session.optString("id"))));
    }
    show(ui.scroll(body));
  }

  private void loadSessions() {
    int current = generation;
    WorkspaceClient client = api;
    work(
        () -> (JSONObject) client.json("api/codex/threads", null),
        result -> {
          if (current != generation || client != api) return;
          JSONArray combined = new JSONArray();
          for (String key : new String[] {"pinnedThreads", "threads"}) {
            JSONArray values = result.optJSONArray(key);
            if (values != null)
              for (int i = 0; i < values.length(); i++) {
                JSONObject row = values.optJSONObject(i);
                if (row != null
                    && row.optString("kind").equals("codex")
                    && row.optString("hostId").equals("local")) combined.put(row);
              }
          }
          sessions = combined;
          if (page.equals("工作台")) home();
          else if (chatId == null) renderSessions();
        },
        error -> {
          if (current == generation) toast("会话读取失败：" + error.getMessage());
        });
  }

  private void loadHistory() {
    int current = generation;
    WorkspaceClient client = api;
    work(
        () -> (JSONArray) client.json("api/history", null),
        rows -> {
          if (current != generation || client != api) return;
          sessions = rows;
          renderSessions();
        },
        error -> toast("历史读取失败：" + error.getMessage()));
  }

  private void renderSessions() {
    LinearLayout body = ui.column();
    LinearLayout actions = ui.actions();
    ui.action(actions, ui.button("发起新任务", this::newTask));
    ui.action(actions, ui.button("刷新会话", this::loadSessions));
    ui.add(body, actions);
    ui.add(body, ui.button("全部历史", this::loadHistory));
    EditText search = ui.field("搜索会话", "", false);
    ui.add(body, search);
    ListView list = new ListView(this);
    list.setDivider(null);
    list.setCacheColorHint(AwrPalette.BACKGROUND);
    body.addView(list, new LinearLayout.LayoutParams(-1, 0, 1));
    SessionAdapter adapter = new SessionAdapter();
    list.setAdapter(adapter);
    list.setOnItemClickListener(
        (parent, view, position, id) -> openChat(adapter.rows.get(position).optString("id")));
    watch(search, text -> adapter.filter(text));
    show(body);
  }

  private final class SessionAdapter extends BaseAdapter {
    final List<JSONObject> rows = new ArrayList<>();

    SessionAdapter() {
      filter("");
    }

    void filter(String value) {
      rows.clear();
      for (int i = 0; i < sessions.length(); i++) {
        JSONObject row = sessions.optJSONObject(i);
        if (row != null
            && (row.optString("title") + row.optString("cwd"))
                .toLowerCase(Locale.ROOT)
                .contains(value.toLowerCase(Locale.ROOT))) rows.add(row);
      }
      notifyDataSetChanged();
    }

    public int getCount() {
      return rows.size();
    }

    public Object getItem(int i) {
      return rows.get(i);
    }

    public long getItemId(int i) {
      return i;
    }

    public View getView(int i, View recycled, android.view.ViewGroup parent) {
      LinearLayout row;
      if (recycled instanceof LinearLayout) row = (LinearLayout) recycled;
      else {
        row = ui.card();
        row.addView(ui.title(""));
        row.addView(ui.text("", 13));
      }
      JSONObject value = rows.get(i);
      ((TextView) row.getChildAt(0)).setText(value.optString("title", "未命名会话"));
      ((TextView) row.getChildAt(1))
          .setText(value.optString("status") + " · " + value.optString("cwd"));
      return row;
    }
  }

  void openChat(String id) {
    if (id.isEmpty()) return;
    generation++;
    chatScroll = null;
    renderedChat = null;
    chatId = id;
    chatCursor = null;
    page = "会话";
    closeDialog();
    renderChatState(id, "正在加载会话…", false);
    loadChat(id, true);
  }

  private void renderChatState(String id, String message, boolean retry) {
    LinearLayout body = ui.column();
    ui.add(body, ui.title("原始会话"));
    ui.add(body, ui.text(message, 16));
    ui.add(body, ui.button("原始输入框", () -> openDesktop(id)));
    if (retry) ui.add(body, ui.button("重试读取", () -> loadChat(id, true)));
    ui.add(body, ui.button("会话列表", () -> navigate("会话")));
    show(body);
  }

  private void loadChat(String id, boolean first) {
    int current = generation;
    WorkspaceClient client = api;
    String requestedCursor = chatCursor;
    work(
        () ->
            (JSONObject)
                client.json(
                    "api/codex/thread/"
                        + WorkspaceClient.query(id)
                        + (requestedCursor == null
                            ? ""
                            : "?cursor=" + WorkspaceClient.query(requestedCursor)),
                    null),
        result -> {
          if (current != generation
              || !id.equals(chatId)
              || client != api
              || !Objects.equals(requestedCursor, chatCursor)) return;
          if (!first && activeDialog != null) return;
          JSONObject target = result.optJSONObject("thread");
          if (target == null || !id.equals(target.optString("id"))) {
            renderChatState(id, "会话响应目标不一致，请返回列表重新选择", true);
            return;
          }
          if (!first && result.toString().equals(renderedChat)) return;
          renderChat(result, id);
        },
        error -> {
          if (current != generation || !id.equals(chatId) || client != api) return;
          if (first) renderChatState(id, "会话记录暂时无法读取。可以重试，或使用电脑原始输入框继续工作。", true);
          else toast("记录刷新失败，已保留当前内容，请稍后重试");
        });
  }

  private void renderChat(JSONObject data, String id) {
    int scrollPosition = chatScroll == null ? 0 : chatScroll.getScrollY();
    renderedChat = data.toString();
    LinearLayout body = ui.column();
    JSONObject thread = data.optJSONObject("thread");
    ui.add(body, ui.title(thread == null ? "原始会话" : thread.optString("title", "原始会话")));
    LinearLayout actions = ui.actions();
    ui.action(actions, ui.button("原始输入框", () -> openDesktop(id)));
    ui.action(
        actions,
        ui.button(
            chatCursor == null ? "刷新记录" : "最新记录",
            () -> {
              generation++;
              chatCursor = null;
              chatScroll = null;
              renderedChat = null;
              loadChat(id, true);
            }));
    ui.action(actions, ui.button("会话列表", () -> navigate("会话")));
    ui.add(body, actions);
    ui.add(body, ui.text("记录直接来自本机 Codex。附件、模型、权限、发送和停止请操作原始输入框。", 14));
    JSONObject paging = data.optJSONObject("page");
    String next =
        paging == null || paging.isNull("nextCursor") ? "" : paging.optString("nextCursor");
    if (!next.isEmpty())
      ui.add(
          body,
          ui.button(
              "更早记录",
              () -> {
                generation++;
                chatCursor = next;
                chatScroll = null;
                renderedChat = null;
                loadChat(id, true);
              }));
    JSONArray turns = data.optJSONArray("turns");
    StringBuilder transcript = new StringBuilder();
    if (turns != null)
      for (int i = turns.length() - 1; i >= 0; i--) {
        JSONObject turn = turns.optJSONObject(i);
        if (turn == null) continue;
        transcript.append("\n").append(historyStatus(turn.optString("status"))).append("\n");
        JSONArray items = turn.optJSONArray("items");
        if (items != null)
          for (int j = 0; j < items.length(); j++) {
            JSONObject item = items.optJSONObject(j);
            if (item == null) continue;
            transcript
                .append(historyRole(item.optString("type")))
                .append(": ")
                .append(itemText(item))
                .append("\n\n");
          }
      }
    TextView text = ui.text(transcript.length() == 0 ? "暂无可读取消息" : transcript.toString(), 15);
    text.setTextIsSelectable(true);
    ui.add(body, text);
    ScrollView scroll = ui.scroll(body);
    chatScroll = scroll;
    show(scroll);
    scroll.post(() -> scroll.scrollTo(0, scrollPosition));
  }

  private String historyStatus(String status) {
    switch (status) {
      case "completed":
        return "已完成";
      case "inProgress":
      case "in_progress":
        return "执行中";
      case "failed":
        return "执行失败";
      case "interrupted":
        return "已停止";
      case "历史记录":
        return "历史记录";
      default:
        return "会话记录";
    }
  }

  private String historyRole(String type) {
    switch (type) {
      case "userMessage":
        return "你";
      case "agentMessage":
        return "Agent";
      case "historyNotice":
        return "记录说明";
      default:
        return "工具执行";
    }
  }

  private String itemText(JSONObject item) {
    String value = item.optString("text");
    if (!value.isEmpty()) return value;
    JSONArray content = item.optJSONArray("content");
    StringBuilder text = new StringBuilder();
    if (content != null)
      for (int i = 0; i < content.length(); i++) {
        JSONObject piece = content.optJSONObject(i);
        if (piece != null)
          text.append(piece.optString("text", piece.optString("type"))).append('\n');
      }
    return text.length() > 0
        ? text.toString()
        : item.optString("output", item.optString("command", item.optString("aggregatedOutput")));
  }

  void watch(EditText field, java.util.function.Consumer<String> action) {
    field.addTextChangedListener(
        new TextWatcher() {
          public void beforeTextChanged(CharSequence s, int start, int count, int after) {}

          public void onTextChanged(CharSequence s, int start, int before, int count) {
            try {
              action.accept(s.toString());
            } catch (Exception error) {
              toast(error.getMessage());
            }
          }

          public void afterTextChanged(Editable s) {}
        });
  }

  void pair() {
    LinearLayout panel = ui.column();
    ui.add(panel, ui.title("连接你的开发机"));
    ui.add(panel, ui.text("输入工作台配对密钥，不是模型 API Key。", 15));
    EditText key = ui.field("工作台配对密钥", "", false);
    key.setInputType(
        android.text.InputType.TYPE_CLASS_TEXT
            | android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
    ui.add(panel, key);
    TextView error = ui.text("", 14);
    ui.add(panel, error);
    Dialog dialog = sheet(panel);
    LinearLayout actions = ui.actions();
    Button submit = ui.button("配对并进入", () -> {});
    submit.setOnClickListener(
        v -> {
          if (key.length() == 0) {
            error.setText("请输入配对密钥");
            return;
          }
          submit.setEnabled(false);
          WorkspaceClient client = api;
          String token = key.getText().toString();
          work(
              () -> {
                client.pair(token);
                return true;
              },
              result -> {
                if (client != api) return;
                key.setText("");
                handler.removeCallbacks(hideNotice);
                notice.setVisibility(View.GONE);
                dismiss(dialog, panel);
                refresh();
              },
              exception -> {
                submit.setEnabled(true);
                error.setText(exception.getMessage());
              });
        });
    ui.action(actions, ui.button("取消", () -> dismiss(dialog, panel)));
    ui.action(actions, submit);
    ui.add(panel, actions);
    present(dialog, panel);
  }

  private void settings() {
    navigate("设置");
  }

  private void renderSettings() {
    LinearLayout body = ui.column();
    ui.add(body, ui.title("连接设置"));
    EditText address = ui.field("HTTPS 工作台地址", endpoint, false);
    ui.add(body, address);
    ui.add(
        body,
        ui.button(
            "保存工作机地址",
            () -> {
              String next = address.getText().toString().trim();
              if (!next.endsWith("/")) next += "/";
              if (!validEndpoint(next)) {
                toast("请输入有效的 Tailscale HTTPS 地址");
                return;
              }
              if (next.equals(endpoint)) {
                toast("工作机地址已保存");
                return;
              }
              closeDialog();
              api.close();
              endpoint = next;
              getPreferences(0).edit().putString("endpoint", next).apply();
              store = new NativeStore(this, next);
              api = new WorkspaceClient(next, store);
              status = null;
              sessions = new JSONArray();
              directory = null;
              chatId = null;
              generation++;
              refresh();
            }));
    ui.add(body, ui.text("当前端点的配对与草稿独立保存。任务及全部工具在工作机运行。", 15));
    ui.add(body, ui.button("手机本地Agent模型与Key",()->{if(localAgent==null)localAgent=new NativeLocalAgent(this);localAgent.configure();}));
    ui.add(body, ui.button("工作台配对", this::pair));
    ui.add(body, ui.button("工作服务状态", () -> recover(false, null)));
    ui.add(
        body,
        ui.button(
            "重启工作服务",
            () -> confirm("重启工作服务", "远程画面将断开，电脑 Codex 与原有任务保持运行。", () -> recover(true, null))));
    ui.add(
        body,
        ui.button(
            "断开此设备",
            () ->
                confirm(
                    "断开此设备",
                    "撤销当前工作台配对，不删除电脑会话。",
                    () ->
                        work(
                            () -> api.json("api/logout", new JSONObject()),
                            result -> {
                              store.cookie("");
                              status = null;
                              connection.setText("需要配对");
                              render();
                            },
                            error -> toast(error.getMessage())))));
    ui.add(
        body,
        ui.text(
            "原生 Android · "
                + BuildConfig.VERSION_NAME
                + "\n模型与技能：开发机原有 Codex 配置\n桌面：原生 RFB / Canvas\n文件：原生文本、图片与 PDF",
            14));
    show(ui.scroll(body));
  }

  private void recover(boolean manual, String token) {
    WorkspaceClient client = api;
    work(
        () -> {
          JSONObject health = (JSONObject) client.recovery("status", null, token);
          if (manual || (!health.optBoolean("ok") && failures >= 3)) {
            String key = "recoveryId";
            String request = store.get(key);
            if (request.isEmpty()) {
              request = UUID.randomUUID().toString();
              store.put(key, request);
            }
            JSONObject result =
                (JSONObject)
                    client.recovery(
                        "restart",
                        new JSONObject()
                            .put("requestId", request)
                            .put("reason", manual ? "manual" : "auto"),
                        token);
            store.remove(key);
            return result;
          }
          return health;
        },
        result -> {
          if (client != api) return;
          toast(result.optBoolean("ok") ? "工作服务正常" : "恢复请求已处理，请稍后刷新");
          if (manual || failures >= 3) handler.postDelayed(this::refresh, 2000);
        },
        error -> toast("恢复入口：" + error.getMessage()));
  }

  void newTask() {
    new NativeTaskComposer(this).open();
  }

  void choice(String title, List<String> values, java.util.function.Consumer<String> selected) {
    LinearLayout panel = ui.column();
    ui.add(panel, ui.title(title));
    Dialog dialog = sheet(panel, false);
    for (String value : values)
      ui.add(
          panel,
          ui.button(
              value,
              () -> {
                selected.accept(value);
                dismiss(dialog, panel);
              }));
    ui.add(panel, ui.button("取消", () -> dismiss(dialog, panel)));
    present(dialog, panel);
  }

  private void files(String path) {
    if (status == null) {
      render();
      return;
    }
    directory = path;
    int current = generation;
    WorkspaceClient client = api;
    work(
        () -> (JSONArray) client.json("api/files?path=" + WorkspaceClient.query(path), null),
        rows -> {
          if (current != generation
              || client != api
              || !page.equals("文件")
              || !path.equals(directory)) return;
          LinearLayout body = ui.column();
          EditText field = ui.field("工作目录", path, false);
          ui.add(body, field);
          LinearLayout actions = ui.actions();
          ui.action(actions, ui.button("打开目录", () -> files(field.getText().toString())));
          ui.action(
              actions,
              ui.button(
                  "上一级",
                  () -> {
                    int index = path.lastIndexOf('/');
                    if (index > 0) files(path.substring(0, index));
                  }));
          ui.add(body, actions);
          ListView list = new ListView(this);
          list.setDivider(null);
          list.setAdapter(
              new BaseAdapter() {
                public int getCount() {
                  return rows.length();
                }

                public Object getItem(int i) {
                  return rows.optJSONObject(i);
                }

                public long getItemId(int i) {
                  return i;
                }

                public View getView(int i, View recycled, ViewGroup parent) {
                  TextView text =
                      recycled instanceof TextView ? (TextView) recycled : ui.text("", 16);
                  JSONObject row = rows.optJSONObject(i);
                  text.setText(
                      (row.optBoolean("directory") ? "▤ " : "")
                          + row.optString("name")
                          + "\n"
                          + (row.optBoolean("directory")
                              ? "目录"
                              : row.optLong("size") / 1024 + " KB"));
                  text.setPadding(ui.dp(14), ui.dp(14), ui.dp(14), ui.dp(14));
                  return text;
                }
              });
          list.setOnItemClickListener(
              (p, v, i, id) -> {
                JSONObject file = rows.optJSONObject(i);
                if (file.optBoolean("directory")) files(file.optString("path"));
                else preview(file.optString("path"));
              });
          body.addView(list, new LinearLayout.LayoutParams(-1, 0, 1));
          show(body);
        },
        error -> toast(error.getMessage()));
  }

  void preview(String path) {
    new NativeDocuments(this).open(path);
  }

  private void tools() {
    LinearLayout body = ui.column();
    ui.add(body, ui.title("电脑与浏览器"));
    ui.add(body, ui.button("开发机实时桌面", () -> openDesktop("desktop")));
    ui.add(body, ui.button("浏览器标签页", this::browserTabs));
    ui.add(body, ui.button("待确认操作", this::approvals));
    ui.add(body, ui.text("原生桌面画面同步电脑原始控件，操作仍在工作机执行。", 15));
    JSONArray integrations = status.optJSONArray("integrations");
    if (integrations != null)
      for (int i = 0; i < integrations.length(); i++) {
        JSONObject item = integrations.optJSONObject(i);
        ui.add(body, ui.text(item.optString("name") + "\n" + item.optString("state"), 14));
      }
    show(ui.scroll(body));
  }

  private void browserTabs() {
    work(
        () ->
            (JSONObject)
                api.json(
                    "api/tools",
                    new JSONObject()
                        .put("name", "browser_tabs")
                        .put("arguments", new JSONObject())),
        result -> {
          JSONArray items = result.optJSONArray("content");
          JSONArray tabs = new JSONArray(items.optJSONObject(0).optString("text", "[]"));
          LinearLayout panel = ui.column();
          ui.add(panel, ui.title("开发机浏览器"));
          Dialog dialog = sheet(panel);
          WorkspaceClient browserClient = api;
          ImageView preview = new ImageView(this);
          preview.setAdjustViewBounds(true);
          final Bitmap[] displayed = {null};
          dialog.setOnDismissListener(
              d -> {
                dialogs.remove(dialog);
                if (activeDialog == dialog) activeDialog = null;
                preview.setImageDrawable(null);
                if (displayed[0] != null) displayed[0].recycle();
              });
          for (int i = 0; i < Math.min(128, tabs.length()); i++) {
            JSONObject tab = tabs.optJSONObject(i);
            ui.add(
                panel,
                ui.button(
                    tab.optString("title", tab.optString("url")),
                    () ->
                        work(
                            () ->
                                (JSONObject)
                                    browserClient.json(
                                        "api/tools",
                                        new JSONObject()
                                            .put("name", "browser_screenshot")
                                            .put(
                                                "arguments",
                                                new JSONObject().put("tab", tab.optInt("id")))),
                            shot -> {
                              if (!dialog.isShowing() || browserClient != api) return;
                              JSONArray blocks = shot.optJSONArray("content");
                              for (int j = 0; j < blocks.length(); j++) {
                                JSONObject block = blocks.optJSONObject(j);
                                if (block.optString("type").equals("image")) {
                                  byte[] bytes =
                                      android.util.Base64.decode(
                                          block.optString("data"), android.util.Base64.DEFAULT);
                                  BitmapFactory.Options options = new BitmapFactory.Options();
                                  options.inJustDecodeBounds = true;
                                  BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
                                  options.inSampleSize = 1;
                                  while ((long) Math.max(1, options.outWidth / options.inSampleSize)
                                          * Math.max(1, options.outHeight / options.inSampleSize)
                                      > 4 * 1024 * 1024) options.inSampleSize *= 2;
                                  options.inJustDecodeBounds = false;
                                  Bitmap bitmap =
                                      BitmapFactory.decodeByteArray(
                                          bytes, 0, bytes.length, options);
                                  if (bitmap == null) throw new IOException("浏览器图片不可读取");
                                  Bitmap previous = displayed[0];
                                  displayed[0] = bitmap;
                                  preview.setImageBitmap(bitmap);
                                  if (preview.getParent() == null) ui.add(panel, preview);
                                  if (previous != null) previous.recycle();
                                  break;
                                }
                              }
                            },
                            error -> toast(error.getMessage()))));
          }
          ui.add(panel, ui.button("关闭", () -> dismiss(dialog, panel)));
          present(dialog, panel);
        },
        error -> toast(error.getMessage()));
  }

  private void approvals() {
    work(
        () -> (JSONArray) api.json("api/approvals", null),
        rows -> {
          LinearLayout panel = ui.column();
          ui.add(panel, ui.title("待确认操作"));
          Dialog dialog = sheet(panel);
          if (rows.length() == 0) ui.add(panel, ui.text("当前没有待确认操作", 16));
          for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.optJSONObject(i);
            ui.add(panel, ui.text(row.optString("name") + "\n" + row.opt("args"), 15));
            LinearLayout actions = ui.actions();
            for (boolean allow : new boolean[] {false, true})
              ui.action(
                  actions,
                  ui.button(
                      allow ? "批准执行" : "拒绝",
                      () ->
                          work(
                              () ->
                                  api.json(
                                      "api/approvals",
                                      new JSONObject()
                                          .put("id", row.optString("id"))
                                          .put("allow", allow)),
                              result -> {
                                dismiss(dialog, panel);
                                toast("已处理审批");
                              },
                              error -> toast(error.getMessage()))));
            ui.add(panel, actions);
          }
          ui.add(panel, ui.button("关闭", () -> dismiss(dialog, panel)));
          present(dialog, panel);
        },
        error -> toast(error.getMessage()));
  }

  void fullscreenQuality() { if(desktop != null) desktop.qualitySheet(); }
  void fullscreenDisplay() { if(desktop != null) desktop.displaySheet(); }

  private void openDesktop(String id) {
    closeDialog();
    LinearLayout panel = ui.column();
    ui.add(panel, ui.title("桌面原始输入框"));
    TextView label = ui.text("连接中…", 13);
    ui.add(panel, label);
    NativeDesktopView viewport = new NativeDesktopView(this);
    viewport.setMinimumHeight(ui.dp(180));
    panel.addView(viewport, new LinearLayout.LayoutParams(-1, ui.dp(180), 1));
    LinearLayout actions = ui.actions();
    Button size = ui.button("适应屏幕", () -> {});
    size.setOnClickListener(
        v -> {
          viewport.fit();
          size.setText(viewport.fitted() ? "实际大小" : "适应屏幕");
        });
    ui.action(actions, size);
    Button mode =
        ui.button(
            "拖动画面",
            () -> {
              viewport.pan(!viewport.pan());
            });
    mode.setOnClickListener(
        v -> {
          viewport.pan(!viewport.pan());
          mode.setText(viewport.pan() ? "切回操作" : "拖动画面");
        });
    ui.action(actions, mode);
    ui.action(actions, ui.button("Enter", () -> viewport.press(0xff0d)));
    ui.action(actions, ui.button("Esc", () -> viewport.press(0xff1b)));
    Button full = ui.button("全屏", () -> {});
    ui.action(actions, full);
    ui.add(panel, actions);
    EditText text = ui.field("填入原始输入框", store.get("remote-" + id), true);
    ui.add(panel, text);
    watch(text, value -> store.put("remote-" + id, value));
    Button fill = ui.button("填入", () -> {});
    fill.setEnabled(false);
    ui.add(panel, fill);
    Dialog dialog = sheet(panel);
    DesktopSession session = new DesktopSession(id, viewport, label, fill, dialog);
    ((NativeSheet) dialog).fillViewport();
    desktop = session;
    full.setOnClickListener(
        v -> {
          if (session.fullscreen == null)
            session.fullscreen =
                new NativeFullscreen(
                    this,
                    viewport,
                    label,
                    text,
                    fill,
                    () -> {
                      session.fullscreen = null;
                      mode.setText(viewport.pan() ? "切回操作" : "拖动画面");
                      size.setText(viewport.fitted() ? "实际大小" : "适应屏幕");
                      ((NativeSheet) dialog).accessibility(true);
                    });
          ((NativeSheet) dialog).accessibility(false);
        });
    viewport.failure(
        message -> {
          if (!session.closed) {
            session.live = false;
            fill.setEnabled(false);
            label.setText(message);
          }
        });
    fill.setOnClickListener(
        v -> {
          if (text.length() == 0) return;
          fill.setEnabled(false);
          String draft = text.getText().toString();
          String lease = session.lease;
          WorkspaceClient client = session.client;
          work(
              () ->
                  (JSONObject)
                      client.json(
                          "api/remote/text",
                          new JSONObject().put("lease", lease).put("text", draft)),
              receipt -> {
                if (session.closed || client != api) return;
                if (!id.equals(receipt.optString("threadId"))) {
                  label.setText("输入目标不一致，请重新连接");
                  return;
                }
                if (text.getText().toString().equals(draft)) text.setText("");
                label.setText("文字已填入，请点击电脑原始发送按钮");
                fill.setEnabled(true);
              },
              error -> {
                if (!session.closed) {
                  label.setText(error.getMessage());
                  fill.setEnabled(session.live);
                }
              });
        });
    LinearLayout bottom = ui.actions();
    ui.action(
        bottom,
        ui.button(
            "重新连接",
            () -> {
              dismiss(dialog, panel);
              openDesktop(id);
            }));
    ui.action(bottom, ui.button("关闭", () -> dismiss(dialog, panel)));
    ui.action(bottom, ui.button("画质", () -> session.qualitySheet()));
    ui.action(bottom, ui.button("分辨率", () -> session.displaySheet()));
    ui.action(bottom, ui.button("更多操作", () -> session.controlsSheet()));
    ui.add(panel, bottom);
    dialog.setOnDismissListener(
        d -> {
          if (activeDialog == dialog) activeDialog = null;
          session.close();
          if (desktop == session) desktop = null;
        });
    present(dialog, panel);
    session.open();
  }

  private final class DesktopSession {
    final String id, controller = UUID.randomUUID().toString();
    final long sequence = 1;
    final NativeDesktopView viewport;
    final TextView label;
    final Button fill;
    final Dialog dialog;
    final WorkspaceClient client = api;
    String lease, password;
    RfbClient rfb;
    NativeFullscreen fullscreen;
    boolean closed, live;
    final java.util.concurrent.atomic.AtomicBoolean paintQueued =
        new java.util.concurrent.atomic.AtomicBoolean();
    int retries, connectionGeneration;
    long lastStatusAt;
    final Runnable retry = () -> connect();

    DesktopSession(
        String id, NativeDesktopView viewport, TextView label, Button fill, Dialog dialog) {
      this.id = id;
      this.viewport = viewport;
      this.label = label;
      this.fill = fill;
      this.dialog = dialog;
    }

    void open() {
      work(
          () ->
              (JSONObject)
                  client.json(
                      "api/remote/open",
                      new JSONObject()
                          .put("id", id)
                          .put("controllerId", controller)
                          .put("seq", sequence)),
          connection -> {
            if (closed) {
              release(connection.optString("lease"));
              return;
            }
            if (!id.equals(connection.optString("threadId"))) throw new IOException("会话连接目标不一致");
            lease = connection.optString("lease");
            password = connection.optString("password");
            connect();
          },
          error -> {
            if (!closed) label.setText(error.getMessage());
          });
    }

    void connect() {
      if (closed || lease == null) return;
      live = false;
      fill.setEnabled(false);
      label.setText("画面加载中…");
      if (rfb != null) rfb.close();
      int attempt = ++connectionGeneration;
      RfbClient next =
          new RfbClient(
              new RfbClient.Listener() {
                public void frame() {
                  if (!paintQueued.compareAndSet(false, true)) return;
                  viewport.postOnAnimation(
                      () -> {
                        paintQueued.set(false);
                        if (closed || attempt != connectionGeneration) return;
                        viewport.invalidate();
                        if (live
                            && rfb != null
                            && android.os.SystemClock.elapsedRealtime() - lastStatusAt > 1000) {
                          lastStatusAt = android.os.SystemClock.elapsedRealtime();
                          label.setText(
                              "实时连接 · "
                                  + id
                                  + " · "
                                  + rfb.width()
                                  + "×"
                                  + rfb.height()
                                  + " · "
                                  + rfb.quality.status());
                        }
                      });
                }

                public void failed(String message) {
                  handler.post(
                      () -> {
                        if (closed || attempt != connectionGeneration) return;
                        live = false;
                        fill.setEnabled(false);
                        label.setText(message + " · 正在重连");
                        if (++retries <= 5)
                          handler.postDelayed(retry, Math.min(15000, 1000L << (retries - 1)));
                        else label.setText("连接未恢复，请重新连接当前会话");
                      });
                }
              });
      // Callback identity is guarded through this session; old sockets are closed before retry.
      try {
        next.quality.choose(Integer.parseInt(store.get("remote-quality")));
      } catch (Exception ignored) {
        next.quality.choose(0);
      }
      rfb = next;
      viewport.bind(next);
      viewport.firstFrame(
          () -> {
            if (closed || attempt != connectionGeneration) return;
            live = true;
            retries = 0;
            label.setText("实时连接 · " + id);
            label.setContentDescription("实时连接 · " + id);
            fill.setEnabled(true);
          });
      next.connect(MainActivity.this, client.endpoint, lease, store.cookie(), password);
    }

    void qualitySheet() {
      LinearLayout panel = ui.column();
      ui.add(panel, ui.title("远程桌面画质"));
      ui.add(panel, ui.text("自动按接收耗时调整压缩和帧率，保持 16 位色，静止画面不会误判。省流使用 16 位色；清晰使用 32 位色。", 14));
      Dialog chooser = sheet(panel, false);
      for (int i = 0; i < RemoteQuality.NAMES.length; i++) {
        final int choice = i;
        ui.add(
            panel,
            ui.button(
                RemoteQuality.NAMES[i],
                () -> {
                  store.put("remote-quality", String.valueOf(choice));
                  dismiss(chooser, panel);
                  handler.postDelayed(
                      () -> {
                        if (!closed) {
                          handler.removeCallbacks(retry);
                          retries = 0;
                          connect();
                        }
                      },
                      220);
                }));
      }
      ui.add(panel, ui.button("取消", () -> dismiss(chooser, panel)));
      present(chooser, panel);
    }

    void controlsSheet() {
      LinearLayout panel = ui.column();
      ui.add(panel, ui.title("桌面操作"));
      Dialog chooser = sheet(panel, false);
      LinearLayout keys = ui.actions();
      ui.action(keys, ui.button("右键", () -> viewport.wheel(4)));
      ui.action(keys, ui.button("向上滚动", () -> viewport.wheel(8)));
      ui.action(keys, ui.button("向下滚动", () -> viewport.wheel(16)));
      ui.action(keys, ui.button("Tab", () -> viewport.press(0xff09)));
      ui.action(keys, ui.button("删除", () -> viewport.press(0xffff)));
      ui.action(keys, ui.button("复制", () -> viewport.shortcut(0x63)));
      ui.action(keys, ui.button("粘贴", () -> viewport.shortcut(0x76)));
      ui.add(panel, keys);
      ui.add(panel, ui.text("直接点击或拖拽操作电脑；双指缩放。拖动画面模式只移动视野。", 14));
      ui.add(panel, ui.button("关闭", () -> dismiss(chooser, panel)));
      present(chooser, panel);
    }

    void displaySheet() {
      LinearLayout panel = ui.column();
      ui.add(panel, ui.title("工作机分辨率"));
      TextView status = ui.text("读取工作机实际支持的模式…", 14);
      ui.add(panel, status);
      Dialog chooser = sheet(panel, false);
      ui.add(panel, ui.button("关闭", () -> dismiss(chooser, panel)));
      present(chooser, panel);
      work(
          () -> (JSONObject) client.json("api/desktop/display", null),
          data -> {
            if (closed || !chooser.isShowing()) return;
            status.setText("更改工作机实际分辨率，20 秒内确认；未确认会自动恢复原设置。");
            JSONArray outputs = data.optJSONArray("outputs");
            int count = 0;
            if (outputs != null)
              for (int i = 0; i < outputs.length(); i++) {
                JSONObject output = outputs.optJSONObject(i);
                if (output == null) continue;
                JSONArray modes = output.optJSONArray("modes");
                if (modes == null) continue;
                for (int j = 0; j < modes.length(); j++) {
                  JSONObject entry = modes.optJSONObject(j);
                  if (entry == null) continue;
                  String mode = entry.optString("id"), out = output.optString("id");
                  Button button =
                      ui.button(
                          out
                              + " · "
                              + mode
                              + (mode.equals(output.optString("current")) ? " · 当前" : ""),
                          () -> {});
                  button.setEnabled(!mode.equals(output.optString("current")));
                  ui.add(panel, button);
                  count++;
                  button.setOnClickListener(
                      v -> {
                        button.setEnabled(false);
                        work(
                            () ->
                                (JSONObject)
                                    client.json(
                                        "api/desktop/display",
                                        new JSONObject().put("output", out).put("mode", mode)),
                            result -> {
                              if (!chooser.isShowing()) return;
                              status.setText("已切换。请确认保留；未确认将自动恢复。");
                              ui.add(
                                  panel,
                                  ui.button(
                                      "保留分辨率",
                                      () ->
                                          work(
                                              () ->
                                                  client.json(
                                                      "api/desktop/display/confirm",
                                                      new JSONObject()
                                                          .put("id", result.optString("id"))),
                                              ok -> dismiss(chooser, panel),
                                              error -> status.setText(error.getMessage()))));
                            },
                            error -> {
                              status.setText(error.getMessage());
                              button.setEnabled(true);
                            });
                      });
                }
              }
            if (count <= 1) status.setText("当前显示驱动仅提供一个模式。可切换分辨率取决于工作机显示驱动。");
          },
          error -> {
            if (chooser.isShowing()) status.setText(error.getMessage());
          });
    }

    void release(String value) {
      if (value == null || value.isEmpty()) return;
      work(
          () ->
              client.json(
                  "api/remote/close",
                  new JSONObject()
                      .put("controllerId", controller)
                      .put("seq", sequence)
                      .put("lease", value)),
          result -> {},
          error -> {});
    }

    void close() {
      if (closed) return;
      closed = true;
      if (fullscreen != null) fullscreen.close();
      handler.removeCallbacks(retry);
      if (rfb != null) rfb.close();
      viewport.dispose();
      release(lease);
    }
  }

  Dialog sheet(LinearLayout panel) {
    return sheet(panel, true);
  }

  Dialog sheet(LinearLayout panel, boolean replace) {
    if (replace) closeDialog();
    Dialog dialog = new NativeSheet(this, panel);
    dialog.setOnDismissListener(
        d -> {
          dialogs.remove(dialog);
          if (activeDialog == dialog) activeDialog = null;
        });
    if (replace) activeDialog = dialog;
    return dialog;
  }

  void present(Dialog dialog, LinearLayout panel) {
    dialog.show();
    panel.setBackground(ui.surface(AwrPalette.BACKGROUND, 24));
    panel.setTranslationY(ui.dp(36));
    panel.setScaleX(.94f);
    panel.setScaleY(.94f);
    panel
        .animate()
        .translationY(0)
        .scaleX(1)
        .scaleY(1)
        .setDuration(260)
        .setInterpolator(new OvershootInterpolator(.65f))
        .withLayer()
        .start();
  }

  void dismiss(Dialog dialog, LinearLayout panel) {
    if (!dialog.isShowing()) return;
    panel.animate().cancel();
    panel
        .animate()
        .translationY(ui.dp(36))
        .scaleX(.94f)
        .scaleY(.94f)
        .setDuration(200)
        .setInterpolator(new AccelerateInterpolator())
        .withLayer()
        .withEndAction(dialog::dismiss)
        .start();
  }

  boolean hasSheets() {
    return !dialogs.isEmpty();
  }

  void sheetOpened(NativeSheet sheet) {
    // Cache only the stationary phone page behind modal overlays, never the live desktop.
    if (dialogs.isEmpty()) root.setLayerType(View.LAYER_TYPE_HARDWARE, null);
    for (Dialog dialog : dialogs)
      if (dialog instanceof NativeSheet) ((NativeSheet) dialog).accessibility(false);
    dialogs.add(sheet);
    root.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
  }

  void sheetClosed(NativeSheet sheet) {
    dialogs.remove(sheet);
    Dialog last = null;
    for (Dialog dialog : dialogs) last = dialog;
    if (last instanceof NativeSheet) ((NativeSheet) last).accessibility(true);
    if (dialogs.isEmpty()) {
      root.setLayerType(View.LAYER_TYPE_NONE, null);
      root.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
    }
  }

  private void closeDialog() {
    for (Dialog dialog : new HashSet<>(dialogs)) dialog.dismiss();
    dialogs.clear();
    activeDialog = null;
  }

  void confirm(String title, String body, Runnable action) {
    LinearLayout panel = ui.column();
    ui.add(panel, ui.title(title));
    ui.add(panel, ui.text(body, 16));
    Dialog dialog = sheet(panel);
    LinearLayout buttons = ui.actions();
    ui.action(buttons, ui.button("取消", () -> dismiss(dialog, panel)));
    ui.action(
        buttons,
        ui.button(
            "确定",
            () -> {
              dismiss(dialog, panel);
              action.run();
            }));
    ui.add(panel, buttons);
    present(dialog, panel);
  }

  private void schedulePoll() {
    handler.removeCallbacks(poll);
    handler.postDelayed(poll, 5000);
  }

  @Override
  protected void onResume() {
    super.onResume();
    resumed = true;
    schedulePoll();
  }

  @Override
  protected void onPause() {
    super.onPause();
    resumed = false;
    handler.removeCallbacks(poll);
    if (desktop != null) closeDialog();
  }

  @Override
  protected void onSaveInstanceState(Bundle state) {
    state.putString("page", page);
    state.putString("chatId", chatId);
    state.putString("directory", directory);
    super.onSaveInstanceState(state);
  }

  private void back() {
    if(page.equals("手机本地Agent")&&localAgent!=null&&localAgent.current!=null&&dialogs.isEmpty()) {localAgent.list();return;}
    if (desktop != null && desktop.fullscreen != null) {
      Dialog top = null;for(Dialog dialog : dialogs) top = dialog;
      if(top != null && top != desktop.dialog) {top.cancel();return;}
      if (!desktop.fullscreen.back()) desktop.fullscreen.close();
      return;
    }
    if (!dialogs.isEmpty()) {
      Dialog last = null;
      for (Dialog dialog : dialogs) last = dialog;
      if (last != null) last.cancel();
      return;
    }
    if (chatId != null || !page.equals("工作台")) {
      navigate("工作台");
      return;
    }
    finish();
  }

  // API 33+ uses the registered OnBackInvoked callback; this override serves API 26–32.
  @android.annotation.SuppressLint("GestureBackNavigation")
  @Override
  public void onBackPressed() {
    back();
  }

  @Override
  protected void onDestroy() {
    disposed = true;
    if(localAgent!=null)localAgent.dispose();
    closeDialog();
    handler.removeCallbacksAndMessages(null);
    api.close();
    workers.shutdownNow();
    cancel.shutdown();
    super.onDestroy();
  }
}
