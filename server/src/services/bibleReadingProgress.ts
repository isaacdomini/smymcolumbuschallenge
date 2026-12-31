import pool from '../db/pool.js';
import { computeReadingStreaks, currentCycleYear, ReadingCompletionRecord, ReadingStreakSummary } from './readingStreaks.js';
import { parseValidTimeZone } from './dailyReading.js';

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

export async function getCompletedDays(
    userId: string,
    timeZone?: string,
    now: Date = new Date()
): Promise<number[]> {
    const cycleYear = currentCycleYear(now, timeZone);
    const result = await pool.query(
        'SELECT day_number FROM bible_reading_completions WHERE user_id = $1 AND cycle_year = $2 ORDER BY day_number',
        [userId, cycleYear]
    );
    return result.rows.map((r: any) => Number(r.day_number));
}

/**
 * Returns all completions across cycles with a timezone-unambiguous UTC timestamp.
 * Uses completed_at_tz when present; falls back to completed_at interpreted in the DB session timezone.
 */
export async function getUserCompletions(userId: string): Promise<ReadingCompletionRecord[]> {
    const result = await pool.query(
        `SELECT day_number,
                cycle_year,
                COALESCE(completed_at_tz, completed_at AT TIME ZONE current_setting('TimeZone')) AS completed_at
         FROM bible_reading_completions
         WHERE user_id = $1
         ORDER BY cycle_year, day_number`,
        [userId]
    );
    return result.rows.map((r: any) => ({
        dayNumber: Number(r.day_number),
        cycleYear: Number(r.cycle_year),
        completedAt: r.completed_at,
    }));
}

export async function getUserReadingProgress(
    userId: string,
    timeZone?: string,
    now: Date = new Date()
): Promise<{ completedDays: number[]; streaks: ReadingStreakSummary }> {
    const cycleYear = currentCycleYear(now, timeZone);
    const completions = await getUserCompletions(userId);
    return {
        completedDays: completions
            .filter(c => c.cycleYear === cycleYear)
            .map(c => c.dayNumber),
        streaks: computeReadingStreaks(completions, { now, timeZone }),
    };
}

export async function setDayCompleted(
    userId: string,
    dayNumber: number,
    completed: boolean,
    timeZone?: string,
    now: Date = new Date()
): Promise<number[]> {
    const cycleYear = currentCycleYear(now, timeZone);
    if (completed) {
        await pool.query(
            `INSERT INTO bible_reading_completions (user_id, day_number, cycle_year, completed_at_tz)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (user_id, day_number, cycle_year) DO NOTHING`,
            [userId, dayNumber, cycleYear, now]
        );
    } else {
        await pool.query(
            'DELETE FROM bible_reading_completions WHERE user_id = $1 AND day_number = $2 AND cycle_year = $3',
            [userId, dayNumber, cycleYear]
        );
    }
    return getCompletedDays(userId, timeZone, now);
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

/**
 * Save or update a user's last reported IANA device time zone without altering
 * their existing reminder preferences. Ignores missing or invalid values.
 */
export async function saveUserTimeZone(userId: string, timeZone: string): Promise<void> {
    const validTz = parseValidTimeZone(timeZone);
    if (!validTz) return;
    await pool.query(
        `INSERT INTO user_reading_preferences (user_id, time_zone, updated_at)
         VALUES ($1, $2, CURRENT_TIMESTAMP)
         ON CONFLICT (user_id) DO UPDATE SET
           time_zone = EXCLUDED.time_zone,
           updated_at = CURRENT_TIMESTAMP
         WHERE user_reading_preferences.time_zone IS DISTINCT FROM EXCLUDED.time_zone`,
        [userId, validTz]
    );
}

/** hour: 0-23, or null to turn that reminder slot off. undefined leaves the stored value unchanged. */
export async function updateReadingPreferences(
    userId: string,
    prefs: {
        readingRemindersEnabled?: boolean;
        morningReminderHour?: number | null;
        eveningReminderHour?: number | null;
        timeZone?: string;
    }
): Promise<ReadingPreferences> {
    const enabledProvided = prefs.readingRemindersEnabled !== undefined;
    const morningProvided = prefs.morningReminderHour !== undefined;
    const eveningProvided = prefs.eveningReminderHour !== undefined;
    const validTz = prefs.timeZone !== undefined ? parseValidTimeZone(prefs.timeZone) : null;
    const tzProvided = validTz !== null;
    // Omitted fields are preserved inside the upsert itself, so concurrent partial updates
    // can't overwrite each other with stale values read earlier.
    const result = await pool.query(
        `INSERT INTO user_reading_preferences (user_id, reading_reminders_enabled, morning_reminder_hour, evening_reminder_hour, time_zone, updated_at)
         VALUES (
           $1,
           COALESCE($2::boolean, true),
           CASE WHEN $4::boolean THEN $3::integer ELSE 7 END,
           CASE WHEN $6::boolean THEN $5::integer ELSE 19 END,
           $8::text,
           CURRENT_TIMESTAMP
         )
         ON CONFLICT (user_id) DO UPDATE SET
           reading_reminders_enabled = CASE WHEN $7::boolean THEN $2::boolean ELSE user_reading_preferences.reading_reminders_enabled END,
           morning_reminder_hour = CASE WHEN $4::boolean THEN $3::integer ELSE user_reading_preferences.morning_reminder_hour END,
           evening_reminder_hour = CASE WHEN $6::boolean THEN $5::integer ELSE user_reading_preferences.evening_reminder_hour END,
           time_zone = CASE WHEN $9::boolean THEN $8::text ELSE user_reading_preferences.time_zone END,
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
            validTz,
            tzProvided,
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
