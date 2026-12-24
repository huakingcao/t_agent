package com.tars.agent.mobile.local;

import android.content.*;
import androidx.test.platform.app.InstrumentationRegistry;
import com.tars.agent.mobile.HostGateway;
import org.json.*;
import org.junit.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.junit.Assert.*;

/** Durable phone-only records across an actual target process force-stop. No paid API is called. */
public class NewClientProcessDeathTest {
 final Context context=InstrumentationRegistry.getInstrumentation().getTargetContext();
 File checkpoint(){return new File(context.getFilesDir(),"new-client-process-checkpoint.json");}
 @Test public void prepareIndependentPhoneRecords()throws Exception{
  assertEquals("true",InstrumentationRegistry.getArguments().getString("ownedProcessDeath"));
  assertFalse("Previous owned checkpoint must be cleaned before preparing",checkpoint().exists());
  SharedPreferences profiles=context.getSharedPreferences("phone-model-v2",0),drafts=context.getSharedPreferences("phone-drafts-v3",0);
  LocalAgentEngine engine=new LocalAgentEngine(context);
  JSONObject saved=new JSONObject().put("profiles",profiles.getString("profiles",null)).put("pid",android.os.Process.myPid());
  engine.providers.save("deepseek","deepseek-flash","PHONE_PROCESS_DEATH_FIXTURE","enabled","high");
  JSONObject session=engine.create("deepseek","ask");String id=session.getString("id");
  saved.put("id",id).put("draft",drafts.getString(id,null));
  HostGateway recoveryHost=new HostGateway(context,"http://127.0.0.1:3199/");
  saved.put("recoveryBefore",recoveryHost.recoveryRequestId()==null?JSONObject.NULL:recoveryHost.recoveryRequestId());
  recoveryHost.recoveryRequestId("owned-recovery-process-death-id");
  session.getJSONArray("messages").put(new JSONObject().put("role","user").put("content","Owned restart fixture"));
  session.put("phase","running");engine.update(session);
  assertTrue(drafts.edit().putString(id,"Unsent phone draft").commit());
  try(FileOutputStream output=new FileOutputStream(checkpoint())){output.write(saved.toString().getBytes(StandardCharsets.UTF_8));output.getFD().sync();}
  engine.workers.shutdownNow();
 }
 @Test public void verifyIndependentPhoneRecordsWithoutReplay()throws Exception{
  assertEquals("true",InstrumentationRegistry.getArguments().getString("ownedProcessDeath"));
  JSONObject saved;
  try(InputStream input=new FileInputStream(checkpoint())){saved=new JSONObject(new String(LocalAgentEngine.readBounded(input,65536),StandardCharsets.UTF_8));}
  LocalAgentEngine engine=new LocalAgentEngine(context);String id=saved.getString("id");
  try{
   assertNotEquals("The target process must actually change",saved.getInt("pid"),android.os.Process.myPid());
   JSONObject profile=engine.providers.get("deepseek");
   assertEquals("PHONE_PROCESS_DEATH_FIXTURE",profile.getString("key"));assertEquals("high",profile.getString("effort"));
   JSONObject session=engine.getSession(id);assertEquals("interrupted",session.getString("phase"));
   assertEquals("Owned restart fixture",session.getJSONArray("messages").getJSONObject(0).getString("content"));
   assertEquals("Unsent phone draft",context.getSharedPreferences("phone-drafts-v3",0).getString(id,null));
   assertTrue("Restart must not replay an unconfirmed operation",engine.runs.isEmpty());
   assertEquals("owned-recovery-process-death-id",new HostGateway(context,"http://127.0.0.1:3199/").recoveryRequestId());
   assertFalse(engine.providers.publicProfiles().toString().contains("PHONE_PROCESS_DEATH_FIXTURE"));
  }finally{
   context.getSharedPreferences("phone-model-v2",0).edit().putString("profiles",saved.optString("profiles",null)).commit();
   context.getSharedPreferences("phone-drafts-v3",0).edit().putString(id,saved.optString("draft",null)).commit();
   new HostGateway(context,"http://127.0.0.1:3199/").recoveryRequestId(saved.isNull("recoveryBefore")?null:saved.getString("recoveryBefore"));
   engine.file(id).delete();checkpoint().delete();engine.workers.shutdownNow();
  }
 }
}
