package com.tars.agent.mobile.local;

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
public class LocalAgentPocTest {
 final Instrumentation instrumentation=InstrumentationRegistry.getInstrumentation();
 final Context context=instrumentation.getTargetContext();
 LocalAgentEngine engine;
 String originalProfiles;
 final Set<String> originalFiles=new HashSet<>();
 void recordFiles(File root){File[] entries=root.listFiles();if(entries!=null)for(File file:entries){originalFiles.add(file.getAbsolutePath());if(file.isDirectory())recordFiles(file);}}
 void removeCreatedFiles(File root){File[] entries=root.listFiles();if(entries!=null)for(File file:entries){if(file.isDirectory())removeCreatedFiles(file);if(!originalFiles.contains(file.getAbsolutePath()))file.delete();}}
 @Before public void setup()throws Exception{
  originalProfiles=context.getSharedPreferences("phone-model-v2",0).getString("profiles",null);
  engine=new LocalAgentEngine(context);
  recordFiles(engine.sessions);recordFiles(engine.workspace);
  engine.providers.save("deepseek","deepseek-flash","PHONE_ONLY_TEST_SECRET");
  engine.providers.save("glm","glm-5.4","GLM_PHONE_ONLY_TEST_SECRET");
 }
 @After public void cleanup(){
  LocalAgentEngine.testFactory=null;
  for(String id:engine.runs.keySet())engine.stop(id);
  engine.workers.shutdownNow();
  try{engine.workers.awaitTermination(5,java.util.concurrent.TimeUnit.SECONDS);}catch(InterruptedException error){Thread.currentThread().interrupt();}
  removeCreatedFiles(engine.sessions);removeCreatedFiles(engine.workspace);
  context.getSharedPreferences("phone-model-v2",0).edit().putString("profiles",originalProfiles).commit();
  context.getSharedPreferences("workstation-isolation-poc",0).edit().clear().commit();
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
  context.getSharedPreferences("workstation-isolation-poc",0).edit().putString("cookie","WORKSTATION_COOKIE").commit();
  assertEquals("PHONE_ONLY_TEST_SECRET",engine.providers.get("deepseek").getString("key"));
  assertFalse(engine.providers.publicProfiles().toString().contains("TEST_SECRET"));
  String stored=context.getSharedPreferences("phone-model-v2",0).getString("profiles","");
  assertFalse(stored.contains("TEST_SECRET"));
  assertEquals("WORKSTATION_COOKIE",context.getSharedPreferences("workstation-isolation-poc",0).getString("cookie",""));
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
 @Test public void officialThinkingOptionsAndPreservedToolTurns()throws Exception{
  for(String kind:new String[]{"deepseek","glm"}){
   JSONObject profile=engine.providers.save(kind,kind.equals("glm")?"glm-5.4":"deepseek-v4-pro","PHONE_OPTIONS_TEST_SECRET","enabled","high");
   assertEquals("high",engine.providers.get(kind).getString("effort"));
   assertFalse(profile.toString().contains("PHONE_OPTIONS_TEST_SECRET"));
   Connection[] observed={null};
   LocalModelApi api=new LocalModelApi(){HttpURLConnection connect(URL url){return observed[0]=new Connection(url,"data: [DONE]\n",200);}};
   JSONArray messages=new JSONArray().put(new JSONObject().put("role","assistant").put("content","").put("reasoning_content","original reasoning verbatim").put("tool_calls",new JSONArray()))
       .put(new JSONObject().put("role","tool").put("tool_call_id","call1").put("content","file result"));
   // An empty response is intentionally rejected after the complete request has been captured.
   rejects(()->api.complete(engine.providers.get(kind),messages,LocalAgentEngine.toolSpecs(),d->{}));
   JSONObject sent=new JSONObject(observed[0].sent.toString("UTF-8"));
   assertEquals("enabled",sent.getJSONObject("thinking").getString("type"));assertEquals("high",sent.getString("reasoning_effort"));
   assertEquals("original reasoning verbatim",sent.getJSONArray("messages").getJSONObject(0).getString("reasoning_content"));
   if(kind.equals("glm"))assertFalse(sent.getJSONObject("thinking").getBoolean("clear_thinking"));
   else assertFalse(sent.getJSONObject("thinking").has("clear_thinking"));
  }
  rejects(()->engine.providers.save("glm","glm-5.4","key","disabled","default"));
  rejects(()->engine.providers.save("glm","glm-4.7","key","enabled","high"));
  rejects(()->engine.providers.save("deepseek","deepseek-flash","key","disabled","high"));
  rejects(()->engine.providers.save("deepseek","deepseek-flash","key","enabled","invalid"));
  engine.providers.save("deepseek","deepseek-flash","key","disabled","default");
  engine.providers.save("deepseek","deepseek-flash","changed-key");
  assertEquals("disabled",engine.providers.get("deepseek").getString("thinking"));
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
   else{assertEquals("phone reasoning",messages.getJSONObject(messages.length()-2).getString("reasoning_content"));assertEquals("tool",messages.getJSONObject(messages.length()-1).getString("role"));answer.put("content","done locally");}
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
 @Test public void invalidKeyIsRejectedBeforeHeadersAndOversizedLineIsBounded()throws Exception{
  AtomicInteger connected=new AtomicInteger();LocalModelApi api=new LocalModelApi(){HttpURLConnection connect(URL url){connected.incrementAndGet();throw new AssertionError("Invalid key must not reach HTTP headers");}};
  JSONObject profile=engine.providers.get("deepseek").put("key","PRIVATE_INVALID_KEY\nvalue");
  try{api.complete(profile,new JSONArray(),null,d->{});fail();}catch(IOException error){assertFalse(error.getMessage().contains("PRIVATE_INVALID"));}
  assertEquals(0,connected.get());
  char[] large=new char[2*1024*1024+1];Arrays.fill(large,'x');
  rejects(()->new LocalModelApi().parse(new BufferedReader(new StringReader(new String(large))),new JSONObject(),new TreeMap<>(),d->{}));
 }
 @Test public void malformedToolCallDoesNotBecomeAnExecutableAction()throws Exception{
  for(String arguments:new String[]{"{broken","{}"}){
   JSONObject call=new JSONObject().put("index",0).put("function",new JSONObject().put("name","write_file").put("arguments",arguments));
   String stream=event(new JSONObject().put("tool_calls",new JSONArray().put(call)))+"data: [DONE]\n\n";
   LocalModelApi api=new LocalModelApi(){HttpURLConnection connect(URL url){return new Connection(url,stream,200);}};
   rejects(()->api.complete(engine.providers.get("deepseek"),new JSONArray(),LocalAgentEngine.toolSpecs(),d->{}));
  }
 }
 @Test public void commandOutputOverflowAndPreStartStopAreExplicit()throws Exception{
  JSONObject s=session("full");String id=s.getString("id");
  try{engine.tool(id,s,"run_command",new JSONObject().put("command","head -c 250000 /dev/zero"),new LocalAgentEngine.Run());fail();}
  catch(Exception error){assertTrue(error.getMessage(),error.getMessage().contains("超过200KB"));}
  assertTrue(LocalAgentEngine.processIds.isEmpty());
  LocalAgentEngine.Run stopped=new LocalAgentEngine.Run();stopped.stopped=true;
  String name="must-not-exist-"+UUID.randomUUID();
  rejects(()->engine.tool(id,s,"run_command",new JSONObject().put("command","touch "+name),stopped));
  assertFalse(engine.resolve(name,false).exists());assertNull(stopped.process);
 }
 @Test public void boundedQueueRejectsBeforeSavingTheNextMessage()throws Exception{
  for(int i=0;i<LocalAgentEngine.MAX_PENDING_RUNS;i++){
   String id=session("full").getString("id");engine.enqueue(id,"queued",UUID.randomUUID().toString());
  }
  String next=session("full").getString("id");
  rejects(()->engine.enqueue(next,"must remain a draft",UUID.randomUUID().toString()));
  assertEquals(0,engine.getSession(next).getJSONArray("messages").length());
  assertEquals("idle",engine.getSession(next).getString("phase"));
  assertEquals(LocalAgentEngine.MAX_PENDING_RUNS,engine.runs.size());
 }
}
