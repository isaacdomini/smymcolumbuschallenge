import pool from '../db/pool.js';
import { getDailyReading } from './dailyReading.js';
import { sendPushToAudience } from './push.js';

export interface PushPayload {
    title: string;
    body: string;
    url?: string;
}

export const REFLECTION_FALLBACK: PushPayload = {
    title: 'Daily Reflection',
    body: "Take a few quiet minutes with today's reflection. Tap to read it.",
    url: '/',
};

const stripBidi = (s: string) => s.replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim();

function parseBlocks(content: any): any[] {
    let blocks = content;
    if (typeof blocks === 'string') {
        try { blocks = JSON.parse(blocks); } catch { return []; }
    }
    return Array.isArray(blocks) ? blocks : [];
}

/** Pick a short title for a daily message: a long_text block title, else the verse reference. */
export function reflectionTitleFromContent(content: any): { title: string | null; longTextTitle: string | null } {
    const blocks = parseBlocks(content);
    const longText = blocks.find(b => b && b.type === 'long_text' && typeof b.title === 'string' && b.title.trim());
    if (longText) {
        const t = stripBidi(longText.title);
        return { title: t, longTextTitle: t };
    }
    const verse = blocks.find(b => b && b.type === 'verse' && typeof b.reference === 'string' && b.reference.trim());
    if (verse) return { title: stripBidi(verse.reference), longTextTitle: null };
    return { title: null, longTextTitle: null };
}

/** Today's reflection payload: daily message first, then the Bible in a Year reading, then a warm fallback. */
export function buildReflectionReminderPayload(
    todayStr: string,
    messageContent: any | null,
    reading: { day: number; readings?: { label?: { en?: string } }[] } | null
): PushPayload {
    if (messageContent != null) {
        const { title, longTextTitle } = reflectionTitleFromContent(messageContent);
        const url = longTextTitle
            ? `/message-viewer?date=${encodeURIComponent(todayStr)}&title=${encodeURIComponent(longTextTitle)}`
            : '/';
        return {
            title: 'Daily Reflection',
            body: title
                ? `Today's reflection: ${title}. Tap to read it.`
                : "Today's reflection is ready. Take a few quiet minutes to read it.",
            url,
        };
    }

    if (reading && Array.isArray(reading.readings) && reading.readings.length > 0) {
        const labels = reading.readings.map(r => r?.label?.en).filter((l): l is string => !!l);
        const summary = labels.slice(0, 3).join(', ');
        return {
            title: 'Daily Reflection',
            body: summary
                ? `Today's Bible in a Year reading (Day ${reading.day}): ${summary}. Tap to read it.`
                : `Today's Bible in a Year reading (Day ${reading.day}) is ready. Tap to read it.`,
            url: '/',
        };
    }

    return { ...REFLECTION_FALLBACK };
}

export async function getReflectionReminderPayload(now: Date = new Date()): Promise<PushPayload> {
    const todayStr = now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

    let messageContent: any | null = null;
    try {
        const result = await pool.query(
            `SELECT content FROM daily_messages WHERE date = $1 ORDER BY (group_id = 'default') DESC NULLS LAST LIMIT 1`,
            [todayStr]
        );
        if (result.rows.length > 0) messageContent = result.rows[0].content;
    } catch (err) {
        console.error('[ReflectionReminder] Failed to load daily message:', err);
    }

    let reading: any = null;
    if (messageContent == null) {
        try {
            reading = getDailyReading(null, now);
        } catch (err) {
            console.error('[ReflectionReminder] Failed to load daily reading:', err);
        }
    }

    return buildReflectionReminderPayload(todayStr, messageContent, reading);
}

/** Send the daily reflection reminder to every subscribed device (logged-in users and guests). */
export const runDailyReflectionReminderJob = async () => {
    console.log('[ReflectionReminder] Running daily reflection reminder job...');
    const payload = await getReflectionReminderPayload();
    const devices = await sendPushToAudience('all', payload);
    console.log(`[ReflectionReminder] Sent to ${devices} device(s): ${payload.body}`);
    return { devicesNotified: devices, title: payload.title, body: payload.body, url: payload.url };
};
