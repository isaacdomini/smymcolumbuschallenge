import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeReadingStreaks,
  currentCycleYear,
  cycleYearForDate,
  isLeapYear,
  scheduledDateForDay,
} from './readingStreaks.js';
import {
  hourInPlanZone,
  isBeforePlanStart,
  evaluateUserReminderSchedule,
  evaluateUserEveningStreakReminder,
  buildReflectionReminderPayload,
  buildEveningReminderPayload,
  REFLECTION_FALLBACK,
  READING_REMINDER_TYPE,
} from './readingReminderSchedule.js';
import { sanitizePushUrl, buildPushData, buildApnsPayload } from './push.js';
import { parseValidTimeZone } from './dailyReading.js';

describe('computeReadingStreaks', () => {
  it('builds a streak across consecutive on-time days', () => {
    const result = computeReadingStreaks(
      [
        { dayNumber: 1, completedAt: '2027-01-01T15:00:00Z' },
        { dayNumber: 2, completedAt: '2027-01-02T16:00:00Z' },
        { dayNumber: 3, completedAt: '2027-01-03T17:00:00Z' },
      ],
      { now: new Date('2027-01-03T18:00:00Z'), timeZone: 'America/New_York' }
    );

    assert.deepEqual(result, {
      currentStreak: 3,
      longestStreak: 3,
      streakActiveToday: true,
    });
  });

  it('breaks the streak when a day is missed', () => {
    const result = computeReadingStreaks(
      [
        { dayNumber: 1, completedAt: '2027-01-01T15:00:00Z' },
        { dayNumber: 2, completedAt: '2027-01-02T15:00:00Z' },
        // Day 3 (Jan 3) missed; Day 4 (Jan 4) also not done
      ],
      { now: new Date('2027-01-04T15:00:00Z'), timeZone: 'America/New_York' }
    );

    assert.deepEqual(result, {
      currentStreak: 0,
      longestStreak: 2,
      streakActiveToday: false,
    });
  });

  it('does not preserve the streak on catch-up and starts fresh at 1 the next day', () => {
    const result = computeReadingStreaks(
      [
        { dayNumber: 1, completedAt: '2027-01-01T15:00:00Z' },
        { dayNumber: 2, completedAt: '2027-01-02T15:00:00Z' },
        // Missed Jan 3, caught up on Day 3 on Jan 4 alongside Day 4
        { dayNumber: 3, completedAt: '2027-01-04T15:00:00Z' },
        { dayNumber: 4, completedAt: '2027-01-04T15:05:00Z' },
      ],
      { now: new Date('2027-01-04T18:00:00Z'), timeZone: 'America/New_York' }
    );

    assert.deepEqual(result, {
      currentStreak: 1,
      longestStreak: 2,
      streakActiveToday: true,
    });
  });

  it('counts read-ahead completions once their scheduled day arrives', () => {
    const completions = [
      { dayNumber: 1, completedAt: '2027-01-01T15:00:00Z' },
      // Day 2 completed early on Jan 1
      { dayNumber: 2, completedAt: '2027-01-01T16:00:00Z' },
      // Day 3 completed early on Jan 1
      { dayNumber: 3, completedAt: '2027-01-01T17:00:00Z' },
    ];

    // On Jan 1, only Day 1 counts so future days do not inflate today's streak.
    assert.deepEqual(
      computeReadingStreaks(completions, {
        now: new Date('2027-01-01T18:00:00Z'),
        timeZone: 'America/New_York',
      }),
      { currentStreak: 1, longestStreak: 1, streakActiveToday: true }
    );

    // On Jan 2, Day 2 (read ahead on Jan 1) keeps the streak growing automatically.
    assert.deepEqual(
      computeReadingStreaks(completions, {
        now: new Date('2027-01-02T15:00:00Z'),
        timeZone: 'America/New_York',
      }),
      { currentStreak: 2, longestStreak: 2, streakActiveToday: true }
    );

    // On Jan 3, Day 3 (also read ahead on Jan 1) continues the streak.
    assert.deepEqual(
      computeReadingStreaks(completions, {
        now: new Date('2027-01-03T15:00:00Z'),
        timeZone: 'America/New_York',
      }),
      { currentStreak: 3, longestStreak: 3, streakActiveToday: true }
    );
  });

  it('counts Day 1 read before planStart once Jan 1 arrives', () => {
    const result = computeReadingStreaks(
      [{ dayNumber: 1, cycleYear: 2027, completedAt: '2026-12-31T16:33:00Z' }],
      { now: new Date('2027-01-01T15:00:00Z'), timeZone: 'America/New_York' }
    );
    assert.deepEqual(result, {
      currentStreak: 1,
      longestStreak: 1,
      streakActiveToday: true,
    });
  });

  it('keeps yesterday’s streak alive when today is not yet completed', () => {
    const result = computeReadingStreaks(
      [
        { dayNumber: 1, completedAt: '2027-01-01T15:00:00Z' },
        { dayNumber: 2, completedAt: '2027-01-02T15:00:00Z' },
        { dayNumber: 3, completedAt: '2027-01-03T15:00:00Z' },
      ],
      { now: new Date('2027-01-04T12:00:00Z'), timeZone: 'America/New_York' }
    );

    assert.deepEqual(result, {
      currentStreak: 3,
      longestStreak: 3,
      streakActiveToday: false,
    });
  });

  it('tracks longest streak separately from a shorter current streak', () => {
    const result = computeReadingStreaks(
      [
        { dayNumber: 1, completedAt: '2027-01-01T15:00:00Z' },
        { dayNumber: 2, completedAt: '2027-01-02T15:00:00Z' },
        { dayNumber: 3, completedAt: '2027-01-03T15:00:00Z' },
        { dayNumber: 4, completedAt: '2027-01-04T15:00:00Z' },
        // Day 5 missed
        { dayNumber: 6, completedAt: '2027-01-06T15:00:00Z' },
        { dayNumber: 7, completedAt: '2027-01-07T15:00:00Z' },
      ],
      { now: new Date('2027-01-07T16:00:00Z'), timeZone: 'America/New_York' }
    );

    assert.deepEqual(result, {
      currentStreak: 2,
      longestStreak: 4,
      streakActiveToday: true,
    });
  });

  it('handles local midnight boundaries in Asia/Kolkata (UTC+5:30)', () => {
    // 2026-12-31T18:35:00Z is 2027-01-01 00:05 IST (on time for Day 1)
    // 2027-01-01T18:35:00Z is 2027-01-02 00:05 IST (on time for Day 2)
    // 2027-01-02T18:25:00Z is 2027-01-02 23:55 IST (still Jan 2, late for nothing / early for Day 3)
    const onTime = computeReadingStreaks(
      [
        { dayNumber: 1, completedAt: '2026-12-31T18:35:00Z' },
        { dayNumber: 2, completedAt: '2027-01-01T18:35:00Z' },
      ],
      { now: new Date('2027-01-01T19:00:00Z'), timeZone: 'Asia/Kolkata' }
    );
    assert.deepEqual(onTime, {
      currentStreak: 2,
      longestStreak: 2,
      streakActiveToday: true,
    });

    const justBeforeMidnightReadAhead = computeReadingStreaks(
      [
        { dayNumber: 1, completedAt: '2026-12-31T18:35:00Z' },
        { dayNumber: 2, completedAt: '2027-01-01T18:35:00Z' },
        { dayNumber: 3, completedAt: '2027-01-02T18:25:00Z' }, // 23:55 IST on Jan 2 -> read ahead for Day 3
      ],
      { now: new Date('2027-01-02T19:00:00Z'), timeZone: 'Asia/Kolkata' } // 00:30 IST on Jan 3
    );
    assert.deepEqual(justBeforeMidnightReadAhead, {
      currentStreak: 3,
      longestStreak: 3,
      streakActiveToday: true,
    });
  });

  it('handles local midnight boundaries in America/Los_Angeles (UTC-8)', () => {
    // 2027-01-02T07:55:00Z is 2027-01-01 23:55 PST (on time for Day 1!)
    // 2027-01-03T07:55:00Z is 2027-01-02 23:55 PST (on time for Day 2!)
    const result = computeReadingStreaks(
      [
        { dayNumber: 1, completedAt: '2027-01-02T07:55:00Z' },
        { dayNumber: 2, completedAt: '2027-01-03T07:55:00Z' },
      ],
      { now: new Date('2027-01-03T07:59:00Z'), timeZone: 'America/Los_Angeles' }
    );
    assert.deepEqual(result, {
      currentStreak: 2,
      longestStreak: 2,
      streakActiveToday: true,
    });

    // 2027-01-02T08:05:00Z is 2027-01-02 00:05 PST (late for Day 1!)
    const lateAfterMidnight = computeReadingStreaks(
      [
        { dayNumber: 1, completedAt: '2027-01-02T08:05:00Z' },
        { dayNumber: 2, completedAt: '2027-01-02T18:00:00Z' },
      ],
      { now: new Date('2027-01-02T20:00:00Z'), timeZone: 'America/Los_Angeles' }
    );
    assert.deepEqual(lateAfterMidnight, {
      currentStreak: 1,
      longestStreak: 1,
      streakActiveToday: true,
    });
  });

  it('returns zeros before plan start (preview mode)', () => {
    const result = computeReadingStreaks(
      [{ dayNumber: 1, completedAt: '2026-12-30T15:00:00Z' }],
      { now: new Date('2026-12-31T15:00:00Z'), timeZone: 'America/New_York' }
    );
    assert.deepEqual(result, {
      currentStreak: 0,
      longestStreak: 0,
      streakActiveToday: false,
    });
  });

  it('maps plan days to PLAN_START + (N - 1) dates', () => {
    assert.equal(scheduledDateForDay(1), '2027-01-01');
    assert.equal(scheduledDateForDay(32), '2027-02-01');
    assert.equal(scheduledDateForDay(365), '2027-12-31');
  });

  it('maps plan days to the yearly cycle containing referenceDate (including leap years)', () => {
    assert.equal(scheduledDateForDay(1, '2027-01-01', '2028-01-01'), '2028-01-01');
    assert.equal(scheduledDateForDay(60, '2027-01-01', '2028-02-29'), '2028-02-29');
    assert.equal(scheduledDateForDay(61, '2027-01-01', '2028-03-01'), '2028-03-01');
    assert.equal(scheduledDateForDay(365, '2027-01-01', '2028-12-30'), '2028-12-30');
    assert.equal(scheduledDateForDay(365, '2027-01-01', '2028-12-31'), '2028-12-31');
  });

  it('counts on-time completions in the 2028 yearly cycle and across leap day', () => {
    const result = computeReadingStreaks(
      [
        { dayNumber: 1, completedAt: '2028-01-01T15:00:00Z' },
        { dayNumber: 2, completedAt: '2028-01-02T15:00:00Z' },
        { dayNumber: 3, completedAt: '2028-01-03T15:00:00Z' },
      ],
      { now: new Date('2028-01-03T18:00:00Z'), timeZone: 'America/New_York' }
    );
    assert.deepEqual(result, {
      currentStreak: 3,
      longestStreak: 3,
      streakActiveToday: true,
    });

    const leapResult = computeReadingStreaks(
      [
        { dayNumber: 59, completedAt: '2028-02-28T15:00:00Z' },
        { dayNumber: 60, completedAt: '2028-02-29T15:00:00Z' },
        { dayNumber: 61, completedAt: '2028-03-01T15:00:00Z' },
      ],
      { now: new Date('2028-03-01T18:00:00Z'), timeZone: 'America/New_York' }
    );
    assert.deepEqual(leapResult, {
      currentStreak: 3,
      longestStreak: 3,
      streakActiveToday: true,
    });
  });

  it('continues streaks across the Dec 31, 2027 / Jan 1, 2028 boundary in local time zone', () => {
    const completions = [
      { dayNumber: 364, completedAt: '2027-12-30T15:00:00Z' },
      { dayNumber: 365, completedAt: '2027-12-31T15:00:00Z' },
      // 2027-12-31T19:00:00Z is 2028-01-01 00:30 IST (on time for 2028 Day 1)
      // and 2027-12-31 14:00 EST (still Dec 31 in NY, wrong day for Day 1!)
      { dayNumber: 1, completedAt: '2027-12-31T19:00:00Z' },
    ];
    const now = new Date('2027-12-31T20:00:00Z');

    assert.deepEqual(
      computeReadingStreaks(completions, { now, timeZone: 'Asia/Kolkata' }),
      { currentStreak: 3, longestStreak: 3, streakActiveToday: true }
    );
    assert.deepEqual(
      computeReadingStreaks(completions, { now, timeZone: 'America/New_York' }),
      { currentStreak: 2, longestStreak: 2, streakActiveToday: true }
    );
  });

  it('keeps streaks alive through leap-year Dec 30, Dec 31, and Jan 1 when Day 365 is completed once on Dec 30', () => {
    const completions = [
      { dayNumber: 364, cycleYear: 2028, completedAt: '2028-12-29T15:00:00Z' },
      { dayNumber: 365, cycleYear: 2028, completedAt: '2028-12-30T15:00:00Z' },
      { dayNumber: 1, cycleYear: 2029, completedAt: '2029-01-01T15:00:00Z' },
    ];

    // On Dec 30 itself, do not prematurely count Dec 31.
    assert.deepEqual(
      computeReadingStreaks(completions, {
        now: new Date('2028-12-30T18:00:00Z'),
        timeZone: 'America/New_York',
      }),
      { currentStreak: 2, longestStreak: 2, streakActiveToday: true }
    );

    // On Dec 31, the Dec 30 completion of Day 365 covers the repeated day.
    assert.deepEqual(
      computeReadingStreaks(completions, {
        now: new Date('2028-12-31T18:00:00Z'),
        timeZone: 'America/New_York',
      }),
      { currentStreak: 3, longestStreak: 3, streakActiveToday: true }
    );

    // On Jan 1 before reading Day 1, the streak is still alive from Dec 31.
    assert.deepEqual(
      computeReadingStreaks(
        completions.filter(c => !(c.cycleYear === 2029 && c.dayNumber === 1)),
        {
          now: new Date('2029-01-01T10:00:00Z'),
          timeZone: 'America/New_York',
        }
      ),
      { currentStreak: 3, longestStreak: 3, streakActiveToday: false }
    );

    // On Jan 1 after reading Day 1, the streak continues uninterrupted.
    assert.deepEqual(
      computeReadingStreaks(completions, {
        now: new Date('2029-01-01T18:00:00Z'),
        timeZone: 'America/New_York',
      }),
      { currentStreak: 4, longestStreak: 4, streakActiveToday: true }
    );

    // If Jan 1 is missed, on Jan 2 the streak resets while preserving longestStreak.
    assert.deepEqual(
      computeReadingStreaks(
        completions.filter(c => !(c.cycleYear === 2029 && c.dayNumber === 1)),
        {
          now: new Date('2029-01-02T18:00:00Z'),
          timeZone: 'America/New_York',
        }
      ),
      { currentStreak: 0, longestStreak: 3, streakActiveToday: false }
    );
  });

  it('keeps streaks alive on leap-year Dec 31 when Day 365 is repeated', () => {
    const completions = [
      { dayNumber: 364, completedAt: '2028-12-29T15:00:00Z' },
      { dayNumber: 365, completedAt: '2028-12-31T15:00:00Z' },
      { dayNumber: 1, completedAt: '2029-01-01T15:00:00Z' },
    ];
    assert.deepEqual(
      computeReadingStreaks(completions, {
        now: new Date('2028-12-31T18:00:00Z'),
        timeZone: 'America/New_York',
      }),
      { currentStreak: 1, longestStreak: 1, streakActiveToday: true }
    );
    assert.deepEqual(
      computeReadingStreaks(completions, {
        now: new Date('2029-01-01T18:00:00Z'),
        timeZone: 'America/New_York',
      }),
      { currentStreak: 2, longestStreak: 2, streakActiveToday: true }
    );
  });

  it('allows completing the same plan day across different yearly cycles and continues streaks', () => {
    const completions = [
      { dayNumber: 1, cycleYear: 2027, completedAt: '2027-01-01T15:00:00Z' },
      { dayNumber: 364, cycleYear: 2027, completedAt: '2027-12-30T15:00:00Z' },
      { dayNumber: 365, cycleYear: 2027, completedAt: '2027-12-31T15:00:00Z' },
      { dayNumber: 1, cycleYear: 2028, completedAt: '2028-01-01T15:00:00Z' },
      { dayNumber: 2, cycleYear: 2028, completedAt: '2028-01-02T15:00:00Z' },
    ];
    assert.deepEqual(
      computeReadingStreaks(completions, {
        now: new Date('2028-01-02T18:00:00Z'),
        timeZone: 'America/New_York',
      }),
      { currentStreak: 4, longestStreak: 4, streakActiveToday: true }
    );
  });

  it('ignores rows whose cycleYear does not match the completion date cycle', () => {
    const result = computeReadingStreaks(
      [
        { dayNumber: 1, cycleYear: 2027, completedAt: '2028-01-01T15:00:00Z' },
        { dayNumber: 2, cycleYear: 2028, completedAt: '2028-01-02T15:00:00Z' },
      ],
      { now: new Date('2028-01-02T18:00:00Z'), timeZone: 'America/New_York' }
    );
    assert.deepEqual(result, {
      currentStreak: 1,
      longestStreak: 1,
      streakActiveToday: true,
    });
  });

  it('does not count a 2027 completion as active in the 2028 cycle', () => {
    const result = computeReadingStreaks(
      [{ dayNumber: 1, completedAt: '2027-01-01T15:00:00Z' }],
      { now: new Date('2028-01-01T15:00:00Z'), timeZone: 'America/New_York' }
    );
    assert.deepEqual(result, {
      currentStreak: 0,
      longestStreak: 1,
      streakActiveToday: false,
    });
  });

  it('evaluates the same UTC instant differently in Asia/Kolkata vs America/Los_Angeles', () => {
    // 2027-01-01T19:00:00Z is:
    //   - 2027-01-02 00:30 IST in Asia/Kolkata (Day 2 has started)
    //   - 2027-01-01 11:00 PST in America/Los_Angeles (still Day 1)
    const completions = [
      { dayNumber: 1, completedAt: '2027-01-01T10:00:00Z' }, // Jan 1 in both zones
      { dayNumber: 2, completedAt: '2027-01-01T18:45:00Z' }, // Jan 2 00:15 IST (on time), Jan 1 10:45 PST (early!)
    ];
    const now = new Date('2027-01-01T19:00:00Z');

    assert.deepEqual(
      computeReadingStreaks(completions, { now, timeZone: 'Asia/Kolkata' }),
      { currentStreak: 2, longestStreak: 2, streakActiveToday: true }
    );
    assert.deepEqual(
      computeReadingStreaks(completions, { now, timeZone: 'America/Los_Angeles' }),
      { currentStreak: 1, longestStreak: 1, streakActiveToday: true }
    );
  });

  it('counts Day 1 on Jan 1, 2027 in Asia/Kolkata while ET is still Dec 31, 2026', () => {
    // 2026-12-31T20:00:00Z is:
    //   - 2027-01-01 01:30 IST in Asia/Kolkata (plan started!)
    //   - 2026-12-31 15:00 EST in America/New_York (still preview mode)
    const now = new Date('2026-12-31T20:00:00Z');
    const completions = [{ dayNumber: 1, completedAt: '2026-12-31T19:00:00Z' }];

    assert.deepEqual(
      computeReadingStreaks(completions, { now, timeZone: 'Asia/Kolkata' }),
      { currentStreak: 1, longestStreak: 1, streakActiveToday: true }
    );
    assert.deepEqual(
      computeReadingStreaks(completions, { now, timeZone: 'America/New_York' }),
      { currentStreak: 0, longestStreak: 0, streakActiveToday: false }
    );
  });
});

describe('parseValidTimeZone', () => {
  it('accepts valid IANA zones and returns null for missing or invalid values', () => {
    assert.equal(parseValidTimeZone('Asia/Kolkata'), 'Asia/Kolkata');
    assert.equal(parseValidTimeZone(' America/Los_Angeles '), 'America/Los_Angeles');
    assert.equal(parseValidTimeZone('Pacific/Auckland'), 'Pacific/Auckland');
    assert.equal(parseValidTimeZone(undefined), null);
    assert.equal(parseValidTimeZone(''), null);
    assert.equal(parseValidTimeZone('Mars/Olympus_Mons'), null);
  });
});

describe('local time zone reminder scheduling', () => {
  it('computes hourInPlanZone in each user time zone', () => {
    // 2027-01-01T00:00:00Z:
    //   America/New_York:    2026-12-31 19:00 (19)
    //   America/Los_Angeles: 2026-12-31 16:00 (16)
    //   Asia/Kolkata:        2027-01-01 05:30 (5)
    //   Pacific/Auckland:    2027-01-01 13:00 (13)
    const now = new Date('2027-01-01T00:00:00Z');
    assert.equal(hourInPlanZone(now), 19);
    assert.equal(hourInPlanZone(now, 'America/New_York'), 19);
    assert.equal(hourInPlanZone(now, 'America/Los_Angeles'), 16);
    assert.equal(hourInPlanZone(now, 'Asia/Kolkata'), 5);
    assert.equal(hourInPlanZone(now, 'Pacific/Auckland'), 13);
    assert.equal(hourInPlanZone(now, 'Invalid/Zone'), 19);
  });

  it('starts the plan per user time zone rather than blocking on ET', () => {
    // 2027-01-01T00:00:00Z: Jan 1 in Kolkata/Auckland, still Dec 31 in ET/LA
    const now = new Date('2027-01-01T00:00:00Z');
    assert.equal(isBeforePlanStart(null, now, 'America/New_York'), true);
    assert.equal(isBeforePlanStart(null, now, 'America/Los_Angeles'), true);
    assert.equal(isBeforePlanStart(null, now, 'Asia/Kolkata'), false);
    assert.equal(isBeforePlanStart(null, now, 'Pacific/Auckland'), false);

    const kolkata = evaluateUserReminderSchedule({
      timeZone: 'Asia/Kolkata',
      now,
      enabled: true,
      morningHour: 5,
      eveningHour: 19,
      completedDays: [],
    });
    assert.equal(kolkata.beforePlanStart, false);
    assert.equal(kolkata.date, '2027-01-01');
    assert.equal(kolkata.hour, 5);
    assert.equal(kolkata.day, 1);
    assert.equal(kolkata.morningDue, true);
    assert.equal(kolkata.eveningDue, false);

    const la = evaluateUserReminderSchedule({
      timeZone: 'America/Los_Angeles',
      now,
      enabled: true,
      morningHour: 5,
      eveningHour: 19,
      completedDays: [],
    });
    assert.equal(la.beforePlanStart, true);
    assert.equal(la.date, '2026-12-31');
    assert.equal(la.hour, 16);
    assert.equal(la.morningDue, false);
    assert.equal(la.eveningDue, false);
  });

  it('evaluates local day, hour, and completion status independently for Kolkata and Los Angeles', () => {
    // 2027-01-02T14:00:00Z:
    //   Asia/Kolkata:        2027-01-02 19:30 (Day 2, evening due!)
    //   America/Los_Angeles: 2027-01-02 06:00 (Day 2, morning due!)
    const now = new Date('2027-01-02T14:00:00Z');
    const kolkata = evaluateUserReminderSchedule({
      timeZone: 'Asia/Kolkata',
      now,
      enabled: true,
      morningHour: 5,
      eveningHour: 19,
      completedDays: [1],
    });
    assert.equal(kolkata.date, '2027-01-02');
    assert.equal(kolkata.hour, 19);
    assert.equal(kolkata.day, 2);
    assert.equal(kolkata.morningDue, true);
    assert.equal(kolkata.eveningDue, true);

    const kolkataDone = evaluateUserReminderSchedule({
      timeZone: 'Asia/Kolkata',
      now,
      enabled: true,
      morningHour: 5,
      eveningHour: 19,
      completedDays: [1, 2],
    });
    assert.equal(kolkataDone.morningDue, false);
    assert.equal(kolkataDone.eveningDue, false);

    const la = evaluateUserReminderSchedule({
      timeZone: 'America/Los_Angeles',
      now,
      enabled: true,
      morningHour: 5,
      eveningHour: 19,
      completedDays: [1],
    });
    assert.equal(la.date, '2027-01-02');
    assert.equal(la.hour, 6);
    assert.equal(la.day, 2);
    assert.equal(la.morningDue, true);
    assert.equal(la.eveningDue, false);
  });

  it('builds evening streak reminder copy strictly in each user local time zone', () => {
    // Both users completed Day 1 at 2027-01-02T01:00:00Z:
    //   - Asia/Kolkata:        2027-01-02 06:30 IST (LATE for Day 1 -> streak 0!)
    //   - America/Los_Angeles: 2027-01-01 17:00 PST (ON TIME for Day 1 -> streak 1!)
    // Evaluated at 2027-01-02T14:00:00Z (Jan 2 in both zones):
    const completions = [{ dayNumber: 1, completedAt: '2027-01-02T01:00:00Z' }];
    const now = new Date('2027-01-02T14:00:00Z');

    const kolkata = evaluateUserEveningStreakReminder({
      timeZone: 'Asia/Kolkata',
      now,
      completions,
    });
    assert.equal(kolkata.currentStreak, 0);
    assert.equal(kolkata.payload.body.includes("Don't lose your"), false);

    const la = evaluateUserEveningStreakReminder({
      timeZone: 'America/Los_Angeles',
      now,
      completions,
    });
    assert.equal(la.currentStreak, 1);
    assert.equal(la.payload.body.startsWith("Don't lose your 1-day streak! "), true);
  });

  it('uses local day rollover when computing evening streak reminder near midnight', () => {
    // 2027-01-03T14:00:00Z:
    //   - Asia/Kolkata:        2027-01-03 19:30 IST (Day 3)
    //   - America/Los_Angeles: 2027-01-03 06:00 PST (Day 3)
    // Day 2 completed at 2027-01-02T19:00:00Z:
    //   - Asia/Kolkata:        2027-01-03 00:30 IST (LATE for Day 2 -> streak 0!)
    //   - America/Los_Angeles: 2027-01-02 11:00 PST (ON TIME for Day 2 -> streak 2!)
    const completions = [
      { dayNumber: 1, completedAt: '2027-01-01T15:00:00Z' },
      { dayNumber: 2, completedAt: '2027-01-02T19:00:00Z' },
    ];
    const now = new Date('2027-01-03T14:00:00Z');

    const kolkata = evaluateUserEveningStreakReminder({
      timeZone: 'Asia/Kolkata',
      now,
      completions,
    });
    assert.equal(kolkata.currentStreak, 0);
    assert.equal(kolkata.payload.body.includes("Don't lose your"), false);

    const la = evaluateUserEveningStreakReminder({
      timeZone: 'America/Los_Angeles',
      now,
      completions,
    });
    assert.equal(la.currentStreak, 2);
    assert.equal(la.payload.body.startsWith("Don't lose your 2-day streak! "), true);
  });

  it('uses leap-year Day 365 repeat coverage for evening streak reminder text', () => {
    const completions = [
      { dayNumber: 364, cycleYear: 2028, completedAt: '2028-12-29T15:00:00Z' },
      { dayNumber: 365, cycleYear: 2028, completedAt: '2028-12-30T15:00:00Z' },
    ];
    const jan1Evening = evaluateUserEveningStreakReminder({
      timeZone: 'America/New_York',
      now: new Date('2029-01-02T00:00:00Z'), // 2029-01-01 19:00 EST
      completions,
    });
    assert.equal(jan1Evening.currentStreak, 3);
    assert.equal(jan1Evening.payload.body.startsWith("Don't lose your 3-day streak! "), true);
  });
});

describe('cycle year selection and leap years', () => {
  it('identifies leap years accurately', () => {
    assert.equal(isLeapYear(2027), false);
    assert.equal(isLeapYear(2028), true);
    assert.equal(isLeapYear(2000), true);
    assert.equal(isLeapYear(2100), false);
  });

  it('assigns dates before plan start to the 2027 cycle and later dates to their calendar year', () => {
    assert.equal(cycleYearForDate('2026-06-15'), 2027);
    assert.equal(cycleYearForDate('2026-12-31'), 2027);
    assert.equal(cycleYearForDate('2027-01-01'), 2027);
    assert.equal(cycleYearForDate('2027-12-31'), 2027);
    assert.equal(cycleYearForDate('2028-01-01'), 2028);
    assert.equal(cycleYearForDate('2028-12-31'), 2028);
  });

  it('selects the current cycle year in the user local time zone', () => {
    // 2027-12-31T19:00:00Z is 2028-01-01 00:30 IST and 2027-12-31 14:00 EST
    const now = new Date('2027-12-31T19:00:00Z');
    assert.equal(currentCycleYear(now, 'Asia/Kolkata'), 2028);
    assert.equal(currentCycleYear(now, 'America/New_York'), 2027);
    assert.equal(currentCycleYear(new Date('2026-12-31T19:00:00Z'), 'America/New_York'), 2027);
  });
});

describe('notification tap payloads', () => {
  it('tags reading reminder payloads with reading_reminder type and full-reading urls', () => {
    const sample = { day: 12, readings: [{ label: { en: 'Genesis 25' } }] };
    const morning = buildReflectionReminderPayload(sample);
    assert.equal(morning.url, '/bible-in-a-year/12');
    assert.equal(morning.type, READING_REMINDER_TYPE);

    const evening = buildEveningReminderPayload(sample, 5);
    assert.equal(evening.url, '/bible-in-a-year/12');
    assert.equal(evening.type, READING_REMINDER_TYPE);
    assert.equal(evening.body.startsWith("Don't lose your 5-day streak! "), true);

    assert.equal(REFLECTION_FALLBACK.url, '/bible-in-a-year/today');
    assert.equal(REFLECTION_FALLBACK.type, READING_REMINDER_TYPE);

    const fallbackMorning = buildReflectionReminderPayload(null);
    assert.equal(fallbackMorning.url, '/bible-in-a-year/today');
    assert.equal(fallbackMorning.type, READING_REMINDER_TYPE);
  });

  it('sanitizes push urls and puts url/type at top level of APNs userInfo', () => {
    assert.equal(sanitizePushUrl('/challenges'), '/challenges');
    assert.equal(sanitizePushUrl('/bible-in-a-year/7'), '/bible-in-a-year/7');
    assert.equal(sanitizePushUrl('https://evil.example/x'), '/');
    assert.equal(sanitizePushUrl('//evil.example/x'), '/');
    assert.equal(sanitizePushUrl('/\\evil.example'), '/');
    assert.equal(sanitizePushUrl(undefined), '/');

    assert.deepEqual(buildPushData({ url: '/bible-in-a-year/7', type: 'reading_reminder' }), {
      url: '/bible-in-a-year/7',
      type: 'reading_reminder',
    });
    assert.deepEqual(buildPushData({ url: '/challenges' }), {
      url: '/challenges',
    });

    assert.deepEqual(buildApnsPayload({ url: '/bible-in-a-year/7', type: 'reading_reminder' }), {
      url: '/bible-in-a-year/7',
      type: 'reading_reminder',
      data: {
        url: '/bible-in-a-year/7',
        type: 'reading_reminder',
      },
    });
  });
});
