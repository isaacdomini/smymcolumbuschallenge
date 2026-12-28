import { Capacitor } from '@capacitor/core';

export type PlatformDesign = 'liquid-glass' | 'm3-expressive' | 'default';

const SESSION_OVERRIDE_KEY = 'selah_ui_override';

const DESIGN_CLASSES: Record<Exclude<PlatformDesign, 'default'>, string> = {
  'liquid-glass': 'design-liquid-glass',
  'm3-expressive': 'design-m3-expressive',
};

export function parseUiOverride(value: string | null | undefined): PlatformDesign | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'glass' || normalized === 'liquid-glass' || normalized === 'apple' || normalized === 'ios' || normalized === 'mac') {
    return 'liquid-glass';
  }
  if (normalized === 'm3e' || normalized === 'm3-expressive' || normalized === 'm3' || normalized === 'android' || normalized === 'material') {
    return 'm3-expressive';
  }
  if (normalized === 'default' || normalized === 'none' || normalized === 'neutral' || normalized === 'reset') {
    return 'default';
  }
  return null;
}

function readQueryOverride(): PlatformDesign | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const parsed = parseUiOverride(params.get('ui'));
    if (parsed !== null) {
      try {
        window.sessionStorage.setItem(SESSION_OVERRIDE_KEY, parsed);
      } catch {
        // Ignore storage errors (private browsing / restricted webview)
      }
      return parsed;
    }
  } catch {
    // Ignore malformed URLs
  }
  return null;
}

function readSessionOverride(): PlatformDesign | null {
  if (typeof window === 'undefined') return null;
  try {
    return parseUiOverride(window.sessionStorage.getItem(SESSION_OVERRIDE_KEY));
  } catch {
    return null;
  }
}

export function detectPlatformDesign(): PlatformDesign {
  const queryOverride = readQueryOverride();
  if (queryOverride !== null) return queryOverride;

  const sessionOverride = readSessionOverride();
  if (sessionOverride !== null) return sessionOverride;

  try {
    const nativePlatform = Capacitor.getPlatform();
    if (nativePlatform === 'ios') return 'liquid-glass';
    if (nativePlatform === 'android') return 'm3-expressive';
  } catch {
    // Fall back to browser UA detection if Capacitor is unavailable
  }

  if (typeof navigator === 'undefined') return 'default';

  const ua = navigator.userAgent || '';
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ||
    navigator.platform ||
    '';

  if (/Android/i.test(ua) || /Android/i.test(platform)) {
    return 'm3-expressive';
  }

  if (/iPhone|iPad|iPod/i.test(ua)) {
    return 'liquid-glass';
  }

  // Covers macOS browsers and iPadOS desktop-mode Safari (MacIntel + touch points)
  if (/Macintosh|Mac OS X/i.test(ua) || /Mac/i.test(platform)) {
    return 'liquid-glass';
  }

  return 'default';
}

export function applyPlatformDesign(override?: PlatformDesign): PlatformDesign {
  const design = override ?? detectPlatformDesign();
  if (typeof document === 'undefined' || !document.documentElement) {
    return design;
  }

  const root = document.documentElement;
  root.classList.remove(DESIGN_CLASSES['liquid-glass'], DESIGN_CLASSES['m3-expressive']);

  if (design !== 'default') {
    root.classList.add(DESIGN_CLASSES[design]);
  }
  root.dataset.uiDesign = design;

  return design;
}
