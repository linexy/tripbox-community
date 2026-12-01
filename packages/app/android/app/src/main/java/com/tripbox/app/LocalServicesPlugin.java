package com.tripbox.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import okhttp3.Cookie;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(name = "LocalServices")
public class LocalServicesPlugin extends Plugin {
    private static final String KEY_ALIAS = "TripBoxLocalServices";
    private static final String RAIL_ORIGIN = "https://kyfw.12306.cn";
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    // A dedicated client keeps railway cookies separate from the WebView and the OCR provider.
    private final OkHttpClient railClient = new OkHttpClient.Builder()
        .followRedirects(false).retryOnConnectionFailure(false).callTimeout(20, TimeUnit.SECONDS).build();

    private SharedPreferences store() {
        return getContext().getSharedPreferences("local-services", Context.MODE_PRIVATE);
    }

    private SecretKey key() throws Exception {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        if (keys.containsAlias(KEY_ALIAS)) return (SecretKey) keys.getKey(KEY_ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance("AES", "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }

    private String encrypt(String name, JSONObject value) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + "." +
            Base64.encodeToString(cipher.doFinal(value.toString().getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
    }

    private JSObject read(String name) throws Exception {
        String saved = store().getString(name, null);
        if (saved == null) return new JSObject();
        String[] parts = saved.split("\\.", 2);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
        cipher.updateAAD(name.getBytes(StandardCharsets.UTF_8));
        return new JSObject(new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8));
    }

    private interface Operation { JSObject run() throws Exception; }

    private void execute(PluginCall call, Operation operation) {
        worker.execute(() -> {
            try {
                call.resolve(operation.run());
            } catch (IllegalStateException e) {
                call.reject(e.getMessage());
            } catch (java.io.IOException e) {
                call.reject("12306 网络连接失败，请检查网络后重试");
            } catch (Exception e) {
                call.reject("本机服务操作失败（" + e.getClass().getSimpleName() + "）");
            }
        });
    }

    private String configName(PluginCall call) {
        String name = call.getString("name", "");
        if (!name.equals("rail") && !name.equals("ocr")) throw new IllegalStateException("未知配置");
        return name;
    }

    @PluginMethod
    public void getConfig(PluginCall call) {
        execute(call, () -> read(configName(call)));
    }

    @PluginMethod
    public void saveConfig(PluginCall call) {
        execute(call, () -> {
            String name = configName(call);
            JSObject value = call.getObject("value");
            SharedPreferences.Editor editor = store().edit();
            if (value == null) editor.remove(name);
            else editor.putString(name, encrypt(name, value));
            if (name.equals("rail")) editor.remove("session");
            if (!editor.commit()) throw new IllegalStateException("保存本机设置失败");
            return new JSObject();
        });
    }

    private JSObject session(PluginCall call) throws Exception {
        JSObject session = read("session");
        if (!session.optString("id").equals(call.getString("id")) || !session.has("id")) {
            throw new IllegalStateException("12306 会话不存在，请重新发送短信验证码");
        }
        return session;
    }

    private void saveSession(JSObject session) throws Exception {
        if (!store().edit().putString("session", encrypt("session", session)).commit()) {
            throw new IllegalStateException("保存 12306 会话失败");
        }
    }

    @PluginMethod
    public void startRailSession(PluginCall call) {
        execute(call, () -> {
            JSObject config = read("rail");
            if (!config.has("username")) throw new IllegalStateException("请先保存本机 12306 账号");
            JSObject session = new JSObject();
            session.put("id", "android-" + UUID.randomUUID());
            session.put("authenticated", false);
            session.put("username", config.getString("username"));
            saveSession(session);
            return session;
        });
    }

    @PluginMethod
    public void railStatus(PluginCall call) {
        execute(call, () -> {
            JSObject session = session(call);
            session.remove("cookies");
            return session;
        });
    }

    private static String cookieKey(Cookie cookie) {
        return cookie.name() + "|" + cookie.domain() + "|" + cookie.path();
    }

    @PluginMethod
    public void railRequest(PluginCall call) {
        execute(call, () -> {
            JSObject session = session(call);
            String path = call.getString("path", "");
            if (!path.startsWith("/otn/") && !path.startsWith("/passport/")) throw new IllegalStateException("无效的铁路接口");
            HttpUrl url = HttpUrl.get(RAIL_ORIGIN + path);
            Request.Builder builder = new Request.Builder().url(url)
                .header("Origin", RAIL_ORIGIN).header("Referer", call.getString("referer", RAIL_ORIGIN + "/otn/"))
                .header("Accept", "application/json").header("X-Requested-With", "XMLHttpRequest");
            Map<String, String> cookies = new LinkedHashMap<>();
            JSONArray saved = session.optJSONArray("cookies");
            StringBuilder header = new StringBuilder();
            for (int i = 0; saved != null && i < saved.length(); i++) {
                Cookie cookie = Cookie.parse(url, saved.getString(i));
                if (cookie == null || cookie.expiresAt() <= System.currentTimeMillis()) continue;
                cookies.put(cookieKey(cookie), cookie.toString());
                if (cookie.matches(url)) {
                    if (header.length() > 0) header.append("; ");
                    header.append(cookie.name()).append('=').append(cookie.value());
                }
            }
            if (header.length() > 0) builder.header("Cookie", header.toString());
            RequestBody form = RequestBody.create(call.getString("body", ""), MediaType.get("application/x-www-form-urlencoded; charset=UTF-8"));
            try (Response response = railClient.newCall(builder.post(form).build()).execute()) {
                for (Cookie cookie : Cookie.parseAll(url, response.headers())) {
                    if (cookie.expiresAt() <= System.currentTimeMillis()) cookies.remove(cookieKey(cookie));
                    else cookies.put(cookieKey(cookie), cookie.toString());
                }
                session.put("cookies", new JSONArray(cookies.values()));
                saveSession(session);
                if (!response.isSuccessful()) throw new IllegalStateException("12306 返回 HTTP " + response.code());
                JSObject result;
                try {
                    result = new JSObject(response.body().string());
                } catch (JSONException e) {
                    throw new IllegalStateException("12306 未返回订单服务数据，请检查登录状态或稍后重试");
                }
                if (url.encodedPath().equals("/otn/uamauthclient") && result.optString("result_code").equals("0")) {
                    session.put("authenticated", true);
                    session.put("username", result.optString("username", session.getString("username")));
                    saveSession(session);
                }
                return result;
            }
        });
    }

    @Override
    protected void handleOnDestroy() { worker.shutdown(); }
}
