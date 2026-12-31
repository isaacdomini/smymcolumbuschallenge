import { getDailyReading, PLAN_TIME_ZONE, PLAN_START, resolveTimeZone, todayInPlanZone } from './dailyReading.js';
import { computeReadingStreaks, ReadingCompletionRecord } from './readingStreaks.js';

export interface PushPayload {
    title: string;
    body: string;
    url?: string;
    type?: string;
}

export const READING_REMINDER_TITLE = 'Bible in a Year';
export const READING_REMINDER_TYPE = 'reading_reminder';
export const GUEST_REMINDER_HOUR = 5;

/** Latest local hour at which a failed reminder is retried. */
export const REMINDER_RETRY_UNTIL_HOUR = 22;

export const readingPageUrl = (day: number) => `/bible-in-a-year/${day}`;

export const REFLECTION_FALLBACK: PushPayload = {
    title: READING_REMINDER_TITLE,
    body: "Take a few minutes to read today's Bible in a Year reading and reflection.",
    url: '/bible-in-a-year/today',
    type: READING_REMINDER_TYPE,
};

export interface ReadingLike {
    day: number;
    is_preview?: boolean;
    readings?: { label?: { en?: string } }[];
}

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
            type: READING_REMINDER_TYPE,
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
            type: READING_REMINDER_TYPE,
        };
    }
    return {
        ...REFLECTION_FALLBACK,
        body: `${streakPrefix}${REFLECTION_FALLBACK.body}`,
    };
}

/**
 * True while the Bible in a Year plan hasn't started yet (before Jan 1, 2027 in the given time zone).
 * Before the start date getDailyReading returns Day 1 as a preview, which shouldn't trigger reminders.
 * Falls back to the calendar date if the reading itself couldn't be loaded.
 */
export function isBeforePlanStart(
    reading: { is_preview?: boolean } | null | undefined,
    now: Date = new Date(),
    timeZone: string = PLAN_TIME_ZONE
): boolean {
    if (reading && typeof reading.is_preview === 'boolean') return reading.is_preview;
    return todayInPlanZone(now, timeZone) < PLAN_START;
}

export function hourInPlanZone(now: Date = new Date(), timeZone: string = PLAN_TIME_ZONE): number {
    const h = new Intl.DateTimeFormat('en-US', {
        timeZone: resolveTimeZone(timeZone),
        hour: 'numeric',
        hourCycle: 'h23',
    }).format(now);
    return Number(h) % 24;
}

/** A slot is due at its hour, and again on later hourly runs the same day (until 10 PM local) if it wasn't delivered. */
export function isSlotDue(slotHour: number, currentHour: number): boolean {
    if (currentHour === slotHour) return true;
    return currentHour > slotHour && currentHour <= Math.max(slotHour, REMINDER_RETRY_UNTIL_HOUR);
}

export interface UserReminderSchedule {
    timeZone: string;
    date: string;
    hour: number;
    beforePlanStart: boolean;
    day: number | null;
    reading: any;
    morningDue: boolean;
    eveningDue: boolean;
}

/**
 * Evaluate a user's local reading reminder schedule (no DB or push side effects).
 */
export function evaluateUserReminderSchedule(params: {
    timeZone?: string | null;
    now: Date;
    enabled: boolean;
    morningHour: number | null;
    eveningHour: number | null;
    completedDays: Set<number> | number[];
    reading?: any;
}): UserReminderSchedule {
    const userTz = resolveTimeZone(params.timeZone);
    const userDate = todayInPlanZone(params.now, userTz);
    const userHour = hourInPlanZone(params.now, userTz);
    const userReading = params.reading !== undefined ? params.reading : (() => {
        try {
            return getDailyReading(null, params.now, userTz);
        } catch (err) {
            console.error('[ReadingReminder] Failed to load Bible in a Year reading:', err);
            return null;
        }
    })();
    const beforePlanStart = isBeforePlanStart(userReading, params.now, userTz);
    const day: number | null = userReading?.day ?? null;
    if (!params.enabled || beforePlanStart) {
        return {
            timeZone: userTz,
            date: userDate,
            hour: userHour,
            beforePlanStart,
            day,
            reading: userReading,
            morningDue: false,
            eveningDue: false,
        };
    }
    const completedSet = params.completedDays instanceof Set ? params.completedDays : new Set(params.completedDays);
    const completedToday = day !== null && completedSet.has(day);
    const morningDue = params.morningHour !== null && isSlotDue(Number(params.morningHour), userHour) && !completedToday;
    const eveningDue = params.eveningHour !== null && isSlotDue(Number(params.eveningHour), userHour) && !completedToday;
    return {
        timeZone: userTz,
        date: userDate,
        hour: userHour,
        beforePlanStart: false,
        day,
        reading: userReading,
        morningDue,
        eveningDue,
    };
}

/**
 * Compute a user's local streak and corresponding evening reminder payload (pure).
 */
export function evaluateUserEveningStreakReminder(params: {
    timeZone?: string | null;
    now: Date;
    completions: ReadingCompletionRecord[];
    reading?: any;
}): { timeZone: string; currentStreak: number; payload: PushPayload } {
    const userTz = resolveTimeZone(params.timeZone);
    const userReading = params.reading !== undefined ? params.reading : getDailyReading(null, params.now, userTz);
    const streak = computeReadingStreaks(params.completions, { now: params.now, timeZone: userTz });
    return {
        timeZone: userTz,
        currentStreak: streak.currentStreak,
        payload: buildEveningReminderPayload(userReading, streak.currentStreak),
    };
}
