package com.tars.agentremote;
import java.io.*;import java.net.*;import java.nio.charset.StandardCharsets;import java.util.*;import org.json.*;
/** Direct phone HTTPS; independent of the workstation transport and authentication. */
class LocalModelApi {
 interface Delta {void changed(JSONObject message) throws Exception;}
 volatile HttpURLConnection active;volatile boolean cancelled;
 void cancel(){cancelled=true;HttpURLConnection connection=active;if(connection!=null)connection.disconnect();}
 HttpURLConnection connect(URL url)throws IOException{return (HttpURLConnection)url.openConnection();}
 JSONObject complete(JSONObject profile,JSONArray messages,JSONArray tools,Delta callback) throws Exception {
  if(cancelled)throw new IOException("已停止");
  URL url=new URL(LocalProviderStore.endpoint(profile.getString("kind"))+"/chat/completions");
  HttpURLConnection connection=connect(url);active=connection;
  connection.setInstanceFollowRedirects(false);connection.setConnectTimeout(15000);connection.setReadTimeout(120000);connection.setRequestMethod("POST");connection.setDoOutput(true);
  connection.setRequestProperty("Authorization","Bearer "+profile.getString("key"));connection.setRequestProperty("Content-Type","application/json");
  JSONObject body=new JSONObject().put("model",profile.getString("model")).put("messages",messages).put("stream",true);
  if(tools!=null&&tools.length()>0)body.put("tools",tools).put("tool_choice","auto");
  byte[] bytes=body.toString().getBytes(StandardCharsets.UTF_8);connection.setFixedLengthStreamingMode(bytes.length);
  try{try(OutputStream out=connection.getOutputStream()){out.write(bytes);}int status=connection.getResponseCode();if(status<200||status>=300)throw new IOException(status==401||status==403?"API Key 无效或没有模型权限":status==429?"模型限流或余额不足，未自动重发":"模型请求失败（"+status+"），未自动重发");
   JSONObject message=new JSONObject().put("role","assistant").put("content","").put("reasoning_content","");TreeMap<Integer,JSONObject> calls=new TreeMap<>();
   try(BufferedReader reader=new BufferedReader(new InputStreamReader(connection.getInputStream(),StandardCharsets.UTF_8))){parse(reader,message,calls,callback);}
   JSONArray list=new JSONArray();for(JSONObject call:calls.values())list.put(call);if(list.length()>0)message.put("tool_calls",list);
   if(message.optString("content").isEmpty()&&list.length()==0)throw new IOException("模型返回空回复");return message;
  }finally{connection.disconnect();active=null;}
 }
 void parse(BufferedReader reader,JSONObject message,TreeMap<Integer,JSONObject> calls,Delta callback) throws Exception {
  String line;boolean done=false;int size=0;
  while((line=reader.readLine())!=null){if(cancelled)throw new IOException("已停止");size+=line.length();if(size>2*1024*1024)throw new IOException("模型回复超过限制");if(!line.startsWith("data:"))continue;String data=line.substring(5).trim();if(data.equals("[DONE]")){done=true;break;}if(data.isEmpty())continue;
   JSONObject value=new JSONObject(data);if(value.has("error"))throw new IOException("模型返回错误，未自动重发");JSONArray choices=value.optJSONArray("choices");if(choices==null||choices.length()==0)continue;JSONObject delta=choices.getJSONObject(0).optJSONObject("delta");if(delta==null)continue;
   for(String key:new String[]{"content","reasoning_content"})if(delta.opt(key) instanceof String)message.put(key,message.optString(key)+delta.getString(key));
   JSONArray items=delta.optJSONArray("tool_calls");if(items!=null)for(int i=0;i<items.length();i++){JSONObject item=items.getJSONObject(i);int index=item.optInt("index",i);JSONObject call=calls.get(index);if(call==null){call=new JSONObject().put("id","").put("type","function").put("function",new JSONObject().put("name","").put("arguments",""));calls.put(index,call);}if(item.has("id"))call.put("id",item.getString("id"));JSONObject part=item.optJSONObject("function"),function=call.getJSONObject("function");if(part!=null)for(String key:new String[]{"name","arguments"})if(part.opt(key) instanceof String)function.put(key,function.optString(key)+part.getString(key));}
   callback.changed(message);
  }
  if(!done)throw new IOException("模型连接提前断开；保留已收到内容，未自动重发");
 }
}
