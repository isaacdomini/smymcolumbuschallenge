import pool from '../db/pool.js';

export const TOTAL_READING_DAYS = 365;

export interface ReadingPreferences {
    readingRemindersEnabled: boolean;
    morningReminderHour: number | null;
    eveningReminderHour: number | null;
}

export const DEFAULT_READING_PREFERENCES: ReadingPreferences = {
    readingRemindersEnabled: true,
    morningReminderHour: 7,
    eveningReminderHour: 19,
};

export async function getCompletedDays(userId: string): Promise<number[]> {
    const result = await pool.query(
        'SELECT day_number FROM bible_reading_completions WHERE user_id = $1 ORDER BY day_number',
        [userId]
    );
    return result.rows.map((r: any) => r.day_number);
}

export async function setDayCompleted(userId: string, dayNumber: number, completed: boolean): Promise<number[]> {
    if (completed) {
        await pool.query(
            'INSERT INTO bible_reading_completions (user_id, day_number) VALUES ($1, $2) ON CONFLICT (user_id, day_number) DO NOTHING',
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
    const current = await getReadingPreferences(userId);
    const next: ReadingPreferences = {
        readingRemindersEnabled: prefs.readingRemindersEnabled ?? current.readingRemindersEnabled,
        morningReminderHour: prefs.morningReminderHour === undefined ? current.morningReminderHour : prefs.morningReminderHour,
        eveningReminderHour: prefs.eveningReminderHour === undefined ? current.eveningReminderHour : prefs.eveningReminderHour,
    };
    await pool.query(
        `INSERT INTO user_reading_preferences (user_id, reading_reminders_enabled, morning_reminder_hour, evening_reminder_hour, updated_at)
         VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
         ON CONFLICT (user_id) DO UPDATE SET
           reading_reminders_enabled = EXCLUDED.reading_reminders_enabled,
           morning_reminder_hour = EXCLUDED.morning_reminder_hour,
           evening_reminder_hour = EXCLUDED.evening_reminder_hour,
           updated_at = CURRENT_TIMESTAMP`,
        [userId, next.readingRemindersEnabled, next.morningReminderHour, next.eveningReminderHour]
    );
    return next;
}
