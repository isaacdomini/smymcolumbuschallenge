import React from 'react';
import { createPortal } from 'react-dom';

interface FloatingAudioControlsProps {
  day: number;
  languageLabel: string;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  dismissed: boolean;
  onTogglePlay: () => void;
  onSeekBy: (seconds: number) => void;
  onSeekTo: (seconds: number) => void;
  onDismiss: () => void;
  onRecall: () => void;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

const SpeakerIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
    <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
  </svg>
);

const FloatingAudioControls: React.FC<FloatingAudioControlsProps> = ({
  day, languageLabel, isPlaying, currentTime, duration, dismissed,
  onTogglePlay, onSeekBy, onSeekTo, onDismiss, onRecall,
}) => {
  if (typeof document === 'undefined') return null;

  const bottom = 'calc(var(--selah-bottom-nav-height, 4rem) + 0.75rem + env(safe-area-inset-bottom, 0px))';

  if (dismissed) {
    return createPortal(
      <button
        type="button"
        onClick={onRecall}
        aria-label="Show audio controls"
        className="selah-floating-pill fixed right-4 z-50 flex items-center gap-2 rounded-full border border-yellow-500/40 bg-gray-800/95 px-3 py-2 text-sm font-semibold text-yellow-300 shadow-lg backdrop-blur"
        style={{ bottom }}
      >
        <span className="relative flex h-2.5 w-2.5">
          {isPlaying && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-yellow-400 opacity-75"></span>}
          <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${isPlaying ? 'bg-yellow-400' : 'bg-gray-500'}`}></span>
        </span>
        <SpeakerIcon />
        <span>{isPlaying ? 'Playing' : 'Controls'}</span>
      </button>,
      document.body
    );
  }

  const max = duration > 0 ? duration : 0;

  return createPortal(
    <div
      className="selah-floating-bar fixed left-4 right-4 z-50 mx-auto max-w-2xl rounded-2xl border border-yellow-500/30 bg-gray-800/95 px-3 py-3 shadow-2xl backdrop-blur"
      style={{ bottom }}
      role="region"
      aria-label="Audio controls"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-sm font-semibold text-yellow-300">
          Day {day} · {languageLabel} Audio
        </p>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs tabular-nums text-gray-300">{formatTime(currentTime)} / {formatTime(duration)}</span>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Hide audio controls"
            className="rounded-md px-2 py-1 text-lg leading-none text-gray-400 hover:text-white"
          >
            ×
          </button>
        </div>
      </div>
      <input
        type="range"
        min={0}
        max={max || 0}
        step={1}
        value={Math.min(currentTime, max || 0)}
        onChange={e => onSeekTo(Number(e.target.value))}
        aria-label="Seek audio"
        className="mt-2 w-full accent-yellow-500"
      />
      <div className="mt-2 flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => onSeekBy(-15)}
          className="selah-btn-secondary rounded-lg border border-gray-600 px-3 py-1.5 text-sm font-semibold text-gray-200 hover:border-yellow-500/60"
          aria-label="Back 15 seconds"
        >
          −15s
        </button>
        <button
          type="button"
          onClick={onTogglePlay}
          className="selah-btn-primary rounded-full bg-yellow-500 px-5 py-2 text-sm font-bold text-gray-900 hover:bg-yellow-400"
          aria-label={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? 'Pause' : 'Play'}
        </button>
        <button
          type="button"
          onClick={() => onSeekBy(15)}
          className="selah-btn-secondary rounded-lg border border-gray-600 px-3 py-1.5 text-sm font-semibold text-gray-200 hover:border-yellow-500/60"
          aria-label="Forward 15 seconds"
        >
          +15s
        </button>
      </div>
    </div>,
    document.body
  );
};

export default FloatingAudioControls;
