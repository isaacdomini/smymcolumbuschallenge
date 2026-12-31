import pool from '../db/pool.js';
import { getDailyReading, todayInPlanZone, PLAN_START, PLAN_TIME_ZONE } from './dailyReading.js';
import { sendPushToSubscriptionRows, PushDeliveryResult, PushSubscriptionRow } from './push.js';
import { getUserCompletions } from './bibleReadingProgress.js';
import { computeReadingStreaks } from './readingStreaks.js';

/**
 * Devices on a recent native build schedule their own local reading reminders.
 * Skip them for reading reminders only; once the device's local schedule has run out,
 * server push resumes as a safety net. Broadcasts and other reminders ignore this.
 */
// Devices on newer builds report when their local schedule runs out (local_reminders_until).
// Devices that haven't reported one yet fall back to 28 days since their last sync.
export const NOT_HANDLED_LOCALLY_SQL = `NOT (handles_local_reminders = true AND (
    local_reminders_until > NOW()
    OR (local_reminders_until IS NULL AND updated_at > NOW() - INTERVAL '28 days')
))`;

export interface PushPayload {
    title: string;
    body: string;
    url?: string;
}

export const READING_REMINDER_TITLE = 'Bible in a Year';
export const GUEST_REMINDER_HOUR = 5;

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
export function buildEveningReminderPayload(reading: ReadingLike | null, currentStreak: number = 0): PushPayload {
    const streakPrefix = currentStreak > 0 ? `Don't lose your ${currentStreak}-day streak! ` : '';
    if (reading && Array.isArray(reading.readings) && reading.readings.length > 0) {
        const summary = readingSummary(reading);
        return {
            title: READING_REMINDER_TITLE,
            body: summary
                ? `${streakPrefix}Still time for today's Bible in a Year reading (Day ${reading.day}): ${summary}.`
                : `${streakPrefix}Still time for today's Bible in a Year reading (Day ${reading.day}).`,
            url: readingPageUrl(reading.day),
        };
    }
    return {
        ...REFLECTION_FALLBACK,
        body: `${streakPrefix}${REFLECTION_FALLBACK.body}`,
    };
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
export const runDailyReflectionReminderJob = async (now: Date = new Date()) => {
    console.log('[ReadingReminder] Manual Bible in a Year reading reminder...');
    let reading: any = null;
    try {
        reading = getDailyReading(null, now);
    } catch (err) {
        console.error('[ReadingReminder] Failed to load Bible in a Year reading:', err);
    }
    if (isBeforePlanStart(reading, now)) {
        console.log('[ReadingReminder] ' + todayInPlanZone(now) + ' is before the Bible in a Year start (' + PLAN_START + '); skipping manual reading reminder.');
        return {
            skipped: true,
            reason: 'before_plan_start',
            devicesNotified: 0,
            devicesTargeted: 0,
            devicesFailed: 0,
        };
    }
    const payload = buildReflectionReminderPayload(reading);
    const rows = await pool.query(`SELECT * FROM push_subscriptions WHERE ${NOT_HANDLED_LOCALLY_SQL} ORDER BY id`);
    const delivery = await sendPushToSubscriptionRows(rows.rows as PushSubscriptionRow[], payload);
    const failed = delivery.retryableFailures + delivery.permanentFailures;
    console.log(`[ReadingReminder] Sent to ${delivery.delivered} of ${delivery.targeted} device(s), ${failed} failed: ${payload.body}`);
    return {
        devicesNotified: delivery.delivered,
        devicesTargeted: delivery.targeted,
        devicesFailed: failed,
        title: payload.title,
        body: payload.body,
        url: payload.url,
    };
};

/**
 * True while the Bible in a Year plan hasn't started yet (before Jan 1, 2027 in ET).
 * Before the start date getDailyReading returns Day 1 as a preview, which shouldn't trigger reminders.
 * Falls back to the calendar date if the reading itself couldn't be loaded.
 */
export function isBeforePlanStart(reading: { is_preview?: boolean } | null | undefined, now: Date = new Date()): boolean {
    if (reading && typeof reading.is_preview === 'boolean') return reading.is_preview;
    return todayInPlanZone(now) < PLAN_START;
}

export function hourInPlanZone(now: Date = new Date()): number {
    const h = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(now);
    return Number(h) % 24;
}

/** Record a dispatch; returns false if this slot was already sent for that date (and guest subscription). */
async function claimDispatch(userId: string | null, readingDate: string, slot: 'morning' | 'evening' | 'guest', recipientKey: string | null = null): Promise<boolean> {
    const result = await pool.query(
        `INSERT INTO reading_reminder_dispatches (user_id, reading_date, slot, recipient_key)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT ((COALESCE(user_id, '__guest__')), (COALESCE(recipient_key, '')), reading_date, slot) DO NOTHING
         RETURNING id`,
        [userId, readingDate, slot, recipientKey]
    );
    return (result.rowCount ?? 0) > 0;
}

async function releaseDispatch(userId: string | null, readingDate: string, slot: 'morning' | 'evening' | 'guest', recipientKey: string | null = null): Promise<void> {
    await pool.query(
        `DELETE FROM reading_reminder_dispatches
         WHERE COALESCE(user_id, '__guest__') = COALESCE($1, '__guest__')
           AND COALESCE(recipient_key, '') = COALESCE($4, '')
           AND reading_date = $2 AND slot = $3`,
        [userId, readingDate, slot, recipientKey]
    );
}

/**
 * Delivered if at least one device got it. If nothing was delivered and at least one failure
 * was transient, the reminder should be retried. No subscriptions, or only dead tokens, is final.
 */
export function shouldRetryDelivery(r: PushDeliveryResult): boolean {
    return r.delivered === 0 && r.retryableFailures > 0;
}

/** Latest hour (ET) at which a failed reminder is retried. */
export const REMINDER_RETRY_UNTIL_HOUR = 22;

/** A slot is due at its hour, and again on later hourly runs the same day (until 10 PM ET) if it wasn't delivered. */
export function isSlotDue(slotHour: number, currentHour: number): boolean {
    if (currentHour === slotHour) return true;
    return currentHour > slotHour && currentHour <= Math.max(slotHour, REMINDER_RETRY_UNTIL_HOUR);
}

/**
 * Send after claiming the dispatch. Keeps the dispatch row when delivered (or when nothing can be
 * delivered), and removes it when delivery failed transiently so a later hourly run retries.
 * Returns true only if at least one device received the notification.
 */
async function deliver(
    userId: string | null,
    date: string,
    slot: 'morning' | 'evening' | 'guest',
    send: () => Promise<PushDeliveryResult>,
    recipientKey: string | null = null
): Promise<boolean> {
    let outcome: PushDeliveryResult;
    try {
        outcome = await send();
    } catch (err) {
        console.error(`[ReadingReminder] Delivery error for ${userId ?? 'guests'} (${slot}), will retry:`, err);
        await releaseDispatch(userId, date, slot, recipientKey);
        return false;
    }
    if (shouldRetryDelivery(outcome)) {
        console.warn(`[ReadingReminder] No delivery for ${userId ?? 'guests'} (${slot}); ${outcome.retryableFailures} transient failure(s), will retry.`);
        await releaseDispatch(userId, date, slot, recipientKey);
        return false;
    }
    return outcome.delivered > 0;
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
 * - Logged-in users with push subscriptions: morning reminder at their morning hour (default 5),
 *   evening catch-up at their evening hour (default 19) only if today's reading isn't marked done.
 * - Guests: one reminder at 5 AM ET.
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
    if (isBeforePlanStart(reading, now)) {
        console.log('[ReadingReminder] ' + date + ' is before the Bible in a Year start (' + PLAN_START + '); skipping reading reminders.');
        return result;
    }
    const day: number | null = reading?.day ?? null;
    result.day = day;

    const morningPayload = buildReflectionReminderPayload(reading);
    const defaultEveningPayload = buildEveningReminderPayload(reading);

    // Logged-in users who have at least one push subscription
    const users = await pool.query(
        `SELECT DISTINCT ps.user_id,
                COALESCE(p.reading_reminders_enabled, true) AS enabled,
                CASE WHEN p.user_id IS NULL THEN 5 ELSE p.morning_reminder_hour END AS morning_hour,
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
            const morningDue = u.morning_hour !== null && isSlotDue(Number(u.morning_hour), hour) && !u.completed_today;
            const eveningDue = u.evening_hour !== null && isSlotDue(Number(u.evening_hour), hour) && !u.completed_today;
            if (!morningDue && !eveningDue) continue;
            // Only this user's devices that don't schedule their own local reminders.
            const devices = await pool.query(
                `SELECT * FROM push_subscriptions WHERE user_id = $1 AND ${NOT_HANDLED_LOCALLY_SQL} ORDER BY id`,
                [u.user_id]
            );
            const targets = devices.rows as PushSubscriptionRow[];
            if (targets.length === 0) continue;
            if (morningDue) {
                if (await claimDispatch(u.user_id, date, 'morning')) {
                    if (await deliver(u.user_id, date, 'morning', () => sendPushToSubscriptionRows(targets, morningPayload))) {
                        result.morningSent++;
                    }
                }
            }
            if (eveningDue) {
                if (await claimDispatch(u.user_id, date, 'evening')) {
                    let eveningPayload = defaultEveningPayload;
                    try {
                        const completions = await getUserCompletions(u.user_id);
                        const streak = computeReadingStreaks(completions, { now, timeZone: PLAN_TIME_ZONE });
                        if (streak.currentStreak > 0) {
                            eveningPayload = buildEveningReminderPayload(reading, streak.currentStreak);
                        }
                    } catch (streakErr) {
                        console.warn(`[ReadingReminder] Could not compute streak for user ${u.user_id}; using standard evening text.`, streakErr);
                    }
                    if (await deliver(u.user_id, date, 'evening', () => sendPushToSubscriptionRows(targets, eveningPayload))) {
                        result.eveningSent++;
                    }
                }
            }
        } catch (err) {
            console.error(`[ReadingReminder] Failed for user ${u.user_id}:`, err);
        }
    }

    // Guests at 5 AM ET, claimed per guest subscription so each one can be retried on its own.
    if (isSlotDue(GUEST_REMINDER_HOUR, hour)) {
        // Older deployments recorded one claim for all guests (recipient_key IS NULL).
        const legacy = await pool.query(
            `SELECT 1 FROM reading_reminder_dispatches
             WHERE user_id IS NULL AND recipient_key IS NULL AND reading_date = $1 AND slot = 'guest' LIMIT 1`,
            [date]
        );
        if ((legacy.rowCount ?? 0) === 0) {
            const guests = await pool.query(`SELECT * FROM push_subscriptions WHERE user_id IS NULL AND ${NOT_HANDLED_LOCALLY_SQL} ORDER BY id`);
            for (const guest of guests.rows as PushSubscriptionRow[]) {
                const recipientKey = `sub:${guest.id}`;
                try {
                    if (await claimDispatch(null, date, 'guest', recipientKey)) {
                        if (await deliver(null, date, 'guest', () => sendPushToSubscriptionRows([guest], morningPayload), recipientKey)) {
                            result.guestSent = true;
                        }
                    }
                } catch (err) {
                    console.error(`[ReadingReminder] Failed for guest subscription ${guest.id}:`, err);
                }
            }
        }
    }

    if (result.morningSent || result.eveningSent || result.guestSent) {
        console.log(`[ReadingReminder] ${date} ${hour}:00 ET — morning: ${result.morningSent}, evening: ${result.eveningSent}, guests: ${result.guestSent ? 'sent' : 'no'}`);
    }
    return result;
};
