package com.aistudentcompanion.app;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.WindowManager;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Where the app's page turns notifications on: a link, zanora://notifications?k=(this installation's key)&d=(what the server
 * needs). Android is asked for its permission here, not by the browser. When Android will not ask again, because the answer
 * was once no, its settings for this app open instead. Then this phone gives its address to the server, and the page sees
 * there that it worked.
 */
public class NotificationsActivity extends Activity {
    private static final String PERMISSION = "android.permission.POST_NOTIFICATIONS";
    /** A question answered faster than this was hardly shown. */
    private static final long BLINK = 2500;
    private static final String REFUSED = "refused";

    private JSONObject wanted;
    private long asked;
    private boolean mayExplain;
    private boolean toSettings;
    private boolean inSettings;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Uri link = getIntent().getData();
        if (link == null || !Alarms.isKey(this, link.getQueryParameter("k"))) {
            startActivity(new Intent(this, LauncherActivity.class));
            leave();
            return;
        }
        try {
            wanted = new JSONObject(String.valueOf(link.getQueryParameter("d")));
        } catch (JSONException e) {
            leave();
            return;
        }
        JSONObject names = wanted.optJSONObject("names");
        for (String kind : Notices.KINDS) Notices.name(this, kind, names == null ? "" : names.optString(kind));

        if (Notices.allowed(this)) turnOn();
        else if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(PERMISSION) != PackageManager.PERMISSION_GRANTED) {
            // Android asks twice at most. After the first no it says that the app may explain itself; after the second it no
            // longer does, and it answers for the person from then on.
            mayExplain = shouldShowRequestPermissionRationale(PERMISSION);
            if (!mayExplain && getPreferences(MODE_PRIVATE).getBoolean(REFUSED, false)) {
                openSettings();
                return;
            }
            asked = SystemClock.elapsedRealtime();
            requestPermissions(new String[] {PERMISSION}, 1);
        } else openSettings();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        if (Notices.allowed(this)) {
            turnOn();
            return;
        }
        boolean mayExplainNow = Build.VERSION.SDK_INT >= 33 && shouldShowRequestPermissionRationale(PERMISSION);
        if (mayExplain || mayExplainNow) getPreferences(MODE_PRIVATE).edit().putBoolean(REFUSED, true).apply();
        // Refused for good before this version, which could not take note of it: the answer comes at once, with nothing on screen.
        boolean notAsked = !mayExplain && !mayExplainNow && SystemClock.elapsedRealtime() - asked < BLINK;
        if (notAsked && results.length > 0) openSettings();
        else leave();
    }

    private void openSettings() {
        Intent settings = Build.VERSION.SDK_INT >= 26
                ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())
                : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null));
        toSettings = true;
        startActivity(settings);
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (toSettings) inSettings = true;
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (!inSettings) return;
        toSettings = inSettings = false;
        if (Notices.allowed(this)) turnOn();
        else leave();
    }

    private void turnOn() {
        // The page is behind this and stays usable meanwhile.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE | WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
        new Thread(() -> {
            AppPush.turnOn(getApplicationContext(), wanted.optString("api"), wanted.optString("server"), wanted.optString("ticket"));
            runOnUiThread(this::leave);
        }).start();
    }

    private void leave() {
        finish();
        overridePendingTransition(0, 0);
    }
}
