package com.tesarsoft.smym.christiangames;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import androidx.annotation.RequiresApi;

/**
 * Manages the Android 16+ (API 36+) promoted ongoing "Live Update" notification
 * counting down to the user's local midnight to protect an active reading streak.
 *
 * Strictly no-ops on API < 36 so older devices only receive normal streak reminders.
 */
final class StreakCountdownManager {

    static final String ACTION_SHOW = "com.tesarsoft.smym.christiangames.action.STREAK_COUNTDOWN_SHOW";
    static final String ACTION_DISMISS = "com.tesarsoft.smym.christiangames.action.STREAK_COUNTDOWN_DISMISS";

    private static final String PREFS_NAME = "streak_countdown_prefs";
    private static final String KEY_STREAK = "streak";
    private static final String KEY_DAY_NUMBER = "dayNumber";
    private static final String KEY_MIDNIGHT_MS = "midnightEpochMs";
    private static final String KEY_EVENING_START_MS = "eveningStartEpochMs";
    private static final String KEY_SHORT_LABEL = "shortLabel";

    private static final String CHANNEL_ID = "streak_countdown";
    private static final String CHANNEL_NAME = "Reading Streak Countdown";
    private static final int NOTIFICATION_ID = 36001;
    private static final int REQUEST_CODE_SHOW = 36101;
    private static final int REQUEST_CODE_DISMISS = 36102;
    private static final int REQUEST_CODE_OPEN = 36103;
    private static final int ACCENT_COLOR = 0xFFD88424;

    private StreakCountdownManager() {}

    static boolean isSupported() {
        return Build.VERSION.SDK_INT >= 36;
    }

    static class SyncResult {
        final boolean active;
        final boolean scheduled;

        SyncResult(boolean active, boolean scheduled) {
            this.active = active;
            this.scheduled = scheduled;
        }
    }

    static SyncResult sync(
        Context context,
        int streak,
        int dayNumber,
        long midnightEpochMs,
        long eveningStartEpochMs,
        String shortLabel
    ) {
        if (!isSupported()) {
            return new SyncResult(false, false);
        }

        long nowMs = System.currentTimeMillis();
        if (streak <= 0 || midnightEpochMs <= nowMs) {
            dismiss(context);
            return new SyncResult(false, false);
        }

        String resolvedShortLabel = normalizeShortLabel(shortLabel, streak);
        saveState(context, streak, dayNumber, midnightEpochMs, eveningStartEpochMs, resolvedShortLabel);

        cancelAlarm(context, ACTION_SHOW, REQUEST_CODE_SHOW);
        cancelAlarm(context, ACTION_DISMISS, REQUEST_CODE_DISMISS);

        // Always schedule auto-dismiss at local midnight.
        scheduleAlarm(context, ACTION_DISMISS, REQUEST_CODE_DISMISS, midnightEpochMs);

        if (nowMs >= eveningStartEpochMs) {
            boolean shown = showNotificationApi36(context, streak, dayNumber, midnightEpochMs, resolvedShortLabel, nowMs);
            return new SyncResult(shown, false);
        }

        // Earlier in the day: clear any stale notification and wait until the evening reminder hour.
        cancelNotification(context);
        scheduleAlarm(context, ACTION_SHOW, REQUEST_CODE_SHOW, eveningStartEpochMs);
        return new SyncResult(false, true);
    }

    static void showFromSavedState(Context context) {
        if (!isSupported()) {
            return;
        }

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        int streak = prefs.getInt(KEY_STREAK, 0);
        int dayNumber = prefs.getInt(KEY_DAY_NUMBER, 0);
        long midnightEpochMs = prefs.getLong(KEY_MIDNIGHT_MS, 0L);
        long eveningStartEpochMs = prefs.getLong(KEY_EVENING_START_MS, 0L);
        String shortLabel = prefs.getString(KEY_SHORT_LABEL, null);

        long nowMs = System.currentTimeMillis();
        if (streak <= 0 || midnightEpochMs <= nowMs) {
            dismiss(context);
            return;
        }
        if (nowMs < eveningStartEpochMs) {
            scheduleAlarm(context, ACTION_SHOW, REQUEST_CODE_SHOW, eveningStartEpochMs);
            return;
        }

        showNotificationApi36(context, streak, dayNumber, midnightEpochMs, normalizeShortLabel(shortLabel, streak), nowMs);
        scheduleAlarm(context, ACTION_DISMISS, REQUEST_CODE_DISMISS, midnightEpochMs);
    }

    static void dismiss(Context context) {
        if (!isSupported()) {
            return;
        }

        cancelAlarm(context, ACTION_SHOW, REQUEST_CODE_SHOW);
        cancelAlarm(context, ACTION_DISMISS, REQUEST_CODE_DISMISS);
        cancelNotification(context);
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit().clear().apply();
    }

    private static void saveState(
        Context context,
        int streak,
        int dayNumber,
        long midnightEpochMs,
        long eveningStartEpochMs,
        String shortLabel
    ) {
        context
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putInt(KEY_STREAK, streak)
            .putInt(KEY_DAY_NUMBER, dayNumber)
            .putLong(KEY_MIDNIGHT_MS, midnightEpochMs)
            .putLong(KEY_EVENING_START_MS, eveningStartEpochMs)
            .putString(KEY_SHORT_LABEL, shortLabel)
            .apply();
    }

    private static String normalizeShortLabel(String shortLabel, int streak) {
        if (shortLabel != null && !shortLabel.trim().isEmpty()) {
            return shortLabel.trim();
        }
        if (streak > 0) {
            return streak + "d streak";
        }
        return "Read today";
    }

    @RequiresApi(api = 36)
    private static void ensureChannelApi36(NotificationManager nm) {
        NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
        if (existing != null) {
            return;
        }
        // Keep importance at DEFAULT (not MIN, which disqualifies Live Update promotion)
        // with sound/vibration disabled so the ongoing countdown stays quiet.
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            CHANNEL_NAME,
            NotificationManager.IMPORTANCE_DEFAULT
        );
        channel.setDescription("Live countdown to keep your Bible in a Year reading streak alive before midnight.");
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.setShowBadge(false);
        nm.createNotificationChannel(channel);
    }

    @RequiresApi(api = 36)
    private static boolean showNotificationApi36(
        Context context,
        int streak,
        int dayNumber,
        long midnightEpochMs,
        String shortLabel,
        long nowMs
    ) {
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null || !nm.areNotificationsEnabled()) {
            return false;
        }

        ensureChannelApi36(nm);

        String path = (dayNumber >= 1 && dayNumber <= 365)
            ? "https://smymgame.tesarsoft.com/bible-in-a-year/" + dayNumber
            : "https://smymgame.tesarsoft.com/bible-in-a-year";
        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setAction(Intent.ACTION_VIEW);
        openIntent.setData(Uri.parse(path));
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
            context,
            REQUEST_CODE_OPEN,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String title = streak == 1
            ? "Keep your 1-day streak alive"
            : "Keep your " + streak + "-day streak alive";
        String body = (dayNumber >= 1 && dayNumber <= 365)
            ? "Finish Day " + dayNumber + " before midnight."
            : "Finish today's reading before midnight.";

        Notification notification = new Notification.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_reading_reminder)
            .setColor(ACCENT_COLOR)
            .setContentTitle(title)
            .setContentText(body)
            .setOngoing(true)
            .setShowWhen(true)
            .setWhen(midnightEpochMs)
            .setUsesChronometer(true)
            .setChronometerCountDown(true)
            .setRequestPromotedOngoing(true)
            .setShortCriticalText(shortLabel)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_REMINDER)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setTimeoutAfter(Math.max(1000L, midnightEpochMs - nowMs))
            .setContentIntent(contentIntent)
            .build();

        nm.notify(NOTIFICATION_ID, notification);
        return true;
    }

    private static void cancelNotification(Context context) {
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm != null) {
            nm.cancel(NOTIFICATION_ID);
        }
    }

    private static void scheduleAlarm(Context context, String action, int requestCode, long triggerAtMs) {
        AlarmManager am = context.getSystemService(AlarmManager.class);
        if (am == null) {
            return;
        }
        Intent intent = new Intent(context, StreakCountdownReceiver.class);
        intent.setAction(action);
        PendingIntent pi = PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        // Use inexact Doze-friendly alarm so no exact-alarm permission is required.
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
    }

    private static void cancelAlarm(Context context, String action, int requestCode) {
        AlarmManager am = context.getSystemService(AlarmManager.class);
        if (am == null) {
            return;
        }
        Intent intent = new Intent(context, StreakCountdownReceiver.class);
        intent.setAction(action);
        PendingIntent pi = PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
        );
        if (pi != null) {
            am.cancel(pi);
            pi.cancel();
        }
    }
}
