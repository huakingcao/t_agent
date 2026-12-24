package com.tars.agent.mobile.local;
import android.content.*;import org.json.*;import java.util.*;
/** Phone-only credential scope. Never sent to the workstation. */
final class LocalProviderStore {
 private final EncryptedStore secrets;
 LocalProviderStore(Context context){secrets=new EncryptedStore(context,"phone-local-api-v1");}
 static String endpoint(String kind){if(kind.equals("deepseek"))return "https://api.deepseek.com";if(kind.equals("glm"))return "https://open.bigmodel.cn/api/paas/v4";throw new IllegalArgumentException("未知本地模型提供商");}
 synchronized JSONArray profiles() throws Exception {String value=secrets.cookie();return value.isEmpty()?new JSONArray():new JSONArray(value);}
 synchronized JSONArray publicProfiles() throws Exception {JSONArray result=new JSONArray();JSONArray rows=profiles();for(int i=0;i<rows.length();i++){JSONObject row=new JSONObject(rows.getJSONObject(i).toString());row.remove("key");result.put(row);}return result;}
 synchronized JSONObject get(String id) throws Exception {JSONArray rows=profiles();for(int i=0;i<rows.length();i++)if(rows.getJSONObject(i).getString("id").equals(id))return rows.getJSONObject(i);throw new Exception("手机本地模型尚未配置");}
 synchronized JSONObject save(String kind,String model,String key) throws Exception {endpoint(kind);if(model.trim().isEmpty()||model.length()>150||key.trim().isEmpty()||key.length()>8192||key.contains("\n")||key.contains("\r"))throw new Exception("请输入有效的模型名称和API Key");JSONArray rows=profiles();String id=kind;JSONObject row=new JSONObject().put("id",id).put("kind",kind).put("model",model.trim()).put("endpoint",endpoint(kind)).put("key",key.trim());JSONArray result=new JSONArray();for(int i=0;i<rows.length();i++)if(!rows.getJSONObject(i).getString("id").equals(id))result.put(rows.getJSONObject(i));result.put(row);secrets.cookie(result.toString());JSONObject visible=new JSONObject(row.toString());visible.remove("key");return visible;}
 synchronized void remove(String id) throws Exception {JSONArray rows=profiles(),result=new JSONArray();for(int i=0;i<rows.length();i++)if(!rows.getJSONObject(i).getString("id").equals(id))result.put(rows.getJSONObject(i));secrets.cookie(result.toString());}
}
