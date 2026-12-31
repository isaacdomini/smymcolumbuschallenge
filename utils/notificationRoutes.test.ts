import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {
  READING_REMINDER_TITLE,
  READING_REMINDER_TYPE,
  CHALLENGE_REMINDER_TITLE,
  localDateString,
  planDayForLocalDate,
  todayReadingPath,
  sanitizeInternalPath,
  resolveNotificationPath,
} from './notificationRoutes.ts';

describe('sanitizeInternalPath', () => {
  it('allows safe internal paths with query and hash', () => {
    assert.equal(sanitizeInternalPath('/'), '/');
    assert.equal(sanitizeInternalPath('/challenges'), '/challenges');
    assert.equal(sanitizeInternalPath('/bible-in-a-year/42'), '/bible-in-a-year/42');
    assert.equal(sanitizeInternalPath('/challenges?tab=today#top'), '/challenges?tab=today#top');
    assert.equal(sanitizeInternalPath('  /challenges  '), '/challenges');
  });

  it('normalizes full URLs only when matching allowedOrigin', () => {
    assert.equal(
      sanitizeInternalPath('https://smymgame.tesarsoft.com/challenges?foo=1', 'https://smymgame.tesarsoft.com'),
      '/challenges?foo=1'
    );
    assert.equal(
      sanitizeInternalPath('https://evil.example/challenges', 'https://smymgame.tesarsoft.com'),
      null
    );
  });

  it('rejects unsafe, external, protocol-relative, backslash, and control-char inputs', () => {
    assert.equal(sanitizeInternalPath('https://evil.example/phish'), null);
    assert.equal(sanitizeInternalPath('http://evil.example/phish'), null);
    assert.equal(sanitizeInternalPath('//evil.example/phish'), null);
    assert.equal(sanitizeInternalPath('/\\evil.example'), null);
    assert.equal(sanitizeInternalPath('javascript:alert(1)'), null);
    assert.equal(sanitizeInternalPath('/challenges\r\nSet-Cookie: a=1'), null);
    assert.equal(sanitizeInternalPath('challenges'), null);
    assert.equal(sanitizeInternalPath(''), null);
    assert.equal(sanitizeInternalPath(null), null);
    assert.equal(sanitizeInternalPath(123), null);
  });
});

describe('planDayForLocalDate and todayReadingPath', () => {
  it('previews Day 1 before 2027-01-01 and maps calendar dates thereafter', () => {
    assert.equal(planDayForLocalDate('2026-12-31'), 1);
    assert.equal(planDayForLocalDate('2027-01-01'), 1);
    assert.equal(planDayForLocalDate('2027-02-01'), 32);
    assert.equal(planDayForLocalDate('2027-12-31'), 365);
    assert.equal(planDayForLocalDate('2028-02-29'), 60);
    assert.equal(planDayForLocalDate('2028-03-01'), 61);
    assert.equal(planDayForLocalDate('2028-12-31'), 365);
  });

  it('formats local calendar dates into today reading path', () => {
    const d = new Date(2027, 0, 5, 23, 55, 0); // local Jan 5, 2027
    assert.equal(localDateString(d), '2027-01-05');
    assert.equal(todayReadingPath(d), '/bible-in-a-year/5');
  });
});

describe('resolveNotificationPath', () => {
  const jan10 = new Date(2027, 0, 10, 8, 30, 0); // local Day 10

  it('routes challenge reminders to /challenges', () => {
    assert.equal(
      resolveNotificationPath({ data: { url: '/challenges' }, title: CHALLENGE_REMINDER_TITLE, now: jan10 }),
      '/challenges'
    );
    assert.equal(
      resolveNotificationPath({ data: {}, title: CHALLENGE_REMINDER_TITLE, now: jan10 }),
      '/challenges'
    );
  });

  it('resolves reading reminders to today in the user local time zone even if tapped after midnight', () => {
    // New server payload (Android flat data with type)
    assert.equal(
      resolveNotificationPath({
        data: { url: '/bible-in-a-year/9', type: READING_REMINDER_TYPE },
        now: jan10,
      }),
      '/bible-in-a-year/10'
    );

    // Local reminder payload with slot (works for already-scheduled reminders)
    assert.equal(
      resolveNotificationPath({
        data: { url: '/bible-in-a-year/8', day: 8, slot: 'evening' },
        now: jan10,
      }),
      '/bible-in-a-year/10'
    );

    // Older iOS APNs payload nested under data.data with reading reminder title
    assert.equal(
      resolveNotificationPath({
        data: { data: { url: '/bible-in-a-year/7' } },
        title: READING_REMINDER_TITLE,
        now: jan10,
      }),
      '/bible-in-a-year/10'
    );

    // Generic /bible-in-a-year or /bible-in-a-year/today links
    assert.equal(
      resolveNotificationPath({ data: { url: '/bible-in-a-year' }, now: jan10 }),
      '/bible-in-a-year/10'
    );
    assert.equal(
      resolveNotificationPath({ data: { url: '/bible-in-a-year/today' }, now: jan10 }),
      '/bible-in-a-year/10'
    );

    // Preserves non-day query params & hash
    assert.equal(
      resolveNotificationPath({
        data: { url: '/bible-in-a-year/9?day=9&lang=ml#top', type: READING_REMINDER_TYPE },
        now: jan10,
      }),
      '/bible-in-a-year/10?lang=ml#top'
    );
  });

  it('preserves specific day links for non-reminder custom notifications', () => {
    assert.equal(
      resolveNotificationPath({
        data: { url: '/bible-in-a-year/42' },
        title: 'Special Study',
        now: jan10,
      }),
      '/bible-in-a-year/42'
    );
    assert.equal(
      resolveNotificationPath({
        data: { url: '/bible-in-a-year?day=42' },
        title: 'Special Study',
        now: jan10,
      }),
      '/bible-in-a-year?day=42'
    );
  });

  it('falls back safely when url is external or invalid', () => {
    assert.equal(
      resolveNotificationPath({
        data: { url: 'https://evil.example/steal' },
        title: 'Custom',
        fallback: '/',
        now: jan10,
      }),
      '/'
    );
    assert.equal(
      resolveNotificationPath({
        data: { url: '//evil.example/steal' },
        title: 'Custom',
        fallback: null,
        now: jan10,
      }),
      null
    );
  });
});

describe('public/service-worker.js', () => {
  function loadServiceWorker(origin: string, clientsImpl: any, showNotificationImpl?: any) {
    const handlers: Record<string, Function> = {};
    const shown: any[] = [];
    const selfMock: any = {
      location: { origin },
      skipWaiting: () => {},
      clients: clientsImpl,
      registration: {
        showNotification: showNotificationImpl || (async (title: string, options: any) => {
          shown.push({ title, options });
        }),
      },
      addEventListener: (type: string, fn: Function) => {
        handlers[type] = fn;
      },
    };
    const context = {
      self: selfMock,
      clients: clientsImpl,
      URL,
      URLSearchParams,
      Date,
      console,
    };
    const code = fs.readFileSync(path.resolve('public/service-worker.js'), 'utf8');
    vm.runInNewContext(code, context, { filename: 'public/service-worker.js' });
    return { handlers, shown };
  }

  it('forwards type and sanitizes url on push', async () => {
    const { handlers, shown } = loadServiceWorker('https://smymgame.tesarsoft.com', {});
    let waitPromise: Promise<unknown> = Promise.resolve();
    handlers.push({
      data: {
        json: () => ({
          title: 'Bible in a Year',
          body: 'Read today',
          url: '/bible-in-a-year/5',
          type: 'reading_reminder',
        }),
      },
      waitUntil: (p: Promise<unknown>) => { waitPromise = p; },
    });
    await waitPromise;
    assert.equal(shown.length, 1);
    assert.equal(shown[0].title, 'Bible in a Year');
    assert.deepEqual({ ...shown[0].options.data }, { url: '/bible-in-a-year/5', type: 'reading_reminder' });

    // External URL sanitized to '/'
    handlers.push({
      data: { json: () => ({ title: 'Alert', body: 'Test', url: 'https://evil.example/x' }) },
      waitUntil: (p: Promise<unknown>) => { waitPromise = p; },
    });
    await waitPromise;
    assert.deepEqual({ ...shown[1].options.data }, { url: '/' });
  });

  it('focuses and navigates an existing same-origin window on notificationclick', async () => {
    const calls: string[] = [];
    const sameOriginClient = {
      url: 'https://smymgame.tesarsoft.com/',
      focused: false,
      visibilityState: 'visible',
      focus: async () => { calls.push('focus'); },
      navigate: async (url: string) => { calls.push(`navigate:${url}`); },
      postMessage: (msg: any) => { calls.push(`postMessage:${JSON.stringify(msg)}`); },
    };
    const otherOriginClient = {
      url: 'https://other.example/',
      focused: true,
      focus: async () => { calls.push('other-focus'); },
      navigate: async () => { calls.push('other-navigate'); },
    };
    const clientsMock = {
      matchAll: async () => [otherOriginClient, sameOriginClient],
      openWindow: async (url: string) => { calls.push(`openWindow:${url}`); },
    };
    const { handlers } = loadServiceWorker('https://smymgame.tesarsoft.com', clientsMock);
    let waitPromise: Promise<unknown> = Promise.resolve();
    let closed = false;
    handlers.notificationclick({
      notification: {
        title: 'Daily Challenge Reminder',
        data: { url: '/challenges' },
        close: () => { closed = true; },
      },
      waitUntil: (p: Promise<unknown>) => { waitPromise = p; },
    });
    await waitPromise;
    assert.equal(closed, true);
    assert.deepEqual(calls, ['focus', 'navigate:https://smymgame.tesarsoft.com/challenges']);
  });

  it('falls back to postMessage when client.navigate fails', async () => {
    const calls: string[] = [];
    const existingClient = {
      url: 'https://smymgame.tesarsoft.com/',
      focused: true,
      focus: async () => { calls.push('focus'); },
      navigate: async () => { throw new Error('NotSupportedError'); },
      postMessage: (msg: any) => { calls.push(`postMessage:${msg.type}:${msg.path}`); },
    };
    const clientsMock = {
      matchAll: async () => [existingClient],
      openWindow: async (url: string) => { calls.push(`openWindow:${url}`); },
    };
    const { handlers } = loadServiceWorker('https://smymgame.tesarsoft.com', clientsMock);
    let waitPromise: Promise<unknown> = Promise.resolve();
    handlers.notificationclick({
      notification: {
        title: 'Bible in a Year',
        data: { url: '/bible-in-a-year/1', type: 'reading_reminder' },
        close: () => {},
      },
      waitUntil: (p: Promise<unknown>) => { waitPromise = p; },
    });
    await waitPromise;
    const expectedPath = todayReadingPath(new Date());
    assert.deepEqual(calls, ['focus', `postMessage:NOTIFICATION_NAVIGATE:${expectedPath}`]);
  });

  it('opens a new window with a safe internal URL when no same-origin window exists', async () => {
    const calls: string[] = [];
    const clientsMock = {
      matchAll: async () => [],
      openWindow: async (url: string) => { calls.push(`openWindow:${url}`); },
    };
    const { handlers } = loadServiceWorker('https://smymgame.tesarsoft.com', clientsMock);
    let waitPromise: Promise<unknown> = Promise.resolve();
    handlers.notificationclick({
      notification: {
        title: 'Custom',
        data: { url: 'https://evil.example/phish' },
        close: () => {},
      },
      waitUntil: (p: Promise<unknown>) => { waitPromise = p; },
    });
    await waitPromise;
    assert.deepEqual(calls, ['openWindow:https://smymgame.tesarsoft.com/']);
  });
});
