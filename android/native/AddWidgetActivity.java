package com.aistudentcompanion.app;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Where the app's page asks for a widget on the Home screen: a link, zanora://widget?k=(this installation's key)&d=(what they are to show, and which
 * one it is).
 * Android then asks the person whether, and where. It has nothing to show itself: the page stays on screen.
 */
public class AddWidgetActivity extends Activity {
    private boolean asks;
    private String which = "";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Uri link = getIntent().getData();
        if (link == null || !Alarms.isKey(this, link.getQueryParameter("k"))) {
            startActivity(new Intent(this, LauncherActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            finish();
            return;
        }
        try {
            JSONObject given = new JSONObject(String.valueOf(link.getQueryParameter("d")));
            which = given.optString("which");
            // Not worked out yet, perhaps: what the widget shows now is better than nothing.
            if (given.optJSONObject(Glance.GLANCE) != null) Glance.take(this, given);
        } catch (JSONException e) {
            // It can be added all the same, and gets its words when the app is next opened.
        }
        asks = savedInstanceState == null;
    }

    @Override
    protected void onResume() {
        super.onResume();
        // Only an app that is in front may ask.
        if (asks && Glance.mayPin(this)) {
            Bundle look = new Bundle();
            look.putParcelable(AppWidgetManager.EXTRA_APPWIDGET_PREVIEW, Glance.preview(this, which));
            try {
                getSystemService(AppWidgetManager.class).requestPinAppWidget(new ComponentName(this, Widgets.named(which)), look, null);
            } catch (IllegalStateException e) {
                // The page also says how to add it by hand.
            }
        }
        asks = false;
        finish();
        overridePendingTransition(0, 0);
    }
}
