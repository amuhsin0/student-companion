package com.aistudentcompanion.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Where the app's page sends its alarms: a link, zanora://alarms?k=(this installation's key)&d=(the list). It has nothing to
 * show: the page stays on screen. Without the right key nothing is set, and the app is opened, which gives the page a new one.
 */
public class SetAlarmsActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (savedInstanceState != null) return; // Turned while Android's question was open: the answer comes here.
        Uri link = getIntent().getData();
        if (link == null || !Alarms.isKey(this, link.getQueryParameter("k"))) {
            startActivity(new Intent(this, LauncherActivity.class));
            leave();
            return;
        }
        try {
            Alarms.replace(this, new JSONObject(String.valueOf(link.getQueryParameter("d"))));
        } catch (JSONException | IllegalArgumentException e) {
            leave();
            return;
        }
        RingService.quietTimer(this);
        // Without it an alarm still sounds, but there would be nothing on screen to stop it with.
        if (Alarms.anythingSet(this) && !Alarms.mayNotify(this)) requestPermissions(new String[] {"android.permission.POST_NOTIFICATIONS"}, 1);
        else leave();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        leave();
    }

    private void leave() {
        finish();
        overridePendingTransition(0, 0);
    }
}
