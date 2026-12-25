package com.aistudentcompanion.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.media.ToneGenerator;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.Vibrator;
import android.text.format.DateFormat;

import java.io.IOException;
import java.util.Date;

/**
 * Makes the sound. An alarm rings, with its screen, until it is stopped or snoozed; the end of the focus timer rings for some
 * seconds and leaves a notification. Each has the ringtone chosen for it, and both use the phone's alarm volume, so they are
 * heard on silent too.
 */
public class RingService extends Service {
    private static final String STOP = "com.aistudentcompanion.app.STOP";
    private static final String SNOOZE = "com.aistudentcompanion.app.SNOOZE";
    private static final String CHANNEL = "alarm";
    /** The timer's stays after it rang. An alarm has its own: Android opens the ringing screen only for a new notification. */
    private static final int TIMER = 7001;
    private static final int ALARM = 7003;
    /** The alarm's while its screen is open over other apps: only in the list, as a banner would cover the screen. */
    private static final int ALARM_SEEN = 7005;
    private static final int LEFT_BEHIND = 7002;
    /** Longer than any phone takes to open the ring screen. */
    private static final long SEEN_BY = 2_000L;
    private static final long ALARM_MOST = 10 * 60_000L;
    /** With notifications not allowed there is nothing on screen to stop it with, so it stops by itself much sooner. */
    private static final long UNSEEN_MOST = 60_000L;
    private static final long TIMER_MOST = 15_000L;
    /** How long the timer's end lights a dark screen. */
    private static final long LIGHT = 10_000L;

    /** The one that is ringing, or null. */
    private static RingService live;
    /** Closes the ring screen when the ringing ends. */
    static Runnable onSilent;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable tooLong = this::unanswered;
    private MediaPlayer player;
    private ToneGenerator tone;
    private PowerManager.WakeLock awake;
    private String label = "";
    private String ringtone = Sounds.OWN;
    private long since;
    private boolean alarm;
    /** The ring screen was opened over the app in use, so the notification shows no banner. */
    private boolean seen;
    private final Runnable check = () -> {
        if (!RingActivity.showing) banner();
    };

    static void start(Context c, String label, String sound) {
        run(c, new Intent(c, RingService.class).putExtra("label", label).putExtra("sound", sound));
    }

    static void startTimer(Context c, String title, String body, String sound) {
        run(c, new Intent(c, RingService.class).putExtra("title", title).putExtra("body", body).putExtra("sound", sound));
    }

    private static void run(Context c, Intent i) {
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
        else c.startService(i);
    }

    static String ringing() {
        return live != null && live.alarm ? live.label : null;
    }

    static void stop() {
        if (live != null) live.end(true);
    }

    /** The ring screen is no longer on top, and the alarm still rings: a banner has its buttons from now on. */
    static void leftScreen() {
        if (live != null) live.banner();
    }

    private void banner() {
        if (live != this || !alarm || !seen) return;
        seen = false;
        foreground(alarmNotification());
    }

    /** Opens the ring screen itself, where the person lets ZANORA appear on top. Else Android opens it, from the notification, over a locked screen. */
    private void openScreen() {
        try {
            startActivity(new Intent(this, RingActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (RuntimeException e) {
            // The notification is there.
        }
    }

    /** The timer has no screen of its own: a phone that lies there dark lights up, so that its notification is seen. */
    @SuppressWarnings("deprecation")
    private void light() {
        PowerManager power = (PowerManager) getSystemService(POWER_SERVICE);
        if (power.isInteractive() || !Alarms.mayNotify(this)) return;
        try {
            power.newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP, "zanora:timer").acquire(LIGHT);
        } catch (RuntimeException e) {
            // It is heard.
        }
    }

    static void snooze() {
        if (live == null || !live.alarm) return;
        Alarms.snooze(live, live.label, live.ringtone);
        live.end(true);
    }

    /** The person is at the page already: the timer's bell and notification have done their work. An alarm goes on. */
    static void quietTimer(Context c) {
        if (live == null) ((NotificationManager) c.getSystemService(NOTIFICATION_SERVICE)).cancel(TIMER);
        else if (!live.alarm) live.end(true);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? STOP : intent.getAction();
        if (STOP.equals(action) || SNOOZE.equals(action)) {
            if (live == null) stopSelf();
            else if (SNOOZE.equals(action)) snooze();
            else end(true);
            return START_NOT_STICKY;
        }
        channel();
        String ring = intent.getStringExtra("label");
        if (ring == null && live != null && alarm) {
            // The timer ends while an alarm rings: it is only shown.
            manager().notify(LEFT_BEHIND, timerNotification(intent));
            return START_NOT_STICKY;
        }
        alarm = ring != null;
        label = alarm ? ring : "";
        String chosen = intent.getStringExtra("sound");
        ringtone = Sounds.knownRingtone(this, chosen == null ? Sounds.OWN : chosen);
        since = System.currentTimeMillis();
        live = this;
        boolean onTop = alarm && Screen.overApps(this);
        seen = onTop && Screen.inUse(this);
        foreground(alarm ? alarmNotification() : timerNotification(intent));
        handler.removeCallbacks(check);
        if (onTop) openScreen();
        if (!alarm) light();
        // Some phones have a switch of their own for this: then the banner comes after all.
        if (seen) handler.postDelayed(check, SEEN_BY);
        handler.removeCallbacks(tooLong);
        handler.postDelayed(tooLong, !alarm ? TIMER_MOST : Alarms.mayNotify(this) ? ALARM_MOST : UNSEEN_MOST);
        if (awake == null) {
            awake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "zanora:alarm");
            awake.acquire(ALARM_MOST + 60_000L);
        }
        sound();
        return START_NOT_STICKY;
    }

    private void foreground(Notification n) {
        int id = !alarm ? TIMER : seen ? ALARM_SEEN : ALARM;
        if (Build.VERSION.SDK_INT >= 34) startForeground(id, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED);
        else startForeground(id, n);
    }

    private NotificationManager manager() {
        return (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
    }

    private void channel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel c = new NotificationChannel(CHANNEL, Alarms.text(this, "alarm", "Alarm"), NotificationManager.IMPORTANCE_HIGH);
        // The sound is played here, on the alarm volume, and not by the notification.
        c.setSound(null, null);
        c.enableVibration(false);
        c.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager().createNotificationChannel(c);
    }

    @SuppressWarnings("deprecation")
    private Notification.Builder builder(String title, String body) {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this).setPriority(Notification.PRIORITY_MAX);
        // Otherwise Android may show it only after ten seconds, though it is heard at once.
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return b.setSmallIcon(R.drawable.ic_notification_icon).setColor(0xFF2F5BEA).setContentTitle(title).setContentText(body)
                .setCategory(Notification.CATEGORY_ALARM).setVisibility(Notification.VISIBILITY_PUBLIC).setShowWhen(true)
                // Not only for its looks: Android 16 bundles an app's notifications, such as this one and an unread reminder, and
                // then takes its banner away. The alarm would ring with nothing on screen to stop it with. Coloured ones it leaves alone.
                .setColorized(true);
    }

    private PendingIntent tell(String action) {
        return PendingIntent.getService(this, 0, new Intent(this, RingService.class).setAction(action), PendingIntent.FLAG_IMMUTABLE);
    }

    private PendingIntent openApp() {
        return PendingIntent.getActivity(this, 2, new Intent(this, LauncherActivity.class), PendingIntent.FLAG_IMMUTABLE);
    }

    @SuppressWarnings("deprecation")
    private Notification alarmNotification() {
        String name = Alarms.text(this, "alarm", "Alarm");
        PendingIntent screen = PendingIntent.getActivity(this, 3,
                new Intent(this, RingActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = builder(label.isEmpty() ? name : label, DateFormat.getTimeFormat(this).format(new Date(since)))
                .setOngoing(true)
                .setContentIntent(screen);
        if (!seen) b.setFullScreenIntent(screen, true);
        // Of a group whose alerts come from its summary, and there is none: so no banner.
        else if (Build.VERSION.SDK_INT >= 26) b.setGroup("ringing").setGroupAlertBehavior(Notification.GROUP_ALERT_SUMMARY);
        else b.setPriority(Notification.PRIORITY_LOW);
        return b
                // Newer phones let even this be swiped away: then it is stopped, not left ringing with nothing to stop it.
                .setDeleteIntent(tell(STOP))
                .addAction(new Notification.Action.Builder(null, Alarms.text(this, "snooze", "Snooze"), tell(SNOOZE)).build())
                .addAction(new Notification.Action.Builder(null, Alarms.text(this, "stop", "Stop"), tell(STOP)).build())
                .build();
    }

    private Notification timerNotification(Intent i) {
        return builder(i.getStringExtra("title"), i.getStringExtra("body"))
                .setAutoCancel(true).setContentIntent(openApp()).setDeleteIntent(tell(STOP)).build();
    }

    private void sound() {
        silence();
        AudioAttributes how = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
        // In a call it must not shout into the ear.
        boolean inCall = ((AudioManager) getSystemService(AUDIO_SERVICE)).getMode() != AudioManager.MODE_NORMAL;
        Uri[] sounds = {Sounds.ofRingtone(this, ringtone), RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)};
        for (Uri uri : sounds) {
            if (uri == null) continue;
            MediaPlayer p = new MediaPlayer();
            try {
                p.setAudioAttributes(how);
                p.setDataSource(this, uri);
                p.setLooping(true);
                if (inCall) p.setVolume(0.12f, 0.12f);
                p.prepare();
                p.start();
                player = p;
                break;
            } catch (IOException | RuntimeException e) {
                // The phone's own is missing, or not readable before the phone is first unlocked: the next one.
                p.release();
            }
        }
        if (player == null) {
            try {
                tone = new ToneGenerator(AudioManager.STREAM_ALARM, inCall ? 15 : 90);
                tone.startTone(ToneGenerator.TONE_CDMA_ALERT_CALL_GUARD);
            } catch (RuntimeException e) {
                tone = null; // It still shows and shakes.
            }
        }
        shake(how);
    }

    @SuppressWarnings("deprecation")
    private void shake(AudioAttributes how) {
        Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
        if (v != null && v.hasVibrator()) v.vibrate(new long[] {0, 500, 700}, 0, how);
    }

    private void silence() {
        if (player != null) {
            player.release();
            player = null;
        }
        if (tone != null) {
            tone.release();
            tone = null;
        }
        Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
        if (v != null) v.cancel();
    }

    /** Nobody came. The timer's notification stays; an alarm leaves one that says it was missed. */
    private void unanswered() {
        if (alarm) {
            String missed = Alarms.text(this, "missed", "Missed alarm");
            String time = DateFormat.getTimeFormat(this).format(new Date(since));
            Notification n = builder(missed, label.isEmpty() ? time : time + " · " + label).setAutoCancel(true).setContentIntent(openApp()).build();
            end(true);
            manager().notify(LEFT_BEHIND, n);
        } else {
            end(false);
        }
    }

    private void end(boolean removeNotification) {
        handler.removeCallbacks(tooLong);
        handler.removeCallbacks(check);
        silence();
        live = null;
        stopForeground(removeNotification ? STOP_FOREGROUND_REMOVE : STOP_FOREGROUND_DETACH);
        stopSelf();
        if (onSilent != null) onSilent.run();
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(tooLong);
        handler.removeCallbacks(check);
        silence();
        if (awake != null && awake.isHeld()) awake.release();
        if (live == this) live = null;
        super.onDestroy();
    }
}
