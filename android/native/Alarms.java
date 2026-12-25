package com.aistudentcompanion.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Calendar;
import java.util.HashSet;
import java.util.Set;

/**
 * The alarms set in ZANORA, and the end of its focus timer: kept on this phone and handed to Android's alarm clock, so they
 * ring with the phone locked, the app closed or no internet. The list is made in the app (the website, lib/alarm.ts), which
 * sends all of it after every change; here it is only kept, rung and set again after a restart.
 */
final class Alarms {
    static final String RING = "com.aistudentcompanion.app.RING";
    static final String TEXTS = "texts";
    static final int SNOOZE_MINUTES = 5;

    private static final String STATE = "state";
    private static final String KEY = "key";
    private static final String SOUNDS = "sounds";
    /** The sounds picked on this phone: their names, titles and what they are for (OwnSounds.java). */
    private static final String PICKED = "own";
    /** On the timer: the phone is kept quiet until it ends (Quiet.java). To the page: whether Android allows that. */
    private static final String QUIET = "quiet";
    /** Timers started or stopped on the Home screen, for the page to take over when it is next opened. */
    private static final String RAN = "ran";
    private static final int MOST_RAN = 8;
    private static final int MOST = 20;
    private static final long MINUTE = 60_000L;
    /** One that was due while the phone was off or restarting still rings if it is no later than this. */
    private static final long LATE = 10 * MINUTE;

    private Alarms() {}

    /** Kept where it can be read before the phone is first unlocked after a restart: an alarm must ring then too. */
    static SharedPreferences prefs(Context c) {
        return c.createDeviceProtectedStorageContext().getSharedPreferences("zanora-alarms", Context.MODE_PRIVATE);
    }

    private static JSONObject load(Context c) {
        try {
            return new JSONObject(prefs(c).getString(STATE, "{}"));
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    private static void save(Context c, JSONObject state) {
        // commit, not apply: the process may end as soon as the receiver returns.
        prefs(c).edit().putString(STATE, state.toString()).commit();
    }

    /** A secret of this installation, given to the app's own page when it opens, so that no other site can set alarms. */
    private static synchronized String key(Context c) {
        String key = prefs(c).getString(KEY, null);
        if (key == null) {
            byte[] random = new byte[16];
            new SecureRandom().nextBytes(random);
            key = Base64.encodeToString(random, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
            prefs(c).edit().putString(KEY, key).commit();
        }
        return key;
    }

    static boolean isKey(Context c, String given) {
        return given != null && MessageDigest.isEqual(
                key(c).getBytes(StandardCharsets.UTF_8), given.getBytes(StandardCharsets.UTF_8));
    }

    /** The address the app opens, with a note for its own page after the "#", which browsers do not send to any server. */
    static Uri tellPage(Context c, Uri uri) {
        // Android forgets the alarms of an app that was force-stopped; opening it brings them back.
        setAgain(c, false);
        AppPush.refresh(c);
        Notices.tidy(c);
        if (uri == null || uri.getFragment() != null || !c.getString(R.string.hostName).equals(uri.getHost())) return uri;
        return uri.buildUpon().encodedFragment("zanora=" + forPage(c, null)).build();
    }

    /** A page of the app with such a note, which also says what came of picking a sound, or of asking for the whole screen. */
    static Uri page(Context c, String path, JSONObject picked) {
        Uri home = Uri.parse(c.getString(R.string.launchUrl));
        String link = path.startsWith("/") && !path.startsWith("//") ? path : home.getEncodedPath();
        return Uri.parse(home.getScheme() + "://" + home.getEncodedAuthority() + link).buildUpon().encodedFragment("zanora=" + forPage(c, picked)).build();
    }

    /** What the page is told: that alarms can be set here, with which key, what is set now, and whether they can be shown. */
    private static String forPage(Context c, JSONObject picked) {
        JSONObject out = new JSONObject();
        try {
            JSONObject state = load(c);
            JSONArray alarms = new JSONArray();
            JSONArray kept = list(state);
            for (int i = 0; i < kept.length(); i++) {
                JSONObject a = kept.getJSONObject(i);
                alarms.put(new JSONObject().put("id", a.getString("id")).put("t", a.getString("t"))
                        .put("days", a.getJSONArray("days")).put("label", a.getString("label")).put("sound", a.optString("sound", Sounds.OWN)));
            }
            out.put("v", 1).put("key", key(c)).put("shows", mayNotify(c)).put("rev", state.optLong("rev")).put("alarms", alarms)
                    .put("sounds", new JSONObject().put("timer", timerSound(state)).put("notice", noticeSound(c)).put("set", Sounds.SET))
                    .put(PICKED, own(state)).put("push", AppPush.forPage(c)).put(QUIET, Quiet.allowed(c))
                    .put("screen", Screen.forPage(c)).put(Glance.GLANCE, Glance.forPage(c)).put(RAN, ran(state));
            JSONObject timer = running(state);
            out.put("timer", new JSONObject().put("at", timer == null ? 0 : timer.optLong("at")).put(QUIET, timer != null && timer.optBoolean(QUIET)));
            if (picked != null) out.put("picked", picked);
        } catch (JSONException e) {
            return "";
        }
        return Base64.encodeToString(out.toString().getBytes(StandardCharsets.UTF_8), Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
    }

    private static JSONArray own(JSONObject state) {
        JSONArray a = state.optJSONArray(PICKED);
        return a == null ? new JSONArray() : a;
    }

    /** What the person knows a picked sound by. */
    static String ownTitle(Context c, String name) {
        JSONArray own = own(load(c));
        for (int i = 0; i < own.length(); i++) {
            JSONObject o = own.optJSONObject(i);
            if (o != null && name.equals(o.optString("id")) && !o.optString("title").trim().isEmpty()) return o.optString("title");
        }
        return "ZANORA";
    }

    /** Remembers a sound picked on this phone. One for the timer or for notifications is used from now on. */
    static void addOwn(Context c, String name, String title, String what) throws JSONException {
        JSONObject state = load(c);
        boolean notice = "notice".equals(what);
        state.put(PICKED, own(state).put(new JSONObject().put("id", name).put("title", title).put("kind", notice ? "notice" : "ring")));
        if (notice || "timer".equals(what)) {
            state.put(SOUNDS, new JSONObject().put("timer", notice ? timerSound(state) : name).put("notice", notice ? name : noticeSound(c)));
        }
        save(c, state);
        if (notice) Notices.useSound(c);
    }

    /** Forgets the picked sounds that nothing uses any more: the page says which ones to keep. */
    private static void keepOwn(Context c, JSONObject state, JSONArray wanted) throws JSONException {
        if (wanted == null) return;
        Set<String> keep = new HashSet<>();
        for (int i = 0; i < wanted.length(); i++) keep.add(wanted.optString(i));
        JSONObject snooze = state.optJSONObject("snooze");
        if (snooze != null) keep.add(snooze.optString("sound"));
        JSONArray had = own(state);
        JSONArray left = new JSONArray();
        for (int i = 0; i < had.length(); i++) {
            JSONObject o = had.getJSONObject(i);
            if (keep.contains(o.getString("id"))) left.put(o);
            else OwnSounds.forget(c, o.getString("id"));
        }
        state.put(PICKED, left);
    }

    private static JSONArray list(JSONObject state) {
        JSONArray a = state.optJSONArray("alarms");
        return a == null ? new JSONArray() : a;
    }

    /** Takes the place of everything that was set, except an alarm that is snoozing. Anything odd in it is left out. */
    static void replace(Context c, JSONObject in) throws JSONException {
        long now = System.currentTimeMillis();
        JSONArray alarms = new JSONArray();
        JSONArray given = list(in);
        for (int i = 0; i < given.length() && alarms.length() < MOST; i++) {
            JSONObject a = given.optJSONObject(i);
            if (a == null || !a.optString("t").matches("([01]\\d|2[0-3]):[0-5]\\d")) continue;
            JSONArray days = new JSONArray();
            JSONArray wanted = a.optJSONArray("days");
            for (int d = 0; wanted != null && d < wanted.length(); d++) {
                int day = wanted.optInt(d, -1);
                if (day >= 0 && day <= 6) days.put(day);
            }
            String time = a.getString("t");
            alarms.put(new JSONObject().put("id", cut(a.optString("id"), 60)).put("t", time).put("days", days)
                    .put("label", cut(a.optString("label"), 160)).put("sound", Sounds.knownRingtone(c, a.optString("sound"))).put("at", nextAt(time, days, now)));
        }
        JSONObject state = load(c);
        state.put("alarms", alarms).put("rev", in.optLong("rev")).put("rtl", in.optBoolean("rtl"));
        JSONObject texts = new JSONObject();
        JSONObject words = in.optJSONObject(TEXTS);
        for (String k : new String[] {"alarm", "stop", "snooze", "missed"}) texts.put(k, cut(words == null ? "" : words.optString(k), 120));
        state.put(TEXTS, texts);
        JSONObject sounds = in.optJSONObject(SOUNDS);
        if (sounds != null) {
            state.put(SOUNDS, new JSONObject().put("timer", Sounds.knownRingtone(c, sounds.optString("timer"))).put("notice", Sounds.knownNotice(c, sounds.optString("notice"))));
        }
        JSONObject timer = in.optJSONObject("timer");
        long end = timer == null ? 0 : timer.optLong("at");
        boolean goesOn = timer == null && isOnlyKnownHere(state, in);
        seen(state, in.optLong("saw"), end);
        if (goesOn) {
            // Started on the Home screen: the page has not shown it yet.
        } else if (end > now && end < now + 24 * 60 * MINUTE) {
            state.put("timer", new JSONObject().put("at", end).put("title", cut(timer.optString("title"), 120)).put("body", cut(timer.optString("body"), 200)).put(QUIET, timer.optBoolean(QUIET))
                    .put("what", cut(timer.optString("what"), 160)).put("label", cut(timer.optString("label", "ZANORA"), 60)));
        } else {
            state.remove("timer");
        }
        keepOwn(c, state, in.optJSONArray(PICKED));
        save(c, state);
        schedule(c, state);
        followTimer(c, state);
        Glance.take(c, in);
        Notices.useSound(c);
    }

    /** The person has just allowed a quiet phone, with the timer running: it is quiet from now on. */
    static void quietNow(Context c) {
        JSONObject state = load(c);
        JSONObject timer = state.optJSONObject("timer");
        if (timer == null) return;
        try {
            timer.put(QUIET, true);
        } catch (JSONException e) {
            return;
        }
        save(c, state);
        Quiet.follow(c, wantsQuiet(state));
    }

    /** What goes with a running timer: a quiet phone, for those who chose that, and the time left on the lock screen. */
    private static void followTimer(Context c, JSONObject state) {
        Quiet.follow(c, wantsQuiet(state));
        Countdown.follow(c, state.optJSONObject("timer"), state.optBoolean("rtl"));
        Glance.drawTimer(c);
    }

    // ---- Started and stopped on the Home screen ----------------------------------------------------------

    private static JSONArray ran(JSONObject state) {
        JSONArray a = state.optJSONArray(RAN);
        return a == null ? new JSONArray() : a;
    }

    private static JSONObject running(JSONObject state) {
        JSONObject timer = state.optJSONObject("timer");
        return timer != null && timer.optLong("at") > System.currentTimeMillis() ? timer : null;
    }

    /** The timer that runs now, or null. */
    static JSONObject runningTimer(Context c) {
        return running(load(c));
    }

    /** Remembers for the page what was done here: `from` is 0 for a timer that the page itself had started. */
    private static void remember(JSONObject state, long from, long at, long stop) throws JSONException {
        JSONArray left = new JSONArray();
        long last = 0;
        JSONArray had = ran(state);
        for (int i = 0; i < had.length(); i++) {
            JSONObject r = had.getJSONObject(i);
            last = Math.max(last, r.optLong("id"));
            if (r.optLong("at") == at) from = r.optLong("from");
            else if (i >= had.length() - MOST_RAN) left.put(r);
        }
        state.put(RAN, left.put(new JSONObject().put("id", Math.max(System.currentTimeMillis(), last + 1)).put("from", from).put("at", at).put("stop", stop)));
    }

    /** The page has seen what was done here until then. What it starts itself (until `end`) takes the place of a timer from here. */
    private static void seen(JSONObject state, long saw, long end) throws JSONException {
        JSONArray left = new JSONArray();
        JSONArray had = ran(state);
        long now = System.currentTimeMillis();
        for (int i = 0; i < had.length(); i++) {
            JSONObject r = had.getJSONObject(i);
            if (r.optLong("id") <= saw) continue;
            if (end != 0 && r.optLong("at") != end && r.optLong("at") > now && r.optLong("stop") == 0) r.put("stop", now);
            left.put(r);
        }
        state.put(RAN, left);
    }

    /** Whether the timer that runs was started here, and the page does not know, or says that it is to go on. */
    private static boolean isOnlyKnownHere(JSONObject state, JSONObject in) {
        JSONObject timer = running(state);
        if (timer == null) return false;
        long at = timer.optLong("at");
        if (in.optLong("keep") == at) return true;
        JSONArray had = ran(state);
        for (int i = 0; i < had.length(); i++) {
            JSONObject r = had.optJSONObject(i);
            if (r != null && r.optLong("at") == at && r.optLong("stop") == 0 && r.optLong("id") > in.optLong("saw")) return true;
        }
        return false;
    }

    /** Starts the timer from the Home screen. One that runs already goes on. */
    static void startHere(Context c, int minutes) {
        JSONObject state = load(c);
        JSONObject more = Glance.load(c).optJSONObject("more");
        JSONObject words = more == null ? null : more.optJSONObject("focus");
        if (words != null && minutes >= 1 && minutes <= 300 && running(state) == null) {
            long now = System.currentTimeMillis();
            long end = now + minutes * MINUTE;
            try {
                state.put("timer", new JSONObject().put("at", end).put("title", cut(words.optString("up"), 120)).put("body", cut(words.optString("body"), 200))
                        .put(QUIET, words.optBoolean(QUIET)).put("what", cut(words.optString("what"), 160)).put("label", cut(words.optString("title", "ZANORA"), 60)));
                remember(state, now, end, 0);
            } catch (JSONException e) {
                return;
            }
            save(c, state);
            schedule(c, state);
        }
        followTimer(c, state);
    }

    /** Stops it from there, whoever started it. */
    static void stopHere(Context c) {
        JSONObject state = load(c);
        JSONObject timer = running(state);
        if (timer != null) {
            try {
                remember(state, 0, timer.optLong("at"), System.currentTimeMillis());
            } catch (JSONException e) {
                return;
            }
            state.remove("timer");
            save(c, state);
            schedule(c, state);
        }
        followTimer(c, state);
    }

    /** They signed out: the next person is not asked to keep it. */
    static void forgetHere(Context c) {
        JSONObject state = load(c);
        state.remove(RAN);
        save(c, state);
    }

    /** The person has just let ZANORA show notifications: a timer that is running shows from now on. */
    static void showTimer(Context c) {
        followTimer(c, load(c));
    }

    /** Whether a timer is running that the phone is to be quiet for. */
    private static boolean wantsQuiet(JSONObject state) {
        JSONObject timer = state.optJSONObject("timer");
        return timer != null && timer.optBoolean(QUIET) && timer.optLong("at") > System.currentTimeMillis();
    }

    private static String timerSound(JSONObject state) {
        JSONObject sounds = state.optJSONObject(SOUNDS);
        return sounds == null ? Sounds.OWN : sounds.optString("timer", Sounds.OWN);
    }

    /** The sound chosen for ZANORA's notifications on this phone. */
    static String noticeSound(Context c) {
        JSONObject sounds = load(c).optJSONObject(SOUNDS);
        return sounds == null ? Sounds.OWN : sounds.optString("notice", Sounds.OWN);
    }

    private static String cut(String s, int most) {
        return s.length() > most ? s.substring(0, most) : s;
    }

    /** The next time the clock here shows this time, on one of these days (0 is Sunday), or on any day when there are none. */
    private static long nextAt(String time, JSONArray days, long after) {
        Calendar at = Calendar.getInstance();
        at.setTimeInMillis(after);
        at.set(Calendar.HOUR_OF_DAY, Integer.parseInt(time.substring(0, 2)));
        at.set(Calendar.MINUTE, Integer.parseInt(time.substring(3)));
        at.set(Calendar.SECOND, 0);
        at.set(Calendar.MILLISECOND, 0);
        for (int i = 0; i < 8; i++) {
            if (at.getTimeInMillis() > after && (days.length() == 0 || has(days, at.get(Calendar.DAY_OF_WEEK) - 1))) break;
            at.add(Calendar.DAY_OF_YEAR, 1);
        }
        return at.getTimeInMillis();
    }

    private static boolean has(JSONArray days, int day) {
        for (int i = 0; i < days.length(); i++) if (days.optInt(i, -1) == day) return true;
        return false;
    }

    /** Sets everything again: Android forgets alarms when the phone restarts, and when the app is updated or force-stopped. */
    static void setAgain(Context c, boolean clockChanged) {
        JSONObject state = load(c);
        if (clockChanged) {
            // 07:00 stays 07:00 where the phone is now.
            try {
                JSONArray alarms = list(state);
                for (int i = 0; i < alarms.length(); i++) {
                    JSONObject a = alarms.getJSONObject(i);
                    a.put("at", nextAt(a.getString("t"), a.getJSONArray("days"), System.currentTimeMillis()));
                }
                save(c, state);
            } catch (JSONException e) {
                // Left as they were.
            }
        }
        schedule(c, state);
        followTimer(c, state);
    }

    /** Asks Android for the first one; when it rings, the next is asked for. */
    private static void schedule(Context c, JSONObject state) {
        long first = Long.MAX_VALUE;
        JSONArray alarms = list(state);
        for (int i = 0; i < alarms.length(); i++) {
            JSONObject a = alarms.optJSONObject(i);
            if (a != null) first = Math.min(first, a.optLong("at", Long.MAX_VALUE));
        }
        for (String k : new String[] {"timer", "snooze"}) {
            JSONObject x = state.optJSONObject(k);
            if (x != null) first = Math.min(first, x.optLong("at", Long.MAX_VALUE));
        }
        AlarmManager manager = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent ring = PendingIntent.getBroadcast(c, 0, new Intent(c, AlarmReceiver.class).setAction(RING),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (first == Long.MAX_VALUE) {
            manager.cancel(ring);
            return;
        }
        PendingIntent open = PendingIntent.getActivity(c, 1, new Intent(c, LauncherActivity.class), PendingIntent.FLAG_IMMUTABLE);
        try {
            manager.setAlarmClock(new AlarmManager.AlarmClockInfo(first, open), ring);
        } catch (SecurityException e) {
            // Android 12: the person took away "Alarms & reminders". It still comes, though perhaps some minutes late.
            manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, first, ring);
        }
    }

    /** Rings what is due, and sets the next. */
    static void ringDue(Context c) {
        long now = System.currentTimeMillis();
        JSONObject state = load(c);
        String label = null;
        // Of several at the same minute, the first one's.
        String sound = null;
        JSONObject timer = null;
        try {
            JSONArray keep = new JSONArray();
            JSONArray alarms = list(state);
            for (int i = 0; i < alarms.length(); i++) {
                JSONObject a = alarms.getJSONObject(i);
                long at = a.getLong("at");
                if (at > now) {
                    keep.put(a);
                    continue;
                }
                if (now - at <= LATE) {
                    label = both(label, a.getString("label"));
                    if (sound == null) sound = a.optString("sound", Sounds.OWN);
                }
                // One without days rings once.
                if (a.getJSONArray("days").length() > 0) keep.put(a.put("at", nextAt(a.getString("t"), a.getJSONArray("days"), now)));
            }
            state.put("alarms", keep);
            JSONObject snooze = state.optJSONObject("snooze");
            if (snooze != null && snooze.getLong("at") <= now) {
                if (now - snooze.getLong("at") <= LATE) {
                    label = both(label, snooze.getString("label"));
                    if (sound == null) sound = snooze.optString("sound", Sounds.OWN);
                }
                state.remove("snooze");
            }
            JSONObject t = state.optJSONObject("timer");
            if (t != null && t.getLong("at") <= now) {
                if (now - t.getLong("at") <= LATE) timer = t;
                state.remove("timer");
            }
        } catch (JSONException e) {
            state.remove("alarms");
        }
        save(c, state);
        schedule(c, state);
        // Before the bell: the phone is itself again when it rings.
        followTimer(c, state);
        // An alarm wins over the end of the timer: it rings until it is stopped.
        if (label != null) RingService.start(c, label, sound);
        else if (timer != null) RingService.startTimer(c, timer.optString("title"), timer.optString("body"), timerSound(state));
    }

    private static String both(String a, String b) {
        return a == null || a.isEmpty() ? b : b.isEmpty() || a.equals(b) ? a : a + " · " + b;
    }

    static void snooze(Context c, String label, String sound) {
        JSONObject state = load(c);
        try {
            state.put("snooze", new JSONObject().put("label", label).put("sound", sound).put("at", System.currentTimeMillis() + SNOOZE_MINUTES * MINUTE));
        } catch (JSONException e) {
            return;
        }
        save(c, state);
        schedule(c, state);
    }

    /** Words in the person's language, as the app sent them. */
    static String text(Context c, String key, String otherwise) {
        JSONObject texts = load(c).optJSONObject(TEXTS);
        String s = texts == null ? "" : texts.optString(key);
        return s.isEmpty() ? otherwise : s;
    }

    static boolean rightToLeft(Context c) {
        return load(c).optBoolean("rtl");
    }

    static boolean anythingSet(Context c) {
        JSONObject state = load(c);
        return list(state).length() > 0 || state.has("timer");
    }

    static boolean mayNotify(Context c) {
        return Build.VERSION.SDK_INT < 33 || c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED;
    }
}
