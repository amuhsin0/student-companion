package com.aistudentcompanion.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Where the app's page asks for a quiet phone during the focus timer: a link, zanora://quiet?k=(this installation's key)&d=(where
 * the page is). It opens the place in Android's settings where the person allows it. When they come back, the page is told.
 */
public class AllowQuietActivity extends Activity {
    /** The page of this app alone, on the phones that have one. The other is a list of all apps. */
    private static final String ONE = "android.settings.NOTIFICATION_POLICY_ACCESS_DETAIL_SETTINGS";
    private static final String BACK = "back";
    private static final String OPENED = "opened";
    private static final String TIMER = "timer";

    private String back = "";
    /** The focus timer is running already. */
    private boolean timer;
    private boolean opened;
    private boolean away;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (savedInstanceState != null) {
            // Android had closed it while its settings were open.
            back = savedInstanceState.getString(BACK, "");
            opened = away = savedInstanceState.getBoolean(OPENED);
            timer = savedInstanceState.getBoolean(TIMER);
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
            back = given.optString(BACK);
            timer = given.optBoolean(TIMER);
        } catch (JSONException e) {
            back = "/";
        }
        if (Quiet.allowed(this)) {
            leave();
            return;
        }
        opened = open(new Intent(ONE, Uri.fromParts("package", getPackageName(), null)))
                || open(new Intent(android.provider.Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS));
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
        out.putBoolean(OPENED, opened);
        out.putBoolean(TIMER, timer);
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
        if (timer && Quiet.allowed(this)) Alarms.quietNow(this);
        startActivity(new Intent(Intent.ACTION_VIEW, Alarms.page(this, back, null), this, LauncherActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        finish();
        overridePendingTransition(0, 0);
    }
}
