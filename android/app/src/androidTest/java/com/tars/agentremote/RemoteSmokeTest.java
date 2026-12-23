package com.tars.agentremote;
import android.app.Instrumentation;
import android.content.Intent;
import android.graphics.Bitmap;
import android.webkit.CookieManager;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import static org.junit.Assert.*;
import java.io.FileOutputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
public class RemoteSmokeTest {
    private final Instrumentation instrumentation=InstrumentationRegistry.getInstrumentation();private MainActivity activity;
    private String evaluate(String script)throws Exception{CountDownLatch done=new CountDownLatch(1);AtomicReference<String> value=new AtomicReference<>();instrumentation.runOnMainSync(()->activity.testWebView().evaluateJavascript(script,result->{value.set(result);done.countDown();}));assertTrue(done.await(15,TimeUnit.SECONDS));return value.get();}
    private void await(String script)throws Exception{long end=System.currentTimeMillis()+60000;while(System.currentTimeMillis()<end){if("true".equals(evaluate(script)))return;Thread.sleep(200);}fail("Web state timeout: "+script+"; "+evaluate("document.body.innerText.slice(-1200)"));}
    private android.view.accessibility.AccessibilityNodeInfo node(String text)throws Exception{long end=System.currentTimeMillis()+15000;while(System.currentTimeMillis()<end){var root=instrumentation.getUiAutomation().getRootInActiveWindow();if(root!=null){var nodes=root.findAccessibilityNodeInfosByText(text);for(var node:nodes)if(node.getText()!=null&&text.contentEquals(node.getText()))return node;}Thread.sleep(150);}throw new AssertionError("Missing native UI: "+text);}
    private android.view.accessibility.AccessibilityNodeInfo editable(android.view.accessibility.AccessibilityNodeInfo root){if(root==null)return null;if("android.widget.EditText".contentEquals(root.getClassName()))return root;for(int i=0;i<root.getChildCount();i++){var found=editable(root.getChild(i));if(found!=null)return found;}return null;}
    private void click(String text)throws Exception{assertTrue(node(text).performAction(android.view.accessibility.AccessibilityNodeInfo.ACTION_CLICK));}
    private void shot(String name)throws Exception{Thread.sleep(650);Bitmap bitmap=instrumentation.getUiAutomation().takeScreenshot();try(FileOutputStream out=new FileOutputStream(instrumentation.getTargetContext().getFilesDir()+"/"+name+".png")){bitmap.compress(Bitmap.CompressFormat.PNG,100,out);}}
    @Test public void nativeAnimationPerformance()throws Exception{
        MainActivity.testEndpoint=InstrumentationRegistry.getArguments().getString("endpoint","http://127.0.0.1:3088/");String cookie=InstrumentationRegistry.getArguments().getString("pairCookie");instrumentation.runOnMainSync(()->CookieManager.getInstance().setCookie(MainActivity.testEndpoint,cookie));Intent launch=new Intent(instrumentation.getTargetContext(),MainActivity.class);launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);activity=(MainActivity)instrumentation.startActivitySync(launch);
        try{await("document.querySelector('#connection-label')?.textContent==='开发机在线'");Thread.sleep(1000);java.lang.reflect.Method settings=MainActivity.class.getDeclaredMethod("settings");settings.setAccessible(true);java.lang.reflect.Field dialogs=MainActivity.class.getDeclaredField("dialogs");dialogs.setAccessible(true);
            for(int i=0;i<14;i++){if(i==4){try(var fd=instrumentation.getUiAutomation().executeShellCommand("dumpsys gfxinfo com.tars.agentremote reset");var input=new android.os.ParcelFileDescriptor.AutoCloseInputStream(fd)){input.readAllBytes();}}
                instrumentation.runOnMainSync(()->{try{settings.invoke(activity);}catch(Exception e){throw new RuntimeException(e);}});Thread.sleep(450);
                instrumentation.runOnMainSync(()->{try{var active=(java.util.Set<android.app.Dialog>)dialogs.get(activity);for(var dialog:new java.util.HashSet<>(active))dialog.cancel();}catch(Exception e){throw new RuntimeException(e);}});Thread.sleep(350);
            }
            try(var fd=instrumentation.getUiAutomation().executeShellCommand("dumpsys gfxinfo com.tars.agentremote framestats");var input=new android.os.ParcelFileDescriptor.AutoCloseInputStream(fd);var output=new FileOutputStream(instrumentation.getTargetContext().getFilesDir()+"/animation-framestats.txt")){input.transferTo(output);}
        }finally{instrumentation.runOnMainSync(()->activity.finish());MainActivity.testEndpoint=null;}
    }
    @Test public void remoteWorkbenchDesktopAndNativePdf()throws Exception{
        MainActivity.testEndpoint=InstrumentationRegistry.getArguments().getString("endpoint","http://127.0.0.1:3088/");String cookie=InstrumentationRegistry.getArguments().getString("pairCookie");assertNotNull(cookie);String directory=InstrumentationRegistry.getArguments().getString("workDirectory");
        instrumentation.runOnMainSync(()->CookieManager.getInstance().setCookie(MainActivity.testEndpoint,cookie));Intent launch=new Intent(instrumentation.getTargetContext(),MainActivity.class);launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);activity=(MainActivity)instrumentation.startActivitySync(launch);
        try{
            await("document.querySelector('#connection-label')?.textContent==='开发机在线'");assertEquals("true",evaluate("document.documentElement.scrollWidth<=innerWidth"));
            click("⚙");node("连接设置");Thread.sleep(400);var address=editable(instrumentation.getUiAutomation().getRootInActiveWindow());assertNotNull(address);android.os.Bundle inputArgs=new android.os.Bundle();inputArgs.putCharSequence(android.view.accessibility.AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,"https://invalid.example/");assertTrue(address.performAction(android.view.accessibility.AccessibilityNodeInfo.ACTION_SET_TEXT,inputArgs));click("保存");node("请输入有效的 Tailscale HTTPS 地址");shot("awr-settings");click("取消");Thread.sleep(350);
            // Every native JS modal uses the same AWR card, with results/cancellation preserved.
            evaluate("setTimeout(()=>{window.uiAlert=false;alert('AWR 提示验证');window.uiAlert=true;},0)");node("AWR 提示验证");shot("awr-alert");click("确定");await("window.uiAlert===true");
            evaluate("setTimeout(()=>{window.uiConfirm=confirm('AWR 确认验证')},0)");node("AWR 确认验证");click("取消");await("window.uiConfirm===false");
            evaluate("setTimeout(()=>{window.uiPrompt=prompt('AWR 输入验证','验证文字')},0)");node("验证文字");shot("awr-prompt");click("确定");await("window.uiPrompt==='验证文字'");
            evaluate("setTimeout(()=>{window.uiBack=confirm('返回取消验证')},0)");node("返回取消验证");instrumentation.sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK);await("window.uiBack===false");
            // Repeated pop in/out exercises cancellation and avoids cloning large sheet bodies.
            evaluate("document.querySelector('[data-page=sessions]').click()");await("!!document.querySelector('#new-task')");
            for(int i=0;i<8;i++){evaluate("document.querySelector('#new-task').click()");await("!document.querySelector('#task-model')?.disabled");assertEquals("true",evaluate("document.querySelectorAll('.genie-strip').length===0"));evaluate("document.querySelector('#close-sheet').click()");await("document.querySelector('#overlay').hidden");}
            evaluate("document.querySelector('#new-task').click()");await("!document.querySelector('#task-model')?.disabled");evaluate("document.querySelector('#task-model').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true}))");await("!!document.querySelector('.choice-card')");shot("awr-model-choices");evaluate("document.querySelector('.choice-card button:last-child').click()");evaluate("document.querySelector('#close-sheet').click()");await("document.querySelector('#overlay').hidden");
            evaluate("window.VideoDecoder=class{static isConfigSupported(){return Promise.reject(new DOMException('unsupported vendor codec','NotSupportedError'));}};");
            String id=InstrumentationRegistry.getArguments().getString("activeThread");assertNotNull(id);evaluate("document.querySelector('[data-history=\""+id+"\"]').click()");await("document.querySelector('#remote-status')?.textContent.startsWith('实时连接') && document.querySelector('#remote-screen canvas')?.width===3440");assertEquals("true",evaluate("!document.querySelector('#chat-form') && !!document.querySelector('#remote-fill')"));shot("awr-native-desktop");evaluate("document.querySelector('#remote-fit').click();document.querySelector('#remote-pan').click()");evaluate("document.querySelector('#close-sheet').click()");await("document.querySelector('#overlay').hidden");
            evaluate("document.querySelector('[data-page=files]').click()");await("typeof document.querySelector('#load-directory')?.onclick==='function'");evaluate("document.querySelector('#file-directory').value="+org.json.JSONObject.quote(directory+"/tests/fixtures")+";document.querySelector('#load-directory').click()");await("!!document.querySelector('[data-file$=\"android-smoke.pdf\"]')");evaluate("document.querySelector('[data-file$=\"android-smoke.pdf\"]').click()");await("!!document.querySelector('#sheet-body a[href^=\"/api/preview\"]')");evaluate("document.querySelector('#sheet-body a').click()");node("1 / 1");shot("awr-pdf");click("关闭");
        try(var descriptor=instrumentation.getUiAutomation().executeShellCommand("dumpsys gfxinfo com.tars.agentremote framestats");var stream=new android.os.ParcelFileDescriptor.AutoCloseInputStream(descriptor);var output=new FileOutputStream(instrumentation.getTargetContext().getFilesDir()+"/ui-framestats.txt")){stream.transferTo(output);}
        }finally{instrumentation.runOnMainSync(()->activity.finish());MainActivity.testEndpoint=null;}
    }
}
