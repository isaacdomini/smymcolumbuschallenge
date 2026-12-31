import { useEffect, useState } from 'react';

export const FONT_SIZE_STORAGE_KEY = 'smym-reading-font-size';

export interface FontSizeStep {
  step: number;
  label: string;
  enSize: string;
  mlSize: string;
  enLineHeight: string;
  mlLineHeight: string;
}

export const READING_FONT_STEPS: FontSizeStep[] = [
  { step: 0, label: 'Small', enSize: '0.95rem', mlSize: '1rem', enLineHeight: '1.6', mlLineHeight: '1.95' },
  { step: 1, label: 'Default', enSize: '1.05rem', mlSize: '1.1rem', enLineHeight: '1.65', mlLineHeight: '2.05' },
  { step: 2, label: 'Large', enSize: '1.25rem', mlSize: '1.3rem', enLineHeight: '1.68', mlLineHeight: '2.05' },
  { step: 3, label: 'Extra Large', enSize: '1.45rem', mlSize: '1.5rem', enLineHeight: '1.7', mlLineHeight: '2.05' },
  { step: 4, label: 'Largest', enSize: '1.68rem', mlSize: '1.72rem', enLineHeight: '1.72', mlLineHeight: '2.05' },
];

export const DEFAULT_FONT_SIZE_STEP = 1;
export const MIN_FONT_SIZE_STEP = 0;
export const MAX_FONT_SIZE_STEP = READING_FONT_STEPS.length - 1;

const listeners = new Set<(step: number) => void>();
let storageListenerBound = false;

export function parseFontSizeStep(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(n)) return DEFAULT_FONT_SIZE_STEP;
  return Math.max(MIN_FONT_SIZE_STEP, Math.min(MAX_FONT_SIZE_STEP, n));
}

export function readStoredFontSizeStep(): number {
  if (typeof window === 'undefined') return DEFAULT_FONT_SIZE_STEP;
  try {
    const raw = window.localStorage.getItem(FONT_SIZE_STORAGE_KEY);
    if (raw === null || raw === '') return DEFAULT_FONT_SIZE_STEP;
    return parseFontSizeStep(raw);
  } catch {
    return DEFAULT_FONT_SIZE_STEP;
  }
}

export function getFontSizeStepInfo(step: number): FontSizeStep {
  return READING_FONT_STEPS[parseFontSizeStep(step)];
}

export function applyReadingFontSize(step?: number): number {
  const clamped = step !== undefined ? parseFontSizeStep(step) : readStoredFontSizeStep();
  const info = getFontSizeStepInfo(clamped);

  if (typeof document !== 'undefined' && document.documentElement) {
    const root = document.documentElement;
    root.dataset.readingFontSize = String(clamped);
    root.style.setProperty('--selah-reading-font-size', info.enSize);
    root.style.setProperty('--selah-reading-font-size-ml', info.mlSize);
    root.style.setProperty('--selah-reading-line-height', info.enLineHeight);
    root.style.setProperty('--selah-reading-line-height-ml', info.mlLineHeight);
  }
  return clamped;
}

function ensureStorageListener() {
  if (storageListenerBound || typeof window === 'undefined') return;
  storageListenerBound = true;
  window.addEventListener('storage', (e) => {
    if (e.key === FONT_SIZE_STORAGE_KEY) {
      const next = e.newValue === null ? DEFAULT_FONT_SIZE_STEP : parseFontSizeStep(e.newValue);
      applyReadingFontSize(next);
      listeners.forEach(fn => fn(next));
    }
  });
}

export function setReadingFontSize(step: number): number {
  const clamped = parseFontSizeStep(step);
  try {
    window.localStorage.setItem(FONT_SIZE_STORAGE_KEY, String(clamped));
  } catch {
    // Ignore storage errors
  }
  applyReadingFontSize(clamped);
  listeners.forEach(fn => fn(clamped));
  return clamped;
}

export function initReadingFontSize(): number {
  ensureStorageListener();
  return applyReadingFontSize();
}

export function useReadingFontSize() {
  const [fontSizeStep, setStepState] = useState<number>(() => readStoredFontSizeStep());

  useEffect(() => {
    ensureStorageListener();
    const current = applyReadingFontSize();
    setStepState(current);
    const listener = (next: number) => setStepState(next);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const stepInfo = getFontSizeStepInfo(fontSizeStep);

  return {
    fontSizeStep,
    stepInfo,
    steps: READING_FONT_STEPS,
    minStep: MIN_FONT_SIZE_STEP,
    maxStep: MAX_FONT_SIZE_STEP,
    setFontSizeStep: setReadingFontSize,
    decreaseFontSize: () => setReadingFontSize(fontSizeStep - 1),
    increaseFontSize: () => setReadingFontSize(fontSizeStep + 1),
  };
}
