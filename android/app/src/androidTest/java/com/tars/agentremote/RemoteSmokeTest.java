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
    private final Instrumentation instrumentation=InstrumentationRegistry.getInstrumentation();
    private MainActivity activity;
    private android.view.View sessionTab(android.view.View view){if("本机 Codex 会话与新任务".contentEquals(view.getContentDescription()==null?"":view.getContentDescription()))return view;if(view instanceof android.view.ViewGroup){android.view.ViewGroup group=(android.view.ViewGroup)view;for(int i=0;i<group.getChildCount();i++){android.view.View found=sessionTab(group.getChildAt(i));if(found!=null)return found;}}return null;}
    private String evaluate(String script) throws Exception {
        CountDownLatch done=new CountDownLatch(1);AtomicReference<String> value=new AtomicReference<>();
        instrumentation.runOnMainSync(()->activity.testWebView().evaluateJavascript(script,result->{value.set(result);done.countDown();}));
        assertTrue("JavaScript callback timed out",done.await(15,TimeUnit.SECONDS));return value.get();
    }
    private void await(String script) throws Exception {
        long end=System.currentTimeMillis()+60000;
        while(System.currentTimeMillis()<end){if("true".equals(evaluate(script)))return;Thread.sleep(300);}
        fail("WebView did not reach expected state: "+script+"; visible page: "+evaluate("document.body.innerText.slice(-1600)"));
    }
    @Test public void remoteWorkbenchDesktopAndNativePdf() throws Exception {
        MainActivity.testEndpoint="http://127.0.0.1:3088/";
        String cookie=InstrumentationRegistry.getArguments().getString("pairCookie");assertNotNull("test pairing cookie required",cookie);
        String workDirectory=InstrumentationRegistry.getArguments().getString("workDirectory");assertNotNull(workDirectory);
        instrumentation.runOnMainSync(()->CookieManager.getInstance().setCookie(MainActivity.testEndpoint,cookie));
        Intent launch=new Intent(instrumentation.getTargetContext(),MainActivity.class);launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        activity=(MainActivity)instrumentation.startActivitySync(launch);
        try {
            await("document.querySelector('#connection-button')?.textContent.includes('已连接') || document.querySelector('.badge')?.textContent.includes('已连接')");
            assertEquals("true",evaluate("document.documentElement.scrollWidth<=innerWidth"));
            evaluate("document.querySelector('[data-page=history]').click()");
            await("document.querySelectorAll('[data-history]').length>0");
            evaluate("document.querySelector('[data-page=tools]').click()");await("!!document.querySelector('#desktop-screen')");
            evaluate("document.querySelector('#desktop-screen').click()");
            await("document.querySelector('#desktop-image')?.naturalWidth===3440");
            assertEquals("true",evaluate("document.querySelector('#desktop-state').textContent.includes('1440')"));
            await("[...document.querySelector('#desktop-window').options].some(o=>o.textContent==='Tars Remote Desktop Verification')");
            evaluate("document.querySelector('#desktop-enable').checked=true;const s=document.querySelector('#desktop-window');s.value=[...s.options].find(o=>o.textContent==='Tars Remote Desktop Verification').value;s.dispatchEvent(new Event('change'));");
            await("document.querySelector('#desktop-state').textContent.includes('1440')");
            evaluate("document.querySelector('#desktop-enable').checked=true;const i=document.querySelector('#desktop-image'),r=i.getBoundingClientRect();const x=r.left+210/3440*r.width,y=r.top+332/1440*r.height;i.dispatchEvent(new PointerEvent('pointerdown',{clientX:x,clientY:y,pointerId:1}));i.dispatchEvent(new PointerEvent('pointerup',{clientX:x,clientY:y,pointerId:1}));");
            await("document.querySelector('#desktop-state').textContent.includes('1440')");
            evaluate("document.querySelector('#desktop-text').value='安卓手机输入验证';document.querySelector('#desktop-type-form').dispatchEvent(new Event('submit',{cancelable:true}));");
            await("document.querySelector('#desktop-state').textContent.includes('1440')");
            evaluate("document.querySelector('#close-sheet').click()");await("document.querySelector('#overlay').hidden");
            instrumentation.runOnMainSync(()->sessionTab(activity.findViewById(android.R.id.content)).performClick());
            await("location.hash==='#sessions' && !!document.querySelector('#refresh-sessions')");
            String activeThread=InstrumentationRegistry.getArguments().getString("activeThread");assertNotNull(activeThread);
            evaluate("document.querySelector('[data-history=\""+activeThread+"\"]').click()");
            await("document.querySelector('#chat-status')?.textContent.includes('active') && !!document.querySelector('#chat-form')");
            assertEquals("true",evaluate("document.querySelector('#sheet-body').textContent.includes('两端可同时打开') && !document.querySelector('#resume-confirm')"));
            evaluate("document.querySelector('#close-sheet').click()");await("document.querySelector('#overlay').hidden");
            evaluate("document.querySelector('#new-task').click()");
            await("typeof document.querySelector('#task-form')?.onsubmit==='function' && !document.querySelector('#task-model').disabled");
            assertEquals("\"gpt-6.1-sol\"",evaluate("document.querySelector('#task-model').value"));
            assertEquals("true",evaluate("[...document.querySelector('#task-model').options].some(o=>o.value==='deepseek-v4-pro') && ![...document.querySelector('#task-model').options].some(o=>o.value.includes('claude'))"));
            evaluate("document.querySelector('#task-directory').value="+org.json.JSONObject.quote(workDirectory)+";document.querySelector('#task-prompt').value='This is an Android native app remote task verification. Do not use tools, read files, execute commands or change files. Only reply ANDROID_NATIVE_TASK_OK.';document.querySelector('#task-form').dispatchEvent(new Event('submit',{cancelable:true}));");
            await("!!document.querySelector('#task-open-chat[data-thread]')");
            assertEquals("true",evaluate("document.querySelector('#task-result').textContent.includes('gpt-6.1-sol') && document.querySelector('#task-result').textContent.includes('medium')"));
            String sessionUrl=evaluate("document.querySelector('#task-open-chat').dataset.thread");
            try(FileOutputStream out=new FileOutputStream(instrumentation.getTargetContext().getFilesDir()+"/android-task-url.txt")){out.write(sessionUrl.getBytes(java.nio.charset.StandardCharsets.UTF_8));}
            evaluate("document.querySelector('#task-open-chat').click()");
            await("document.querySelector('#chat-messages')?.textContent.includes('ANDROID_NATIVE_TASK_OK')");
            evaluate("document.querySelector('#chat-open-desktop').click()");
            await("document.querySelector('#toast')?.textContent.includes('已在电脑打开')");
            String sameId=evaluate("document.querySelector('#chat-status').textContent.split(' · ').at(-1)");
            evaluate("document.querySelector('#chat-text').value='仅回复 ANDROID_SHARED_FOLLOWUP_OK，不使用工具，不修改文件。';document.querySelector('#chat-form').dispatchEvent(new Event('submit',{cancelable:true}));");
            await("document.querySelector('#chat-messages')?.textContent.includes('ANDROID_SHARED_FOLLOWUP_OK') && document.querySelector('#chat-status')?.textContent.includes('idle')");
            assertEquals(sameId,evaluate("document.querySelector('#chat-status').textContent.split(' · ').at(-1)"));
            Bitmap sharedScreenshot=instrumentation.getUiAutomation().takeScreenshot();
            try(FileOutputStream out=new FileOutputStream(instrumentation.getTargetContext().getFilesDir()+"/android-shared-chat.png")){sharedScreenshot.compress(Bitmap.CompressFormat.PNG,100,out);}
            evaluate("document.querySelector('#close-sheet').click()");await("document.querySelector('#overlay').hidden");
            evaluate("document.querySelector('[data-page=files]').click()");await("typeof document.querySelector('#load-directory')?.onclick==='function'");
            evaluate("document.querySelector('#file-directory').value="+org.json.JSONObject.quote(workDirectory+"/tests/fixtures")+";document.querySelector('#load-directory').click()");
            await("!!document.querySelector('[data-file$=\"android-smoke.pdf\"]')");
            evaluate("document.querySelector('[data-file$=\"android-smoke.pdf\"]').click()");
            await("!!document.querySelector('#sheet-body a[href^=\"/api/preview\"]')");
            evaluate("document.querySelector('#sheet-body a').click()");
            long end=System.currentTimeMillis()+30000;boolean pdf=false;
            while(System.currentTimeMillis()<end){android.view.accessibility.AccessibilityNodeInfo root=instrumentation.getUiAutomation().getRootInActiveWindow();if(root!=null&&!root.findAccessibilityNodeInfosByText("1 / 1").isEmpty())pdf=true;if(pdf)break;Thread.sleep(300);}
            assertTrue("native PDF renderer failed",pdf);
            Bitmap screenshot=instrumentation.getUiAutomation().takeScreenshot();
            try(FileOutputStream out=new FileOutputStream(instrumentation.getTargetContext().getFilesDir()+"/android-native-pdf.png")){screenshot.compress(Bitmap.CompressFormat.PNG,100,out);}
            instrumentation.sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK);
            Thread.sleep(400);
            evaluate("(()=>{const a=document.createElement('a');a.href='https://app.happy.engineering/new';a.textContent='Happy new';document.body.append(a);a.click();})()");
            await("!document.querySelector('#task-model')?.disabled && document.querySelector('#task-model')?.value==='gpt-6.1-sol'");
            evaluate(activity.happyRoutingScript());evaluate("history.pushState({},'', '/new')");
            await("location.pathname==='/' && location.hash==='#sessions' && !document.querySelector('#task-model')?.disabled && document.querySelector('#task-model')?.value==='gpt-6.1-sol'");
        } finally {instrumentation.runOnMainSync(()->activity.finish());MainActivity.testEndpoint=null;}
    }
}
