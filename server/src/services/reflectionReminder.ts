import pool from '../db/pool.js';
import { getDailyReading, todayInPlanZone } from './dailyReading.js';
import { sendPushToAudience, sendPushNotification } from './push.js';

export interface PushPayload {
    title: string;
    body: string;
    url?: string;
}

export const READING_REMINDER_TITLE = 'Bible in a Year';
export const GUEST_REMINDER_HOUR = 7;

export const readingPageUrl = (day: number) => `/bible-in-a-year/${day}`;

export const REFLECTION_FALLBACK: PushPayload = {
    title: READING_REMINDER_TITLE,
    body: "Take a few minutes to read today's Bible in a Year reading and reflection.",
    url: '/bible-in-a-year',
};

interface ReadingLike { day: number; readings?: { label?: { en?: string } }[] }

function readingSummary(reading: ReadingLike): string {
    const labels = (reading.readings ?? []).map(r => r?.label?.en).filter((l): l is string => !!l);
    return labels.slice(0, 3).join(', ');
}

/** Morning / guest / manual reminder for the Bible in a Year reading of the day. Opens the full reading page. */
export function buildReflectionReminderPayload(reading: ReadingLike | null): PushPayload {
    if (reading && Array.isArray(reading.readings) && reading.readings.length > 0) {
        const summary = readingSummary(reading);
        return {
            title: READING_REMINDER_TITLE,
            body: summary
                ? `Today's Bible in a Year reading (Day ${reading.day}): ${summary}. Tap to read it.`
                : `Today's Bible in a Year reading (Day ${reading.day}) is ready. Tap to read and reflect.`,
            url: readingPageUrl(reading.day),
        };
    }
    return { ...REFLECTION_FALLBACK };
}

/** Evening catch-up reminder, only sent when today's reading isn't marked done. */
export function buildEveningReminderPayload(reading: ReadingLike | null): PushPayload {
    if (reading && Array.isArray(reading.readings) && reading.readings.length > 0) {
        const summary = readingSummary(reading);
        return {
            title: READING_REMINDER_TITLE,
            body: summary
                ? `Still time for today's Bible in a Year reading (Day ${reading.day}): ${summary}.`
                : `Still time for today's Bible in a Year reading (Day ${reading.day}).`,
            url: readingPageUrl(reading.day),
        };
    }
    return { ...REFLECTION_FALLBACK };
}

export async function getReflectionReminderPayload(now: Date = new Date()): Promise<PushPayload> {
    let reading: any = null;
    try {
        reading = getDailyReading(null, now);
    } catch (err) {
        console.error('[ReadingReminder] Failed to load Bible in a Year reading:', err);
    }
    return buildReflectionReminderPayload(reading);
}

/** Manual admin trigger: send today's Bible in a Year reading reminder to every subscribed device. */
export const runDailyReflectionReminderJob = async () => {
    console.log('[ReadingReminder] Manual Bible in a Year reading reminder...');
    const payload = await getReflectionReminderPayload();
    const devices = await sendPushToAudience('all', payload);
    console.log(`[ReadingReminder] Sent to ${devices} device(s): ${payload.body}`);
    return { devicesNotified: devices, title: payload.title, body: payload.body, url: payload.url };
};

export function hourInPlanZone(now: Date = new Date()): number {
    const h = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(now);
    return Number(h) % 24;
}

/** Record a dispatch; returns false if this slot was already sent for that date. */
async function claimDispatch(userId: string | null, readingDate: string, slot: 'morning' | 'evening' | 'guest'): Promise<boolean> {
    const result = await pool.query(
        `INSERT INTO reading_reminder_dispatches (user_id, reading_date, slot)
         VALUES ($1, $2, $3)
         ON CONFLICT ((COALESCE(user_id, '__guest__')), reading_date, slot) DO NOTHING
         RETURNING id`,
        [userId, readingDate, slot]
    );
    return (result.rowCount ?? 0) > 0;
}

export interface HourlyReminderResult {
    date: string;
    hour: number;
    day: number | null;
    morningSent: number;
    eveningSent: number;
    guestSent: boolean;
}

/**
 * Runs hourly (top of the hour, ET).
 * - Logged-in users with push subscriptions: morning reminder at their morning hour (default 7),
 *   evening catch-up at their evening hour (default 19) only if today's reading isn't marked done.
 * - Guests: one reminder at 7 AM ET.
 * Dispatches are logged so restarts never double-send a slot on the same day.
 */
export const runHourlyReadingReminderJob = async (now: Date = new Date()): Promise<HourlyReminderResult> => {
    const date = todayInPlanZone(now);
    const hour = hourInPlanZone(now);
    const result: HourlyReminderResult = { date, hour, day: null, morningSent: 0, eveningSent: 0, guestSent: false };

    let reading: any = null;
    try {
        reading = getDailyReading(null, now);
    } catch (err) {
        console.error('[ReadingReminder] Failed to load Bible in a Year reading:', err);
    }
    const day: number | null = reading?.day ?? null;
    result.day = day;

    const morningPayload = buildReflectionReminderPayload(reading);
    const eveningPayload = buildEveningReminderPayload(reading);

    // Logged-in users who have at least one push subscription
    const users = await pool.query(
        `SELECT DISTINCT ps.user_id,
                COALESCE(p.reading_reminders_enabled, true) AS enabled,
                CASE WHEN p.user_id IS NULL THEN 7 ELSE p.morning_reminder_hour END AS morning_hour,
                CASE WHEN p.user_id IS NULL THEN 19 ELSE p.evening_reminder_hour END AS evening_hour,
                CASE WHEN $1::int IS NULL THEN false ELSE EXISTS (
                    SELECT 1 FROM bible_reading_completions c WHERE c.user_id = ps.user_id AND c.day_number = $1::int
                ) END AS completed_today
         FROM push_subscriptions ps
         LEFT JOIN user_reading_preferences p ON p.user_id = ps.user_id
         WHERE ps.user_id IS NOT NULL`,
        [day]
    );

    for (const u of users.rows) {
        if (!u.enabled) continue;
        try {
            if (u.morning_hour !== null && Number(u.morning_hour) === hour && !u.completed_today) {
                if (await claimDispatch(u.user_id, date, 'morning')) {
                    await sendPushNotification(u.user_id, morningPayload);
                    result.morningSent++;
                }
            }
            if (u.evening_hour !== null && Number(u.evening_hour) === hour && !u.completed_today) {
                if (await claimDispatch(u.user_id, date, 'evening')) {
                    await sendPushNotification(u.user_id, eveningPayload);
                    result.eveningSent++;
                }
            }
        } catch (err) {
            console.error(`[ReadingReminder] Failed for user ${u.user_id}:`, err);
        }
    }

    // Guests at 7 AM ET
    if (hour === GUEST_REMINDER_HOUR) {
        const guests = await pool.query('SELECT 1 FROM push_subscriptions WHERE user_id IS NULL LIMIT 1');
        if ((guests.rowCount ?? 0) > 0 && await claimDispatch(null, date, 'guest')) {
            await sendPushToAudience('guests', morningPayload);
            result.guestSent = true;
        }
    }

    if (result.morningSent || result.eveningSent || result.guestSent) {
        console.log(`[ReadingReminder] ${date} ${hour}:00 ET — morning: ${result.morningSent}, evening: ${result.eveningSent}, guests: ${result.guestSent ? 'sent' : 'no'}`);
    }
    return result;
};
