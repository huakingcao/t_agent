package com.tars.agent.mobile.local;
import android.content.*;
import org.json.*;
import java.io.*;
import java.util.UUID;

/** Public immutable snapshot boundary for the entirely new mobile client. */
public final class PhoneAgent {
 final Context context;final LocalAgentEngine engine;
 public PhoneAgent(Context context){this.context=context.getApplicationContext();engine=LocalAgentEngine.get(context);}
 public JSONArray profiles()throws Exception{return engine.providers.publicProfiles();}
 public JSONObject saveProfile(String kind,String model,String key)throws Exception{return engine.providers.save(kind,model,key.isEmpty()?engine.providers.get(kind).getString("key"):key);}
 public JSONObject saveProfile(String kind,String model,String key,String thinking,String effort)throws Exception{return engine.providers.save(kind,model,key.isEmpty()?engine.providers.get(kind).getString("key"):key,thinking,effort);}
 public JSONObject verify(String kind,String model,String key,String thinking,String effort)throws Exception{return new LocalModelApi().complete(new JSONObject().put("kind",kind).put("model",model).put("key",key.isEmpty()?engine.providers.get(kind).getString("key"):key).put("thinking",thinking).put("effort",effort),new JSONArray().put(new JSONObject().put("role","user").put("content","Reply OK.")),null,d->{});}
 public void removeProfile(String id)throws Exception{engine.providers.remove(id);}
 public JSONObject verify(String kind,String model,String key)throws Exception{return new LocalModelApi().complete(new JSONObject().put("kind",kind).put("model",model).put("key",key.isEmpty()?engine.providers.get(kind).getString("key"):key),new JSONArray().put(new JSONObject().put("role","user").put("content","Reply OK.")),null,d->{});}
 public JSONArray sessions()throws Exception{return engine.list();}
 public JSONObject create(String profile,String permission)throws Exception{return engine.create(profile,permission);}
 public JSONObject session(String id)throws Exception{return engine.getSession(id);}
 public void submit(String id,String text,String request)throws Exception{
  engine.enqueue(id,text,request);
  try{context.startForegroundService(new Intent(context,LocalAgentService.class).putExtra("id",id));}
  catch(Exception e){engine.stop(id);engine.execute(id);throw new Exception("手机前台执行服务启动失败，任务已停止；请在App前台重试",e);}
 }
 public void stop(String id){engine.stop(id);}
 public JSONObject approval(String id){JSONObject value=engine.approval(id);if(value==null)return null;try{return new JSONObject(value.toString());}catch(Exception ignored){return null;}}
 public void decide(String id,boolean allow)throws Exception{engine.decide(id,allow);}
 public void configureSession(String id,String profile,String permission)throws Exception{if(engine.runs.containsKey(id))throw new Exception("请先停止任务再更改配置");engine.providers.get(profile);if(!java.util.Arrays.asList("read","ask","full").contains(permission))throw new Exception("权限无效");JSONObject session=engine.getSession(id);session.put("profileId",profile).put("permission",permission);engine.update(session);}
 public JSONArray files(String path)throws Exception{return (JSONArray)engine.tool("",new JSONObject(),"list_files",new JSONObject().put("path",path),new LocalAgentEngine.Run());}
 public String read(String path)throws Exception{return ((JSONObject)engine.tool("",new JSONObject(),"read_file",new JSONObject().put("path",path),new LocalAgentEngine.Run())).getString("text");}
 public File file(String path)throws Exception{return engine.resolve(path,true);}
 public String importFile(String name,InputStream input)throws Exception{
  name=new File(name).getName().replaceAll("[^\\p{L}\\p{N}._-]","_");if(name.isEmpty()||name.equals(".")||name.equals(".."))name="attachment.txt";
  File target=engine.resolve(name,false);if(target.exists())target=engine.resolve(UUID.randomUUID()+"-"+name,false);
  byte[] bytes=LocalAgentEngine.readBounded(input,2*1024*1024);android.util.AtomicFile atomic=new android.util.AtomicFile(target);FileOutputStream out=atomic.startWrite();try{out.write(bytes);atomic.finishWrite(out);}catch(Exception e){atomic.failWrite(out);throw e;}return target.getPath();
 }
}
