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

/**
 * On logout, turn this device's subscription back into a guest subscription
 * (user_id = NULL) so it stops receiving the previous user's personal reminders.
 */
export const detachPushDevice = async (): Promise<void> => {
  try {
    const [deviceId, token, endpoint] = await Promise.all([
      storage.get('device-id'),
      storage.get('push-token'),
      storage.get('push-endpoint'),
    ]);
    if (!deviceId && !token && !endpoint) return;
    // Plain fetch on purpose: a 401/403 here must not trigger another logout.
    await fetch(`${VITE_API_URL}/push/detach`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId, token, endpoint }),
      keepalive: true,
    });
  } catch (err) {
    console.error('Failed to detach push subscription on logout:', err);
  }
};

// Logout cleanup currently running (push detach + clearing the stored session).
// A new login waits for it so the old logout can't clear the new session afterwards.
let pendingLogoutCleanup: Promise<void> | null = null;

export const trackLogoutCleanup = (cleanup: Promise<void>): Promise<void> => {
  const tracked = cleanup.catch(() => { }).finally(() => {
    if (pendingLogoutCleanup === tracked) pendingLogoutCleanup = null;
  });
  pendingLogoutCleanup = tracked;
  return cleanup;
};

export const waitForLogoutCleanup = async (): Promise<void> => {
  while (pendingLogoutCleanup) {
    await pendingLogoutCleanup;
  }
};
