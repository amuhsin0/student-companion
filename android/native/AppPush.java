package com.aistudentcompanion.app;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.RemoteException;
import android.util.AtomicFile;
import android.util.Base64;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.math.BigInteger;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.SecureRandom;
import java.security.interfaces.ECPrivateKey;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPublicKeySpec;
import java.security.spec.PKCS8EncodedKeySpec;
import java.util.Arrays;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.TimeUnit;

import javax.crypto.Cipher;
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Notifications that come to this app itself, without any browser. The app is a subscriber of its own to the server's web
 * pushes: Google Play services gives it an address for the server's public key, which is how browsers get theirs (the
 * protocol is the one of the open UnifiedPush library, codeberg.org/UnifiedPush/android-embedded_fcm_distributor), so no
 * Firebase project is needed. What arrives is encrypted for this app alone (RFC 8291) and is opened here.
 */
final class AppPush {
    private static final String TAG = "ZanoraPush";
    private static final String GOOGLE = "com.google.android.gms";
    private static final int ASK = 1;
    private static final int HANDLED = 3;
    private static final String SENT_TO = "https://fcm.googleapis.com/fcm/send/";

    private AppPush() {}

    // ---- What is kept ------------------------------------------------------------------------------

    /** Outside of Android's backups: another phone must not get this one's keys and address. */
    private static AtomicFile file(Context c) {
        return new AtomicFile(new File(c.getNoBackupFilesDir(), "push.json"));
    }

    private static JSONObject load(Context c) {
        try {
            return new JSONObject(new String(file(c).readFully(), StandardCharsets.UTF_8));
        } catch (IOException | JSONException e) {
            return new JSONObject();
        }
    }

    private static void save(Context c, JSONObject state) {
        AtomicFile file = file(c);
        FileOutputStream out = null;
        try {
            out = file.startWrite();
            out.write(state.toString().getBytes(StandardCharsets.UTF_8));
            file.finishWrite(out);
        } catch (IOException e) {
            if (out != null) file.failWrite(out);
            Log.w(TAG, "Not saved", e);
        }
    }

    /** With this phone's name for the server and its keys, made the first time. */
    private static synchronized JSONObject ready(Context c) throws JSONException, GeneralSecurityException {
        JSONObject state = load(c);
        if (state.has("private")) return state;
        KeyPairGenerator maker = KeyPairGenerator.getInstance("EC");
        maker.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair pair = maker.generateKeyPair();
        state.put("device", encode(random(16))).put("private", encode(pair.getPrivate().getEncoded()))
                .put("public", encode(point((ECPublicKey) pair.getPublic()))).put("auth", encode(random(16)));
        save(c, state);
        return state;
    }

    private static synchronized void keep(Context c, String key, String value) {
        try {
            save(c, load(c).put(key, value));
        } catch (JSONException e) {
            Log.w(TAG, "Not kept", e);
        }
    }

    /** What the app's page is told: this phone's name, whether Android lets it show anything, and its address if it has one. */
    static JSONObject forPage(Context c) {
        try {
            JSONObject state = ready(c);
            JSONObject out = new JSONObject().put("device", state.getString("device")).put("shows", Notices.allowed(c));
            return state.has("token") ? out.put("sub", subscription(state)) : out;
        } catch (JSONException | GeneralSecurityException e) {
            Log.w(TAG, "Nothing for the page", e);
            return new JSONObject();
        }
    }

    private static JSONObject subscription(JSONObject state) throws JSONException {
        return new JSONObject().put("endpoint", SENT_TO + state.getString("token"))
                .put("keys", new JSONObject().put("p256dh", state.getString("public")).put("auth", state.getString("auth")));
    }

    // ---- Turning on --------------------------------------------------------------------------------

    /**
     * Gets an address for this phone and gives it to the server, with the ticket that says whose phone it is. Takes a second
     * or two; not for the main thread.
     */
    static boolean turnOn(Context c, String api, String serverKey, String ticket) {
        try {
            JSONObject state = ready(c);
            String token = register(c, state.getString("device"), serverKey);
            if (token == null) return false;
            keep(c, "server", serverKey);
            keep(c, "token", token);
            return post(api + "/push/app", subscription(load(c)).put("ticket", ticket));
        } catch (JSONException | GeneralSecurityException | IOException e) {
            Log.w(TAG, "Not turned on", e);
            return false;
        }
    }

    /** Google sometimes gives a phone a new address. Asked for whenever the app opens; the page passes a new one on. */
    static void refresh(Context c) {
        Context app = c.getApplicationContext();
        new Thread(() -> {
            JSONObject state = load(app);
            if (!state.has("server")) return;
            String token = register(app, state.optString("device"), state.optString("server"));
            if (token != null && !token.equals(state.optString("token"))) keep(app, "token", token);
        }).start();
    }

    private static boolean post(String address, JSONObject body) throws IOException {
        URL url = new URL(address);
        if (!"https".equals(url.getProtocol()) && !"localhost".equals(url.getHost())) return false;
        HttpURLConnection http = (HttpURLConnection) url.openConnection();
        try {
            http.setConnectTimeout(10_000);
            http.setReadTimeout(15_000);
            http.setRequestMethod("POST");
            http.setRequestProperty("Content-Type", "application/json");
            http.setDoOutput(true);
            try (OutputStream out = http.getOutputStream()) {
                out.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            int status = http.getResponseCode();
            if (status / 100 != 2) Log.w(TAG, "The server answered " + status);
            return status / 100 == 2;
        } finally {
            http.disconnect();
        }
    }

    // ---- Google Play services ------------------------------------------------------------------------

    private static String register(Context c, String device, String serverKey) {
        String name = "wp:" + device;
        Bundle ask = new Bundle();
        ask.putString("scope", "GCM");
        ask.putString("sender", serverKey);
        ask.putString("subscription", serverKey);
        ask.putString("X-subscription", serverKey);
        ask.putString("subtype", name);
        ask.putString("X-subtype", name);
        ask.putString("kid", "zanora");
        Bundle answer = google(c, ASK, false, ask);
        Bundle data = answer == null ? null : answer.getBundle("data");
        String id = data == null ? null : data.getString("registration_id");
        if (id == null) Log.w(TAG, "No address: " + (data == null ? "no answer" : data.getString("error")));
        return tokenIn(id);
    }

    /** The address comes with our own mark in front ("zanora:…" or "|ID|zanora|:…"). */
    static String tokenIn(String id) {
        if (id == null) return null;
        String token = id.startsWith("|") ? id.substring(id.lastIndexOf('|') + 1) : id.startsWith("zanora:") ? id.substring(7) : id;
        if (token.startsWith(":")) token = token.substring(1);
        return token.matches("[\\w:%-]{20,900}") ? token : null;
    }

    static void newToken(Context c, String id) {
        String token = tokenIn(id);
        if (token != null) keep(c, "token", token);
    }

    /** Tells Google Play services that a message was dealt with, so it does not think this app sleeps through them. */
    static void handled(Context c, Bundle message) {
        Bundle about = new Bundle();
        if (message.getString("google.message_id") != null) about.putString("google.message_id", message.getString("google.message_id"));
        if (message.containsKey("google.product_id")) about.putInt("google.product_id", message.getInt("google.product_id"));
        google(c, HANDLED, true, about);
    }

    /** One question to Google Play services and its answer, or null. Not for the main thread, where the answer arrives. */
    private static Bundle google(Context c, int what, boolean oneWay, Bundle data) {
        Context app = c.getApplicationContext();
        SynchronousQueue<Bundle> answers = new SynchronousQueue<>();
        Handler ear = new Handler(Looper.getMainLooper(), (m) -> {
            Bundle got = m.getData();
            new Thread(() -> {
                try {
                    answers.offer(got, 1, TimeUnit.SECONDS);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }).start();
            return true;
        });
        ServiceConnection line = new ServiceConnection() {
            @Override
            public void onServiceConnected(ComponentName name, IBinder binder) {
                Bundle all = new Bundle();
                all.putBoolean("oneWay", oneWay);
                all.putString("pkg", app.getPackageName());
                all.putBundle("data", data);
                Message m = Message.obtain();
                m.what = what;
                m.arg1 = 1;
                m.replyTo = new Messenger(ear);
                m.setData(all);
                try {
                    new Messenger(binder).send(m);
                } catch (RemoteException e) {
                    Log.w(TAG, "Google Play services went away", e);
                }
            }

            @Override
            public void onServiceDisconnected(ComponentName name) {}
        };
        try {
            Intent service = new Intent("com.google.android.c2dm.intent.REGISTER").setPackage(GOOGLE);
            if (!app.bindService(service, line, Context.BIND_AUTO_CREATE)) Log.w(TAG, "This phone has no Google Play services");
            else return answers.poll(oneWay ? 3 : 15, TimeUnit.SECONDS);
        } catch (SecurityException e) {
            Log.w(TAG, "Google Play services refused", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } finally {
            app.unbindService(line);
        }
        return null;
    }

    // ---- Opening what arrives (RFC 8188 and 8291) ----------------------------------------------------

    /** What the server wrote, or null when it was not meant for this app. */
    static JSONObject open(Context c, byte[] sealed) {
        try {
            return new JSONObject(new String(decrypt(load(c), sealed), StandardCharsets.UTF_8));
        } catch (JSONException | GeneralSecurityException | IllegalArgumentException | IndexOutOfBoundsException e) {
            Log.w(TAG, "Could not open a message", e);
            return null;
        }
    }

    private static byte[] decrypt(JSONObject state, byte[] sealed) throws JSONException, GeneralSecurityException {
        byte[] salt = Arrays.copyOfRange(sealed, 0, 16);
        int idLength = sealed[20] & 0xff;
        byte[] theirs = Arrays.copyOfRange(sealed, 21, 21 + idLength);
        byte[] text = Arrays.copyOfRange(sealed, 21 + idLength, sealed.length);
        if (theirs.length != 65 || theirs[0] != 4) throw new GeneralSecurityException("Not a web push");

        KeyFactory keys = KeyFactory.getInstance("EC");
        ECPrivateKey mine = (ECPrivateKey) keys.generatePrivate(new PKCS8EncodedKeySpec(decode(state.getString("private"))));
        ECPoint at = new ECPoint(new BigInteger(1, Arrays.copyOfRange(theirs, 1, 33)), new BigInteger(1, Arrays.copyOfRange(theirs, 33, 65)));
        KeyAgreement agree = KeyAgreement.getInstance("ECDH");
        agree.init(mine);
        agree.doPhase(keys.generatePublic(new ECPublicKeySpec(at, mine.getParams())), true);

        byte[] shared = hmac(decode(state.getString("auth")), agree.generateSecret());
        byte[] both = hmac(shared, join(ascii("WebPush: info\0"), decode(state.getString("public")), theirs, new byte[] {1}));
        byte[] secret = hmac(salt, both);
        byte[] key = Arrays.copyOf(hmac(secret, ascii("Content-Encoding: aes128gcm\0\1")), 16);
        byte[] nonce = Arrays.copyOf(hmac(secret, ascii("Content-Encoding: nonce\0\1")), 12);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, nonce));
        byte[] open = cipher.doFinal(text);
        // The text ends with a 2 and any number of zeros.
        int end = open.length - 1;
        while (end >= 0 && open[end] == 0) end--;
        if (end < 0 || open[end] != 2) throw new GeneralSecurityException("Not whole");
        return Arrays.copyOf(open, end);
    }

    private static byte[] hmac(byte[] key, byte[] data) throws GeneralSecurityException {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key, "HmacSHA256"));
        return mac.doFinal(data);
    }

    private static byte[] join(byte[]... parts) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (byte[] p : parts) out.write(p, 0, p.length);
        return out.toByteArray();
    }

    /** A public key as browsers write it: 4, then 32 bytes for each of its two numbers. */
    private static byte[] point(ECPublicKey key) {
        byte[] out = new byte[65];
        out[0] = 4;
        put(key.getW().getAffineX(), out, 33);
        put(key.getW().getAffineY(), out, 65);
        return out;
    }

    private static void put(BigInteger n, byte[] out, int end) {
        byte[] b = n.toByteArray();
        for (int i = 0; i < Math.min(32, b.length); i++) out[end - 1 - i] = b[b.length - 1 - i];
    }

    private static byte[] random(int n) {
        byte[] b = new byte[n];
        new SecureRandom().nextBytes(b);
        return b;
    }

    private static byte[] ascii(String s) {
        return s.getBytes(StandardCharsets.US_ASCII);
    }

    private static String encode(byte[] b) {
        return Base64.encodeToString(b, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
    }

    private static byte[] decode(String s) {
        return Base64.decode(s, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
    }
}
