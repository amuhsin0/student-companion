package com.aistudentcompanion.app;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;

import androidx.browser.customtabs.CustomTabsService;

import com.google.androidbrowserhelper.trusted.SessionStore;
import com.google.androidbrowserhelper.trusted.SharedPreferencesTokenStore;
import com.google.androidbrowserhelper.trusted.TwaLauncher;
import com.google.androidbrowserhelper.trusted.TwaProviderPicker;

/**
 * Which browser draws the app's pages: the phone's usual one, except Samsung Internet. While the phone is in dark mode that
 * one repaints every website in dark colours of its own, also those that have a dark mode, and a website cannot turn it off.
 * On such a phone Chrome is used when it is there. Without it, the page says how to get the real colours back
 * (apps/web/components/browser-colors.tsx).
 */
final class Browser {
    /** Also the start of the name of its beta version. */
    private static final String SAMSUNG = "com.sec.android.app.sbrowser";
    private static final String CHROME = "com.android.chrome";

    private Browser() {}

    static TwaLauncher launcher(LauncherActivity app) {
        // Without a name the launcher picks the usual browser itself.
        return new TwaLauncher(app, instead(app), SessionStore.makeSessionId(app.getTaskId()), new SharedPreferencesTokenStore(app));
    }

    /** Chrome, on a phone that would use Samsung Internet; null anywhere else. */
    private static String instead(Context c) {
        PackageManager phone = c.getPackageManager();
        String usual = TwaProviderPicker.pickProvider(phone).provider;
        return usual != null && usual.startsWith(SAMSUNG) && opensApps(phone, CHROME) ? CHROME : null;
    }

    /** Whether a browser is installed, switched on, and new enough to show an app's pages without its own address bar. */
    private static boolean opensApps(PackageManager phone, String browser) {
        Intent service = new Intent(CustomTabsService.ACTION_CUSTOM_TABS_CONNECTION).setPackage(browser);
        ResolveInfo found = phone.resolveService(service, PackageManager.GET_RESOLVED_FILTER);
        return found != null && found.filter != null && found.filter.hasCategory(CustomTabsService.TRUSTED_WEB_ACTIVITY_CATEGORY);
    }
}
