import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useReadingFontSize } from '../../utils/readingFontSize';
import { ThemePreference, useThemePreference } from '../../utils/theme';

const SunIcon: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
  </svg>
);

const MoonIcon: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </svg>
);

const THEME_OPTIONS: { value: ThemePreference; label: string; icon: React.ReactNode }[] = [
  {
    value: 'light',
    label: 'Light',
    icon: <SunIcon />,
  },
  {
    value: 'dark',
    label: 'Dark',
    icon: <MoonIcon />,
  },
  {
    value: 'system',
    label: 'System',
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
        <line x1="8" y1="21" x2="16" y2="21" />
        <line x1="12" y1="17" x2="12" y2="21" />
      </svg>
    ),
  },
];

export const ThemeSegmentedControl: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { themePreference, setThemePreference } = useThemePreference();

  return (
    <div
      className="selah-segmented flex w-full bg-gray-900 border border-gray-600 rounded-lg p-0.5"
      role="group"
      aria-label="Appearance theme"
    >
      {THEME_OPTIONS.map(option => {
        const active = themePreference === option.value;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => setThemePreference(option.value)}
            aria-pressed={active}
            className={`selah-segmented-btn flex-1 inline-flex items-center justify-center gap-1.5 rounded-md font-semibold transition-colors ${
              compact ? 'px-2.5 py-2 text-xs' : 'px-3 py-2 text-sm'
            } ${
              active
                ? 'selah-segmented-active bg-yellow-500 text-gray-900'
                : 'text-gray-300 hover:text-white'
            }`}
          >
            {option.icon}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
};

export const FontSizeStepper: React.FC<{ showPreview?: boolean }> = ({ showPreview = false }) => {
  const { fontSizeStep, stepInfo, steps, minStep, maxStep, setFontSizeStep, decreaseFontSize, increaseFontSize } = useReadingFontSize();

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-gray-200">
          Text size: <strong className="text-yellow-400">{stepInfo.label}</strong>
        </span>
        <span className="text-xs text-gray-400 tabular-nums">
          {fontSizeStep + 1} / {steps.length}
        </span>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={decreaseFontSize}
          disabled={fontSizeStep <= minStep}
          aria-label="Decrease reading text size"
          className="selah-btn-secondary flex h-11 min-w-[3.25rem] items-center justify-center rounded-lg border border-gray-600 bg-gray-900 px-3 text-base font-bold text-gray-100 hover:border-yellow-500 disabled:opacity-35"
        >
          A−
        </button>

        <div className="flex flex-1 items-center justify-between gap-1.5 px-1" role="group" aria-label="Reading text size steps">
          {steps.map(s => {
            const active = s.step === fontSizeStep;
            return (
              <button
                key={s.step}
                type="button"
                onClick={() => setFontSizeStep(s.step)}
                aria-label={`Set reading text size to ${s.label}`}
                aria-pressed={active}
                title={s.label}
                className={`h-8 flex-1 rounded-full transition-all flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-yellow-400 ${
                  active ? 'bg-yellow-500/20' : 'hover:bg-gray-700/60'
                }`}
              >
                <span
                  className={`block rounded-full transition-all ${
                    active
                      ? 'h-3.5 w-3.5 bg-yellow-500 shadow-sm'
                      : 'h-2 w-2 bg-gray-500'
                  }`}
                />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={increaseFontSize}
          disabled={fontSizeStep >= maxStep}
          aria-label="Increase reading text size"
          className="selah-btn-secondary flex h-11 min-w-[3.25rem] items-center justify-center rounded-lg border border-gray-600 bg-gray-900 px-3 text-lg font-bold text-gray-100 hover:border-yellow-500 disabled:opacity-35"
        >
          A+
        </button>
      </div>

      {showPreview && (
        <p className="selah-reading-text selah-inset-panel rounded-lg border border-gray-700 bg-gray-900/60 px-3.5 py-2.5 text-gray-200">
          In the beginning when God created the heavens and the earth…
        </p>
      )}
    </div>
  );
};

interface ReadingDisplayControlsProps {
  /** Optional callback fired when font size changes (e.g. if caller wants to force re-measure). */
  onFontSizeChange?: (step: number) => void;
}

const ReadingDisplayControls: React.FC<ReadingDisplayControlsProps> = ({ onFontSizeChange }) => {
  const [open, setOpen] = useState(false);
  const [panelPos, setPanelPos] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const { fontSizeStep } = useReadingFontSize();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const prevStepRef = useRef(fontSizeStep);

  useEffect(() => {
    if (prevStepRef.current !== fontSizeStep) {
      prevStepRef.current = fontSizeStep;
      onFontSizeChange?.(fontSizeStep);
    }
  }, [fontSizeStep, onFontSizeChange]);

  const updatePanelPosition = useCallback(() => {
    const button = buttonRef.current;
    if (!button || typeof window === 'undefined') return;
    const rect = button.getBoundingClientRect();
    const margin = 12;
    const gap = 8;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const panelWidth = Math.min(304, Math.max(0, viewportWidth - margin * 2));
    const measuredHeight = panelRef.current?.offsetHeight ?? 230;

    let left = rect.right - panelWidth;
    left = Math.max(margin, Math.min(left, viewportWidth - panelWidth - margin));

    const spaceBelow = viewportHeight - rect.bottom - gap - margin;
    const spaceAbove = rect.top - gap - margin;
    let top: number;
    let maxHeight: number;
    if (spaceBelow >= measuredHeight || spaceBelow >= spaceAbove) {
      top = Math.max(margin, rect.bottom + gap);
      maxHeight = Math.max(120, spaceBelow);
    } else {
      maxHeight = Math.max(120, spaceAbove);
      top = Math.max(margin, rect.top - gap - Math.min(measuredHeight, maxHeight));
    }

    setPanelPos({ top, left, maxHeight });
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPanelPos(null);
      return;
    }
    updatePanelPosition();
    const raf = window.requestAnimationFrame(updatePanelPosition);
    window.addEventListener('resize', updatePanelPosition);
    window.addEventListener('scroll', updatePanelPosition, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', updatePanelPosition);
      window.removeEventListener('scroll', updatePanelPosition, true);
    };
  }, [open, updatePanelPosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const panel = open && typeof document !== 'undefined'
    ? createPortal(
      <div
        ref={panelRef}
        role="dialog"
        aria-label="Reading display settings"
        style={
          panelPos
            ? { top: `${panelPos.top}px`, left: `${panelPos.left}px`, maxHeight: `${panelPos.maxHeight}px` }
            : { top: '-9999px', left: '-9999px' }
        }
        className="selah-display-panel fixed z-[1000] w-[min(19rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl border border-gray-600 bg-gray-800 p-4 shadow-2xl animate-fade-in"
      >
        <div className="space-y-4">
          <FontSizeStepper />
          <div className="border-t border-gray-700 pt-3.5">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-400">
              Appearance
            </p>
            <ThemeSegmentedControl compact />
          </div>
        </div>
      </div>,
      document.body
    )
    : null;

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Text size and theme"
        title="Text size and theme"
        className={`selah-btn-secondary inline-flex h-[38px] items-center justify-center rounded-lg border px-3 text-sm font-bold transition-colors ${
          open
            ? 'border-yellow-500 bg-yellow-500/20 text-yellow-300'
            : 'border-gray-600 bg-gray-900 text-gray-200 hover:border-yellow-500/70 hover:text-yellow-300'
        }`}
      >
        Aa
      </button>

      {panel}
    </div>
  );
};

export const HeaderQuickControls: React.FC = () => {
  const { resolvedTheme, toggleTheme } = useThemePreference();
  const { fontSizeStep, minStep, maxStep, decreaseFontSize, increaseFontSize } = useReadingFontSize();
  const isDark = resolvedTheme === 'dark';
  const atMin = fontSizeStep <= minStep;
  const atMax = fontSizeStep >= maxStep;

  return (
    <div className="flex items-center gap-1 min-[360px]:gap-1.5 shrink-0">
      <div
        className="selah-header-tool-group inline-flex items-center overflow-hidden"
        role="group"
        aria-label="Reading text size"
      >
        <button
          type="button"
          onClick={decreaseFontSize}
          disabled={atMin}
          aria-label="Decrease reading text size"
          title={atMin ? 'Minimum text size' : 'Decrease text size'}
          className="selah-header-tool-btn inline-flex h-8 w-7 sm:h-9 sm:w-9 items-center justify-center text-[12px] sm:text-[13px] font-bold leading-none tracking-tight"
        >
          A−
        </button>
        <span className="selah-header-tool-divider h-4 w-px shrink-0" aria-hidden="true" />
        <button
          type="button"
          onClick={increaseFontSize}
          disabled={atMax}
          aria-label="Increase reading text size"
          title={atMax ? 'Maximum text size' : 'Increase text size'}
          className="selah-header-tool-btn inline-flex h-8 w-7 sm:h-9 sm:w-9 items-center justify-center text-[13px] sm:text-sm font-bold leading-none tracking-tight"
        >
          A+
        </button>
      </div>

      <button
        type="button"
        onClick={toggleTheme}
        aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        className="selah-header-tool-group selah-header-tool-btn inline-flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center"
      >
        {isDark ? <SunIcon size={16} /> : <MoonIcon size={16} />}
      </button>
    </div>
  );
};

export default ReadingDisplayControls;
