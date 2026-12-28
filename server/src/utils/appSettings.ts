import pool from '../db/pool.js';

// Per-platform minimum app versions used by the native "Update Required" gate.
// Everything is null until an admin sets it, so nobody is blocked by default.
export interface PlatformMinimum {
  version: string | null;
  build: number | null;
}

export interface MinimumVersions {
  ios: PlatformMinimum;
  android: PlatformMinimum;
}

export const MIN_VERSION_KEYS = [
  'min_ios_version',
  'min_ios_build',
  'min_android_version',
  'min_android_build',
] as const;

export type MinVersionKey = typeof MIN_VERSION_KEYS[number];

const VERSION_PATTERN = /^\d+(\.\d+){0,3}$/;

const emptyMinimums = (): MinimumVersions => ({
  ios: { version: null, build: null },
  android: { version: null, build: null },
});

const parseBuild = (value: string | null | undefined): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const parseVersion = (value: string | null | undefined): string | null => {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return VERSION_PATTERN.test(trimmed) ? trimmed : null;
};

export const getMinimumVersions = async (): Promise<MinimumVersions> => {
  const minimums = emptyMinimums();
  try {
    const result = await pool.query(
      'SELECT key, value FROM app_settings WHERE key = ANY($1::text[])',
      [MIN_VERSION_KEYS as unknown as string[]]
    );
    for (const row of result.rows) {
      switch (row.key as MinVersionKey) {
        case 'min_ios_version':
          minimums.ios.version = parseVersion(row.value);
          break;
        case 'min_ios_build':
          minimums.ios.build = parseBuild(row.value);
          break;
        case 'min_android_version':
          minimums.android.version = parseVersion(row.value);
          break;
        case 'min_android_build':
          minimums.android.build = parseBuild(row.value);
          break;
      }
    }
  } catch (error) {
    // Fail open: if the table is missing or the DB is down, don't block anyone.
    console.error('Error fetching minimum app versions:', error);
  }
  return minimums;
};

type ValidationResult =
  | { ok: true; updates: Partial<Record<MinVersionKey, string | null>> }
  | { ok: false; error: string };

// Accepts any subset of the four keys. null, undefined or '' clears a value.
export const validateMinimumVersionsInput = (body: unknown): ValidationResult => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Request body must be an object' };
  }

  const input = body as Record<string, unknown>;
  const unknownKeys = Object.keys(input).filter(
    (key) => !(MIN_VERSION_KEYS as readonly string[]).includes(key)
  );
  if (unknownKeys.length > 0) {
    return { ok: false, error: `Unknown setting(s): ${unknownKeys.join(', ')}` };
  }

  const updates: Partial<Record<MinVersionKey, string | null>> = {};

  for (const key of MIN_VERSION_KEYS) {
    if (!(key in input)) continue;
    const raw = input[key];

    if (raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '')) {
      updates[key] = null;
      continue;
    }

    if (key.endsWith('_version')) {
      if (typeof raw !== 'string' || !VERSION_PATTERN.test(raw.trim())) {
        return { ok: false, error: `${key} must be a version like 2.1.0, or empty to clear it` };
      }
      updates[key] = raw.trim();
    } else {
      const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
      if (!Number.isInteger(n) || n <= 0 || n > 2147483647) {
        return { ok: false, error: `${key} must be a positive whole number, or empty to clear it` };
      }
      updates[key] = String(n);
    }
  }

  return { ok: true, updates };
};

export const updateMinimumVersions = async (
  updates: Partial<Record<MinVersionKey, string | null>>
): Promise<MinimumVersions> => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const [key, value] of Object.entries(updates)) {
      await client.query(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ($1, $2, CURRENT_TIMESTAMP)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
        [key, value]
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return getMinimumVersions();
};

// Flat shape used by the admin endpoints.
export const toFlatMinimumVersions = (m: MinimumVersions) => ({
  min_ios_version: m.ios.version,
  min_ios_build: m.ios.build,
  min_android_version: m.android.version,
  min_android_build: m.android.build,
});
