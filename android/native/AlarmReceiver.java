package com.aistudentcompanion.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Called by Android when an alarm is due, and when the phone has restarted, its clock changed or the app was updated. */
public class AlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (Alarms.RING.equals(action)) Alarms.ringDue(context);
        else {
            Alarms.setAgain(context, Intent.ACTION_TIME_CHANGED.equals(action) || Intent.ACTION_TIMEZONE_CHANGED.equals(action));
            // A version from before the app had sounds of its own was updated: its notifications get them now.
            Notices.useSound(context);
        }
    }
}
