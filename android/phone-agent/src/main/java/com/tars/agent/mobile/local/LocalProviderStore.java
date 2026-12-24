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
 static void validateOptions(String kind,String model,String thinking,String effort) throws Exception {
  endpoint(kind);
  if(!Arrays.asList("default","enabled","disabled").contains(thinking)||!Arrays.asList("default","low","high","max").contains(effort))throw new Exception("手机模型推理设置无效");
  String normalized=model.trim().toLowerCase(Locale.ROOT);
  if(kind.equals("glm")&&normalized.matches("glm-5\\.[34].*")&&thinking.equals("disabled"))throw new Exception("此GLM模型要求开启思考，请选择默认或开启");
  if(kind.equals("glm")&&!effort.equals("default")&&!normalized.matches("glm-5\\.[2-9].*"))throw new Exception("此GLM模型未确认支持推理强度，请选择模型默认");
  if(thinking.equals("disabled")&&!effort.equals("default"))throw new Exception("关闭思考时请将推理强度设置为模型默认");
 }
 synchronized JSONObject save(String kind,String model,String key) throws Exception {
  String thinking="default",effort="default";
  JSONArray rows=profiles();for(int i=0;i<rows.length();i++){JSONObject row=rows.getJSONObject(i);if(row.optString("id").equals(kind)){thinking=row.optString("thinking","default");effort=row.optString("effort","default");}}
  return save(kind,model,key,thinking,effort);
 }
 synchronized JSONObject save(String kind,String model,String key,String thinking,String effort) throws Exception {validateOptions(kind,model,thinking,effort);if(model.trim().isEmpty()||model.length()>150||key.trim().isEmpty()||key.length()>8192||key.contains("\n")||key.contains("\r"))throw new Exception("请输入有效的模型名称和API Key");JSONArray rows=profiles();String id=kind;JSONObject row=new JSONObject().put("id",id).put("kind",kind).put("model",model.trim()).put("endpoint",endpoint(kind)).put("thinking",thinking).put("effort",effort).put("key",key.trim());JSONArray result=new JSONArray();for(int i=0;i<rows.length();i++)if(!rows.getJSONObject(i).getString("id").equals(id))result.put(rows.getJSONObject(i));result.put(row);secrets.cookie(result.toString());JSONObject visible=new JSONObject(row.toString());visible.remove("key");return visible;}
 synchronized void remove(String id) throws Exception {JSONArray rows=profiles(),result=new JSONArray();for(int i=0;i<rows.length();i++)if(!rows.getJSONObject(i).getString("id").equals(id))result.put(rows.getJSONObject(i));secrets.cookie(result.toString());}
}
