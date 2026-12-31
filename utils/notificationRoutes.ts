// Shared notification URL validation and tap-time route resolution.
// Pure module (no DOM, Capacitor, or Node-only imports) so it can be shared
// by frontend handlers and unit tests.

export const READING_REMINDER_TYPE = 'reading_reminder';
export const READING_REMINDER_TITLE = 'Bible in a Year';
export const CHALLENGE_REMINDER_TITLE = 'Daily Challenge Reminder';

const PLAN_START = '2027-01-01';
const TOTAL_DAYS = 365;
const FALLBACK_ORIGIN = 'https://selah.invalid';
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Local calendar date (YYYY-MM-DD) using the device's local time zone. */
export function localDateString(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function dayOfYear(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86400000) + 1;
}

/** Plan day for a device-local calendar date, matching the server's schedule rules. */
export function planDayForLocalDate(dateStr: string): number {
  if (dateStr < PLAN_START) return 1;
  return Math.min(dayOfYear(dateStr), TOTAL_DAYS);
}

/** Full reading route for today in the user's local time zone. */
export function todayReadingPath(now: Date = new Date()): string {
  return `/bible-in-a-year/${planDayForLocalDate(localDateString(now))}`;
}

/**
 * Validate and normalize a notification link to a safe internal path (pathname + search + hash).
 * Rejects protocol-relative URLs, external origins, backslashes, and control characters.
 */
export function sanitizeInternalPath(raw: unknown, allowedOrigin?: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHARS_RE.test(trimmed) || trimmed.includes('\\')) return null;

  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) return null;
    try {
      const parsed = new URL(trimmed, FALLBACK_ORIGIN);
      if (parsed.origin !== FALLBACK_ORIGIN) return null;
      if (!parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//')) return null;
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
      return null;
    }
  }

  if (allowedOrigin) {
    try {
      const parsed = new URL(trimmed);
      if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.origin !== allowedOrigin) {
        return null;
      }
      if (!parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//')) return null;
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
      return null;
    }
  }

  return null;
}

function splitPathParts(safePath: string): { pathname: string; search: string; hash: string } {
  const hashIndex = safePath.indexOf('#');
  const beforeHash = hashIndex === -1 ? safePath : safePath.slice(0, hashIndex);
  const hash = hashIndex === -1 ? '' : safePath.slice(hashIndex);
  const queryIndex = beforeHash.indexOf('?');
  const pathname = queryIndex === -1 ? beforeHash : beforeHash.slice(0, queryIndex);
  const search = queryIndex === -1 ? '' : beforeHash.slice(queryIndex);
  return { pathname, search, hash };
}

function withTodayReadingPath(safePath: string | null, now: Date): string {
  const base = todayReadingPath(now);
  if (!safePath || !safePath.startsWith('/bible-in-a-year')) return base;
  const { search, hash } = splitPathParts(safePath);
  const params = new URLSearchParams(search);
  params.delete('day');
  const qs = params.toString();
  return `${base}${qs ? `?${qs}` : ''}${hash}`;
}

function hasValidDayQuery(search: string): boolean {
  if (!search) return false;
  const raw = new URLSearchParams(search).get('day');
  if (!raw) return false;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= TOTAL_DAYS;
}

function isReadingReminderSlot(slot: unknown): boolean {
  return slot === 'morning' || slot === 'evening' || slot === 'guest';
}

export interface NotificationTargetInput {
  data?: Record<string, any> | null;
  title?: string | null;
  fallback?: string | null;
  now?: Date;
  allowedOrigin?: string;
}

/**
 * Resolve where tapping a notification should navigate, always returning a safe internal path or null.
 * Reading reminders resolve to today's full reading in the user's local time zone at tap time.
 */
export function resolveNotificationPath(options: NotificationTargetInput): string | null {
  const d = options.data && typeof options.data === 'object' ? options.data : {};
  // Older iOS APNs payloads nested { data: { url } } inside userInfo.
  const nested = d.data && typeof d.data === 'object' ? d.data : {};
  const rawUrl = d.url ?? d.route ?? nested.url ?? nested.route;
  const type = d.type ?? nested.type;
  const slot = d.slot ?? nested.slot;
  const title = typeof options.title === 'string'
    ? options.title.trim()
    : (typeof d.title === 'string' ? d.title.trim() : '');
  const now = options.now ?? new Date();
  const safeUrl = sanitizeInternalPath(rawUrl, options.allowedOrigin);

  if (type === READING_REMINDER_TYPE || isReadingReminderSlot(slot)) {
    return withTodayReadingPath(safeUrl, now);
  }

  if (safeUrl) {
    const { pathname, search } = splitPathParts(safeUrl);
    if (pathname === '/bible-in-a-year' || pathname === '/bible-in-a-year/') {
      if (hasValidDayQuery(search) && title !== READING_REMINDER_TITLE) {
        return safeUrl;
      }
      return withTodayReadingPath(safeUrl, now);
    }
    if (pathname === '/bible-in-a-year/today' || pathname === '/bible-in-a-year/today/') {
      return withTodayReadingPath(safeUrl, now);
    }
    if (/^\/bible-in-a-year\/\d+\/?$/.test(pathname) && title === READING_REMINDER_TITLE) {
      return withTodayReadingPath(safeUrl, now);
    }
    return safeUrl;
  }

  if (title === READING_REMINDER_TITLE) {
    return todayReadingPath(now);
  }
  if (title === CHALLENGE_REMINDER_TITLE) {
    return '/challenges';
  }

  return options.fallback ?? null;
}
