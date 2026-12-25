package com.aistudentcompanion.app;

import android.app.KeyguardManager;
import android.app.NotificationManager;
import android.content.Context;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Whether a ringing alarm may take the whole screen. Over a locked or dark one Android allows it to every alarm clock, unless the
 * person turned that off. While the phone is in use it only shows a banner, unless they let ZANORA appear on top of other apps
 * (AllowScreenActivity).
 */
final class Screen {
    private Screen() {}

    static boolean overLock(Context c) {
        return Build.VERSION.SDK_INT < 34 || ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).canUseFullScreenIntent();
    }

    static boolean overApps(Context c) {
        return Settings.canDrawOverlays(c);
    }

    /** The person is using the phone at this moment. */
    static boolean inUse(Context c) {
        return ((PowerManager) c.getSystemService(Context.POWER_SERVICE)).isInteractive()
                && !((KeyguardManager) c.getSystemService(Context.KEYGUARD_SERVICE)).isKeyguardLocked();
    }

    static JSONObject forPage(Context c) throws JSONException {
        return new JSONObject().put("lock", overLock(c)).put("apps", overApps(c));
    }
}
