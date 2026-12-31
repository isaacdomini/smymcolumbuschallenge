const READING_REMINDER_TYPE = 'reading_reminder';
const READING_REMINDER_TITLE = 'Bible in a Year';
const CHALLENGE_REMINDER_TITLE = 'Daily Challenge Reminder';
const PLAN_START = '2027-01-01';
const TOTAL_DAYS = 365;
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;

function pad(n) {
  return String(n).padStart(2, '0');
}

function localDateString(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function dayOfYear(dateStr) {
  const parts = dateStr.split('-').map(Number);
  return Math.round((Date.UTC(parts[0], parts[1] - 1, parts[2]) - Date.UTC(parts[0], 0, 1)) / 86400000) + 1;
}

function planDayForLocalDate(dateStr) {
  if (dateStr < PLAN_START) return 1;
  return Math.min(dayOfYear(dateStr), TOTAL_DAYS);
}

function todayReadingPath(now) {
  return `/bible-in-a-year/${planDayForLocalDate(localDateString(now || new Date()))}`;
}

function sanitizeInternalPath(raw, allowedOrigin) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHARS_RE.test(trimmed) || trimmed.includes('\\')) return null;

  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) return null;
    try {
      const parsed = new URL(trimmed, allowedOrigin || self.location.origin);
      if (parsed.origin !== (allowedOrigin || self.location.origin)) return null;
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

function splitPathParts(safePath) {
  const hashIndex = safePath.indexOf('#');
  const beforeHash = hashIndex === -1 ? safePath : safePath.slice(0, hashIndex);
  const hash = hashIndex === -1 ? '' : safePath.slice(hashIndex);
  const queryIndex = beforeHash.indexOf('?');
  const pathname = queryIndex === -1 ? beforeHash : beforeHash.slice(0, queryIndex);
  const search = queryIndex === -1 ? '' : beforeHash.slice(queryIndex);
  return { pathname, search, hash };
}

function withTodayReadingPath(safePath, now) {
  const base = todayReadingPath(now);
  if (!safePath || !safePath.startsWith('/bible-in-a-year')) return base;
  const parts = splitPathParts(safePath);
  const params = new URLSearchParams(parts.search);
  params.delete('day');
  const qs = params.toString();
  return `${base}${qs ? `?${qs}` : ''}${parts.hash}`;
}

function hasValidDayQuery(search) {
  if (!search) return false;
  const raw = new URLSearchParams(search).get('day');
  if (!raw) return false;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= TOTAL_DAYS;
}

function resolveNotificationPath(notification, now) {
  const d = notification && notification.data && typeof notification.data === 'object' ? notification.data : {};
  const nested = d.data && typeof d.data === 'object' ? d.data : {};
  const rawUrl = d.url ?? d.route ?? nested.url ?? nested.route;
  const type = d.type ?? nested.type;
  const slot = d.slot ?? nested.slot;
  const title = notification && typeof notification.title === 'string'
    ? notification.title.trim()
    : (typeof d.title === 'string' ? d.title.trim() : '');
  const origin = self.location.origin;
  const safeUrl = sanitizeInternalPath(rawUrl, origin);

  if (type === READING_REMINDER_TYPE || slot === 'morning' || slot === 'evening' || slot === 'guest') {
    return withTodayReadingPath(safeUrl, now);
  }

  if (safeUrl) {
    const parts = splitPathParts(safeUrl);
    if (parts.pathname === '/bible-in-a-year' || parts.pathname === '/bible-in-a-year/') {
      if (hasValidDayQuery(parts.search) && title !== READING_REMINDER_TITLE) {
        return safeUrl;
      }
      return withTodayReadingPath(safeUrl, now);
    }
    if (parts.pathname === '/bible-in-a-year/today' || parts.pathname === '/bible-in-a-year/today/') {
      return withTodayReadingPath(safeUrl, now);
    }
    if (/^\/bible-in-a-year\/\d+\/?$/.test(parts.pathname) && title === READING_REMINDER_TITLE) {
      return withTodayReadingPath(safeUrl, now);
    }
    return safeUrl;
  }

  if (title === READING_REMINDER_TITLE) return todayReadingPath(now);
  if (title === CHALLENGE_REMINDER_TITLE) return '/challenges';
  return '/';
}

self.addEventListener('install', function() {
  self.skipWaiting();
});

self.addEventListener('activate', function(event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', function(event) {
  if (!event.data) return;
  let data;
  try {
    data = event.data.json();
  } catch {
    return;
  }
  if (!data || typeof data !== 'object') return;
  const safeUrl = sanitizeInternalPath(data.url ?? data.route, self.location.origin) || '/';
  const notificationData = { url: safeUrl };
  if (typeof data.type === 'string' && data.type.trim()) {
    notificationData.type = data.type.trim();
  }
  const options = {
    body: data.body,
    icon: '/icons/icon-192.webp',
    badge: '/icons/icon-96.webp',
    vibrate: [100, 50, 100],
    data: notificationData
  };
  event.waitUntil(
    self.registration.showNotification(data.title || 'Selah', options)
  );
});

self.addEventListener('notificationclick', function(event) {
  event.notification.close();
  const targetPath = resolveNotificationPath(event.notification, new Date());
  const targetUrl = new URL(targetPath, self.location.origin).toString();

  event.waitUntil((async function() {
    const windowClients = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    const sameOriginClients = windowClients.filter(function(client) {
      try {
        return new URL(client.url).origin === self.location.origin;
      } catch {
        return false;
      }
    });

    if (sameOriginClients.length > 0) {
      const client = sameOriginClients.find(function(c) { return c.focused; }) ||
        sameOriginClients.find(function(c) { return c.visibilityState === 'visible'; }) ||
        sameOriginClients[0];
      if (typeof client.focus === 'function') {
        try {
          await client.focus();
        } catch {
          // Focus may be rejected by some browsers; still attempt navigation.
        }
      }
      let currentPath = '';
      try {
        const currentUrl = new URL(client.url);
        currentPath = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`;
      } catch {
        currentPath = '';
      }
      if (currentPath !== targetPath) {
        if (typeof client.navigate === 'function') {
          try {
            await client.navigate(targetUrl);
          } catch {
            if (typeof client.postMessage === 'function') {
              client.postMessage({ type: 'NOTIFICATION_NAVIGATE', path: targetPath });
            }
          }
        } else if (typeof client.postMessage === 'function') {
          client.postMessage({ type: 'NOTIFICATION_NAVIGATE', path: targetPath });
        }
      }
      return;
    }

    if (clients.openWindow) {
      await clients.openWindow(targetUrl);
    }
  })());
});
