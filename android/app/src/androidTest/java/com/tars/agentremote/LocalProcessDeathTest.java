package com.tars.agentremote;
import static org.junit.Assert.*;
import android.content.*;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.*;
import java.nio.charset.StandardCharsets;
import org.json.*;
import org.junit.Test;

/** Invoked in two separate processes by the release gate. */
public class LocalProcessDeathTest {
 final Context context=InstrumentationRegistry.getInstrumentation().getTargetContext();
 void pid(String name)throws Exception{try(FileOutputStream out=new FileOutputStream(new File(context.getFilesDir(),name))){out.write(String.valueOf(android.os.Process.myPid()).getBytes(StandardCharsets.UTF_8));}}
 @Test public void prepare()throws Exception{
  LocalAgentEngine engine=LocalAgentEngine.get(context);
  engine.providers.save("deepseek","deepseek-flash","LOCAL_DEATH_TEST_KEY");
  JSONObject s=engine.create("deepseek","ask");String id=s.getString("id");
  engine.enqueue(id,"Do not resend this phone turn",java.util.UUID.randomUUID().toString());
  s=engine.getSession(id);s.put("phase","running");engine.update(s);
  context.getSharedPreferences("local-death-test",0).edit().putString("id",id).commit();
  context.getSharedPreferences("com.tars.agentremote.MainActivity",0).edit().putString("local-draft-"+id,"PHONE_DRAFT_SURVIVES").commit();
  pid("local-prepared-pid.txt");
 }
 @Test public void verify()throws Exception{
  LocalAgentEngine engine=LocalAgentEngine.get(context);String id=context.getSharedPreferences("local-death-test",0).getString("id","");
  JSONObject s=engine.getSession(id);assertEquals("interrupted",s.getString("phase"));assertEquals(1,s.getJSONArray("messages").length());
  assertTrue(engine.runs.isEmpty());assertEquals("LOCAL_DEATH_TEST_KEY",engine.providers.get("deepseek").getString("key"));
  assertEquals("PHONE_DRAFT_SURVIVES",context.getSharedPreferences("com.tars.agentremote.MainActivity",0).getString("local-draft-"+id,""));
  pid("local-verified-pid.txt");
 }
}
