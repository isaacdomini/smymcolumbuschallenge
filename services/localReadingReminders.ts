import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { apiFetch } from './api';
import { storage } from '../utils/storage';
import { getDeviceId, getPushAuthHeaders, enqueueDeviceWrite, getPushSessionEpoch } from '../hooks/pushDevice';
import { dismissStreakCountdown, syncStreakCountdown } from './streakCountdown';
import { withDeviceTimeZone } from '../components/dashboard/bibleReadingShared';
import {
  READING_REMINDER_TYPE,
  localDateString,
  planDayForLocalDate,
  resolveNotificationPath,
  todayReadingPath,
} from '../utils/notificationRoutes';

export { planDayForLocalDate };

// Native apps that ship @capacitor/local-notifications schedule Bible in a Year reading
// reminders on the device, in the device's local time. Web browsers and older app builds
// don't have the plugin and keep getting the server's push reminders.

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
const PLAN_START = '2027-01-01';
const TOTAL_DAYS = 365;
// Today plus the next 28 days. The server stops suppressing its own push reminders 28 days
// after the last sync, which can be late on day 28, so the schedule runs through day 28.
const WINDOW_DAYS = 29;
const GUEST_REMINDER_HOUR = 5;
const TITLES_KEY = 'biy-schedule-titles';
const FLAG_KEY = 'handles-local-reminders';
// ISO time when the last successfully scheduled local reminders run out.
const UNTIL_KEY = 'local-reminders-until';

// Reminder IDs: 20000000 + YYYYMMDD * 2 + (evening ? 1 : 0). Always within 20000000..219982463.
const ID_BASE = 20000000;
const ID_RANGE_END = 220000000;

type Slot = 'morning' | 'evening';
type Titles = Record<string, { en: string; ml: string }>;

export function isLocalReadingRemindersAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalNotifications');
  } catch {
    return false;
  }
}

function reminderId(dateStr: string, slot: Slot): number {
  return ID_BASE + Number(dateStr.replace(/-/g, '')) * 2 + (slot === 'evening' ? 1 : 0);
}

function isReminderId(id: number): boolean {
  return Number.isInteger(id) && id >= ID_BASE && id < ID_RANGE_END;
}

const localDateStr = localDateString;

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await storage.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function loadTitles(): Promise<Titles> {
  const cached = (await readJson<Titles>(TITLES_KEY)) ?? {};
  try {
    const res = await apiFetch(`${API_BASE_URL}/daily-reading/schedule-titles`);
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json.titles)) {
        const titles: Titles = {};
        for (const t of json.titles) {
          if (t && Number.isInteger(t.day)) titles[String(t.day)] = { en: t.en || '', ml: t.ml || '' };
        }
        try { await storage.set(TITLES_KEY, JSON.stringify(titles)); } catch { }
        return titles;
      }
    }
  } catch { }
  return cached;
}

function storedLang(): 'en' | 'ml' {
  try {
    return localStorage.getItem('smym-biy-language') === 'ml' ? 'ml' : 'en';
  } catch {
    return 'en';
  }
}

interface ScheduleInputs {
  loggedIn: boolean;
  enabled: boolean;
  morningHour: number | null;
  eveningHour: number | null;
  completedDays: Set<number>;
  currentStreak: number;
  streakActiveToday: boolean;
}

async function authToken(): Promise<string | null> {
  try { return await storage.get('token'); } catch { return null; }
}

interface Session { epoch: number; token: string | null }

async function currentSession(): Promise<Session> {
  return { epoch: getPushSessionEpoch(), token: await authToken() };
}

/** False once the user logged out or a different account logged in since the session was captured. */
async function isSameSession(session: Session): Promise<boolean> {
  if (session.epoch !== getPushSessionEpoch()) return false;
  return (await authToken()) === session.token;
}

async function loadInputs(): Promise<ScheduleInputs> {
  const token = await authToken();
  if (!token) {
    return { loggedIn: false, enabled: true, morningHour: GUEST_REMINDER_HOUR, eveningHour: null, completedDays: new Set(), currentStreak: 0, streakActiveToday: false };
  }
  const res = await apiFetch(withDeviceTimeZone(`${API_BASE_URL}/bible-reading/progress`), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401 || res.status === 403) {
    return { loggedIn: false, enabled: true, morningHour: GUEST_REMINDER_HOUR, eveningHour: null, completedDays: new Set(), currentStreak: 0, streakActiveToday: false };
  }
  if (!res.ok) throw new Error(`progress HTTP ${res.status}`);
  const json = await res.json();
  const prefs = json.preferences ?? {};
  return {
    loggedIn: true,
    enabled: prefs.readingRemindersEnabled !== false,
    morningHour: prefs.morningReminderHour === undefined ? 5 : prefs.morningReminderHour,
    eveningHour: prefs.eveningReminderHour === undefined ? 19 : prefs.eveningReminderHour,
    completedDays: new Set<number>(Array.isArray(json.completedDays) ? json.completedDays : []),
    currentStreak: typeof json.currentStreak === 'number' ? json.currentStreak : 0,
    streakActiveToday: json.streakActiveToday === true,
  };
}

/** Keep the native countdown aligned with this session, and clear it if logout won the race. */
async function syncCountdownForSession(session: Session, inputs: ScheduleInputs, now: Date): Promise<void> {
  const todayDay = planDayForLocalDate(localDateStr(now));
  if (inputs.loggedIn) {
    await syncStreakCountdown({
      streak: inputs.currentStreak,
      dayNumber: todayDay,
      readingRemindersEnabled: inputs.enabled,
      eveningReminderHour: inputs.eveningHour,
      todayCompleted: inputs.streakActiveToday || inputs.completedDays.has(todayDay),
      now,
    });
  } else {
    await dismissStreakCountdown();
  }
  if (!(await isSameSession(session))) {
    await dismissStreakCountdown();
  }
}

/**
 * When the schedule built at `now` runs out: local midnight at the end of the last day in the
 * window (today + 28 days). The server uses this, not subscription activity, to decide when to
 * resume its own push reminders for this device.
 */
function scheduleCoverageEnd(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + WINDOW_DAYS, 0, 0, 0, 0);
}

async function cancelScheduledReminders(): Promise<void> {
  const pending = await LocalNotifications.getPending();
  const ours = (pending.notifications ?? []).filter(n => isReminderId(Number(n.id))).map(n => ({ id: Number(n.id) }));
  if (ours.length > 0) await LocalNotifications.cancel({ notifications: ours });
}

function buildNotifications(inputs: ScheduleInputs, titles: Titles, now: Date) {
  const lang = storedLang();
  const notifications: any[] = [];
  if (!inputs.enabled) return notifications;

  const slots: { slot: Slot; hour: number | null }[] = inputs.loggedIn
    ? [{ slot: 'morning', hour: inputs.morningHour }, { slot: 'evening', hour: inputs.eveningHour }]
    : [{ slot: 'morning', hour: GUEST_REMINDER_HOUR }];

  const currentCycle = Math.max(Number(PLAN_START.slice(0, 4)), Number(localDateStr(now).slice(0, 4)));
  for (let offset = 0; offset < WINDOW_DAYS; offset++) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const dateStr = localDateStr(date);
    // Dates before the plan starts only preview Day 1, so don't schedule reminders for them.
    // Jan 1, 2027 and later dates inside the window are still scheduled.
    if (dateStr < PLAN_START) continue;
    const day = planDayForLocalDate(dateStr);
    const targetCycle = Math.max(Number(PLAN_START.slice(0, 4)), Number(dateStr.slice(0, 4)));
    if (inputs.loggedIn && targetCycle === currentCycle && inputs.completedDays.has(day)) continue;
    const summary = titles[String(day)]?.[lang] || '';

    for (const { slot, hour } of slots) {
      if (hour === null || !Number.isInteger(hour) || hour < 0 || hour > 23) continue;
      const at = new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour, 0, 0, 0);
      if (at.getTime() <= now.getTime()) continue;
      // Local notifications are static at schedule time. For today (offset 0) we know the
      // live streak; for tomorrow (offset 1) it only remains guaranteed if today is already done.
      // Further-out days cannot know ahead of time whether intervening days will be completed.
      const streakApplies =
        slot === 'evening' &&
        inputs.currentStreak > 0 &&
        (offset === 0 || (offset === 1 && inputs.streakActiveToday));
      const streakPrefix = streakApplies
        ? `Don't lose your ${inputs.currentStreak}-day streak! `
        : '';
      const body = slot === 'evening'
        ? (summary
          ? `${streakPrefix}Still time for today's Bible in a Year reading (Day ${day}): ${summary}.`
          : `${streakPrefix}Still time for today's Bible in a Year reading (Day ${day}).`)
        : (summary
          ? `Today's Bible in a Year reading (Day ${day}): ${summary}. Tap to read it.`
          : `Today's Bible in a Year reading (Day ${day}) is ready. Tap to read and reflect.`);
      notifications.push({
        id: reminderId(dateStr, slot),
        title: 'Bible in a Year',
        body,
        schedule: { at, allowWhileIdle: true },
        extra: { url: `/bible-in-a-year/${day}`, day, slot, date: dateStr, type: READING_REMINDER_TYPE },
      });
    }
  }
  return notifications;
}

const ownershipListeners = new Set<() => void>();

/** Notifies when this device starts or stops handling its own reading reminders. */
export function subscribeLocalReminderOwnership(listener: () => void): () => void {
  ownershipListeners.add(listener);
  return () => { ownershipListeners.delete(listener); };
}

async function storeOwnership(handles: boolean, until: string | null | undefined): Promise<void> {
  let changed = false;
  try {
    changed = (await storage.get(FLAG_KEY)) !== (handles ? 'true' : 'false');
    await storage.set(FLAG_KEY, handles ? 'true' : 'false');
    if (!handles) await storage.remove(UNTIL_KEY);
    else if (until) await storage.set(UNTIL_KEY, until);
  } catch { }
  if (changed) ownershipListeners.forEach(listener => { try { listener(); } catch { } });
}

/**
 * Tell the server whether this device handles its own reading reminders.
 * `until` is the coverage end of a newly built schedule; leave it undefined to keep the stored one.
 */
async function reportHandlesLocalReminders(handles: boolean, session: Session, until?: string | null): Promise<void> {
  if (!(await isSameSession(session))) return;
  await storeOwnership(handles, until);
  // Native apps register a push token; without one the push hook's next /subscribe sends the stored flag.
  const token = await storage.get('push-token').catch(() => null);
  if (!token) return;
  return enqueueDeviceWrite(async () => {
    try {
      // A logout or login may have happened while this report waited behind other device writes
      // (such as logout's detach). Don't re-attach the previous session.
      if (!(await isSameSession(session))) return;
      const deviceId = await getDeviceId();
      const headers = await getPushAuthHeaders();
      if (!(await isSameSession(session))) return;
      const localRemindersUntil = handles ? await getStoredLocalRemindersUntil() : null;
      await apiFetch(`${API_BASE_URL}/subscribe`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          token,
          platform: Capacitor.getPlatform(),
          deviceId,
          handlesLocalReminders: handles,
          ...(handles && localRemindersUntil ? { localRemindersUntil } : {}),
        }),
      });
    } catch (err) {
      console.error('Failed to report local reminder status:', err);
    }
  });
}

/** Flag to include on /subscribe calls, or undefined if this device never evaluated local reminders. */
export async function getStoredLocalRemindersFlag(): Promise<boolean | undefined> {
  if (!isLocalReadingRemindersAvailable()) return undefined;
  try {
    const v = await storage.get(FLAG_KEY);
    if (v === 'true') return true;
    if (v === 'false') return false;
  } catch { }
  return undefined;
}

/** Coverage end of the last successful local schedule, to include on /subscribe calls. */
export async function getStoredLocalRemindersUntil(): Promise<string | null> {
  if (!isLocalReadingRemindersAvailable()) return null;
  try {
    const v = await storage.get(UNTIL_KEY);
    if (v && Number.isFinite(Date.parse(v))) return v;
  } catch { }
  return null;
}

let chain: Promise<void> = Promise.resolve();

async function rebuild(): Promise<void> {
  if (!isLocalReadingRemindersAvailable()) return;
  const session = await currentSession();
  let handles = false;
  let until: string | null | undefined;
  // Once the old schedule is cancelled, this device no longer has local reminders to fall back on.
  let previousScheduleCancelled = false;
  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') {
      // Don't prompt here; the existing push permission flow asks on launch.
      if (!(await isSameSession(session))) return;
      // Android's countdown is a notification, so it goes away with notification permission.
      // iOS Live Activities do not need that permission and must stay in sync.
      if (Capacitor.getPlatform() === 'ios') {
        try {
          await syncCountdownForSession(session, await loadInputs(), new Date());
        } catch (err) {
          console.error('Failed to sync streak countdown:', err);
        }
      } else {
        await dismissStreakCountdown();
      }
      try {
        await cancelScheduledReminders();
      } catch (err) {
        console.error('Failed to cancel local reading reminders:', err);
        // The old schedule may still be pending, so keep ownership if we had it.
        if ((await getStoredLocalRemindersFlag()) === true) return;
      }
      await reportHandlesLocalReminders(false, session);
      return;
    }
    const inputs = await loadInputs();
    const titles = await loadTitles();
    const now = new Date();
    const notifications = buildNotifications(inputs, titles, now);
    // The login state changed while loading (e.g. logout). Drop this result; the refresh queued
    // for the new session rebuilds the schedule.
    if (!(await isSameSession(session))) return;
    await cancelScheduledReminders();
    previousScheduleCancelled = true;
    if (notifications.length > 0) {
      await LocalNotifications.schedule({ notifications });
    }
    if (!(await isSameSession(session))) {
      // Logged out or switched accounts while scheduling: don't leave this session's reminders behind.
      try { await cancelScheduledReminders(); } catch { }
      return;
    }
    await syncCountdownForSession(session, inputs, now);
    handles = true;
    until = scheduleCoverageEnd(now).toISOString();
  } catch (err) {
    console.error('Failed to schedule local reading reminders:', err);
    if (!(await isSameSession(session))) return;
    // If we failed before cancelling (e.g. progress request failed), the previous schedule is
    // still pending, so keep ownership and let the server keep skipping this device.
    handles = !previousScheduleCancelled && (await getStoredLocalRemindersFlag()) === true;
  }
  await reportHandlesLocalReminders(handles, session, until);
}

/**
 * Rebuild the rolling local reminder schedule (today plus the next 28 days). Safe to call often; runs are serialized.
 * Call on app open/resume, login/logout, completion changes, and reminder preference saves.
 */
export function refreshLocalReadingReminders(): Promise<void> {
  if (!isLocalReadingRemindersAvailable()) return Promise.resolve();
  const run = chain.then(rebuild, rebuild);
  chain = run.catch(() => { });
  return run;
}

let tapListenerRegistered = false;

/** Route taps on local reading reminders through the app's navigate helper. */
export async function registerLocalReminderTapHandler(
  navigate: (path: string) => void
): Promise<void> {
  if (tapListenerRegistered || !isLocalReadingRemindersAvailable()) return;
  tapListenerRegistered = true;
  try {
    await LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
      if (action?.actionId === 'dismiss') return;
      const extra = action?.notification?.extra ?? {};
      let path = resolveNotificationPath({
        data: extra,
        title: action?.notification?.title,
        allowedOrigin: window.location.origin,
      });
      if (!path) {
        const day = Number(extra.day);
        if (Number.isInteger(day) && day >= 1 && day <= TOTAL_DAYS) {
          path = isReminderId(Number(action?.notification?.id))
            ? todayReadingPath()
            : `/bible-in-a-year/${day}`;
        }
      }
      if (path) navigate(path);
    });
  } catch (err) {
    tapListenerRegistered = false;
    console.error('Failed to register local reminder tap handler:', err);
  }
}

