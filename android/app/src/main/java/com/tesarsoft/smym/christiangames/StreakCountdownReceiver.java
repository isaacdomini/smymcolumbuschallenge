package com.tesarsoft.smym.christiangames;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/**
 * Handles scheduled evening start and midnight dismissal for the Android 16+
 * streak countdown Live Update notification.
 */
public class StreakCountdownReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (Build.VERSION.SDK_INT < 36 || intent == null) {
            return;
        }

        String action = intent.getAction();
        if (StreakCountdownManager.ACTION_SHOW.equals(action)) {
            StreakCountdownManager.showFromSavedState(context);
        } else if (StreakCountdownManager.ACTION_DISMISS.equals(action)) {
            StreakCountdownManager.dismiss(context);
        }
    }
}
