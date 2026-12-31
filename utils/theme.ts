import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'selah-theme';
export const DARK_THEME_COLOR = '#20272E';
export const LIGHT_THEME_COLOR = '#FFFCF5';

const listeners = new Set<(pref: ThemePreference, resolved: ResolvedTheme) => void>();
let systemListenerBound = false;

export function parseThemePreference(value: unknown): ThemePreference {
  if (value === 'light' || value === 'dark' || value === 'system') return value;
  return 'dark';
}

export function readStoredThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'dark';
  try {
    return parseThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'dark';
  }
}

export function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return true;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveTheme(pref: ThemePreference, systemPrefersDark: boolean = getSystemPrefersDark()): ResolvedTheme {
  if (pref === 'system') return systemPrefersDark ? 'dark' : 'light';
  return pref;
}

export function getOppositeTheme(resolved: ResolvedTheme): ResolvedTheme {
  return resolved === 'dark' ? 'light' : 'dark';
}

function updateThemeColorMeta(resolved: ResolvedTheme) {
  if (typeof document === 'undefined') return;
  const color = resolved === 'dark' ? DARK_THEME_COLOR : LIGHT_THEME_COLOR;
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    document.head?.appendChild(meta);
  }
  meta.setAttribute('content', color);
}

function updateNativeStatusBar(resolved: ResolvedTheme) {
  try {
    if (!Capacitor.isNativePlatform()) return;
    // Capacitor Style.Dark = light text on dark background; Style.Light = dark text on light background.
    StatusBar.setStyle({ style: resolved === 'dark' ? Style.Dark : Style.Light }).catch(() => { });
  } catch {
    // Ignore when running outside native Capacitor shells
  }
}

export function applyTheme(pref?: ThemePreference): { preference: ThemePreference; resolved: ResolvedTheme } {
  const preference = pref ?? readStoredThemePreference();
  const resolved = resolveTheme(preference);

  if (typeof document !== 'undefined' && document.documentElement) {
    const root = document.documentElement;
    if (resolved === 'dark') {
      root.classList.add('dark', 'ion-palette-dark');
    } else {
      root.classList.remove('dark', 'ion-palette-dark');
    }
    root.dataset.theme = resolved;
    root.dataset.themePreference = preference;
    root.style.colorScheme = resolved;
    updateThemeColorMeta(resolved);
  }

  updateNativeStatusBar(resolved);
  return { preference, resolved };
}

function ensureSystemListener() {
  if (systemListenerBound || typeof window === 'undefined' || !window.matchMedia) return;
  systemListenerBound = true;
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => {
    const pref = readStoredThemePreference();
    if (pref === 'system') {
      const { resolved } = applyTheme('system');
      listeners.forEach(fn => fn('system', resolved));
    }
  };
  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', onChange);
  } else if (typeof (mq as MediaQueryList & { addListener?: (fn: () => void) => void }).addListener === 'function') {
    (mq as MediaQueryList & { addListener: (fn: () => void) => void }).addListener(onChange);
  }

  window.addEventListener('storage', (e) => {
    if (e.key === THEME_STORAGE_KEY) {
      const next = parseThemePreference(e.newValue);
      const { resolved } = applyTheme(next);
      listeners.forEach(fn => fn(next, resolved));
    }
  });
}

export function setThemePreference(pref: ThemePreference): ResolvedTheme {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, pref);
  } catch {
    // Ignore storage errors (private browsing / restricted webview)
  }
  const { resolved } = applyTheme(pref);
  listeners.forEach(fn => fn(pref, resolved));
  return resolved;
}

export function initTheme(): { preference: ThemePreference; resolved: ResolvedTheme } {
  ensureSystemListener();
  return applyTheme();
}

export function useThemePreference() {
  const [state, setState] = useState<{ preference: ThemePreference; resolved: ResolvedTheme }>(() => {
    const preference = readStoredThemePreference();
    return { preference, resolved: resolveTheme(preference) };
  });

  useEffect(() => {
    ensureSystemListener();
    const current = applyTheme();
    setState(current);
    const listener = (preference: ThemePreference, resolved: ResolvedTheme) => {
      setState({ preference, resolved });
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  return {
    themePreference: state.preference,
    resolvedTheme: state.resolved,
    setThemePreference,
    toggleTheme: () => setThemePreference(getOppositeTheme(state.resolved)),
  };
}
