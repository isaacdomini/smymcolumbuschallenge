// Helpers for the native "Update Required" gate.

const normalize = (value: string | number | null | undefined): string =>
  value === null || value === undefined ? '' : String(value).trim();

const parseParts = (value: string): number[] | null => {
  if (!/^\d+(\.\d+)*$/.test(value)) return null;
  return value.split('.').map((part) => parseInt(part, 10));
};

/**
 * Compares two numeric dot-separated versions (e.g. "1.0.13" vs "2.1.0").
 * Returns a negative number if a < b, 0 if equal, positive if a > b.
 * Missing trailing parts count as 0 ("2.1" == "2.1.0").
 * If either side isn't a numeric version, falls back to a string comparison.
 */
export const compareSemver = (a: string | number | null | undefined, b: string | number | null | undefined): number => {
  const left = normalize(a);
  const right = normalize(b);
  const pa = parseParts(left);
  const pb = parseParts(right);

  if (!pa || !pb) {
    return left === right ? 0 : left < right ? -1 : 1;
  }

  const length = Math.max(pa.length, pb.length);
  for (let i = 0; i < length; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  return 0;
};

const parseBuild = (value: string | number | null | undefined): number | null => {
  const text = normalize(value);
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n > 0 ? n : null;
};

/**
 * Returns true when a native app is older than the configured minimum.
 * Fails open: if neither minimum is set, or the installed version/build can't
 * be read, it returns false.
 */
export const isUpdateRequired = (
  currentVersion: string | number | null | undefined,
  currentBuild: string | number | null | undefined,
  minVersion: string | number | null | undefined,
  minBuild: string | number | null | undefined
): boolean => {
  const minVersionText = normalize(minVersion);
  const minBuildNumber = parseBuild(minBuild);

  if (!minVersionText && minBuildNumber === null) return false;

  if (minVersionText) {
    const current = normalize(currentVersion);
    if (current && parseParts(current) && parseParts(minVersionText)) {
      const cmp = compareSemver(current, minVersionText);
      if (cmp < 0) return true;
      // Build numbers can restart with a new marketing version (e.g. 2.2.0 (1) after 2.1.0 (12)),
      // so only compare builds when the marketing versions are the same.
      if (cmp > 0) return false;
    }
  }

  if (minBuildNumber !== null) {
    const current = parseBuild(currentBuild);
    if (current !== null && current < minBuildNumber) {
      return true;
    }
  }

  return false;
};
