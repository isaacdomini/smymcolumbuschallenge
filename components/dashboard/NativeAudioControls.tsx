import React from 'react';

interface NativeAudioControlsProps {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  onTogglePlay: () => void;
  onSeekBy: (seconds: number) => void;
  onSeekTo: (seconds: number) => void;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * In-page controls for the native background audio player, which has no built-in
 * UI of its own (unlike the HTML5 <audio controls> element used on the web).
 */
const NativeAudioControls: React.FC<NativeAudioControlsProps> = ({
  isPlaying, currentTime, duration, onTogglePlay, onSeekBy, onSeekTo,
}) => {
  const max = duration > 0 ? duration : 0;
  return (
    <div className="selah-inset-panel w-full rounded-lg border border-gray-600 bg-gray-900 px-3 py-3" role="group" aria-label="Audio player">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => onSeekBy(-15)}
          className="selah-btn-secondary rounded-lg border border-gray-600 px-2.5 py-1.5 text-xs font-semibold text-gray-200 hover:border-yellow-500/60"
          aria-label="Back 15 seconds"
        >
          −15s
        </button>
        <button
          type="button"
          onClick={onTogglePlay}
          className="selah-btn-primary flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-yellow-500 text-gray-900 hover:bg-yellow-400"
          aria-label={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? (
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <rect x="6" y="5" width="4" height="14" rx="1"></rect>
              <rect x="14" y="5" width="4" height="14" rx="1"></rect>
            </svg>
          ) : (
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"></path>
            </svg>
          )}
        </button>
        <button
          type="button"
          onClick={() => onSeekBy(15)}
          className="selah-btn-secondary rounded-lg border border-gray-600 px-2.5 py-1.5 text-xs font-semibold text-gray-200 hover:border-yellow-500/60"
          aria-label="Forward 15 seconds"
        >
          +15s
        </button>
        <span className="ml-auto text-xs tabular-nums text-gray-300">
          {formatTime(currentTime)} / {formatTime(duration)}
        </span>
      </div>
      <input
        type="range"
        min={0}
        max={max}
        step={1}
        value={Math.min(currentTime, max)}
        onChange={e => onSeekTo(Number(e.target.value))}
        disabled={max <= 0}
        aria-label="Seek audio"
        className="mt-3 w-full accent-yellow-500"
      />
    </div>
  );
};

export default NativeAudioControls;
