package com.tesarsoft.smym.christiangames;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * AlarmManager drops scheduled alarms across reboot. Restore the evening show
 * and midnight dismiss from the countdown state saved before the reboot.
 */
public class StreakCountdownBootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) {
            return;
        }
        StreakCountdownManager.showFromSavedState(context);
    }
}
