package com.aistudentcompanion.app;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.view.View;
import android.view.animation.LinearInterpolator;

/** The alarm clock on the ring screen: it shakes as one does, and rings spread from it. It is still when the phone's animations are off. */
final class Pulse extends View {
    private static final int RINGS = 3;

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Drawable clock;
    private ValueAnimator beat;
    private float at = 0.35f;

    Pulse(Context c) {
        super(c);
        clock = c.getDrawable(R.drawable.ring_clock_glyph);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    @Override
    protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        if (Build.VERSION.SDK_INT >= 26 && !ValueAnimator.areAnimatorsEnabled()) return;
        beat = ValueAnimator.ofFloat(0f, 1f);
        beat.setDuration(2600);
        beat.setRepeatCount(ValueAnimator.INFINITE);
        beat.setInterpolator(new LinearInterpolator());
        beat.addUpdateListener(a -> {
            at = (float) a.getAnimatedValue();
            invalidate();
        });
        beat.start();
    }

    @Override
    protected void onDetachedFromWindow() {
        if (beat != null) beat.cancel();
        beat = null;
        super.onDetachedFromWindow();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        float x = getWidth() / 2f;
        float y = getHeight() / 2f;
        float most = Math.min(x, y);
        float disc = most * 0.46f;
        for (int i = 0; i < RINGS; i++) {
            float far = (at + (float) i / RINGS) % 1f;
            paint.setColor(0xFFFFFFFF);
            paint.setAlpha(Math.round(70 * (1 - far)));
            canvas.drawCircle(x, y, disc + (most - disc) * far, paint);
        }
        // The sun of ZANORA's own yellow.
        paint.setColor(0xFFFFC531);
        canvas.drawCircle(x, y, disc, paint);
        // Two short shakes in each beat, with a rest between.
        float turn = beat == null ? 0 : (at % 0.5f) * 2;
        float shake = turn < 0.55f && beat != null ? (float) (Math.sin(turn * Math.PI * 14) * 13 * (1 - turn / 0.55f)) : 0;
        canvas.save();
        canvas.rotate(shake, x, y);
        int half = Math.round(disc * 0.62f);
        clock.setBounds(Math.round(x) - half, Math.round(y) - half, Math.round(x) + half, Math.round(y) + half);
        clock.draw(canvas);
        canvas.restore();
    }
}
