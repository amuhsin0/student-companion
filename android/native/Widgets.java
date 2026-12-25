package com.aistudentcompanion.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.SizeF;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * The four widgets beside the day's (Glance.java): a countdown to the next exam, the focus timer, the week, and shortcuts. What
 * they say comes from the page, two weeks ahead, under "more". Each has a colour that is chosen in ZANORA's settings.
 */
final class Widgets {
    static final String START = "com.aistudentcompanion.app.START_TIMER";
    static final String STOP = "com.aistudentcompanion.app.STOP_TIMER";
    static final String MINUTES = "minutes";
    /** By the page's names, in its order. */
    static final String[] NAMES = {"day", "count", "focus", "week", "quick"};
    private static final Class<?>[] CLASSES = {GlanceWidget.class, CountWidget.class, FocusWidget.class, WeekWidget.class, QuickWidget.class};
    static final int COUNT = 1;
    static final int FOCUS = 2;
    static final int WEEK = 3;
    static final int QUICK = 4;

    /** What a widget looks like at a size. */
    private static final int STRIP = 0;
    private static final int SMALL = 1;
    private static final int SQUARE = 2;
    private static final int WIDE = 3;
    private static final int LARGE = 4;
    private static final int TALL = 5;
    /** One row, with room for two lines. */
    private static final int ROW = 6;
    /** A square where the date has two lines. */
    private static final int HIGH = 7;
    /** For each, from which size on, in dp: width, height, look. */
    private static final int[][][] SIZES = {
            null,
            {{100, 40, STRIP}, {100, 64, ROW}, {100, 110, SMALL}, {100, 156, SQUARE}, {100, 186, HIGH}, {230, 64, ROW}, {230, 110, WIDE}, {230, 156, LARGE}, {100, 250, TALL}, {230, 330, TALL}},
            {{100, 40, STRIP}, {100, 88, SMALL}, {100, 132, SQUARE}, {230, 40, STRIP}, {230, 88, WIDE}, {300, 88, WIDE}, {230, 146, LARGE}, {300, 146, LARGE}},
            {{100, 40, STRIP}, {300, 40, STRIP}, {100, 138, SQUARE}, {230, 130, WIDE}, {300, 130, WIDE}},
            {{100, 40, STRIP}, {230, 40, STRIP}, {300, 40, STRIP}, {230, 84, WIDE}, {300, 84, WIDE}, {100, 128, SQUARE}, {230, 144, LARGE}},
    };

    private Widgets() {}

    static Class<?> named(String name) {
        for (int i = 0; i < NAMES.length; i++) if (NAMES[i].equals(name)) return CLASSES[i];
        return GlanceWidget.class;
    }

    static Class<?> kind(int i) {
        return CLASSES[i];
    }

    /** Draws a widget for the place it has. Newer Android picks among all looks by itself, and at once when it is resized. */
    static RemoteViews views(Context c, int kind, JSONObject data, long now, Bundle options) {
        // Larger letters, for those who chose them for the whole phone, need more room.
        float letters = Math.max(1, c.getResources().getConfiguration().fontScale);
        if (Build.VERSION.SDK_INT >= 31) {
            Map<SizeF, RemoteViews> all = new LinkedHashMap<>();
            for (int[] s : SIZES[kind]) all.put(new SizeF(s[0], high(s, letters)), one(c, kind, data, now, s[2], s[0]));
            return new RemoteViews(all);
        }
        int width = options == null ? 0 : options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
        int height = options == null ? 0 : options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        int[] look = SIZES[kind][0];
        for (int[] s : SIZES[kind]) if (width >= s[0] && height >= high(s, letters) && s[0] * s[1] >= look[0] * look[1]) look = s;
        return one(c, kind, data, now, look[2], look[0]);
    }

    private static float high(int[] size, float letters) {
        return size[1] > 40 ? size[1] * letters : size[1];
    }

    /** For Android's question where to put it. */
    static RemoteViews preview(Context c, int kind, JSONObject data) {
        return one(c, kind, data, System.currentTimeMillis(), kind == COUNT ? HIGH : kind == FOCUS ? LARGE : WIDE, 300);
    }

    private static RemoteViews one(Context c, int kind, JSONObject data, long now, int look, int width) {
        JSONObject more = data.optJSONObject("more");
        // The timer and the shortcuts are of use for longer than the plan was worked out.
        if (more == null || (now >= data.optLong("until") && (kind == COUNT || kind == WEEK))) return Glance.closed(c, data);
        Skin skin = new Skin(more.optJSONObject("skins"), NAMES[kind]);
        JSONArray texts = data.optJSONArray("texts");
        RemoteViews v = kind == COUNT ? count(c, more, texts, now, look, skin)
                : kind == FOCUS ? focus(c, more, now, look, width, skin)
                : kind == WEEK ? week(c, more, texts, now, look, width, skin) : quick(c, more, look, width, skin);
        v.setInt(R.id.widget, "setBackgroundResource", skin.back);
        return Glance.turned(v, data.optBoolean("rtl"), R.id.widget);
    }

    /** The background of a colour, and what can be read on it. */
    private static final class Skin {
        final int back;
        final int ink;
        final int soft;
        final int pane;
        final int pill;
        final int pillInk;
        final int mark;

        Skin(JSONObject chosen, String widget) {
            String name = chosen == null ? "" : chosen.optString(widget);
            boolean sun = name.equals("sun");
            back = sun ? R.drawable.skin_sun : name.equals("rose") ? R.drawable.skin_rose : name.equals("emerald") ? R.drawable.skin_emerald
                    : name.equals("ocean") ? R.drawable.skin_ocean : name.equals("night") ? R.drawable.skin_night : R.drawable.skin_violet;
            ink = sun ? 0xFF241700 : 0xFFFFFFFF;
            soft = sun ? 0xFF4A3000 : 0xFFF1F3FF;
            pane = sun ? R.drawable.widget_pane_light : R.drawable.widget_pane_dark;
            pill = sun ? R.drawable.widget_pill_dark : R.drawable.widget_pill_light;
            pillInk = sun ? 0xFFFFFFFF : 0xFF1E1B4B;
            // An exam on a bar of the week.
            mark = sun ? 0xFFBE123C : 0xFFFFC72E;
        }

        void words(RemoteViews v, int id, String s, boolean strong) {
            v.setTextViewText(id, s);
            v.setTextColor(id, strong ? ink : soft);
        }

        void glyph(RemoteViews v, int id) {
            v.setInt(id, "setColorFilter", ink);
        }
    }

    private static String text(JSONArray texts, int at) {
        return texts == null || at < 0 ? "" : texts.optString(at);
    }

    /** The one that holds now: the last that has started. */
    private static int current(JSONArray list, long now) {
        int found = 0;
        for (int i = 0; list != null && i < list.length(); i++) {
            JSONArray f = list.optJSONArray(i);
            if (f != null && f.optLong(0) <= now) found = i;
        }
        return found;
    }

    // ---- The countdown -----------------------------------------------------------------------------

    private static RemoteViews count(Context c, JSONObject more, JSONArray texts, long now, int look, Skin skin) {
        JSONArray exams = more.optJSONArray("exams");
        JSONArray f = exams == null ? null : exams.optJSONArray(current(exams, now));
        boolean strip = look == STRIP || look == ROW;
        int layout = strip ? R.layout.widget_count_strip : look == WIDE || look == LARGE ? R.layout.widget_count_wide : look == TALL ? R.layout.widget_count_tall : R.layout.widget_count;
        RemoteViews v = new RemoteViews(c.getPackageName(), layout);
        v.setOnClickPendingIntent(R.id.widget, Glance.opens(c, "/planner?open=exams"));
        boolean any = f != null && f.length() > 4;
        String number = any ? text(texts, f.optInt(2, -1)) : "";
        String unit = any ? text(texts, f.optInt(3, -1)) : "";
        String title = any ? text(texts, f.optInt(5, -1)) : more.optString("none");
        String when = any ? text(texts, f.optInt(6, -1)) : "";
        // A number is large; "tomorrow" is a word, and has to fit.
        boolean digits = number.length() <= 3 && !number.isEmpty() && Character.isDigit(number.charAt(0));
        float size = strip ? (digits ? 28 : 17) : look == SMALL || look == WIDE ? (digits ? 32 : 21) : look == TALL ? (digits ? 60 : 31) : (digits ? 46 : 27);
        v.setTextViewTextSize(R.id.widget_number, TypedValue.COMPLEX_UNIT_DIP, size);
        skin.words(v, R.id.widget_number, number, true);
        skin.words(v, R.id.widget_unit, unit, true);
        skin.words(v, R.id.widget_title, title, true);
        v.setViewVisibility(R.id.widget_number, any ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.widget_unit, unit.isEmpty() ? View.GONE : View.VISIBLE);
        v.setContentDescription(R.id.widget, (any ? text(texts, f.optInt(4, -1)) + ". " : "") + title + ". " + (any ? text(texts, f.optInt(7, -1)) + ". " + when : ""));
        if (strip) {
            v.setInt(R.id.widget_title, "setMaxLines", look == ROW ? 2 : 1);
            return v;
        }
        skin.glyph(v, R.id.widget_glyph);
        skin.glyph(v, R.id.widget_mark);
        skin.words(v, R.id.widget_label, any ? text(texts, f.optInt(4, -1)) : more.optString("exam"), true);
        skin.words(v, R.id.widget_when, when, false);
        boolean low = look == SMALL || look == WIDE;
        v.setViewVisibility(R.id.widget_mark, low ? View.GONE : View.VISIBLE);
        v.setViewVisibility(R.id.widget_when, when.isEmpty() || low ? View.GONE : View.VISIBLE);
        v.setInt(R.id.widget_title, "setMaxLines", low && any ? 1 : 2);
        v.setInt(R.id.widget_when, "setMaxLines", look == HIGH || look == TALL ? 2 : 1);
        if (look == SMALL || look == SQUARE || look == HIGH) return v;
        v.removeAllViews(R.id.widget_rows);
        int most = look == WIDE ? 1 : 2;
        int rows = 0;
        for (int i = 1; any && i <= most && f.length() > 4 + i * 4; i++, rows++) {
            RemoteViews row = new RemoteViews(c.getPackageName(), R.layout.widget_count_row);
            row.setInt(R.id.widget_row, "setBackgroundResource", skin.pane);
            skin.words(row, R.id.widget_row_title, text(texts, f.optInt(5 + i * 4, -1)), true);
            skin.words(row, R.id.widget_row_when, text(texts, f.optInt(7 + i * 4, -1)), false);
            v.addView(R.id.widget_rows, row);
        }
        v.setViewVisibility(R.id.widget_rows, rows > 0 ? View.VISIBLE : View.GONE);
        return v;
    }

    // ---- The timer ---------------------------------------------------------------------------------

    private static RemoteViews focus(Context c, JSONObject more, long now, int look, int width, Skin skin) {
        JSONObject f = more.optJSONObject(NAMES[FOCUS]);
        if (f == null) f = new JSONObject();
        JSONObject timer = Alarms.runningTimer(c);
        // Where it is low, two buttons are beside each other. The clock is over its button in both.
        boolean narrow = look == SQUARE || look == SMALL;
        int layout = look == STRIP || (look == SMALL && timer != null) ? R.layout.widget_focus_strip : look == SQUARE ? R.layout.widget_focus : R.layout.widget_focus_wide;
        boolean strip = layout == R.layout.widget_focus_strip;
        RemoteViews v = new RemoteViews(c.getPackageName(), layout);
        String title = f.optString("title", "ZANORA");
        skin.glyph(v, R.id.widget_glyph);
        if (!strip) {
            skin.words(v, R.id.widget_label, title, true);
            skin.glyph(v, R.id.widget_mark);
        }
        v.setOnClickPendingIntent(R.id.widget, Glance.opens(c, "/dashboard?open=timer"));
        v.setContentDescription(R.id.widget, title);
        v.setViewVisibility(R.id.widget_idle, timer == null ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.widget_running, timer == null ? View.GONE : View.VISIBLE);
        if (timer != null) {
            long end = timer.optLong("at");
            v.setChronometer(R.id.widget_clock, SystemClock.elapsedRealtime() + end - now, null, true);
            v.setChronometerCountDown(R.id.widget_clock, true);
            v.setTextColor(R.id.widget_clock, skin.ink);
            // From an hour on it is longer: 1:29:59.
            if (strip && width < 230) {
                v.setViewVisibility(R.id.widget_glyph, View.GONE);
                v.setTextViewTextSize(R.id.widget_clock, TypedValue.COMPLEX_UNIT_DIP, end - now >= 3_600_000 ? 17 : 25);
            }
            if (!strip) v.setTextViewTextSize(R.id.widget_clock, TypedValue.COMPLEX_UNIT_DIP, (narrow ? 34 : width < 300 ? 38 : 46) - (end - now >= 3_600_000 ? 11 : 0));
            if (!strip) skin.words(v, R.id.widget_until, f.optString("until").replace("{time}", time(end)), false);
            if (look == WIDE || look == LARGE) skin.words(v, R.id.widget_what, timer.optString("what", title), true);
            v.setTextViewText(R.id.widget_stop, f.optString("stop"));
            v.setTextColor(R.id.widget_stop, skin.pillInk);
            v.setInt(R.id.widget_stop, "setBackgroundResource", skin.pill);
            v.setOnClickPendingIntent(R.id.widget_stop, tells(c, STOP, 0));
            return v;
        }
        v.removeAllViews(R.id.widget_idle);
        JSONArray lengths = f.optJSONArray("lengths");
        int most = width >= 230 ? 3 : look == STRIP ? 1 : 2;
        for (int i = 0; lengths != null && i < lengths.length() && i < most; i++) {
            JSONArray l = lengths.optJSONArray(i);
            if (l == null) continue;
            RemoteViews pill = new RemoteViews(c.getPackageName(), look == SQUARE ? R.layout.widget_pill_row : look == LARGE ? R.layout.widget_pill_tall : R.layout.widget_pill);
            pill.setInt(R.id.widget_pill, "setBackgroundResource", skin.pill);
            pill.setTextViewText(R.id.widget_pill_name, l.optString(1));
            if (look == LARGE) {
                String number = String.valueOf(l.optInt(0));
                pill.setTextViewText(R.id.widget_pill_number, number);
                pill.setTextColor(R.id.widget_pill_number, skin.pillInk);
                pill.setTextViewText(R.id.widget_pill_name, l.optString(1).replace(number, "").trim());
            }
            pill.setTextColor(R.id.widget_pill_name, skin.pillInk);
            pill.setInt(R.id.widget_pill_glyph, "setColorFilter", skin.pillInk);
            if (look == SMALL || (look == WIDE && width < 300)) pill.setViewVisibility(R.id.widget_pill_glyph, View.GONE);
            pill.setContentDescription(R.id.widget_pill, title + ": " + l.optString(1));
            pill.setOnClickPendingIntent(R.id.widget_pill, tells(c, START, l.optInt(0)));
            v.addView(R.id.widget_idle, pill);
        }
        return v;
    }

    private static String time(long at) {
        return "\u2066" + new SimpleDateFormat("HH:mm", Locale.US).format(new Date(at)) + "\u2069";
    }

    private static PendingIntent tells(Context c, String what, int minutes) {
        return PendingIntent.getBroadcast(c, minutes, new Intent(c, FocusWidget.class).setAction(what).putExtra(MINUTES, minutes),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    // ---- The week ----------------------------------------------------------------------------------

    private static RemoteViews week(Context c, JSONObject more, JSONArray texts, long now, int look, int width, Skin skin) {
        JSONArray days = more.optJSONArray(NAMES[WEEK]);
        int from = current(days, now);
        JSONArray today = days == null ? null : days.optJSONArray(from);
        RemoteViews v = new RemoteViews(c.getPackageName(), look == STRIP ? R.layout.widget_week_strip : look == WIDE ? R.layout.widget_week_wide : R.layout.widget_week);
        v.setOnClickPendingIntent(R.id.widget, Glance.opens(c, "/planner"));
        String name = text(texts, more.optInt("weekName", -1));
        String total = today == null ? "" : text(texts, today.optInt(6, -1));
        skin.words(v, R.id.widget_label, name, true);
        skin.words(v, R.id.widget_total, total, false);
        int done = today == null ? 0 : today.optInt(3);
        int all = today == null ? 0 : today.optInt(4);
        if (look != SQUARE) {
            v.setInt(R.id.widget_ring_track, "setColorFilter", skin.ink);
            v.setInt(R.id.widget_ring_track, "setImageAlpha", 56);
            v.setInt(R.id.widget_ring, "setColorFilter", skin.ink);
            v.setInt(R.id.widget_ring, "setImageLevel", all == 0 ? 0 : 10_000 * done / all);
            skin.words(v, R.id.widget_done, "\u2066" + done + "/" + all + "\u2069", true);
        }
        v.setContentDescription(R.id.widget, name + ". " + total + ". " + more.optString("today") + ": " + done + "/" + all);
        if (look == STRIP && width < 300) return v;
        if (look == STRIP) v.setViewVisibility(R.id.widget_bars, View.VISIBLE);
        else skin.glyph(v, R.id.widget_glyph);
        if (look == WIDE) skin.words(v, R.id.widget_today, more.optString("today"), true);
        int most = 60;
        for (int i = from; days != null && i < from + 7; i++) {
            JSONArray d = days.optJSONArray(i);
            if (d != null) most = Math.max(most, d.optInt(2));
        }
        v.removeAllViews(R.id.widget_bars);
        for (int i = from; days != null && i < from + 7; i++) {
            JSONArray d = days.optJSONArray(i);
            if (d == null) break;
            RemoteViews bar = new RemoteViews(c.getPackageName(), R.layout.widget_day);
            int minutes = d.optInt(2);
            bar.setInt(R.id.widget_day_track, "setBackgroundResource", skin.pane);
            bar.setInt(R.id.widget_day_bar, "setImageLevel", minutes == 0 ? 0 : Math.max(1_600, (int) (10_000L * minutes / most)));
            bar.setInt(R.id.widget_day_bar, "setColorFilter", skin.ink);
            // Today is the bright one.
            bar.setInt(R.id.widget_day_bar, "setImageAlpha", i == from ? 255 : 150);
            bar.setViewVisibility(R.id.widget_day_exam, d.optInt(5) == 1 ? View.VISIBLE : View.GONE);
            bar.setInt(R.id.widget_day_exam, "setColorFilter", skin.mark);
            String day = text(texts, d.optInt(1, -1));
            // "Fri" has room beside six others only where it is wide. (Two letters are short already: Kurdish has no shorter names.)
            if (width < 300 && day.length() > 2) day = day.substring(0, 1);
            skin.words(bar, R.id.widget_day_name, day, i == from);
            v.setViewVisibility(R.id.widget_bars, View.VISIBLE);
            if (look == STRIP) bar.setViewVisibility(R.id.widget_day_name, View.GONE);
            v.addView(R.id.widget_bars, bar);
        }
        return v;
    }

    // ---- Shortcuts ---------------------------------------------------------------------------------

    private static final int[] BLOCKS = {R.drawable.widget_block_search, R.drawable.widget_block_courses, R.drawable.widget_block_review, R.drawable.widget_block_notes, R.drawable.widget_block_alarm, R.drawable.widget_block_planner};
    /** In the page's order (BUTTONS in lib/glance.ts). */
    private static final String[] PAGES = {"/dashboard?open=search", "/courses", "/library?open=review", "/library?open=notes", "/dashboard?open=alarm", "/planner"};

    private static RemoteViews quick(Context c, JSONObject more, int look, int width, Skin skin) {
        JSONArray names = more.optJSONArray("buttons");
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_quick);
        v.setOnClickPendingIntent(R.id.widget, Glance.opens(c, "/dashboard"));
        v.removeAllViews(R.id.widget_row1);
        v.removeAllViews(R.id.widget_row2);
        // As many as are wide enough for their names, in one row or in two.
        int most = look == LARGE ? 6 : look == SQUARE || (width >= 230 && width < 300) ? 4 : width >= 300 ? 5 : 2;
        most = names == null ? 0 : Math.min(most, names.length());
        int inRow = look == LARGE ? 3 : look == SQUARE ? 2 : most;
        for (int i = 0; i < most; i++) {
            String name = names == null ? "" : names.optString(i);
            RemoteViews b = new RemoteViews(c.getPackageName(), R.layout.widget_button);
            b.setImageViewResource(R.id.widget_button_block, BLOCKS[i]);
            skin.words(b, R.id.widget_button_name, name, true);
            b.setViewVisibility(R.id.widget_button_name, look == STRIP ? View.GONE : View.VISIBLE);
            b.setContentDescription(R.id.widget_button, name);
            b.setOnClickPendingIntent(R.id.widget_button, Glance.opens(c, PAGES[i]));
            v.addView(i >= inRow ? R.id.widget_row2 : R.id.widget_row1, b);
        }
        v.setViewVisibility(R.id.widget_row2, most > inRow ? View.VISIBLE : View.GONE);
        return v;
    }
}
