package com.aistudentcompanion.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Where the app's page lets the person choose a sound of their own: a link, zanora://sound?k=(this installation's key)&d=(what
 * it is for, from where, and the page to go back to). Android's own list of ringtones or its file chooser opens; what is
 * picked is copied (OwnSounds) and the page is opened again where it was, with a note that says what came of it.
 */
public class PickSoundActivity extends Activity {
    private JSONObject wanted;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Uri link = getIntent().getData();
        if (link == null || !Alarms.isKey(this, link.getQueryParameter("k"))) {
            startActivity(new Intent(this, LauncherActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            leave();
            return;
        }
        try {
            wanted = new JSONObject(String.valueOf(link.getQueryParameter("d")));
        } catch (JSONException e) {
            leave();
            return;
        }
        if (savedInstanceState != null) return; // Made anew while the list was open: the answer comes here.
        Intent pick = tones()
                ? new Intent(RingtoneManager.ACTION_RINGTONE_PICKER)
                        .putExtra(RingtoneManager.EXTRA_RINGTONE_TYPE, "notice".equals(what()) ? RingtoneManager.TYPE_NOTIFICATION : RingtoneManager.TYPE_RINGTONE)
                        .putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_DEFAULT, false).putExtra(RingtoneManager.EXTRA_RINGTONE_SHOW_SILENT, false)
                        .putExtra(RingtoneManager.EXTRA_RINGTONE_TITLE, wanted.optString("title", "ZANORA"))
                : new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*");
        try {
            startActivityForResult(pick, 1);
        } catch (ActivityNotFoundException e) {
            leave();
        }
    }

    private boolean tones() {
        return "tones".equals(wanted.optString("from"));
    }

    private String what() {
        String what = wanted.optString("what");
        return "notice".equals(what) || "timer".equals(what) ? what : "alarm";
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int request, int result, Intent data) {
        Uri sound = result != RESULT_OK || data == null || wanted == null ? null
                : tones() ? (Uri) data.getParcelableExtra(RingtoneManager.EXTRA_RINGTONE_PICKED_URI) : data.getData();
        if (sound == null) {
            leave();
            return;
        }
        // The page is behind this and stays usable meanwhile. This stays until the copy is made: with it goes the right to read the file.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE | WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
        Context app = getApplicationContext();
        new Thread(() -> {
            JSONObject picked;
            try {
                picked = OwnSounds.add(app, what(), sound, tones());
            } catch (JSONException e) {
                picked = null;
            }
            JSONObject told = picked;
            runOnUiThread(() -> {
                if (told != null) back(told);
                leave();
            });
        }).start();
    }

    private void back(JSONObject picked) {
        startActivity(new Intent(Intent.ACTION_VIEW, Alarms.page(this, wanted.optString("back"), picked), this, LauncherActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    private void leave() {
        finish();
        overridePendingTransition(0, 0);
    }
}
