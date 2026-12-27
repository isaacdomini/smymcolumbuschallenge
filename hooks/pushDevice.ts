import { storage } from '../utils/storage';

const VITE_API_URL = import.meta.env.VITE_API_URL || '/api';

function generateId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch (e) { }
  return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}`;
}

let deviceIdPromise: Promise<string> | null = null;

/** Stable per-install ID (stored as `smym-device-id`) used to register guest push subscriptions. */
export const getDeviceId = (): Promise<string> => {
  if (!deviceIdPromise) {
    deviceIdPromise = (async () => {
      const existing = await storage.get('device-id');
      if (existing) return existing;
      const id = generateId();
      await storage.set('device-id', id);
      return id;
    })().catch((err) => {
      deviceIdPromise = null;
      throw err;
    });
  }
  return deviceIdPromise;
};

/** Remember the native token / web endpoint of this device so logout can detach it. */
export const rememberPushTarget = async (target: { token?: string; endpoint?: string }): Promise<void> => {
  try {
    if (target.token) await storage.set('push-token', target.token);
    if (target.endpoint) await storage.set('push-endpoint', target.endpoint);
  } catch (e) {
    console.warn('Failed to remember push target', e);
  }
};

export const getPushAuthHeaders = async (): Promise<Record<string, string>> => {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const token = await storage.get('token');
    if (token) headers['Authorization'] = `Bearer ${token}`;
  } catch (e) { }
  return headers;
};


// Serialize subscription writes and logout detaches for this device so an
// in-flight /subscribe cannot finish after detach and restore the old user.
let deviceWriteQueue: Promise<void> = Promise.resolve();
let pushSessionEpoch = 0;

export const bumpPushSessionEpoch = (): void => {
  pushSessionEpoch += 1;
};

export const getPushSessionEpoch = (): number => pushSessionEpoch;

export const enqueueDeviceWrite = <T>(work: () => Promise<T>): Promise<T> => {
  const run = deviceWriteQueue.then(work, work);
  deviceWriteQueue = run.then(() => undefined, () => undefined);
  return run;
};

/**
 * On logout, turn this device's subscription back into a guest subscription
 * (user_id = NULL) so it stops receiving the previous user's personal reminders.
 */
export const detachPushDevice = async (): Promise<void> => {
  return enqueueDeviceWrite(async () => {
  try {
    const [deviceId, token, endpoint] = await Promise.all([
      storage.get('device-id'),
      storage.get('push-token'),
      storage.get('push-endpoint'),
    ]);
    if (!deviceId && !token && !endpoint) return;
    // Plain fetch on purpose: a 401/403 here must not trigger another logout.
    // Don't let a stalled connection hang logout or block the next login.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    try {
      await fetch(`${VITE_API_URL}/push/detach`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId, token, endpoint }),
        keepalive: true,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }
  } catch (err) {
    console.error('Failed to detach push subscription on logout:', err);
  }
  });
};

// Logout cleanups currently running (push detach + clearing the stored session).
// A new login waits for all of them so an old logout can't clear the new session afterwards.
const pendingLogoutCleanups = new Set<Promise<void>>();

export const trackLogoutCleanup = (cleanup: Promise<void>): Promise<void> => {
  const tracked: Promise<void> = cleanup.catch(() => { }).finally(() => {
    pendingLogoutCleanups.delete(tracked);
  });
  pendingLogoutCleanups.add(tracked);
  return cleanup;
};

export const waitForLogoutCleanup = async (): Promise<void> => {
  while (pendingLogoutCleanups.size > 0) {
    await Promise.all([...pendingLogoutCleanups]);
  }
};
