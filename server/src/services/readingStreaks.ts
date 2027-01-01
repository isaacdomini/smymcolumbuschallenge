import { PLAN_START, PLAN_TIME_ZONE, resolveTimeZone, todayInPlanZone } from './dailyReading.js';

export const STREAK_TOTAL_DAYS = 365;

export interface ReadingCompletionRecord {
  dayNumber: number;
  completedAt: Date | string;
  cycleYear?: number;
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

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Yearly plan cycle for a calendar date (YYYY-MM-DD).
 * Dates before planStart (preview mode) map to the planStart year (2027).
 */
export function cycleYearForDate(dateStr: string, planStart: string = PLAN_START): number {
  const startYear = Number(planStart.slice(0, 4));
  if (dateStr < planStart) return startYear;
  return Math.max(startYear, Number(dateStr.slice(0, 4)));
}

/**
 * Yearly plan cycle for the user's current local date in `timeZone`.
 */
export function currentCycleYear(
  now: Date = new Date(),
  timeZone: string = PLAN_TIME_ZONE,
  planStart: string = PLAN_START
): number {
  return cycleYearForDate(todayInPlanZone(now, timeZone), planStart);
}

/**
 * Calendar date (YYYY-MM-DD) that a plan day falls on.
 * When `planStart` begins on Jan 1 and `referenceDate` is provided, maps the day
 * into the yearly cycle containing `referenceDate` (matching dailyReading.ts).
 * In leap years, Dec 31 repeats Day 365.
 */
export function scheduledDateForDay(
  dayNumber: number,
  planStart: string = PLAN_START,
  referenceDate?: string
): string {
  if (referenceDate && planStart.endsWith('-01-01')) {
    const cycleYear = Math.max(Number(planStart.slice(0, 4)), Number(referenceDate.slice(0, 4)));
    if (dayNumber === STREAK_TOTAL_DAYS && referenceDate === `${cycleYear}-12-31`) {
      return referenceDate;
    }
    return addCalendarDays(`${cycleYear}-01-01`, dayNumber - 1);
  }
  return addCalendarDays(planStart, dayNumber - 1);
}

/**
 * Pure reading streak calculator (no database access).
 *
 * Rules:
 * - A completion counts toward streaks when plan day N is completed on or before
 *   the calendar date day N falls on in the user's time zone for that yearly cycle
 *   (starting Jan 1 each year from planStart; leap-year Dec 31 repeats Day 365).
 * - Reading ahead counts once the scheduled day arrives (future days never
 *   inflate today's streak early).
 * - Completing a day late does not count.
 * - Missing a day breaks the streak; catching up later does not restore it.
 * - currentStreak counts consecutive covered days ending today (if today is covered)
 *   or ending yesterday (keeping the streak alive until midnight).
 *   If neither today nor yesterday is covered, currentStreak is 0.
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

    const completedLocalDay = todayInPlanZone(completedDate, timeZone);
    if (completedLocalDay > today) continue;

    const completedCycleYear = cycleYearForDate(completedLocalDay, planStart);
    if (entry.cycleYear !== undefined && Number(entry.cycleYear) !== completedCycleYear) {
      continue;
    }

    // Map Day N into the completion's cycle year so read-ahead completions (including
    // preview-mode completions before planStart) resolve to Day N's scheduled date.
    const scheduled = scheduledDateForDay(dayNumber, planStart, `${completedCycleYear}-01-01`);
    const scheduledForLeapRepeat =
      planStart.endsWith('-01-01') &&
      dayNumber === STREAK_TOTAL_DAYS &&
      completedLocalDay === `${completedCycleYear}-12-31` &&
      isLeapYear(completedCycleYear)
        ? `${completedCycleYear}-12-31`
        : scheduled;

    if (
      scheduledForLeapRepeat >= planStart &&
      scheduledForLeapRepeat <= today &&
      completedLocalDay <= scheduledForLeapRepeat
    ) {
      onTimeDates.add(scheduledForLeapRepeat);
      // In a leap year (with a Jan 1 plan start), Day 365 falls on Dec 30 and repeats on Dec 31.
      // Its completion is stored once per cycle, so completing it on or before Dec 30 covers Dec 31 too.
      if (
        planStart.endsWith('-01-01') &&
        dayNumber === STREAK_TOTAL_DAYS &&
        scheduledForLeapRepeat === `${completedCycleYear}-12-30` &&
        isLeapYear(completedCycleYear)
      ) {
        const repeatDate = `${completedCycleYear}-12-31`;
        if (repeatDate <= today) {
          onTimeDates.add(repeatDate);
        }
      }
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
