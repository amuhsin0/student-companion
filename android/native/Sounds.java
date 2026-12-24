package com.aistudentcompanion.app;

import android.content.ContentResolver;
import android.content.Context;
import android.net.Uri;

import java.io.File;

/**
 * ZANORA's own sounds, which are inside the app (res/raw, made by scripts/make-sounds.mjs): the ringtones, for alarms and the
 * focus timer, and the notification sounds. The page has the same list (lib/sounds.ts) and says which one was chosen. It may
 * also be one the person picked on this phone (OwnSounds.java).
 */
final class Sounds {
    /** The sound with the app's name, used until another is chosen. */
    static final String OWN = "zanora";
    /** Not one of ours: whatever this phone itself uses. */
    static final String PHONE = "phone";

    private Sounds() {}

    private static int ringtone(String name) {
        switch (name) {
            case OWN: return R.raw.ring_zanora;
            case "birds": return R.raw.ring_birds;
            case "rain": return R.raw.ring_rain;
            case "waves": return R.raw.ring_waves;
            case "knock": return R.raw.ring_knock;
            case "classic": return R.raw.ring_classic;
            default: return 0;
        }
    }

    private static int notice(String name) {
        switch (name) {
            case OWN: return R.raw.notice_zanora;
            case "drop": return R.raw.notice_drop;
            case "bird": return R.raw.notice_bird;
            case "wood": return R.raw.notice_wood;
            case "bubbles": return R.raw.notice_bubbles;
            default: return 0;
        }
    }

    /** The name if there is such a ringtone here, otherwise ZANORA's own. */
    static String knownRingtone(Context c, String name) {
        return PHONE.equals(name) || ringtone(name) != 0 || OwnSounds.file(c, name) != null ? name : OWN;
    }

    static String knownNotice(Context c, String name) {
        return PHONE.equals(name) || notice(name) != 0 || OwnSounds.file(c, name) != null ? name : OWN;
    }

    /** Where the sound is, or null for the phone's own. */
    static Uri ofRingtone(Context c, String name) {
        File own = OwnSounds.file(c, name);
        return own != null ? Uri.fromFile(own) : address(c, ringtone(name));
    }

    static Uri ofNotice(Context c, String name) {
        return OwnSounds.file(c, name) != null ? SoundProvider.address(c, name) : address(c, notice(name));
    }

    /** By name and not by number: Android keeps the address with the notification settings, and numbers change with each version. */
    private static Uri address(Context c, int sound) {
        return sound == 0 ? null : Uri.parse(ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + c.getPackageName() + "/raw/" + c.getResources().getResourceEntryName(sound));
    }
}
