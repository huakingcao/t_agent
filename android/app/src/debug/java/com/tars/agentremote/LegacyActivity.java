package com.tars.agentremote;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Dialog;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.graphics.pdf.PdfRenderer;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.animation.OvershootInterpolator;
import android.webkit.CookieManager;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceError;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.RenderProcessGoneDetail;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.webkit.JsResult;
import android.webkit.JsPromptResult;
import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.graphics.drawable.ColorDrawable;
import java.util.HashSet;
import java.util.Set;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class LegacyActivity extends Activity {
    static final String DEFAULT_ENDPOINT = "https://tars-system-product-name.tail83106a.ts.net/";
    static final String HAPPY = "https://app.happy.engineering/";
    static String testEndpoint;
    private final int bg = AwrPalette.BACKGROUND, ink = AwrPalette.INK;
    private final ExecutorService worker = Executors.newFixedThreadPool(2);
    private final ExecutorService cancellation = Executors.newSingleThreadExecutor();
    private WebView workbench, happy, active;
    private final java.util.Map<WebView,LegacyFrameBridge> frameBridges=new java.util.HashMap<>();
    private Button workTab, happyTab;
    private FrameLayout content;
    private TextView status;
    private ProgressBar progress;
    private String endpoint;
    private String workbenchUrl,happyUrl;
    private boolean disposed;
    private int rendererFailures;
    private long rendererFailureStart;
    private View rendererFailurePanel;
    private ValueCallback<Uri[]> fileChooser;
    private final Set<Dialog> dialogs = new HashSet<>();
    private LinearLayout root;
    private TextView notification;
    private final Runnable hideNotification = () -> { if(notification!=null)notification.setVisibility(View.GONE); };

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        endpoint = BuildConfig.DEBUG && testEndpoint != null ? testEndpoint : getPreferences(0).getString("endpoint", DEFAULT_ENDPOINT);
        if (!validEndpoint(endpoint)) endpoint = DEFAULT_ENDPOINT;
        workbenchUrl=savedInstanceState==null?endpoint:savedInstanceState.getString("workbenchUrl",endpoint);
        happyUrl=savedInstanceState==null?HAPPY:savedInstanceState.getString("happyUrl",HAPPY);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        root = new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL); root.setBackgroundColor(bg);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            } else view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        LinearLayout toolbar = new LinearLayout(this); toolbar.setGravity(Gravity.CENTER_VERTICAL); toolbar.setPadding(dp(12), dp(6), dp(8), dp(6));
        TextView title = text("Tars Agent", 19); title.setTypeface(null, android.graphics.Typeface.BOLD);
        toolbar.addView(title, new LinearLayout.LayoutParams(0, dp(48), 1));
        Button reload = button("↻", "刷新当前页面"); reload.setTextSize(21);reload.setOnClickListener(v -> {if(active!=null)active.reload();else showRendererFailure();}); toolbar.addView(reload,new LinearLayout.LayoutParams(dp(56),dp(56)));
        Button settings = button("⚙", "连接设置"); settings.setTextSize(21);settings.setOnClickListener(v -> settings()); toolbar.addView(settings,new LinearLayout.LayoutParams(dp(56),dp(56)));
        root.addView(toolbar);
        status = text("", 11); status.setPadding(dp(16), 0, dp(16), dp(6)); root.addView(status);
        notification=text("",14);notification.setPadding(dp(16),dp(12),dp(16),dp(12));notification.setBackground(surface(Color.rgb(224,233,237),16));notification.setVisibility(View.GONE);notification.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);root.addView(notification);
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal); progress.setMax(100); root.addView(progress, new LinearLayout.LayoutParams(-1, dp(2)));
        content = new FrameLayout(this); root.addView(content, new LinearLayout.LayoutParams(-1, 0, 1));
        workbench = webView(); content.addView(workbench, new FrameLayout.LayoutParams(-1,-1));
        LinearLayout tabs = new LinearLayout(this); tabs.setPadding(dp(12), dp(6), dp(12), dp(8));
        workTab = button("工作台", "任务、历史、桌面与文件"); workTab.setOnClickListener(v -> openWorkbench("home")); tabs.addView(workTab, new LinearLayout.LayoutParams(0, dp(58), 1));
        happyTab = button("会话", "本机 Codex 会话与新任务"); happyTab.setOnClickListener(v -> openWorkbench("sessions")); tabs.addView(happyTab, new LinearLayout.LayoutParams(0, dp(58), 1));
        for(String[] item:new String[][]{{"文件","files"},{"桌面","tools"},{"设置","settings"}}){Button tab=button(item[0],item[0]);tab.setPadding(dp(4),dp(8),dp(4),dp(8));tab.setOnClickListener(v->openWorkbench(item[1]));tabs.addView(tab,new LinearLayout.LayoutParams(0,dp(58),1));}
        root.addView(tabs); setContentView(root); select(workbench); workbench.loadUrl(sameOrigin(Uri.parse(endpoint),Uri.parse(workbenchUrl))?workbenchUrl:endpoint);
        if(Build.VERSION.SDK_INT>=33)getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::navigateBack);
    }

    private boolean validEndpoint(String value) {
        Uri uri = Uri.parse(value);
        String host = uri.getHost();
        if(host==null || uri.getUserInfo()!=null || uri.getFragment()!=null || uri.getQuery()!=null)return false;
        if(BuildConfig.DEBUG && "http".equals(uri.getScheme()) && (host.equals("127.0.0.1")||host.equals("localhost")))return true;
        return "https".equals(uri.getScheme()) && (host.endsWith(".ts.net") || DEFAULT_ENDPOINT.equals(value));
    }
    private boolean trusted(Uri uri) {
        Uri base=Uri.parse(endpoint);
        return (sameOrigin(base,uri)||sameOrigin(Uri.parse(HAPPY),uri)) && uri.getUserInfo()==null;
    }
    private boolean sameOrigin(Uri a,Uri b){return java.util.Objects.equals(a.getScheme(),b.getScheme()) && java.util.Objects.equals(a.getHost(),b.getHost()) && a.getPort()==b.getPort();}

    @SuppressLint("SetJavaScriptEnabled") private WebView webView() {
        WebView web = new WebView(this); web.setBackgroundColor(bg);
        LegacyFrameBridge frameBridge=new LegacyFrameBridge(this,web);frameBridges.put(web,frameBridge);web.addJavascriptInterface(frameBridge,"TarsNativeFrames");
        WebSettings settings=web.getSettings(); settings.setJavaScriptEnabled(true); settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false); settings.setAllowContentAccess(false); settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false); settings.setSupportMultipleWindows(false);
        settings.setUserAgentString(settings.getUserAgentString()+" TarsAgentAndroid/0.1");
        CookieManager.getInstance().setAcceptCookie(true); CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest request){
                Uri uri=request.getUrl();if(!"GET".equals(request.getMethod())||!sameOrigin(Uri.parse(endpoint),uri))return null;
                String path=uri.getPath();if(path==null)return null;
                String asset="/".equals(path)?"index.html":path.substring(1);
                if(!(java.util.Arrays.asList("index.html","boot.js","app.js","workflow-state.js","remote-viewport.js","motion.js","styles.css","icon.svg","manifest.webmanifest","sw.js").contains(asset)||asset.matches("novnc/(core|vendor)/[A-Za-z0-9_/.-]+\\.js"))||asset.contains(".."))return null;
                String mime=asset.endsWith(".js")?"text/javascript":asset.endsWith(".css")?"text/css":asset.endsWith(".svg")?"image/svg+xml":asset.endsWith(".webmanifest")?"application/manifest+json":"text/html";
                try{java.util.Map<String,String> headers=new java.util.HashMap<>();headers.put("Cache-Control","no-store");headers.put("X-Content-Type-Options","nosniff");headers.put("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'none'");return new WebResourceResponse(mime,"utf-8",200,"OK",headers,getAssets().open("workbench/"+asset));}catch(java.io.IOException error){return null;}
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request) {
                Uri uri=request.getUrl();
                if(!request.isForMainFrame())return !trusted(uri) && !"about".equals(uri.getScheme());
                if(trusted(uri)) {
                    if(sameOrigin(Uri.parse(endpoint),uri)&&view==happy){select(workbench);workbench.loadUrl(uri.toString());return true;}
                    if(sameOrigin(Uri.parse(HAPPY),uri) && ("/new".equals(uri.getPath())||"/new/".equals(uri.getPath())||"/new-session".equals(uri.getPath()))) {select(workbench);workbench.loadUrl(endpoint+"#new-task");message("新任务使用本机 Codex 与开发机模型列表");return true;}
                    if(sameOrigin(Uri.parse(endpoint),uri) && "/api/preview".equals(uri.getPath())) {previewPdf(uri);return true;}
                    if(sameOrigin(Uri.parse(HAPPY),uri) && view!=happy){select(getHappy());happy.loadUrl(uri.toString());return true;}
                    return false;
                }
                if("https".equals(uri.getScheme())){try{startActivity(new Intent(Intent.ACTION_VIEW,uri));}catch(Exception ignored){message("无法打开外部浏览器");}}
                return true;
            }
            @Override public void doUpdateVisitedHistory(WebView view,String url,boolean reload){if(view==workbench&&sameOrigin(Uri.parse(endpoint),Uri.parse(url)))workbenchUrl=url;}
            @Override public void onPageStarted(WebView view,String url,Bitmap icon){frameBridge.allow(sameOrigin(Uri.parse(endpoint),Uri.parse(url)));if(view==active){status.setText("连接中…");progress.setVisibility(View.VISIBLE);}}
            @Override public boolean onRenderProcessGone(WebView view,RenderProcessGoneDetail detail){recoverRenderer(view);return true;}
            @Override public void onPageFinished(WebView view,String url){if(sameOrigin(Uri.parse(endpoint),Uri.parse(url)))view.evaluateJavascript("window.__tarsNativePageId="+frameBridge.pageId()+";"+LegacyFrameBridge.SCRIPT,null);if(view==workbench&&sameOrigin(Uri.parse(endpoint),Uri.parse(url)))workbenchUrl=url;if(view==happy&&sameOrigin(Uri.parse(HAPPY),Uri.parse(url)))happyUrl=url;CookieManager.getInstance().flush();if(sameOrigin(Uri.parse(HAPPY),Uri.parse(url)))view.evaluateJavascript(happyRoutingScript(),null);if(view==active){boolean sessions=view==happy||"sessions".equals(Uri.parse(url).getFragment());workTab.setSelected(!sessions);happyTab.setSelected(sessions);status.setText(Uri.parse(url).getHost());progress.setVisibility(View.GONE);}}
            @Override public void onReceivedError(WebView view,WebResourceRequest request,WebResourceError error){if(request.isForMainFrame()&&view==active){status.setText(R.string.connection_failed);progress.setVisibility(View.GONE);}}
            @Override public void onReceivedSslError(WebView view,SslErrorHandler handler,SslError error){handler.cancel();if(view==active)status.setText(R.string.certificate_failed);}
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onJsAlert(WebView view,String url,String message,JsResult result){return jsDialog(view,url,message,null,result,null);}
            @Override public boolean onJsConfirm(WebView view,String url,String message,JsResult result){return jsDialog(view,url,message,null,result,Boolean.TRUE);}
            @Override public boolean onJsPrompt(WebView view,String url,String message,String initial,JsPromptResult result){return jsDialog(view,url,message,initial,result,Boolean.TRUE);}
            @Override public void onProgressChanged(WebView view,int value){if(view==active)progress.setProgress(value);}
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> callback,FileChooserParams params){
                if(view.getUrl()==null||!trusted(Uri.parse(view.getUrl())))return false;
                if(fileChooser!=null)fileChooser.onReceiveValue(null);fileChooser=callback;
                Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT);intent.addCategory(Intent.CATEGORY_OPENABLE);intent.setType("*/*");intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE);
                try{startActivityForResult(intent,7);}catch(Exception e){fileChooser.onReceiveValue(null);fileChooser=null;}return true;
            }
        });
        web.setDownloadListener((url,agent,disposition,mime,length)->{Uri uri=Uri.parse(url);if(trusted(uri)&&"application/pdf".equals(mime))previewPdf(uri);else message("请在文件预览中打开此文件");});
        return web;
    }
    /** A dead system renderer must not take the native shell down or retry endlessly. */
    private void recoverRenderer(WebView broken){
        if(disposed)return;boolean wasWorkbench=broken==workbench,wasActive=broken==active;if(wasActive)active=null;
        LegacyFrameBridge bridge=frameBridges.remove(broken);if(bridge!=null)bridge.close();
        if(broken.getParent() instanceof android.view.ViewGroup parent)parent.removeView(broken);broken.destroy();
        if(wasWorkbench)workbench=null;else if(broken==happy)happy=null;
        if(fileChooser!=null){fileChooser.onReceiveValue(null);fileChooser=null;}
        long now=android.os.SystemClock.elapsedRealtime();if(now-rendererFailureStart>300000){rendererFailureStart=now;rendererFailures=0;}rendererFailures++;
        content.post(()->{if(disposed)return;if(rendererFailures>3){showRendererFailure();return;}WebView replacement=webView();content.addView(replacement,new FrameLayout.LayoutParams(-1,-1));if(wasWorkbench)workbench=replacement;else happy=replacement;if(wasActive)select(replacement);else replacement.setVisibility(View.GONE);replacement.loadUrl(wasWorkbench?workbenchUrl:happyUrl);message("界面渲染已恢复，已提交任务继续在电脑执行");});
    }
    private void showRendererFailure(){
        if(rendererFailurePanel!=null)return;
        LinearLayout panel=panel();panel.addView(text("界面暂时无法恢复",20));panel.addView(text("电脑上的任务继续执行。请重试界面；连续失败时更新系统 WebView。",16));
        Button retry=button("重试界面","重新创建界面渲染器");panel.addView(retry);rendererFailurePanel=panel;content.addView(panel,new FrameLayout.LayoutParams(-1,-1));retry.setOnClickListener(v->{content.removeView(panel);rendererFailurePanel=null;rendererFailures=0;if(workbench==null){workbench=webView();content.addView(workbench,new FrameLayout.LayoutParams(-1,-1));}select(workbench);workbench.loadUrl(workbenchUrl);});status.setText("界面恢复失败");
    }
    @Override protected void onSaveInstanceState(Bundle out){if(workbench!=null&&workbench.getUrl()!=null&&sameOrigin(Uri.parse(endpoint),Uri.parse(workbench.getUrl())))workbenchUrl=workbench.getUrl();out.putString("workbenchUrl",workbenchUrl);out.putString("happyUrl",happyUrl);super.onSaveInstanceState(out);}
    private void openWorkbench(String page){if(rendererFailurePanel!=null){content.removeView(rendererFailurePanel);rendererFailurePanel=null;}if(workbench==null){rendererFailures=0;workbench=webView();content.addView(workbench,new FrameLayout.LayoutParams(-1,-1));}select(workbench);workbench.loadUrl(endpoint+"#"+page);}
    private WebView getHappy(){if(happy==null){happy=webView();content.addView(happy,new FrameLayout.LayoutParams(-1,-1));}return happy;}
    private void select(WebView web){if(web==null){showRendererFailure();return;}active=web;if(workbench!=null)workbench.setVisibility(web==workbench?View.VISIBLE:View.GONE);if(happy!=null)happy.setVisibility(web==happy?View.VISIBLE:View.GONE);if(workTab!=null)workTab.setSelected(web==workbench);if(happyTab!=null)happyTab.setSelected(web==happy);status.setText(web.getUrl()==null?"":Uri.parse(web.getUrl()).getHost());}
    private void settings(){
        LinearLayout panel=panel();TextView title=text("连接设置",20);panel.addView(title);
        EditText address=field();address.setText(endpoint);address.setTextSize(16);address.setSingleLine(true);address.setInputType(17);address.setHint("HTTPS 工作台地址");panel.addView(address,new LinearLayout.LayoutParams(-1,dp(64)));
        TextView error=text("",13);error.setTextColor(Color.rgb(140,107,77));error.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);panel.addView(error);
        Dialog dialog=sheet(panel);
        LinearLayout actions=new LinearLayout(this);Button cancel=button("取消","取消设置");cancel.setOnClickListener(v->dismiss(dialog,panel));actions.addView(cancel,new LinearLayout.LayoutParams(0,dp(48),1));
        Button save=button("保存","保存连接地址");save.setOnClickListener(v->{String next=address.getText().toString().trim();if(!next.endsWith("/"))next+="/";if(!validEndpoint(next)){error.setText("请输入有效的 Tailscale HTTPS 地址");return;}endpoint=next;getPreferences(0).edit().putString("endpoint",next).apply();select(workbench);workbench.loadUrl(endpoint);dismiss(dialog,panel);});actions.addView(save,new LinearLayout.LayoutParams(0,dp(48),1));panel.addView(actions);
        dialog.show();dialog.getWindow().setLayout(-1,-2);animate(panel,true);
    }
    // Bounded error decoding also supports the declared Android 8 minimum.
    private static String readErrorBody(InputStream stream) throws java.io.IOException {
        byte[] buffer=new byte[8192];int size=0;
        try(InputStream input=stream){while(size<buffer.length){int count=input.read(buffer,size,buffer.length-size);if(count<0)break;size+=count;}}
        return new String(buffer,0,size,java.nio.charset.StandardCharsets.UTF_8);
    }
    private void previewPdf(Uri uri){
        if(!sameOrigin(Uri.parse(endpoint),uri))return;
        String cookie=CookieManager.getInstance().getCookie(uri.toString());
        LinearLayout panel=panel();TextView title=text("PDF 预览",20);panel.addView(title);
        TextView label=text("加载中…",12);panel.addView(label);ImageView image=new ImageView(this);image.setAdjustViewBounds(true);image.setScaleType(ImageView.ScaleType.FIT_CENTER);panel.addView(image,new LinearLayout.LayoutParams(-1,Math.max(dp(120),Math.min(dp(400),getResources().getDisplayMetrics().heightPixels-dp(260)))));
        LinearLayout actions=new LinearLayout(this);Button previous=button("←","上一页"),next=button("→","下一页"),close=button("关闭","关闭预览");actions.addView(previous);actions.addView(next);actions.addView(close);panel.addView(actions);
        Dialog dialog=sheet(panel);PdfState pdf=new PdfState();previous.setEnabled(false);next.setEnabled(false);close.setOnClickListener(v->dismiss(dialog,panel));dialog.setOnDismissListener(d->{dialogs.remove(dialog);pdf.closed=true;cancellation.execute(()->{if(pdf.connection!=null)pdf.connection.disconnect();synchronized(pdf){pdf.pages.evictAll();try{if(pdf.renderer!=null)pdf.renderer.close();if(pdf.descriptor!=null)pdf.descriptor.close();if(pdf.file!=null)pdf.file.delete();}catch(Exception ignored){}}});});
        previous.setOnClickListener(v->{pdf.index--;renderPdf(pdf,image,label,previous,next);});next.setOnClickListener(v->{pdf.index++;renderPdf(pdf,image,label,previous,next);});dialog.show();dialog.getWindow().setLayout(-1,-2);animate(panel,true);
        worker.execute(()->{
            HttpURLConnection connection=null;
            try{
                connection=(HttpURLConnection)new URL(uri.toString()).openConnection();pdf.connection=connection;if(pdf.closed)return;connection.setInstanceFollowRedirects(false);connection.setConnectTimeout(15000);connection.setReadTimeout(60000);if(cookie!=null)connection.setRequestProperty("Cookie",cookie);
                int code=connection.getResponseCode();if(code!=200){String error=code==401?"配对已过期，请重新连接":"PDF 加载失败（"+code+"）";if(connection.getErrorStream()!=null){String detail=readErrorBody(connection.getErrorStream());try{error=new org.json.JSONObject(detail).optString("error",error);}catch(org.json.JSONException ignored){}}throw new Exception(error);}if(connection.getContentType()==null||!connection.getContentType().startsWith("application/pdf"))throw new Exception("文件不是可预览的 PDF");
                File file=File.createTempFile("preview-",".pdf",getCacheDir());pdf.file=file;
                try(InputStream input=connection.getInputStream();FileOutputStream output=new FileOutputStream(file)){byte[] buffer=new byte[16384];long size=0;int read;while((read=input.read(buffer))!=-1){if(pdf.closed)throw new java.io.InterruptedIOException("预览已取消");size+=read;if(size>32L*1024*1024)throw new Exception("PDF 超过 32 MB");output.write(buffer,0,read);}}
                synchronized(pdf){if(pdf.closed)return;pdf.descriptor=ParcelFileDescriptor.open(file,ParcelFileDescriptor.MODE_READ_ONLY);pdf.renderer=new PdfRenderer(pdf.descriptor);}
                runOnUiThread(()->{if(!pdf.closed)renderPdf(pdf,image,label,previous,next);});
            }catch(Exception e){if(BuildConfig.DEBUG)android.util.Log.w("TarsAgentPdf",e.getClass().getSimpleName()+": "+e.getMessage());runOnUiThread(()->{if(!pdf.closed)label.setText(pdf.descriptor!=null&&pdf.renderer==null?getString(R.string.pdf_unreadable):e.getMessage());});}finally{if(connection!=null)connection.disconnect();if(pdf.closed&&pdf.file!=null)pdf.file.delete();}
        });
    }
    private void renderPdf(PdfState pdf,ImageView image,TextView label,Button previous,Button next){
        previous.setEnabled(false);next.setEnabled(false);worker.execute(()->{try{synchronized(pdf){if(pdf.closed||pdf.renderer==null)return;int count=pdf.renderer.getPageCount();pdf.index=Math.max(0,Math.min(pdf.index,count-1));int index=pdf.index;Bitmap bitmap=pdf.pages.get(index);if(bitmap==null){try(PdfRenderer.Page page=pdf.renderer.openPage(index)){int width=Math.min(1200,getResources().getDisplayMetrics().widthPixels),height=Math.min(2000,(int)((float)width/page.getWidth()*page.getHeight()));bitmap=Bitmap.createBitmap(width,Math.max(1,height),Bitmap.Config.ARGB_8888);bitmap.eraseColor(Color.WHITE);page.render(bitmap,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);}pdf.pages.put(index,bitmap);}Bitmap rendered=bitmap;runOnUiThread(()->{if(pdf.closed||pdf.index!=index)return;image.setImageBitmap(rendered);label.setText(getString(R.string.page_count,index+1,count));previous.setEnabled(index>0);next.setEnabled(index<count-1);});}}catch(Exception e){runOnUiThread(()->label.setText(R.string.pdf_unreadable));}});
    }
    private static class PdfState{volatile HttpURLConnection connection;final android.util.LruCache<Integer,Bitmap> pages=new android.util.LruCache<Integer,Bitmap>(24*1024*1024){@Override protected int sizeOf(Integer key,Bitmap bitmap){return bitmap.getAllocationByteCount();}};File file;ParcelFileDescriptor descriptor;PdfRenderer renderer;volatile boolean closed;int index;}
    private GradientDrawable surface(int color,int radius){GradientDrawable shape=new GradientDrawable();shape.setColor(color);shape.setCornerRadius(dp(radius));shape.setStroke(dp(1),Color.rgb(216,224,232));return shape;}
    private EditText field(){EditText field=new EditText(this);field.setTextColor(ink);field.setHintTextColor(Color.rgb(117,133,147));field.setTextSize(16);field.setPadding(dp(16),dp(12),dp(16),dp(12));field.setBackground(surface(Color.rgb(229,235,241),16));return field;}
    private LinearLayout panel(){LinearLayout panel=new LinearLayout(this);panel.setOrientation(LinearLayout.VERTICAL);panel.setPadding(dp(22),dp(22),dp(22),dp(22));panel.setBackground(surface(bg,24));return panel;}
    /** In-activity sheets share the existing compositor surface instead of allocating windows. */
    private Dialog sheet(View panel){
        FrameLayout overlay=new FrameLayout(this);overlay.setBackgroundColor(Color.argb(72,37,52,68));
        FrameLayout holder=new FrameLayout(this);holder.setPadding(dp(12),dp(12),dp(12),dp(12));android.widget.ScrollView scroll=new android.widget.ScrollView(this);scroll.setFillViewport(false);scroll.addView(panel,new android.widget.ScrollView.LayoutParams(-1,-2));holder.addView(scroll,new FrameLayout.LayoutParams(-1,-2));
        overlay.addView(holder,new FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM));
        FrameLayout host=findViewById(android.R.id.content);
        Dialog dialog=new Dialog(this,R.style.AwrDialog){
            private boolean showing;private android.content.DialogInterface.OnDismissListener listener;
            @Override public void setOnDismissListener(android.content.DialogInterface.OnDismissListener value){listener=value;}
            @Override public void show(){if(showing)return;showing=true;dialogs.add(this);root.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);host.addView(overlay,new FrameLayout.LayoutParams(-1,-1));overlay.requestApplyInsets();}
            @Override public boolean isShowing(){return showing;}
            @Override public void cancel(){LegacyActivity.this.dismiss(this,panel);}
            @Override public void dismiss(){if(!showing)return;showing=false;panel.animate().cancel();host.removeView(overlay);dialogs.remove(this);if(dialogs.isEmpty())root.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);if(listener!=null)listener.onDismiss(this);}
        };
        overlay.setOnClickListener(v->dialog.cancel());holder.setOnClickListener(v->{});
        holder.setOnApplyWindowInsetsListener((v,insets)->{if(Build.VERSION.SDK_INT>=30){android.graphics.Insets bars=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.ime());v.setPadding(dp(12)+bars.left,dp(12)+bars.top,dp(12)+bars.right,dp(12)+bars.bottom);}return insets;});
        return dialog;
    }
    private boolean reducedMotion(){return android.provider.Settings.Global.getFloat(getContentResolver(),android.provider.Settings.Global.ANIMATOR_DURATION_SCALE,1f)==0f;}
    private void animate(View panel,boolean opening){panel.animate().cancel();panel.setTranslationY(opening?dp(36):0);panel.setScaleX(opening?.94f:1);panel.setScaleY(opening?.94f:1);panel.setAlpha(1);panel.animate().translationY(opening?0:dp(36)).scaleX(opening?1:.94f).scaleY(opening?1:.94f).setDuration(reducedMotion()?0:opening?260:200).setInterpolator(new android.view.animation.DecelerateInterpolator(2f)).withLayer().setListener(null).start();}
    private void dismiss(Dialog dialog,View panel){if(Boolean.TRUE.equals(panel.getTag()))return;panel.setTag(Boolean.TRUE);animate(panel,false);panel.animate().setListener(new AnimatorListenerAdapter(){@Override public void onAnimationEnd(Animator animation){dialog.dismiss();dialogs.remove(dialog);}});}
    private boolean jsDialog(WebView view,String url,String message,String initial,JsResult result,Boolean cancellable){
        if(!trusted(Uri.parse(url))){result.cancel();return true;}
        LinearLayout panel=panel();panel.addView(text("Tars Agent",20));TextView body=text(message,16);body.setPadding(0,dp(16),0,dp(16));panel.addView(body);
        EditText input=initial!=null?field():null;if(input!=null){input.setText(initial);panel.addView(input,new LinearLayout.LayoutParams(-1,dp(60)));}
        Dialog dialog=sheet(panel);boolean[] settled={false};LinearLayout actions=new LinearLayout(this);
        if(cancellable!=null){Button cancel=button("取消","取消");cancel.setOnClickListener(v->{settled[0]=true;result.cancel();dismiss(dialog,panel);});actions.addView(cancel,new LinearLayout.LayoutParams(0,dp(56),1));}
        Button accept=button("确定","确定");accept.setOnClickListener(v->{settled[0]=true;if(result instanceof JsPromptResult)((JsPromptResult)result).confirm(input==null?"":input.getText().toString());else result.confirm();dismiss(dialog,panel);});actions.addView(accept,new LinearLayout.LayoutParams(0,dp(56),1));panel.addView(actions);
        dialog.setOnDismissListener(d->{dialogs.remove(dialog);if(!settled[0])result.cancel();});dialog.show();dialog.getWindow().setLayout(-1,-2);animate(panel,true);return true;
    }
    private Button button(String title,String description){Button button=new Button(this);button.setText(title);button.setTextSize(14);button.setTextColor(ink);button.setAllCaps(false);button.setMinWidth(dp(56));button.setMinimumHeight(dp(56));button.setPadding(dp(16),dp(8),dp(16),dp(8));button.setStateListAnimator(null);button.setElevation(0);android.graphics.drawable.StateListDrawable surface=new android.graphics.drawable.StateListDrawable();float density=getResources().getDisplayMetrics().density;surface.addState(new int[]{android.R.attr.state_pressed},new SoftSurface(density,true));surface.addState(new int[]{android.R.attr.state_selected},new SoftSurface(density,true));surface.addState(new int[]{},new SoftSurface(density,false));button.setBackground(surface);button.setContentDescription(description);return button;}
    private TextView text(String value,int size){TextView text=new TextView(this);text.setText(value);text.setTextColor(ink);text.setTextSize(size);text.setGravity(Gravity.CENTER_VERTICAL);return text;}
    private int dp(int value){return Math.round(value*getResources().getDisplayMetrics().density);}
    private void message(String text){if(isFinishing()||isDestroyed())return;notification.removeCallbacks(hideNotification);notification.setText(text);notification.setVisibility(View.VISIBLE);notification.postDelayed(hideNotification,5500);}
    private void navigateBack(){if(!dialogs.isEmpty()){for(Dialog dialog:new HashSet<>(dialogs))dialog.cancel();return;}if(active==workbench&&active.getUrl()!=null&&sameOrigin(Uri.parse(endpoint),Uri.parse(active.getUrl())))active.evaluateJavascript("(()=>{const e=document.querySelector('#overlay');if(e&&!e.hidden){document.querySelector('#close-sheet').click();return true;}return false;})()",value->{if(!"true".equals(value)){if(active.canGoBack())active.goBack();else finish();}});else if(active.canGoBack())active.goBack();else {select(workbench);}}
    // API 33+ registers the platform predictive-back dispatcher in onCreate; older devices use this fallback.
    @SuppressLint("GestureBackNavigation") @SuppressWarnings("deprecation") @Override public void onBackPressed(){navigateBack();}
    @Override protected void onActivityResult(int request,int result,Intent data){super.onActivityResult(request,result,data);if(request==7&&fileChooser!=null){Uri[] values=null;if(result==RESULT_OK&&data!=null){if(data.getClipData()!=null){values=new Uri[data.getClipData().getItemCount()];for(int i=0;i<values.length;i++)values[i]=data.getClipData().getItemAt(i).getUri();}else if(data.getData()!=null)values=new Uri[]{data.getData()};}fileChooser.onReceiveValue(values);fileChooser=null;}}
    @Override protected void onPause(){super.onPause();if(workbench!=null)workbench.onPause();if(happy!=null)happy.onPause();if(workbench!=null)workbench.pauseTimers();CookieManager.getInstance().flush();}
    @Override protected void onResume(){super.onResume();if(workbench!=null){workbench.resumeTimers();workbench.onResume();if(happy!=null)happy.onResume();}}
    @Override protected void onDestroy(){disposed=true;for(Dialog dialog:new HashSet<>(dialogs))dialog.dismiss();dialogs.clear();notification.removeCallbacks(hideNotification);if(fileChooser!=null)fileChooser.onReceiveValue(null);for(LegacyFrameBridge bridge:frameBridges.values())bridge.close();frameBridges.clear();if(workbench!=null)workbench.destroy();if(happy!=null)happy.destroy();worker.shutdown();cancellation.shutdown();super.onDestroy();}
    WebView testWebView(){return workbench;}
    LegacyFrameBridge testFrameBridge(){return frameBridges.get(workbench);}
    String happyRoutingScript(){return "(()=>{if(window.__tarsCodexRouting)return;window.__tarsCodexRouting=true;const route=()=>{if(/^\\/(?:new|new-session)\\/?$/.test(location.pathname))location.href="+org.json.JSONObject.quote(endpoint+"#new-task")+";};for(const method of ['pushState','replaceState']){const original=history[method];history[method]=function(...args){const result=original.apply(this,args);route();return result;};}addEventListener('popstate',route);route();})()";}
}
