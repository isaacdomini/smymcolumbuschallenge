import { getDailyReading } from './dailyReading.js';
import { sendPushToAudience } from './push.js';

export interface PushPayload {
    title: string;
    body: string;
    url?: string;
}

export const READING_REMINDER_TITLE = 'Bible in a Year';

export const REFLECTION_FALLBACK: PushPayload = {
    title: READING_REMINDER_TITLE,
    body: "Take a few minutes to read today's Bible in a Year reading and reflection.",
    url: '/',
};

/** Build the 8 AM reminder from the Bible in a Year reading for the day. Always opens the home page. */
export function buildReflectionReminderPayload(
    reading: { day: number; readings?: { label?: { en?: string } }[] } | null
): PushPayload {
    if (reading && Array.isArray(reading.readings) && reading.readings.length > 0) {
        const labels = reading.readings.map(r => r?.label?.en).filter((l): l is string => !!l);
        const summary = labels.slice(0, 3).join(', ');
        return {
            title: READING_REMINDER_TITLE,
            body: summary
                ? `Today's Bible in a Year reading (Day ${reading.day}): ${summary}. Tap to read it.`
                : `Today's Bible in a Year reading (Day ${reading.day}) is ready. Tap to read and reflect.`,
            url: '/',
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

/** Send the daily Bible in a Year reading reminder to every subscribed device (logged-in users and guests). */
export const runDailyReflectionReminderJob = async () => {
    console.log('[ReadingReminder] Running daily Bible in a Year reading reminder job...');
    const payload = await getReflectionReminderPayload();
    const devices = await sendPushToAudience('all', payload);
    console.log(`[ReadingReminder] Sent to ${devices} device(s): ${payload.body}`);
    return { devicesNotified: devices, title: payload.title, body: payload.body, url: payload.url };
};
