import pool from '../db/pool.js';
import { getDailyReading, todayInPlanZone, PLAN_TIME_ZONE, resolveTimeZone } from './dailyReading.js';
import { sendPushToSubscriptionRows, PushDeliveryResult, PushSubscriptionRow } from './push.js';
import { getUserCompletions } from './bibleReadingProgress.js';
import { currentCycleYear } from './readingStreaks.js';
import {
    type PushPayload,
    READING_REMINDER_TITLE,
    READING_REMINDER_TYPE,
    GUEST_REMINDER_HOUR,
    REMINDER_RETRY_UNTIL_HOUR,
    readingPageUrl,
    REFLECTION_FALLBACK,
    buildReflectionReminderPayload,
    buildEveningReminderPayload,
    isBeforePlanStart,
    hourInPlanZone,
    isSlotDue,
    evaluateUserReminderSchedule,
    evaluateUserEveningStreakReminder,
} from './readingReminderSchedule.js';

export type { PushPayload };
export {
    READING_REMINDER_TITLE,
    READING_REMINDER_TYPE,
    GUEST_REMINDER_HOUR,
    REMINDER_RETRY_UNTIL_HOUR,
    readingPageUrl,
    REFLECTION_FALLBACK,
    buildReflectionReminderPayload,
    buildEveningReminderPayload,
    isBeforePlanStart,
    hourInPlanZone,
    isSlotDue,
    evaluateUserReminderSchedule,
    evaluateUserEveningStreakReminder,
};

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
        console.log('[ReadingReminder] ' + todayInPlanZone(now) + ' is before the Bible in a Year start; skipping manual reading reminder.');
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
 * Runs hourly (top of the hour).
 * - Logged-in users with push subscriptions: evaluated in their own local device time zone
 *   (falling back to ET only if they have never synced a zone). Morning reminder at their
 *   morning hour (default 5), evening catch-up at their evening hour (default 19) only if
 *   today's local reading isn't marked done.
 * - Guests: one reminder at 5 AM ET.
 * Dispatches are logged per user's local reading date so restarts never double-send a slot on the same day.
 */
export const runHourlyReadingReminderJob = async (now: Date = new Date()): Promise<HourlyReminderResult> => {
    const date = todayInPlanZone(now);
    const hour = hourInPlanZone(now);
    const result: HourlyReminderResult = { date, hour, day: null, morningSent: 0, eveningSent: 0, guestSent: false };

    const readingByZone = new Map<string, any>();
    const getReadingForZone = (tz: string) => {
        if (!readingByZone.has(tz)) {
            try {
                readingByZone.set(tz, getDailyReading(null, now, tz));
            } catch (err) {
                console.error(`[ReadingReminder] Failed to load Bible in a Year reading for ${tz}:`, err);
                readingByZone.set(tz, null);
            }
        }
        return readingByZone.get(tz);
    };

    const guestReading = getReadingForZone(PLAN_TIME_ZONE);
    const guestBeforePlanStart = isBeforePlanStart(guestReading, now, PLAN_TIME_ZONE);
    result.day = guestBeforePlanStart ? null : (guestReading?.day ?? null);

    // Logged-in users who have at least one push subscription
    const users = await pool.query(
        `SELECT DISTINCT ps.user_id,
                COALESCE(p.reading_reminders_enabled, true) AS enabled,
                CASE WHEN p.user_id IS NULL THEN 5 ELSE p.morning_reminder_hour END AS morning_hour,
                CASE WHEN p.user_id IS NULL THEN 19 ELSE p.evening_reminder_hour END AS evening_hour,
                p.time_zone
         FROM push_subscriptions ps
         LEFT JOIN user_reading_preferences p ON p.user_id = ps.user_id
         WHERE ps.user_id IS NOT NULL`
    );

    for (const u of users.rows) {
        if (!u.enabled) continue;
        try {
            const userTz = resolveTimeZone(u.time_zone);
            const userReading = getReadingForZone(userTz);
            const schedule = evaluateUserReminderSchedule({
                timeZone: userTz,
                now,
                enabled: !!u.enabled,
                morningHour: u.morning_hour === null ? null : Number(u.morning_hour),
                eveningHour: u.evening_hour === null ? null : Number(u.evening_hour),
                completedDays: [],
                reading: userReading,
            });
            if (schedule.beforePlanStart || (!schedule.morningDue && !schedule.eveningDue)) continue;

            // Only this user's devices that don't schedule their own local reminders.
            const devices = await pool.query(
                `SELECT * FROM push_subscriptions WHERE user_id = $1 AND ${NOT_HANDLED_LOCALLY_SQL} ORDER BY id`,
                [u.user_id]
            );
            const targets = devices.rows as PushSubscriptionRow[];
            if (targets.length === 0) continue;

            let completions: Awaited<ReturnType<typeof getUserCompletions>> | null = null;
            let completedToday = false;
            const userCycleYear = currentCycleYear(now, schedule.timeZone);
            if (schedule.day !== null) {
                if (schedule.eveningDue) {
                    completions = await getUserCompletions(u.user_id);
                    completedToday = completions.some(
                        c => c.dayNumber === schedule.day && c.cycleYear === userCycleYear
                    );
                } else {
                    const exists = await pool.query(
                        `SELECT 1 FROM bible_reading_completions WHERE user_id = $1 AND day_number = $2 AND cycle_year = $3 LIMIT 1`,
                        [u.user_id, schedule.day, userCycleYear]
                    );
                    completedToday = (exists.rowCount ?? 0) > 0;
                }
            }
            if (completedToday) continue;

            const userMorningPayload = buildReflectionReminderPayload(schedule.reading);
            if (schedule.morningDue) {
                if (await claimDispatch(u.user_id, schedule.date, 'morning')) {
                    if (await deliver(u.user_id, schedule.date, 'morning', () => sendPushToSubscriptionRows(targets, userMorningPayload))) {
                        result.morningSent++;
                    }
                }
            }
            if (schedule.eveningDue) {
                if (await claimDispatch(u.user_id, schedule.date, 'evening')) {
                    let eveningPayload = buildEveningReminderPayload(schedule.reading);
                    try {
                        const userCompletions = completions ?? await getUserCompletions(u.user_id);
                        eveningPayload = evaluateUserEveningStreakReminder({
                            timeZone: schedule.timeZone,
                            now,
                            completions: userCompletions,
                            reading: schedule.reading,
                        }).payload;
                    } catch (streakErr) {
                        console.warn(`[ReadingReminder] Could not compute streak for user ${u.user_id}; using standard evening text.`, streakErr);
                    }
                    if (await deliver(u.user_id, schedule.date, 'evening', () => sendPushToSubscriptionRows(targets, eveningPayload))) {
                        result.eveningSent++;
                    }
                }
            }
        } catch (err) {
            console.error(`[ReadingReminder] Failed for user ${u.user_id}:`, err);
        }
    }

    // Guests at 5 AM ET, claimed per guest subscription so each one can be retried on its own.
    if (!guestBeforePlanStart && isSlotDue(GUEST_REMINDER_HOUR, hour)) {
        const guestPayload = buildReflectionReminderPayload(guestReading);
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
                        if (await deliver(null, date, 'guest', () => sendPushToSubscriptionRows([guest], guestPayload), recipientKey)) {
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
