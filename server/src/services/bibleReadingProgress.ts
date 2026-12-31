import pool from '../db/pool.js';
import { computeReadingStreaks, ReadingCompletionRecord, ReadingStreakSummary } from './readingStreaks.js';

export const TOTAL_READING_DAYS = 365;

export interface ReadingPreferences {
    readingRemindersEnabled: boolean;
    morningReminderHour: number | null;
    eveningReminderHour: number | null;
}

export const DEFAULT_READING_PREFERENCES: ReadingPreferences = {
    readingRemindersEnabled: true,
    morningReminderHour: 5,
    eveningReminderHour: 19,
};

export async function getCompletedDays(userId: string): Promise<number[]> {
    const result = await pool.query(
        'SELECT day_number FROM bible_reading_completions WHERE user_id = $1 ORDER BY day_number',
        [userId]
    );
    return result.rows.map((r: any) => r.day_number);
}

/**
 * Returns each completion with a timezone-unambiguous UTC timestamp.
 * Uses completed_at_tz when present; falls back to completed_at interpreted in the DB session timezone.
 */
export async function getUserCompletions(userId: string): Promise<ReadingCompletionRecord[]> {
    const result = await pool.query(
        `SELECT day_number,
                COALESCE(completed_at_tz, completed_at AT TIME ZONE current_setting('TimeZone')) AS completed_at
         FROM bible_reading_completions
         WHERE user_id = $1
         ORDER BY day_number`,
        [userId]
    );
    return result.rows.map((r: any) => ({
        dayNumber: Number(r.day_number),
        completedAt: r.completed_at,
    }));
}

export async function getUserReadingProgress(
    userId: string,
    timeZone?: string,
    now: Date = new Date()
): Promise<{ completedDays: number[]; streaks: ReadingStreakSummary }> {
    const completions = await getUserCompletions(userId);
    return {
        completedDays: completions.map(c => c.dayNumber),
        streaks: computeReadingStreaks(completions, { now, timeZone }),
    };
}

export async function setDayCompleted(userId: string, dayNumber: number, completed: boolean): Promise<number[]> {
    if (completed) {
        await pool.query(
            'INSERT INTO bible_reading_completions (user_id, day_number, completed_at_tz) VALUES ($1, $2, NOW()) ON CONFLICT (user_id, day_number) DO NOTHING',
            [userId, dayNumber]
        );
    } else {
        await pool.query(
            'DELETE FROM bible_reading_completions WHERE user_id = $1 AND day_number = $2',
            [userId, dayNumber]
        );
    }
    return getCompletedDays(userId);
}

export async function getReadingPreferences(userId: string): Promise<ReadingPreferences> {
    const result = await pool.query(
        'SELECT reading_reminders_enabled, morning_reminder_hour, evening_reminder_hour FROM user_reading_preferences WHERE user_id = $1',
        [userId]
    );
    if (result.rows.length === 0) return { ...DEFAULT_READING_PREFERENCES };
    const row = result.rows[0];
    return {
        readingRemindersEnabled: row.reading_reminders_enabled,
        morningReminderHour: row.morning_reminder_hour,
        eveningReminderHour: row.evening_reminder_hour,
    };
}

/** hour: 0-23, or null to turn that reminder slot off. undefined leaves the stored value unchanged. */
export async function updateReadingPreferences(
    userId: string,
    prefs: { readingRemindersEnabled?: boolean; morningReminderHour?: number | null; eveningReminderHour?: number | null }
): Promise<ReadingPreferences> {
    const enabledProvided = prefs.readingRemindersEnabled !== undefined;
    const morningProvided = prefs.morningReminderHour !== undefined;
    const eveningProvided = prefs.eveningReminderHour !== undefined;
    // Omitted fields are preserved inside the upsert itself, so concurrent partial updates
    // can't overwrite each other with stale values read earlier.
    const result = await pool.query(
        `INSERT INTO user_reading_preferences (user_id, reading_reminders_enabled, morning_reminder_hour, evening_reminder_hour, updated_at)
         VALUES (
           $1,
           COALESCE($2::boolean, true),
           CASE WHEN $4::boolean THEN $3::integer ELSE 7 END,
           CASE WHEN $6::boolean THEN $5::integer ELSE 19 END,
           CURRENT_TIMESTAMP
         )
         ON CONFLICT (user_id) DO UPDATE SET
           reading_reminders_enabled = CASE WHEN $7::boolean THEN $2::boolean ELSE user_reading_preferences.reading_reminders_enabled END,
           morning_reminder_hour = CASE WHEN $4::boolean THEN $3::integer ELSE user_reading_preferences.morning_reminder_hour END,
           evening_reminder_hour = CASE WHEN $6::boolean THEN $5::integer ELSE user_reading_preferences.evening_reminder_hour END,
           updated_at = CURRENT_TIMESTAMP
         RETURNING reading_reminders_enabled, morning_reminder_hour, evening_reminder_hour`,
        [
            userId,
            enabledProvided ? prefs.readingRemindersEnabled : null,
            morningProvided ? prefs.morningReminderHour : null,
            morningProvided,
            eveningProvided ? prefs.eveningReminderHour : null,
            eveningProvided,
            enabledProvided,
        ]
    );
    const row = result.rows[0];
    const next: ReadingPreferences = {
        readingRemindersEnabled: row.reading_reminders_enabled,
        morningReminderHour: row.morning_reminder_hour,
        eveningReminderHour: row.evening_reminder_hour,
    };
    return next;
}
