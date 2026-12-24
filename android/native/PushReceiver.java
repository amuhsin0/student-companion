package com.aistudentcompanion.app;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import org.json.JSONObject;

/** Where Google Play services brings a message from ZANORA's server, or this phone's new address. Nobody else may call it. */
public class PushReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent intent) {
        if ("com.google.android.c2dm.intent.REGISTRATION".equals(intent.getAction())) {
            AppPush.newToken(c, intent.getStringExtra("registration_id"));
            return;
        }
        byte[] sealed = intent.getByteArrayExtra("rawData");
        if (sealed == null) return;
        boolean isOrdered = isOrderedBroadcast();
        PendingResult work = goAsync();
        new Thread(() -> {
            try {
                JSONObject note = AppPush.open(c, sealed);
                if (note != null) Notices.show(c, note);
                AppPush.handled(c, intent.getExtras());
            } finally {
                if (isOrdered) work.setResultCode(Activity.RESULT_OK);
                work.finish();
            }
        }).start();
    }
}
