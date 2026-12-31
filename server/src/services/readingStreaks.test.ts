import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeReadingStreaks, scheduledDateForDay } from './readingStreaks.js';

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

  it('does not count early completions toward streaks', () => {
    const result = computeReadingStreaks(
      [
        { dayNumber: 1, completedAt: '2027-01-01T15:00:00Z' },
        // Day 2 completed early on Jan 1
        { dayNumber: 2, completedAt: '2027-01-01T16:00:00Z' },
      ],
      { now: new Date('2027-01-02T15:00:00Z'), timeZone: 'America/New_York' }
    );

    assert.deepEqual(result, {
      currentStreak: 1,
      longestStreak: 1,
      streakActiveToday: false,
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

    const justBeforeMidnightEarly = computeReadingStreaks(
      [
        { dayNumber: 1, completedAt: '2026-12-31T18:35:00Z' },
        { dayNumber: 2, completedAt: '2027-01-01T18:35:00Z' },
        { dayNumber: 3, completedAt: '2027-01-02T18:25:00Z' }, // 23:55 IST on Jan 2 -> early for Day 3
      ],
      { now: new Date('2027-01-02T19:00:00Z'), timeZone: 'Asia/Kolkata' } // 00:30 IST on Jan 3
    );
    assert.deepEqual(justBeforeMidnightEarly, {
      currentStreak: 2,
      longestStreak: 2,
      streakActiveToday: false,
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
});
