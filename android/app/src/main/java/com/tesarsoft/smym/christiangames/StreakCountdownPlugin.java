package com.tesarsoft.smym.christiangames;

import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Capacitor plugin bridging JS streak countdown sync/dismiss calls to the
 * Android 16+ (API 36+) promoted ongoing Live Update notification.
 */
@CapacitorPlugin(name = "StreakCountdown")
public class StreakCountdownPlugin extends Plugin {

    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject result = new JSObject();
        result.put("supported", Build.VERSION.SDK_INT >= 36);
        call.resolve(result);
    }

    @PluginMethod
    public void sync(PluginCall call) {
        JSObject result = new JSObject();
        if (Build.VERSION.SDK_INT < 36) {
            result.put("active", false);
            result.put("scheduled", false);
            call.resolve(result);
            return;
        }

        Integer streakObj = call.getInt("streak", 0);
        Integer dayObj = call.getInt("dayNumber", 0);
        Long midnightObj = call.getLong("midnightEpochMs", 0L);
        Long eveningStartObj = call.getLong("eveningStartEpochMs", 0L);
        String shortLabel = call.getString("shortLabel", null);

        int streak = streakObj != null ? streakObj : 0;
        int dayNumber = dayObj != null ? dayObj : 0;
        long midnightEpochMs = midnightObj != null ? midnightObj : 0L;
        long eveningStartEpochMs = eveningStartObj != null ? eveningStartObj : 0L;

        StreakCountdownManager.SyncResult syncResult = StreakCountdownManager.sync(
            getContext(),
            streak,
            dayNumber,
            midnightEpochMs,
            eveningStartEpochMs,
            shortLabel
        );

        result.put("active", syncResult.active);
        result.put("scheduled", syncResult.scheduled);
        call.resolve(result);
    }

    @PluginMethod
    public void dismiss(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 36) {
            StreakCountdownManager.dismiss(getContext());
        }
        call.resolve();
    }
}
