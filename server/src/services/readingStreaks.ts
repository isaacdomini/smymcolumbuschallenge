import { PLAN_START, PLAN_TIME_ZONE, resolveTimeZone, todayInPlanZone } from './dailyReading.js';

export const STREAK_TOTAL_DAYS = 365;

export interface ReadingCompletionRecord {
  dayNumber: number;
  completedAt: Date | string;
}

export interface ReadingStreakSummary {
  currentStreak: number;
  longestStreak: number;
  streakActiveToday: boolean;
}

export interface StreakOptions {
  now?: Date;
  timeZone?: string;
  planStart?: string;
}

function addCalendarDays(dateStr: string, offset: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10);
}

/** Calendar date (YYYY-MM-DD) that a plan day falls on, given PLAN_START (Day 1). */
export function scheduledDateForDay(dayNumber: number, planStart: string = PLAN_START): string {
  return addCalendarDays(planStart, dayNumber - 1);
}

/**
 * Pure reading streak calculator (no database access).
 *
 * Rules:
 * - A completion only counts toward streaks when plan day N is completed on the
 *   calendar date day N falls on (PLAN_START + N - 1) in the user's time zone.
 * - Completing a day early or late does not count.
 * - Missing a day breaks the streak; catching up later does not restore it.
 * - currentStreak counts consecutive on-time days ending today (if today is done
 *   on time) or ending yesterday (keeping the streak alive until midnight).
 *   If neither today nor yesterday was done on time, currentStreak is 0.
 * - Before planStart (preview mode), all streak values are 0.
 */
export function computeReadingStreaks(
  completions: ReadingCompletionRecord[],
  options: StreakOptions = {}
): ReadingStreakSummary {
  const now = options.now ?? new Date();
  const timeZone = resolveTimeZone(options.timeZone ?? PLAN_TIME_ZONE);
  const planStart = options.planStart ?? PLAN_START;
  const today = todayInPlanZone(now, timeZone);

  if (today < planStart) {
    return { currentStreak: 0, longestStreak: 0, streakActiveToday: false };
  }

  const onTimeDates = new Set<string>();
  for (const entry of completions) {
    const dayNumber = Number(entry.dayNumber);
    if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > STREAK_TOTAL_DAYS) continue;
    if (entry.completedAt === null || entry.completedAt === undefined) continue;
    const completedDate = entry.completedAt instanceof Date ? entry.completedAt : new Date(entry.completedAt);
    if (Number.isNaN(completedDate.getTime())) continue;

    const scheduled = scheduledDateForDay(dayNumber, planStart);
    const completedLocalDay = todayInPlanZone(completedDate, timeZone);
    if (completedLocalDay === scheduled && completedLocalDay <= today) {
      onTimeDates.add(completedLocalDay);
    }
  }

  const streakActiveToday = onTimeDates.has(today);
  const yesterday = addCalendarDays(today, -1);

  let currentStreak = 0;
  let cursor: string | null = streakActiveToday ? today : (onTimeDates.has(yesterday) ? yesterday : null);
  while (cursor && onTimeDates.has(cursor)) {
    currentStreak++;
    cursor = addCalendarDays(cursor, -1);
  }

  const sortedDates = Array.from(onTimeDates).sort();
  let longestStreak = 0;
  let run = 0;
  let prev: string | null = null;
  for (const date of sortedDates) {
    if (prev !== null && date === addCalendarDays(prev, 1)) {
      run++;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
    prev = date;
  }

  return { currentStreak, longestStreak, streakActiveToday };
}
