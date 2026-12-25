package com.tars.agent.mobile.local;

import android.content.Context;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

/** Real HTTPS and Android harness; credentials never enter reports or workstation transport. */
public class OfficialPhoneProviderTest {
    @Test public void officialStreamingAndAndroidFileTool() throws Exception {
        assertEquals("true", InstrumentationRegistry.getArguments().getString("authorizedPhoneProviderTest"));
        Context context=InstrumentationRegistry.getInstrumentation().getTargetContext();
        File credentials=new File(context.getExternalFilesDir(null),"phone-provider-live-credentials.json");
        JSONObject config=new JSONObject(new String(Files.readAllBytes(credentials.toPath()),StandardCharsets.UTF_8));
        assertTrue(credentials.delete());
        LocalAgentEngine engine=new LocalAgentEngine(context);
        String original=engine.providers.profiles().toString();
        JSONObject report=new JSONObject().put("realAndroidHarness",true).put("workstationTransport",false);
        JSONArray results=new JSONArray();report.put("providers",results);
        boolean passed=true;
        try {
            LocalAgentEngine.testFactory=null;
            for(int i=0;i<config.getJSONArray("profiles").length();i++) {
                JSONObject profile=config.getJSONArray("profiles").getJSONObject(i);
                String kind=profile.getString("kind"),model=profile.getString("model");
                JSONObject result=new JSONObject().put("kind",kind).put("model",model);results.put(result);
                String id=null;String filename="official-acceptance-"+UUID.randomUUID()+".txt";
                File output=new File(engine.workspace,filename);
                try {
                    engine.providers.save(kind,model,profile.getString("key"));
                    JSONObject answer=new LocalModelApi().complete(engine.providers.get(kind),
                        new JSONArray().put(new JSONObject().put("role","user").put("content","Reply only OFFICIAL_PHONE_API_OK.")),null,delta->{});
                    assertTrue(answer.getString("content").contains("OFFICIAL_PHONE_API_OK"));
                    result.put("officialStreaming",true);
                    id=engine.create(kind,"full").getString("id");
                    engine.enqueue(id,"Use write_file to write exactly PHONE_ANDROID_TOOL_OK to the relative file "+filename+
                        ". Then use read_file to verify it and reply PHONE_ANDROID_TOOL_OK. Do not use other tools or files.",UUID.randomUUID().toString());
                    engine.execute(id);
                    long deadline=android.os.SystemClock.elapsedRealtime()+240000;
                    while(engine.runs.containsKey(id)&&android.os.SystemClock.elapsedRealtime()<deadline)Thread.sleep(100);
                    assertFalse("Official task timed out",engine.runs.containsKey(id));
                    JSONObject session=engine.getSession(id);
                    result.put("taskPhase",session.optString("phase"));
                    assertEquals("Official task did not complete", "completed",session.getString("phase"));
                    assertEquals("PHONE_ANDROID_TOOL_OK",new String(Files.readAllBytes(output.toPath()),StandardCharsets.UTF_8).trim());
                    boolean write=false,read=false;
                    JSONArray messages=session.getJSONArray("messages");
                    for(int j=0;j<messages.length();j++) {
                        JSONObject message=messages.getJSONObject(j);
                        if("tool".equals(message.optString("role"))) {
                            write|="write_file".equals(message.optString("name"));
                            read|="read_file".equals(message.optString("name"));
                        }
                    }
                    assertTrue("Actual Android file tools must execute",write&&read);
                    result.put("androidWriteAndRead",true).put("passed",true);
                } catch(Throwable error) {
                    passed=false;
                    // Provider error bodies, requests and keys are deliberately excluded.
                    result.put("passed",false).put("errorClass",error.getClass().getSimpleName());
                    String message=error.getMessage();
                    if(message!=null&&(message.startsWith("模型")||message.startsWith("API Key")))result.put("reason",message);
                } finally {
                    if(id!=null) {
                        engine.stop(id);
                        long deadline=android.os.SystemClock.elapsedRealtime()+10000;
                        while(engine.runs.containsKey(id)&&android.os.SystemClock.elapsedRealtime()<deadline)Thread.sleep(100);
                        if(!engine.runs.containsKey(id)){engine.file(id).delete();engine.memory.remove(id);}
                    }
                    output.delete();
                }
            }
        } finally {
            engine.workers.shutdownNow();engine.workers.awaitTermination(10,TimeUnit.SECONDS);
            new EncryptedStore(context,"phone-local-api-v1").cookie(original);
            config=null;credentials.delete();
            report.put("passed",passed).put("credentialsRestored",true);
            Files.write(new File(context.getFilesDir(),"official-phone-provider-result.json").toPath(),report.toString().getBytes(StandardCharsets.UTF_8));
        }
        assertTrue("Official provider acceptance failed; inspect sanitized private report",passed);
    }
}
