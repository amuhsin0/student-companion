package com.aistudentcompanion.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.UserManager;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * What the widgets on the Home screen show, and the one with the day (the others: Widgets.java). The app's page works it out two weeks ahead (the website, lib/glance.ts): a list of
 * frames, each with the time it starts and its words. Here the one for now is drawn, and the phone is asked for a sign when the next
 * one starts. That sign does not wake a sleeping phone: nobody is looking then.
 */
final class Glance {
    static final String NEXT = "com.aistudentcompanion.app.GLANCE";
    static final String GLANCE = "glance";
    private static final String DATA = "data";
    /** In a frame, each kind has a label, a title and a time from here on. The order is the page's: class, study, exam. */
    private static final int ROWS = 3;
    private static final int[] TILES = {R.drawable.glance_course, R.drawable.glance_study, R.drawable.glance_exam};
    private static final int[] CARDS = {R.drawable.glance_card_course, R.drawable.glance_card_study, R.drawable.glance_card_exam};
    private static final int[] INKS = {R.color.notice_course, R.color.notice_study, R.color.notice_exam};
    /** Three looks for a narrow place: one row of words alone, a small square, and one with room for a long title. */
    private static final int NARROW = -1;
    private static final int SMALL_SQUARE = -2;
    private static final int SQUARE = -3;
    /** The sizes it has a look for, from small to large, in dp: width, height, and how many rows (4: three, and the day above them). */
    private static final int[][] SIZES = {{100, 40, NARROW}, {100, 104, SMALL_SQUARE}, {100, 140, SQUARE}, {200, 40, 1}, {200, 112, 2}, {200, 164, 3}, {200, 210, 4}};

    private Glance() {}

    /** Kept where it can be read only once the phone was unlocked: it says what the person does all day. */
    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("zanora-glance", Context.MODE_PRIVATE);
    }

    static JSONObject load(Context c) {
        try {
            return new JSONObject(prefs(c).getString(DATA, "{}"));
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    /** From the page. Without it (null in the list), what was there is taken away: they signed out. */
    static void take(Context c, JSONObject in) {
        if (!in.has(GLANCE)) return;
        JSONObject given = in.optJSONObject(GLANCE);
        boolean good = given != null && given.optInt("v") == 1 && given.optJSONArray("frames") != null && given.optJSONArray("texts") != null;
        if (good) prefs(c).edit().putString(DATA, given.toString()).commit();
        else {
            prefs(c).edit().clear().commit();
            Alarms.forgetHere(c);
        }
        draw(c);
    }

    /** For the page: how many there are, whether the app can put one there, and which words they have. */
    static JSONObject forPage(Context c) throws JSONException {
        JSONObject kinds = new JSONObject();
        int placed = 0;
        for (int i = 0; i < Widgets.NAMES.length; i++) {
            int n = ids(c, Widgets.kind(i)).length;
            kinds.put(Widgets.NAMES[i], n);
            placed += n;
        }
        return new JSONObject().put("placed", placed).put("kinds", kinds).put("pin", mayPin(c)).put("made", load(c).optLong("made"));
    }

    static boolean mayPin(Context c) {
        AppWidgetManager manager = c.getSystemService(AppWidgetManager.class);
        return Build.VERSION.SDK_INT >= 26 && manager != null && manager.isRequestPinAppWidgetSupported();
    }

    private static int[] ids(Context c, Class<?> kind) {
        AppWidgetManager manager = c.getSystemService(AppWidgetManager.class);
        // Some tablets and televisions have no widgets.
        return manager == null ? new int[0] : manager.getAppWidgetIds(new ComponentName(c, kind));
    }

    /** Draws all of them for now, and asks for a sign when that changes. */
    static void draw(Context c) {
        int placed = 0;
        for (int i = 0; i < Widgets.NAMES.length; i++) placed += ids(c, Widgets.kind(i)).length;
        PendingIntent sign = PendingIntent.getBroadcast(c, 0, new Intent(c, GlanceWidget.class).setAction(NEXT),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        AlarmManager clock = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        clock.cancel(sign);
        if (placed == 0) return;
        JSONObject data = load(c);
        long now = System.currentTimeMillis();
        AppWidgetManager manager = c.getSystemService(AppWidgetManager.class);
        for (int id : ids(c, GlanceWidget.class)) manager.updateAppWidget(id, views(c, data, now, manager.getAppWidgetOptions(id)));
        for (int i = 1; i < Widgets.NAMES.length; i++) draw(c, i, data, now);
        long next = nextAfter(data, now);
        if (next == 0) return;
        try {
            clock.setExact(AlarmManager.RTC, next, sign);
        } catch (SecurityException e) {
            // Android 12, without "Alarms & reminders": some minutes late.
            clock.set(AlarmManager.RTC, next, sign);
        }
    }

    private static void draw(Context c, int kind, JSONObject data, long now) {
        AppWidgetManager manager = c.getSystemService(AppWidgetManager.class);
        for (int id : ids(c, Widgets.kind(kind))) manager.updateAppWidget(id, Widgets.views(c, kind, data, now, manager.getAppWidgetOptions(id)));
    }

    /** The timer was started, or is over. Right after a restart, before the phone is unlocked, what they say cannot be read: they are drawn then. */
    static void drawTimer(Context c) {
        if (!c.getSystemService(UserManager.class).isUserUnlocked()) return;
        draw(c, Widgets.FOCUS, load(c), System.currentTimeMillis());
    }

    /** When it will show something else. 0: never again. */
    private static long nextAfter(JSONObject data, long now) {
        long until = data.optLong("until");
        if (until <= now) return 0;
        JSONObject more = data.optJSONObject("more");
        return Math.min(until, Math.min(first(data.optJSONArray("frames"), now), first(more == null ? null : more.optJSONArray("exams"), now)));
    }

    private static long first(JSONArray frames, long now) {
        for (int i = 0; frames != null && i < frames.length(); i++) {
            JSONArray f = frames.optJSONArray(i);
            if (f != null && f.optLong(0) > now) return f.optLong(0);
        }
        return Long.MAX_VALUE;
    }

    /** What to show now, or null when the page has given nothing, or nothing this late. */
    private static JSONArray frame(JSONObject data, long now) {
        JSONArray frames = data.optJSONArray("frames");
        if (frames == null || now >= data.optLong("until")) return null;
        JSONArray found = null;
        for (int i = 0; i < frames.length(); i++) {
            JSONArray f = frames.optJSONArray(i);
            // The first one also holds before its time: the clock may have been put back.
            if (f != null && (found == null || f.optLong(0) <= now)) found = f;
        }
        return found;
    }

    /** The widget as it is now, for a place of that size. Newer Android picks among all sizes by itself, and at once when it is resized. */
    static RemoteViews views(Context c, JSONObject data, long now, Bundle options) {
        JSONArray frame = frame(data, now);
        // Larger letters, for those who chose them for the whole phone, need higher rows.
        float letters = Math.max(1, c.getResources().getConfiguration().fontScale);
        if (Build.VERSION.SDK_INT >= 31) {
            Map<SizeF, RemoteViews> all = new LinkedHashMap<>();
            for (int[] s : SIZES) all.put(new SizeF(s[0], high(s, letters)), one(c, data, frame, s[2]));
            return new RemoteViews(all);
        }
        // Held upright, it is as wide as the smallest and as high as the largest it is told.
        int width = options == null ? 0 : options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
        int height = options == null ? 0 : options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        int rows = ROWS;
        if (width > 0 && height > 0) {
            rows = 1;
            for (int[] s : SIZES) if (width >= s[0] && height >= high(s, letters)) rows = s[2];
        }
        return one(c, data, frame, rows);
    }

    private static float high(int[] size, float letters) {
        return size[1] > 40 ? size[1] * letters : size[1];
    }

    /** For Android's question where to put it: as it will be there, the one with the day with three rows. */
    static RemoteViews preview(Context c, String name) {
        JSONObject data = load(c);
        for (int i = 1; i < Widgets.NAMES.length; i++) if (Widgets.NAMES[i].equals(name)) return Widgets.preview(c, i, data);
        return one(c, data, frame(data, System.currentTimeMillis()), ROWS);
    }

    private static RemoteViews one(Context c, JSONObject data, JSONArray frame, int rows) {
        boolean rtl = data.optBoolean("rtl");
        if (frame == null) return closed(c, data);
        JSONArray texts = data.optJSONArray("texts");
        String order = String.valueOf(1000 + frame.optInt(1)).substring(1);
        if (rows == SQUARE || rows == SMALL_SQUARE) {
            RemoteViews square = new RemoteViews(c.getPackageName(), R.layout.glance_square);
            fill(c, square, texts, frame, kind(order, 0));
            begin(square, texts, frame, kind(order, 0));
            square.setInt(R.id.glance_title, "setMaxLines", rows == SQUARE ? 2 : 1);
            square.setInt(R.id.glance_when, "setMaxLines", rows == SQUARE ? 2 : 1);
            square.setOnClickPendingIntent(R.id.glance, opens(c, "/planner"));
            return turned(square, rtl);
        }
        RemoteViews list = new RemoteViews(c.getPackageName(), rows <= 1 ? R.layout.glance_strip : R.layout.glance);
        list.removeAllViews(R.id.glance_rows);
        list.setOnClickPendingIntent(R.id.glance, opens(c, "/dashboard"));
        if (rows > 1) {
            list.setViewVisibility(R.id.glance_head, rows > ROWS ? View.VISIBLE : View.GONE);
            list.setTextViewText(R.id.glance_day, text(texts, frame, 2));
        }
        // Always in the order of the day, so that a glance finds the soonest at the top.
        int shown = Math.max(1, Math.min(rows, ROWS));
        for (int i = 0; i < shown; i++) {
            RemoteViews row = new RemoteViews(c.getPackageName(), R.layout.glance_row);
            fill(c, row, texts, frame, kind(order, i));
            if (rows == NARROW) {
                row.setViewVisibility(R.id.glance_tile, View.GONE);
                row.setViewVisibility(R.id.glance_label, View.GONE);
                begin(row, texts, frame, kind(order, i));
            }
            row.setOnClickPendingIntent(R.id.glance_row, opens(c, "/planner"));
            list.addView(R.id.glance_rows, turned(row, rtl, R.id.glance_row));
            if (i + 1 < shown) list.addView(R.id.glance_rows, new RemoteViews(c.getPackageName(), R.layout.glance_gap));
        }
        return turned(list, rtl);
    }

    /** With nothing to show: ZANORA has to be opened first. */
    static RemoteViews closed(Context c, JSONObject data) {
        RemoteViews empty = new RemoteViews(c.getPackageName(), R.layout.glance_open);
        String words = data.optString("open");
        if (!words.isEmpty()) empty.setTextViewText(R.id.glance_words, words);
        empty.setOnClickPendingIntent(R.id.glance, opens(c, "/dashboard"));
        return turned(empty, data.optBoolean("rtl"));
    }

    private static int kind(String order, int place) {
        int k = order.charAt(place) - '0';
        return k >= 0 && k < ROWS ? k : place;
    }

    private static void fill(Context c, RemoteViews v, JSONArray texts, JSONArray frame, int kind) {
        String label = text(texts, frame, 3 + kind * 3);
        String title = text(texts, frame, 4 + kind * 3);
        String when = text(texts, frame, 5 + kind * 3);
        v.setImageViewResource(R.id.glance_tile, TILES[kind]);
        v.setInt(R.id.glance_row, "setBackgroundResource", CARDS[kind]);
        v.setTextViewText(R.id.glance_label, label);
        // By its name, not its value: the Home screen may turn dark or light later, and then finds the other one.
        if (Build.VERSION.SDK_INT >= 31) v.setColor(R.id.glance_label, "setTextColor", INKS[kind]);
        else v.setTextColor(R.id.glance_label, c.getColor(INKS[kind]));
        v.setTextViewText(R.id.glance_title, title);
        v.setTextViewText(R.id.glance_when, when);
        v.setViewVisibility(R.id.glance_when, when.isEmpty() ? View.GONE : View.VISIBLE);
        v.setContentDescription(R.id.glance_row, label + ". " + title + ". " + when);
    }

    /** In a narrow place, only when it starts: "10:00–11:30" would be cut off in the middle. Read aloud, it is still whole. */
    private static void begin(RemoteViews v, JSONArray texts, JSONArray frame, int kind) {
        v.setTextViewText(R.id.glance_when, text(texts, frame, 5 + kind * 3).replaceFirst("–\\d{1,2}:\\d{2}", ""));
    }

    private static String text(JSONArray texts, JSONArray frame, int at) {
        return texts == null ? "" : texts.optString(frame.optInt(at, -1));
    }

    /** From the right for Arabic and Kurdish, whatever the phone's own language is. */
    private static RemoteViews turned(RemoteViews v, boolean rtl) {
        return turned(v, rtl, R.id.glance);
    }

    static RemoteViews turned(RemoteViews v, boolean rtl, int id) {
        v.setInt(id, "setLayoutDirection", rtl ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        return v;
    }

    static PendingIntent opens(Context c, String path) {
        Uri home = Uri.parse(c.getString(R.string.launchUrl));
        Uri page = Uri.parse(home.getScheme() + "://" + home.getEncodedAuthority() + path);
        return PendingIntent.getActivity(c, page.hashCode(), new Intent(Intent.ACTION_VIEW, page, c, LauncherActivity.class),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
