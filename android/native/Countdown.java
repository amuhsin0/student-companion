package com.aistudentcompanion.app;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.SystemClock;
import android.view.View;
import android.widget.RemoteViews;
import org.json.JSONObject;

/**
 * The focus timer while it runs, as a notification: what is being studied and the time that is left, which Android itself counts
 * down, so it is right with the app closed and on the lock screen. It makes no sound, and goes when the timer is paused, stopped
 * or over. The end of the timer rings from RingService.
 */
final class Countdown {
    private static final int ID = 7004;
    private static final String CHANNEL = "timer";

    private Countdown() {}

    /** Shows the timer that runs, or takes the notification away when none does. Called after every change, and after a restart. */
    static void follow(Context c, JSONObject timer, boolean rightToLeft) {
        NotificationManager manager = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        long left = timer == null ? 0 : timer.optLong("at") - System.currentTimeMillis();
        if (left <= 0) {
            manager.cancel(ID);
            return;
        }
        if (Alarms.mayNotify(c)) manager.notify(ID, draw(c, manager, timer, left, rightToLeft));
    }

    @SuppressLint("WrongConstant") // "stopwatch" has a name of its own only from Android 12.
    private static Notification draw(Context c, NotificationManager manager, JSONObject timer, long left, boolean rightToLeft) {
        String label = timer.optString("label", "ZANORA");
        String what = timer.optString("what");
        if (what.isEmpty()) what = label;
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            // Of usual importance and without a sound: phones can be set to leave the quiet kind out of the lock screen.
            NotificationChannel channel = new NotificationChannel(CHANNEL, label, NotificationManager.IMPORTANCE_DEFAULT);
            channel.setSound(null, null);
            channel.enableVibration(false);
            channel.enableLights(false);
            channel.setShowBadge(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            manager.createNotificationChannel(channel);
            // It never outlives the timer, whatever happens to the app.
            b = new Notification.Builder(c, CHANNEL).setTimeoutAfter(left + 2_000L);
        } else {
            b = new Notification.Builder(c);
        }
        PendingIntent open = PendingIntent.getActivity(c, 2, new Intent(c, LauncherActivity.class), PendingIntent.FLAG_IMMUTABLE);
        return b.setSmallIcon(R.drawable.ic_notification_icon).setColor(c.getColor(R.color.notice_zanora))
                // For watches, screen readers and phones that draw their own.
                .setContentTitle(what).setContentText(label)
                .setStyle(new Notification.DecoratedCustomViewStyle())
                .setCustomContentView(row(c, R.layout.countdown, what, label, left, rightToLeft))
                .setCustomBigContentView(row(c, R.layout.countdown_big, what, label, left, rightToLeft))
                .setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
                .setCategory("stopwatch").setVisibility(Notification.VISIBILITY_PUBLIC)
                // Not put together with the reminders, where it would be out of sight.
                .setGroup(CHANNEL).build();
    }

    private static RemoteViews row(Context c, int layout, String what, String label, long left, boolean rightToLeft) {
        RemoteViews v = new RemoteViews(c.getPackageName(), layout);
        v.setInt(R.id.countdown, "setLayoutDirection", rightToLeft ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        v.setTextViewText(R.id.countdown_what, what);
        v.setTextViewText(R.id.countdown_label, label);
        v.setViewVisibility(R.id.countdown_label, label.equals(what) ? View.GONE : View.VISIBLE);
        v.setChronometer(R.id.countdown_time, SystemClock.elapsedRealtime() + left, null, true);
        v.setChronometerCountDown(R.id.countdown_time, true);
        return v;
    }
}
