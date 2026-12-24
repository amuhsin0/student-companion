package com.aistudentcompanion.app;

import android.app.NotificationManager;
import android.content.Context;

/**
 * Do Not Disturb while the focus timer runs, for a person who chose that. Android lets an app turn it on only after they have
 * allowed it, once, in Android's settings (AllowQuietActivity). What it lets through is what they set there for every Do Not
 * Disturb, such as calls from some people; alarms always, so ZANORA's own ring too.
 */
final class Quiet {
    /** The Do Not Disturb that this turned on, until the timer it was for is over. */
    private static final String OURS = "quiet";

    private Quiet() {}

    private static NotificationManager manager(Context c) {
        return (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
    }

    static boolean allowed(Context c) {
        return manager(c).isNotificationPolicyAccessGranted();
    }

    /**
     * Makes the phone as quiet as the timer wants, or gives it back. Called after every change of the timer, when it is over,
     * and when the app opens or the phone restarts, so a phone is never left quiet by a timer that is gone.
     */
    static void follow(Context c, boolean wanted) {
        int ours = Alarms.prefs(c).getInt(OURS, 0);
        if (!wanted && ours == 0) return;
        if (!allowed(c)) {
            // Android gives the phone back itself when this is no longer allowed.
            remember(c, 0);
            return;
        }
        NotificationManager m = manager(c);
        int now = m.getCurrentInterruptionFilter();
        if (wanted) {
            // Turned on for this timer already. When the person has turned it off since, it stays off.
            if (ours != 0) return;
            // Quiet without this, by the person or at a time they set: it is theirs, and is left as it is.
            if (now != NotificationManager.INTERRUPTION_FILTER_ALL && now != NotificationManager.INTERRUPTION_FILTER_UNKNOWN) return;
            int filter = alarmsPass(m) ? NotificationManager.INTERRUPTION_FILTER_PRIORITY : NotificationManager.INTERRUPTION_FILTER_ALARMS;
            // First, so that a phone that stops here knows what to undo.
            remember(c, filter);
            m.setInterruptionFilter(filter);
        } else {
            remember(c, 0);
            // From Android 15 an app has a Do Not Disturb of its own, beside the person's. Before, there is one for all: when it
            // is another kind by now, they have chosen it themselves.
            if (android.os.Build.VERSION.SDK_INT >= 35 || now == ours) m.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALL);
        }
    }

    /** Alarms can be kept out of what Do Not Disturb lets through. Then the kind that lets only alarms through is used. */
    private static boolean alarmsPass(NotificationManager m) {
        if (android.os.Build.VERSION.SDK_INT < 28) return true; // They always pass there.
        NotificationManager.Policy p = m.getNotificationPolicy();
        return p != null && (p.priorityCategories & NotificationManager.Policy.PRIORITY_CATEGORY_ALARMS) != 0;
    }

    private static void remember(Context c, int filter) {
        Alarms.prefs(c).edit().putInt(OURS, filter).commit();
    }
}
