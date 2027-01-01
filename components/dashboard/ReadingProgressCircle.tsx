import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface ReadingProgressCircleProps {
  /** Container wrapping the reading passages (measured for 0-100% progress). */
  contentRef: React.RefObject<HTMLElement | null>;
  /** Anchor element inside the scroll container (used to locate Ionic's ion-content). */
  scrollAnchorRef: React.RefObject<HTMLElement | null>;
  /** Displayed plan day number. */
  day: number;
  /** Whether the displayed day is currently marked complete. */
  completed: boolean;
  /** Monotonic counter incremented when a day transitions to completed (triggers the burst). */
  celebrationKey: number;
  /** Plan day number that triggered the latest celebration. */
  celebrationDay: number | null;
  /** Whether floating audio controls are mounted. */
  audioBarVisible: boolean;
  /** Whether floating audio controls are collapsed to the recall pill. */
  audioBarDismissed: boolean;
  /** Used to re-measure when language or reading content changes. */
  contentKey: string;
  onScrollToTop: () => void;
}

const SIZE = 48;
const STROKE = 4;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const BURST_PARTICLES = Array.from({ length: 12 }, (_, i) => {
  const angle = (i / 12) * Math.PI * 2 - Math.PI / 2;
  const distance = i % 2 === 0 ? 34 : 26;
  const colors = ['#22c55e', '#facc15', '#4ade80', '#fb923c', '#fde047', '#34d399'];
  return {
    id: i,
    x: `${Math.round(Math.cos(angle) * distance)}px`,
    y: `${Math.round(Math.sin(angle) * distance)}px`,
    color: colors[i % colors.length],
    size: i % 2 === 0 ? 6 : 5,
    delay: `${(i % 3) * 25}ms`,
  };
});

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

const ReadingProgressCircle: React.FC<ReadingProgressCircleProps> = ({
  contentRef,
  scrollAnchorRef,
  day,
  completed,
  celebrationKey,
  celebrationDay,
  audioBarVisible,
  audioBarDismissed,
  contentKey,
  onScrollToTop,
}) => {
  const [progress, setProgress] = useState(0);
  const [bursting, setBursting] = useState(false);

  // Measure scroll progress through the current reading container (supports Ionic IonContent and window).
  useEffect(() => {
    let cancelled = false;
    let scrollEl: HTMLElement | null = null;
    let rafId: number | null = null;
    let resizeObserver: ResizeObserver | null = null;

    const measure = () => {
      rafId = null;
      const content = contentRef.current;
      if (!content) {
        setProgress(0);
        return;
      }
      const rect = content.getBoundingClientRect();
      const rootEl = scrollEl && scrollEl !== document.documentElement && scrollEl !== document.body
        ? scrollEl
        : null;
      const viewportTop = rootEl ? rootEl.getBoundingClientRect().top : 0;
      const viewportHeight = rootEl ? rootEl.clientHeight : window.innerHeight;
      const scrollable = rect.height - viewportHeight;

      if (scrollable <= 0) {
        // Content fits on screen: 100% once bottom is visible, otherwise proportional.
        const visibleBottom = viewportTop + viewportHeight;
        setProgress(rect.bottom <= visibleBottom + 8 ? 1 : clamp((visibleBottom - rect.top) / Math.max(rect.height, 1), 0, 1));
        return;
      }
      const scrolled = viewportTop - rect.top;
      setProgress(clamp(scrolled / scrollable, 0, 1));
    };

    const scheduleMeasure = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(measure);
    };

    const setup = async () => {
      const ionContent = scrollAnchorRef.current?.closest('ion-content') as (HTMLElement & { getScrollElement?: () => Promise<HTMLElement> }) | null;
      if (ionContent?.getScrollElement) {
        try {
          scrollEl = await ionContent.getScrollElement();
        } catch {
          scrollEl = null;
        }
      }
      if (cancelled) return;

      const rootEl = scrollEl && scrollEl !== document.documentElement && scrollEl !== document.body
        ? scrollEl
        : null;
      const target: EventTarget = rootEl ?? window;

      target.addEventListener('scroll', scheduleMeasure, { passive: true });
      window.addEventListener('resize', scheduleMeasure, { passive: true });

      if (typeof ResizeObserver !== 'undefined' && contentRef.current) {
        resizeObserver = new ResizeObserver(scheduleMeasure);
        resizeObserver.observe(contentRef.current);
      }

      measure();
    };

    setup();

    return () => {
      cancelled = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      const rootEl = scrollEl && scrollEl !== document.documentElement && scrollEl !== document.body
        ? scrollEl
        : null;
      (rootEl ?? window).removeEventListener('scroll', scheduleMeasure);
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [contentRef, scrollAnchorRef, contentKey]);

  const lastCelebrationKeyRef = useRef(celebrationKey);

  // Stop any in-progress burst when switching to a different reading day.
  useEffect(() => {
    setBursting(false);
  }, [day]);

  // Trigger celebratory burst only for the day that completed and is currently displayed.
  useEffect(() => {
    if (celebrationKey === 0 || celebrationKey === lastCelebrationKeyRef.current) return;
    lastCelebrationKeyRef.current = celebrationKey;
    if (celebrationDay !== day) return;
    if (prefersReducedMotion()) {
      setBursting(false);
      return;
    }
    setBursting(true);
    const timer = window.setTimeout(() => setBursting(false), 950);
    return () => window.clearTimeout(timer);
  }, [celebrationKey, celebrationDay, day]);

  const effectiveProgress = completed ? 1 : progress;
  const pct = Math.round(effectiveProgress * 100);
  const hue = Math.round(effectiveProgress * 120); // 0 = red -> 60 = yellow -> 120 = green
  const strokeColor = completed ? '#22c55e' : `hsl(${hue}, 82%, 52%)`;
  const dashOffset = CIRCUMFERENCE * (1 - effectiveProgress);

  const bottom = audioBarVisible
    ? (audioBarDismissed
      ? 'calc(var(--selah-bottom-nav-height, 4rem) + 4.25rem + env(safe-area-inset-bottom, 0px))'
      : 'calc(var(--selah-bottom-nav-height, 4rem) + 10rem + env(safe-area-inset-bottom, 0px))')
    : 'calc(var(--selah-bottom-nav-height, 4rem) + 1rem + env(safe-area-inset-bottom, 0px))';

  const ariaLabel = completed
    ? `Day ${day} reading completed. Scroll to top`
    : `Reading progress: ${pct}%. Scroll to top`;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed right-4 z-40 pointer-events-none"
      style={{ bottom }}
    >
      <div className="relative flex items-center justify-center">
        {bursting && (
          <div className="selah-progress-burst pointer-events-none absolute inset-0" aria-hidden="true">
            {BURST_PARTICLES.map(p => (
              <span
                key={p.id}
                className="selah-progress-particle"
                style={{
                  '--burst-x': p.x,
                  '--burst-y': p.y,
                  '--burst-color': p.color,
                  width: `${p.size}px`,
                  height: `${p.size}px`,
                  animationDelay: p.delay,
                } as React.CSSProperties}
              />
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={onScrollToTop}
          aria-label={ariaLabel}
          title={ariaLabel}
          className={`selah-progress-circle pointer-events-auto relative flex h-12 w-12 items-center justify-center rounded-full border border-gray-600/80 bg-gray-800/95 text-white shadow-lg backdrop-blur transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-yellow-400 active:scale-95 ${
            completed ? 'is-completed border-green-500/60' : ''
          } ${bursting ? 'is-bursting' : ''}`}
        >
          <svg
            width={SIZE}
            height={SIZE}
            viewBox={`0 0 ${SIZE} ${SIZE}`}
            className="absolute inset-0 -rotate-90"
            aria-hidden="true"
          >
            <circle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={RADIUS}
              fill="none"
              stroke="rgba(148, 163, 184, 0.25)"
              strokeWidth={STROKE}
            />
            <circle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={RADIUS}
              fill="none"
              stroke={strokeColor}
              strokeWidth={STROKE}
              strokeLinecap="round"
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              style={{ transition: 'stroke-dashoffset 120ms linear, stroke 180ms ease' }}
            />
          </svg>
          {completed ? (
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#4ade80"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="relative"
              aria-hidden="true"
            >
              <path d="m5 13 4 4L19 7" />
            </svg>
          ) : (
            <span
              className="relative text-[11px] font-bold tabular-nums leading-none"
              style={{ color: strokeColor }}
              aria-hidden="true"
            >
              {pct}%
            </span>
          )}
        </button>
      </div>
    </div>,
    document.body
  );
};

export default ReadingProgressCircle;
