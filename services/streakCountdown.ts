import { Capacitor, registerPlugin } from '@capacitor/core';

export interface StreakCountdownSyncOptions {
  /** Active consecutive reading streak count (must be > 0 to show countdown). */
  streak: number;
  /** Today's Bible in a Year plan day number (1..365). */
  dayNumber: number;
  /** Epoch ms for the user's next local midnight. */
  midnightEpochMs: number;
  /** Epoch ms for when today's evening reminder window begins in local time. */
  eveningStartEpochMs: number;
  /** Optional short label for the compact chip / Dynamic Island (e.g. "5d streak"). */
  shortLabel?: string;
}

export interface StreakCountdownPlugin {
  isSupported(): Promise<{ supported: boolean }>;
  sync(options: StreakCountdownSyncOptions): Promise<{ active: boolean; scheduled: boolean }>;
  dismiss(): Promise<void>;
}

const StreakCountdown = registerPlugin<StreakCountdownPlugin>('StreakCountdown');

export interface SyncStreakCountdownParams {
  streak: number | null | undefined;
  dayNumber: number;
  readingRemindersEnabled: boolean;
  /** Local hour (0..23), null when evening reminder is off, or undefined for default 19:00 local. */
  eveningReminderHour: number | null | undefined;
  todayCompleted: boolean;
  now?: Date;
}

const DEFAULT_EVENING_HOUR = 19;

/**
 * Consecutive completed plan days ending today, or ending yesterday when today is still open.
 * The countdown needs the open-day streak so it can stay visible until midnight.
 */
export function currentReadingStreak(completedDays: Iterable<number>, todayDay: number): number {
  if (!Number.isInteger(todayDay) || todayDay < 1) return 0;
  const done = new Set<number>();
  for (const day of completedDays) {
    if (Number.isInteger(day)) done.add(day);
  }
  let day = done.has(todayDay) ? todayDay : todayDay - 1;
  let streak = 0;
  while (day >= 1 && done.has(day)) {
    streak += 1;
    day -= 1;
  }
  return streak;
}

/** True only inside a native app binary that ships the StreakCountdown plugin. */
export function isStreakCountdownAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('StreakCountdown');
  } catch {
    return false;
  }
}

/** Next local midnight in the user's device time zone. */
export function getNextLocalMidnightMs(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0).getTime();
}

/** Start of today's evening reminder hour in the user's device time zone. */
export function getLocalEveningStartMs(now: Date, eveningHour: number): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), eveningHour, 0, 0, 0).getTime();
}

/**
 * Sync the native streak countdown Live Update (Android 16+) / Live Activity (iOS 16.1+).
 * No-ops cleanly on web, older native builds, and Android < 16 (gated natively).
 */
export async function syncStreakCountdown(params: SyncStreakCountdownParams): Promise<void> {
  if (!isStreakCountdownAvailable()) return;

  const streak = typeof params.streak === 'number' && Number.isInteger(params.streak) && params.streak > 0
    ? params.streak
    : 0;
  const eveningHour = params.eveningReminderHour === undefined
    ? DEFAULT_EVENING_HOUR
    : params.eveningReminderHour;

  const validEveningHour = eveningHour !== null
    && Number.isInteger(eveningHour)
    && eveningHour >= 0
    && eveningHour <= 23;

  if (!params.readingRemindersEnabled || !validEveningHour || params.todayCompleted || streak <= 0) {
    await dismissStreakCountdown();
    return;
  }

  const now = params.now ?? new Date();
  const dayNumber = Number.isInteger(params.dayNumber) && params.dayNumber >= 1 && params.dayNumber <= 365
    ? params.dayNumber
    : 0;

  try {
    await StreakCountdown.sync({
      streak,
      dayNumber,
      midnightEpochMs: getNextLocalMidnightMs(now),
      eveningStartEpochMs: getLocalEveningStartMs(now, eveningHour),
      shortLabel: `${streak}d streak`,
    });
  } catch (err) {
    console.warn('Failed to sync streak countdown:', err);
  }
}

/** Dismiss any active streak countdown notification/Live Activity and cancel pending alarms. */
export async function dismissStreakCountdown(): Promise<void> {
  if (!isStreakCountdownAvailable()) return;
  try {
    await StreakCountdown.dismiss();
  } catch (err) {
    console.warn('Failed to dismiss streak countdown:', err);
  }
}
