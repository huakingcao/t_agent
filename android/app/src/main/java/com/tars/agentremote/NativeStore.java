package com.tars.agentremote;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

/** Endpoint-isolated workflow state and Android Keystore encrypted pairing cookie. */
final class NativeStore {
  private final SharedPreferences preferences;
  private final String secretAlias;

  NativeStore(Context context, String endpoint) {
    secretAlias=endpoint.equals("phone-local-api-v1")?"tars-phone-model-v1":"tars-native-pairing-v1";
    try {
      String namespace =
          Base64.encodeToString(
              MessageDigest.getInstance("SHA-256")
                  .digest(endpoint.getBytes(StandardCharsets.UTF_8)),
              Base64.NO_WRAP | Base64.URL_SAFE);
      preferences = context.getSharedPreferences("native-" + namespace, Context.MODE_PRIVATE);
    } catch (Exception error) {
      throw new IllegalStateException("无法打开本地工作状态", error);
    }
  }

  String get(String key) {
    return preferences.getString(key, "");
  }

  void put(String key, String value) {
    SharedPreferences.Editor editor = preferences.edit().putString(key, value);
    // Keystrokes update memory immediately and flush off-thread; request receipts remain durable
    // before send.
    if (key.equals("taskDraft") || key.equals("taskDirectory") || key.startsWith("remote-")) {
      editor.apply();
      return;
    }
    if (!editor.commit()) throw new IllegalStateException("无法保存工作状态，请勿重复提交");
  }

  void remove(String key) {
    if (!preferences.edit().remove(key).commit()) throw new IllegalStateException("无法保存工作状态");
  }

  synchronized JSONObject pending() {
    try {
      return new JSONObject(get("pending"));
    } catch (Exception ignored) {
      return null;
    }
  }

  synchronized void release(String request) {
    JSONObject pending = pending();
    if (pending != null && request.equals(pending.optString("requestId"))) remove("pending");
  }

  synchronized void complete(String request) {
    JSONObject pending = pending();
    if (pending != null && request.equals(pending.optString("requestId"))) {
      remove("pending");
      if (get("taskDraft").equals(pending.optString("prompt")) && get("taskDirectory").equals(pending.optString("directory"))) remove("taskDraft");
    }
  }

  private SecretKey key() throws Exception {
    KeyStore store = KeyStore.getInstance("AndroidKeyStore");
    store.load(null);
    String alias = secretAlias;
    if (!store.containsAlias(alias)) {
      KeyGenerator generator =
          KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
      generator.init(
          new KeyGenParameterSpec.Builder(
                  alias, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
              .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
              .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
              .build());
      generator.generateKey();
    }
    return (SecretKey) store.getKey(alias, null);
  }

  void cookie(String value) throws Exception {
    if (value.isEmpty()) {
      remove("cookie");
      return;
    }
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(Cipher.ENCRYPT_MODE, key());
    put(
        "cookie",
        Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)
            + ":"
            + Base64.encodeToString(
                cipher.doFinal(value.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP));
  }

  String cookie() {
    String raw = get("cookie");
    if (raw.isEmpty()) return "";
    try {
      String[] pieces = raw.split(":");
      Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
      cipher.init(
          Cipher.DECRYPT_MODE,
          key(),
          new GCMParameterSpec(128, Base64.decode(pieces[0], Base64.NO_WRAP)));
      return new String(
          cipher.doFinal(Base64.decode(pieces[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
    } catch (Exception error) {
      return "";
    } // A lost Keystore identity requires explicit re-pairing.
  }
}
