package com.aistudentcompanion.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.Space;
import android.widget.TextClock;
import android.widget.TextView;

/** The ring screen: over the lock screen, with the time, the alarm's name, and two buttons that are easy to hit half asleep. */
public class RingActivity extends Activity {
    /** Whether it is on the screen now. */
    static boolean showing;

    private TextView name;
    private final Runnable close = this::finish;

    @Override
    @SuppressWarnings("deprecation")
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        if (RingService.ringing() == null) {
            finish();
            return;
        }
        draw();
        RingService.onSilent = close;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String label = RingService.ringing();
        if (label == null) finish();
        else name.setText(label.isEmpty() ? Alarms.text(this, "alarm", "Alarm") : label);
    }

    @Override
    protected void onStart() {
        super.onStart();
        showing = true;
    }

    @Override
    protected void onStop() {
        super.onStop();
        showing = false;
        // Left with Home or Back while it rings. (Not when the screen was only turned off.)
        if (Screen.inUse(this)) RingService.leftScreen();
    }

    @Override
    protected void onDestroy() {
        if (RingService.onSilent == close) RingService.onSilent = null;
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    private void draw() {
        // ZANORA's own blue to violet.
        getWindow().setBackgroundDrawable(new GradientDrawable(GradientDrawable.Orientation.TL_BR, new int[] {0xFF0B1A4A, 0xFF2F5BEA, 0xFF6D3BEB}));
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        // Its colours go to the very edges, behind the phone's own bars.
        if (Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);

        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setGravity(Gravity.CENTER_HORIZONTAL);
        page.setFitsSystemWindows(true);
        page.setLayoutDirection(Alarms.rightToLeft(this) ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);

        LinearLayout inner = new LinearLayout(this);
        inner.setOrientation(LinearLayout.VERTICAL);
        inner.setGravity(Gravity.CENTER_HORIZONTAL);
        inner.setPadding(dp(28), dp(24), dp(28), dp(36));
        page.addView(inner, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.MATCH_PARENT));

        space(inner, 1);
        // As large as there is room for, so that the buttons are always on the screen.
        inner.addView(new Pulse(this), new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 5));
        TextClock clock = new TextClock(this);
        clock.setTextColor(Color.WHITE);
        clock.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 72);
        clock.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        clock.setIncludeFontPadding(false);
        clock.setGravity(Gravity.CENTER);
        clock.setPadding(0, dp(10), 0, 0);
        inner.addView(clock);

        name = new TextView(this);
        String label = RingService.ringing();
        name.setText(label == null || label.isEmpty() ? Alarms.text(this, "alarm", "Alarm") : label);
        name.setTextColor(0xF2FFFFFF);
        name.setTextSize(TypedValue.COMPLEX_UNIT_SP, 24);
        name.setGravity(Gravity.CENTER);
        name.setMaxLines(3);
        name.setEllipsize(android.text.TextUtils.TruncateAt.END);
        name.setPadding(0, dp(18), 0, 0);
        inner.addView(name);
        space(inner, 2);

        inner.addView(button(Alarms.text(this, "stop", "Stop"), Color.WHITE, 0xFF1D3FBF, v -> RingService.stop()), wide(76, 0));
        inner.addView(button(Alarms.text(this, "snooze", "Snooze"), 0x33FFFFFF, Color.WHITE, v -> RingService.snooze()), wide(64, 14));
        setContentView(page);
    }

    private Button button(String text, int fill, int ink, View.OnClickListener onClick) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextColor(ink);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        b.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(fill);
        shape.setCornerRadius(dp(26));
        b.setBackground(shape);
        b.setStateListAnimator(null);
        // Android's own mark for the chosen button is a pale square, which shows behind the round corners.
        if (Build.VERSION.SDK_INT >= 26) b.setDefaultFocusHighlightEnabled(false);
        b.setOnClickListener(onClick);
        return b;
    }

    private LinearLayout.LayoutParams wide(int height, int above) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(height));
        p.topMargin = dp(above);
        return p;
    }

    private void space(LinearLayout in, int weight) {
        in.addView(new Space(this), new LinearLayout.LayoutParams(1, 0, weight));
    }

    private int dp(int n) {
        return Math.round(n * getResources().getDisplayMetrics().density);
    }
}
