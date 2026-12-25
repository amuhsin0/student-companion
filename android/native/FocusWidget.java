package com.aistudentcompanion.app;

import android.content.Context;
import android.content.Intent;

/** The focus timer on the Home screen (Widgets.java): its buttons start and stop the timer here, without opening ZANORA. */
public class FocusWidget extends GlanceWidget {
    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (Widgets.START.equals(action)) Alarms.startHere(context, intent.getIntExtra(Widgets.MINUTES, 0));
        else if (Widgets.STOP.equals(action)) Alarms.stopHere(context);
        else super.onReceive(context, intent);
    }
}
