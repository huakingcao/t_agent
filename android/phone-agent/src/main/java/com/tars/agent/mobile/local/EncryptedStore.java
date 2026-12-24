package com.tars.agent.mobile.local;
import android.content.*;
import android.security.keystore.*;
import android.util.Base64;
import java.security.KeyStore;
import java.nio.charset.StandardCharsets;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;

/** Dedicated phone-model encryption identity; never shares workstation credentials. */
final class EncryptedStore {
 static final Object KEY_LOCK=new Object();
 final SharedPreferences preferences;
 EncryptedStore(Context context,String ignored){preferences=context.getSharedPreferences("phone-model-v2",0);}
 SecretKey key()throws Exception{
  synchronized(KEY_LOCK){
  KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);String alias="phone-model-key-v2";
  if(!store.containsAlias(alias)){
   KeyGenerator generator=KeyGenerator.getInstance("AES","AndroidKeyStore");
   generator.init(new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());generator.generateKey();
  }
  return (SecretKey)store.getKey(alias,null);
  }
 }
 String cookie(){String value=preferences.getString("profiles","");if(value.isEmpty())return "";try{
  String[] parts=value.split(":");Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(parts[0],Base64.NO_WRAP)));
  return new String(cipher.doFinal(Base64.decode(parts[1],Base64.NO_WRAP)),StandardCharsets.UTF_8);
 }catch(Exception e){throw new IllegalStateException("手机模型密钥无法解密，请重新配置",e);}}
 void cookie(String value)throws Exception{if(value.isEmpty()){if(!preferences.edit().remove("profiles").commit())throw new Exception("保存失败");return;}
  Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key());
  String encoded=Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)+":"+Base64.encodeToString(cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP);
  if(!preferences.edit().putString("profiles",encoded).commit())throw new Exception("手机模型配置保存失败");
 }
}
