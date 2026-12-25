package com.aistudentcompanion.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Where the app's page asks for the whole screen for a ringing alarm (Screen.java): a link, zanora://screen?k=(this
 * installation's key)&d=(what for, and where the page is). It opens the place in Android's settings where the person allows it.
 * When they come back, the page is told.
 */
public class AllowScreenActivity extends Activity {
    private static final String BACK = "back";
    private static final String WHAT = "what";
    private static final String OPENED = "opened";

    private String back = "/";
    /** "lock", "apps", or "info": the app's own page in the settings. */
    private String what = "";
    private boolean opened;
    private boolean away;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (savedInstanceState != null) {
            // Android had closed it while its settings were open.
            back = savedInstanceState.getString(BACK, "/");
            what = savedInstanceState.getString(WHAT, "");
            opened = away = savedInstanceState.getBoolean(OPENED);
            return;
        }
        Uri link = getIntent().getData();
        if (link == null || !Alarms.isKey(this, link.getQueryParameter("k"))) {
            startActivity(new Intent(this, LauncherActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            finish();
            return;
        }
        try {
            JSONObject given = new JSONObject(String.valueOf(link.getQueryParameter("d")));
            back = given.optString(BACK, "/");
            what = given.optString(WHAT);
        } catch (JSONException e) {
            // The switch for other apps, then.
        }
        Uri app = Uri.fromParts("package", getPackageName(), null);
        if ("info".equals(what)) opened = open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app));
        else if ("lock".equals(what) && Build.VERSION.SDK_INT >= 34) opened = open(new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, app));
        // The page of this app alone, on the phones that have one; the others show a list of all apps.
        else opened = open(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, app)) || open(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION));
        if (!opened) leave();
    }

    private boolean open(Intent settings) {
        try {
            startActivity(settings);
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString(BACK, back);
        out.putString(WHAT, what);
        out.putBoolean(OPENED, opened);
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (opened) away = true;
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (away) leave();
    }

    private void leave() {
        opened = away = false;
        JSONObject came = null;
        try {
            came = new JSONObject().put(WHAT, "screen").put("from", what);
        } catch (JSONException e) {
            // The page sees what is allowed now all the same.
        }
        startActivity(new Intent(Intent.ACTION_VIEW, Alarms.page(this, back, came), this, LauncherActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        finish();
        overridePendingTransition(0, 0);
    }
}
