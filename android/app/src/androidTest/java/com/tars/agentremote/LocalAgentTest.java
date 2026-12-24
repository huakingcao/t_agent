package com.tars.agentremote;

import static org.junit.Assert.*;
import android.app.*;
import android.content.*;
import android.view.*;
import android.widget.*;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.*;
import org.junit.*;

/** Phone execution acceptance, with protocol fixtures, never using a workstation key. */
public class LocalAgentTest {
 final Instrumentation instrumentation=InstrumentationRegistry.getInstrumentation();
 final Context context=instrumentation.getTargetContext();
 LocalAgentEngine engine;
 @Before public void setup()throws Exception{
  engine=new LocalAgentEngine(context);
  engine.providers.save("deepseek","deepseek-flash","PHONE_ONLY_TEST_SECRET");
  engine.providers.save("glm","glm-5.4","GLM_PHONE_ONLY_TEST_SECRET");
 }
 @After public void cleanup(){
  LocalAgentEngine.testFactory=null;
  for(String id:engine.runs.keySet())engine.stop(id);
  engine.workers.shutdownNow();
 }
 interface Checked {void run()throws Exception;}
 void rejects(Checked action)throws Exception{try{action.run();fail("Expected rejection");}catch(Exception expected){}}
 JSONObject session(String permission)throws Exception{return engine.create("deepseek",permission);}
 JSONObject await(String id)throws Exception{
  long end=System.currentTimeMillis()+15000;
  while(engine.runs.containsKey(id)&&System.currentTimeMillis()<end)Thread.sleep(30);
  assertFalse("Local run did not finish",engine.runs.containsKey(id));return engine.getSession(id);
 }
 static final class Connection extends HttpURLConnection {
  final ByteArrayOutputStream sent=new ByteArrayOutputStream();final String response;final int status;
  Connection(URL url,String response,int status){super(url);this.response=response;this.status=status;}
  public void connect(){}public void disconnect(){}public boolean usingProxy(){return false;}
  public OutputStream getOutputStream(){return sent;}public int getResponseCode(){return status;}
  public InputStream getInputStream(){return new ByteArrayInputStream(response.getBytes(StandardCharsets.UTF_8));}
 }
 static String event(JSONObject delta)throws Exception{return "data: "+new JSONObject().put("choices",new JSONArray().put(new JSONObject().put("delta",delta)))+"\n\n";}
 @Test public void phoneCredentialsAndEndpointsAreIndependent()throws Exception{
  NativeStore workstation=new NativeStore(context,"https://unrelated.ts.net/");workstation.cookie("WORKSTATION_COOKIE");
  assertEquals("WORKSTATION_COOKIE",workstation.cookie());
  assertEquals("PHONE_ONLY_TEST_SECRET",engine.providers.get("deepseek").getString("key"));
  assertFalse(engine.providers.publicProfiles().toString().contains("TEST_SECRET"));
  String stored=new NativeStore(context,"phone-local-api-v1").get("cookie");
  assertFalse(stored.contains("TEST_SECRET"));
  assertEquals("https://api.deepseek.com",LocalProviderStore.endpoint("deepseek"));
  assertEquals("https://open.bigmodel.cn/api/paas/v4",LocalProviderStore.endpoint("glm"));
  rejects(()->engine.providers.save("unknown","model","key"));
  rejects(()->engine.providers.save("glm","model","bad\nkey"));
  engine.providers.remove("glm");rejects(()->engine.providers.get("glm"));
 }
 @Test public void bothProvidersUseOfficialBearerStreamingProtocol()throws Exception{
  for(String kind:new String[]{"deepseek","glm"}){
   Connection[] observed={null};
   String stream=event(new JSONObject().put("reasoning_content","thinking"))+event(new JSONObject().put("content","你"))+event(new JSONObject().put("content","好"))+"data: [DONE]\n\n";
   LocalModelApi api=new LocalModelApi(){HttpURLConnection connect(URL url){return observed[0]=new Connection(url,stream,200);}};
   AtomicInteger deltas=new AtomicInteger();
   JSONObject answer=api.complete(engine.providers.get(kind),new JSONArray().put(new JSONObject().put("role","user").put("content","hello")),LocalAgentEngine.toolSpecs(),delta->deltas.incrementAndGet());
   assertEquals("你好",answer.getString("content"));assertEquals("thinking",answer.getString("reasoning_content"));assertEquals(3,deltas.get());
   assertEquals(LocalProviderStore.endpoint(kind)+"/chat/completions",observed[0].getURL().toString());
   assertEquals("Bearer "+engine.providers.get(kind).getString("key"),observed[0].getRequestProperty("Authorization"));
   assertFalse(observed[0].getInstanceFollowRedirects());
   JSONObject sent=new JSONObject(observed[0].sent.toString("UTF-8"));assertTrue(sent.getBoolean("stream"));assertEquals(5,sent.getJSONArray("tools").length());
  }
 }
 @Test public void fragmentedToolsAndConnectionErrorsRemainActionable()throws Exception{
  String a=event(new JSONObject().put("tool_calls",new JSONArray().put(new JSONObject().put("index",0).put("id","call_phone").put("function",new JSONObject().put("name","write_").put("arguments","{\"path\":\"")))));
  String b=event(new JSONObject().put("tool_calls",new JSONArray().put(new JSONObject().put("index",0).put("function",new JSONObject().put("name","file").put("arguments","test.txt\",\"text\":\"ok\"}")))));
  LocalModelApi api=new LocalModelApi();JSONObject message=new JSONObject().put("content","");TreeMap<Integer,JSONObject> calls=new TreeMap<>();
  api.parse(new BufferedReader(new StringReader(a+b+"data: [DONE]\n")),message,calls,d->{});
  assertEquals("write_file",calls.get(0).getJSONObject("function").getString("name"));
  assertEquals("ok",new JSONObject(calls.get(0).getJSONObject("function").getString("arguments")).getString("text"));
  rejects(()->api.parse(new BufferedReader(new StringReader("data: {broken\n")),new JSONObject(),new TreeMap<>(),d->{}));
  rejects(()->api.parse(new BufferedReader(new StringReader(event(new JSONObject().put("content","partial")))),new JSONObject(),new TreeMap<>(),d->{}));
  for(int status:new int[]{401,403,429,302,500}){
   LocalModelApi errorApi=new LocalModelApi(){HttpURLConnection connect(URL url){return new Connection(url,"SECRET_FROM_SERVER",status);}};
   try{errorApi.complete(engine.providers.get("deepseek"),new JSONArray(),null,d->{});fail();}catch(IOException e){assertFalse(e.getMessage().contains("SECRET"));assertFalse(e.getMessage().contains("PHONE_ONLY"));}
  }
  api.cancel();rejects(()->api.complete(engine.providers.get("deepseek"),new JSONArray(),null,d->{}));
 }
 @Test public void phoneHarnessExecutesFilesAndCommandWithoutWorkstation()throws Exception{
  AtomicInteger count=new AtomicInteger();String filename="acceptance-"+UUID.randomUUID()+".txt";
  LocalAgentEngine.testFactory=()->new LocalModelApi(){JSONObject complete(JSONObject profile,JSONArray messages,JSONArray tools,Delta callback)throws Exception{
   JSONObject answer=new JSONObject().put("role","assistant").put("content","").put("reasoning_content","phone reasoning");
   if(count.incrementAndGet()==1)answer.put("tool_calls",new JSONArray().put(new JSONObject().put("id","write1").put("type","function").put("function",new JSONObject().put("name","write_file").put("arguments",new JSONObject().put("path",filename).put("text","phone executed").toString()))));
   else{assertEquals("tool",messages.getJSONObject(messages.length()-1).getString("role"));answer.put("content","done locally");}
   callback.changed(answer);return answer;
  }};
  JSONObject s=session("full");String id=s.getString("id"),request=UUID.randomUUID().toString();engine.enqueue(id,"write local file",request);engine.execute(id);engine.execute(id);
  JSONObject done=await(id);assertEquals("completed",done.getString("phase"));assertEquals(2,count.get());
  assertEquals("phone executed",((JSONObject)engine.tool(id,s,"read_file",new JSONObject().put("path",filename),new LocalAgentEngine.Run())).getString("text"));
  engine.enqueue(id,"write local file",request);assertFalse(engine.runs.containsKey(id));assertEquals(1,engine.getSession(id).getJSONArray("requests").length());
  rejects(()->engine.enqueue(id,"changed",request));
  JSONObject command=(JSONObject)engine.tool(id,s,"run_command",new JSONObject().put("command","printf 'android-command-ok'"),new LocalAgentEngine.Run());
  assertEquals(0,command.getInt("code"));assertEquals("android-command-ok",command.getString("output"));
 }
 @Test public void permissionsApprovalAndPathEscapesAreEnforced()throws Exception{
  JSONObject read=session("read");rejects(()->engine.tool(read.getString("id"),read,"write_file",new JSONObject().put("path","denied.txt").put("text","bad"),new LocalAgentEngine.Run()));
  rejects(()->engine.resolve("../outside.txt",false));rejects(()->engine.resolve("/sdcard/outside.txt",false));
  rejects(()->engine.tool("",read,"unknown",new JSONObject(),new LocalAgentEngine.Run()));
  for(boolean allow:new boolean[]{false,true}){
   JSONObject ask=session("ask");String id=ask.getString("id"),name="approval-"+UUID.randomUUID()+".txt";LocalAgentEngine.Run run=new LocalAgentEngine.Run();engine.runs.put(id,run);
   Exception[] failure={null};Thread thread=new Thread(()->{try{engine.tool(id,ask,"write_file",new JSONObject().put("path",name).put("text","approved"),run);}catch(Exception e){failure[0]=e;}});thread.start();
   long end=System.currentTimeMillis()+5000;while(engine.approval(id)==null&&System.currentTimeMillis()<end)Thread.sleep(20);assertNotNull(engine.approval(id));
   engine.decide(id,allow);thread.join(5000);assertFalse(thread.isAlive());assertEquals(allow,engine.resolve(name,false).exists());assertEquals(!allow,failure[0]!=null);engine.runs.remove(id);
  }
 }
 @Test public void cancelStopsCommandChildrenAndRestartDoesNotResend()throws Exception{
  JSONObject s=session("full");String id=s.getString("id");LocalAgentEngine.Run run=new LocalAgentEngine.Run();engine.runs.put(id,run);
  Thread command=new Thread(()->{try{engine.tool(id,s,"run_command",new JSONObject().put("command","sleep 60 & wait"),run);}catch(Exception expected){}});command.start();
  long end=System.currentTimeMillis()+5000;while((run.process==null||!LocalAgentEngine.processIds.containsKey(run.process))&&System.currentTimeMillis()<end)Thread.sleep(20);
  assertNotNull(run.process);int pid=LocalAgentEngine.processIds.get(run.process);engine.stop(id);command.join(5000);assertFalse(command.isAlive());assertFalse(new File("/proc/"+pid).exists());engine.runs.remove(id);
  s.put("phase","running");engine.update(s);LocalAgentEngine restarted=new LocalAgentEngine(context);
  assertEquals("interrupted",restarted.getSession(id).getString("phase"));assertTrue(restarted.runs.isEmpty());restarted.workers.shutdownNow();
 }
 @Test public void mobileUiIsUsableWithoutPairingAndKeepsDraftAndChat()throws Exception{
  MainActivity.testEndpoint="http://127.0.0.1:31999/";
  MainActivity activity=(MainActivity)instrumentation.startActivitySync(new Intent(context,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
  try{
   java.lang.reflect.Method navigate=MainActivity.class.getDeclaredMethod("navigate",String.class);navigate.setAccessible(true);
   instrumentation.runOnMainSync(()->{try{navigate.invoke(activity,"手机本地Agent");}catch(Exception e){throw new RuntimeException(e);}});
   java.lang.reflect.Field field=MainActivity.class.getDeclaredField("localAgent");field.setAccessible(true);NativeLocalAgent ui=(NativeLocalAgent)field.get(activity);
   JSONObject s=ui.engine.create("deepseek","ask");String id=s.getString("id");
   instrumentation.runOnMainSync(()->{ui.open(id);ui.input.setText("preserved phone draft");});Thread.sleep(700);
   java.lang.reflect.Method render=MainActivity.class.getDeclaredMethod("render");render.setAccessible(true);
   instrumentation.runOnMainSync(()->{try{render.invoke(activity);}catch(Exception e){throw new RuntimeException(e);}});
   assertEquals(id,ui.current);assertEquals("preserved phone draft",ui.input.getText().toString());
   instrumentation.runOnMainSync(()->{ui.list();ui.open(id);});assertEquals("preserved phone draft",ui.input.getText().toString());
   java.lang.reflect.Field dialogs=MainActivity.class.getDeclaredField("dialogs");dialogs.setAccessible(true);assertTrue(((Collection<?>)dialogs.get(activity)).isEmpty());
  }finally{instrumentation.runOnMainSync(()->activity.finish());MainActivity.testEndpoint=null;}
 }
 @Test public void localForegroundTaskSurvivesClosingActivityWithoutDuplicate()throws Exception{
  MainActivity.testEndpoint="http://127.0.0.1:31999/";AtomicInteger calls=new AtomicInteger();
  LocalAgentEngine.testFactory=()->new LocalModelApi(){JSONObject complete(JSONObject p,JSONArray messages,JSONArray tools,Delta delta)throws Exception{
   calls.incrementAndGet();Thread.sleep(1200);return new JSONObject().put("role","assistant").put("content","FOREGROUND_PHONE_OK");
  }};
  MainActivity activity=(MainActivity)instrumentation.startActivitySync(new Intent(context,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
  try{
   LocalAgentEngine running=LocalAgentEngine.get(context);JSONObject s=running.create("deepseek","ask");String id=s.getString("id");
   instrumentation.runOnMainSync(()->{
    NativeLocalAgent ui=new NativeLocalAgent(activity);ui.open(id);ui.input.setText("foreground phone task");ui.send.performClick();
   });
   long end=System.currentTimeMillis()+10000;while(!running.runs.containsKey(id)&&System.currentTimeMillis()<end)Thread.sleep(20);assertTrue(running.runs.containsKey(id));
   instrumentation.runOnMainSync(()->activity.finish());
   while(running.runs.containsKey(id)&&System.currentTimeMillis()<end)Thread.sleep(50);
   assertEquals("completed",running.getSession(id).getString("phase"));assertEquals(1,calls.get());
   assertEquals("",activity.getPreferences(0).getString("local-draft-"+id,""));
  }finally{MainActivity.testEndpoint=null;instrumentation.runOnMainSync(()->activity.finish());}
 }

}
