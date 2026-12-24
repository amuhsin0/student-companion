package com.aistudentcompanion.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.service.notification.StatusBarNotification;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * ZANORA's own notifications: a tile in the colours of its kind (as in the app), what kind it is, the title and a line of
 * text. Colours and layouts are in res/, for light and dark.
 */
final class Notices {
    private static final int ID = 7100;
    private static final int BUNDLE_ID = 7099;
    private static final String BUNDLE = "zanora";
    static final String[] KINDS = {"study", "exam", "assignment", "course"};

    private Notices() {}

    static boolean allowed(Context c) {
        return Alarms.mayNotify(c) && c.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }

    /** One switch for each kind in Android's settings too, named in the person's language. */
    static void name(Context c, String kind, String label) {
        if (Build.VERSION.SDK_INT < 26 || label.isEmpty()) return;
        // Course updates wait in the list; the others also show at the top of the screen.
        int weight = "course".equals(kind) ? NotificationManager.IMPORTANCE_DEFAULT : NotificationManager.IMPORTANCE_HIGH;
        NotificationChannel channel = new NotificationChannel(channel(kind), label, weight);
        channel.setVibrationPattern(new long[] {0, 80, 60, 80});
        channel.setLightColor(c.getColor(look(kind)[2]));
        c.getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }

    private static String channel(String kind) {
        for (String k : KINDS) if (k.equals(kind)) return "zanora-" + k;
        return "zanora";
    }

    static void show(Context c, JSONObject note) {
        if (!allowed(c)) return;
        String kind = note.optString("kind");
        String label = note.optString("label", "ZANORA");
        String title = note.optString("title", "ZANORA");
        String body = note.optString("body");
        boolean rightToLeft = !"en".equals(note.optString("lang", "en"));
        // Several kinds in one look like ZANORA itself, and follow the switch of the first, the most urgent.
        boolean mixed = note.optBoolean("mixed");
        String look = mixed ? "" : kind;
        if (!mixed || Build.VERSION.SDK_INT >= 26 && c.getSystemService(NotificationManager.class).getNotificationChannel(channel(kind)) == null) name(c, kind, label);

        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, channel(kind)) : old(c);
        b.setSmallIcon(R.drawable.ic_notification_icon).setColor(c.getColor(look(look)[2]))
                // For watches, screen readers and phones that draw their own banner.
                .setContentTitle(title).setContentText(body)
                .setStyle(new Notification.DecoratedCustomViewStyle())
                .setCustomContentView(draw(c, R.layout.notice, look, label, title, body, rightToLeft))
                .setCustomBigContentView(draw(c, R.layout.notice_big, look, label, title, body, rightToLeft))
                .setContentIntent(opens(c, note)).setAutoCancel(true)
                .setCategory(Notification.CATEGORY_REMINDER).setShowWhen(true).setWhen(System.currentTimeMillis())
                .setGroup(BUNDLE);
        NotificationManager manager = c.getSystemService(NotificationManager.class);
        // Without a bundle of the app's own, Android 16 makes one from the second notification on, and silences what is in it.
        Notification.Builder all = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(c, channel(kind)).setGroupAlertBehavior(Notification.GROUP_ALERT_CHILDREN) : new Notification.Builder(c);
        manager.notify(BUNDLE_ID, all.setSmallIcon(R.drawable.ic_notification_icon).setColor(c.getColor(R.color.notice_zanora))
                .setGroup(BUNDLE).setGroupSummary(true).setContentIntent(opens(c, new JSONObject())).setAutoCancel(true).build());
        // A newer one with the same tag takes the place of the one still showing.
        manager.notify(note.optString("tag", kind), ID, b.build());
    }

    /** Takes the empty bundle away once the last one in it was tapped. */
    static void tidy(Context c) {
        Context app = c.getApplicationContext();
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            NotificationManager manager = app.getSystemService(NotificationManager.class);
            for (StatusBarNotification n : manager.getActiveNotifications()) if (n.getId() == ID) return;
            manager.cancel(BUNDLE_ID);
        }, 1500);
    }

    @SuppressWarnings("deprecation")
    private static Notification.Builder old(Context c) {
        return new Notification.Builder(c).setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
    }

    private static RemoteViews draw(Context c, int layout, String kind, String label, String title, String body, boolean rightToLeft) {
        RemoteViews v = new RemoteViews(c.getPackageName(), layout);
        v.setInt(R.id.notice, "setLayoutDirection", rightToLeft ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        v.setImageViewResource(R.id.notice_tile, look(kind)[0]);
        v.setTextViewText(R.id.notice_title, title);
        v.setTextViewText(R.id.notice_body, body);
        v.setViewVisibility(R.id.notice_body, body.isEmpty() ? View.GONE : View.VISIBLE);
        if (layout == R.layout.notice_big) {
            v.setInt(R.id.notice, "setBackgroundResource", look(kind)[1]);
            v.setTextViewText(R.id.notice_kind, label);
            // From Android 12 the colour follows the phone when it turns dark or light.
            if (Build.VERSION.SDK_INT >= 31) v.setColor(R.id.notice_kind, "setTextColor", look(kind)[2]);
            else v.setTextColor(R.id.notice_kind, c.getColor(look(kind)[2]));
        }
        return v;
    }

    /** What belongs to a kind: its tile, its card and its colour. Anything else looks like ZANORA itself. */
    private static int[] look(String kind) {
        switch (kind) {
            case "study": return new int[] {R.drawable.notice_study, R.drawable.notice_card_study, R.color.notice_study};
            case "exam": return new int[] {R.drawable.notice_exam, R.drawable.notice_card_exam, R.color.notice_exam};
            case "assignment": return new int[] {R.drawable.notice_assignment, R.drawable.notice_card_assignment, R.color.notice_assignment};
            case "course": return new int[] {R.drawable.notice_course, R.drawable.notice_card_course, R.color.notice_course};
            default: return new int[] {R.drawable.notice_zanora, R.drawable.notice_card_zanora, R.color.notice_zanora};
        }
    }

    /** Opens its page in the app. The address says which were tapped, so that the page marks them read. */
    private static PendingIntent opens(Context c, JSONObject note) {
        String link = note.optString("link");
        if (!link.startsWith("/") || link.startsWith("//")) link = "/notifications";
        Uri home = Uri.parse(c.getString(R.string.launchUrl));
        Uri page = Uri.parse(home.getScheme() + "://" + home.getEncodedAuthority() + link);
        JSONArray ids = note.optJSONArray("ids");
        if (ids != null && ids.length() > 0) {
            StringBuilder list = new StringBuilder();
            for (int i = 0; i < ids.length(); i++) list.append(i == 0 ? "" : ",").append(ids.optString(i));
            page = page.buildUpon().appendQueryParameter("notified", list.toString()).build();
        }
        Intent open = new Intent(Intent.ACTION_VIEW, page, c, LauncherActivity.class);
        return PendingIntent.getActivity(c, page.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
