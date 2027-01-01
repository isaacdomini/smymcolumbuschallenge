import React from 'react';
import { createPortal } from 'react-dom';
import { SelectedVerse, groupSelectedVerses } from '../../utils/verses';

interface VerseActionBarProps {
  selectedVerses: SelectedVerse[];
  isAllSaved: boolean;
  saving: boolean;
  audioBarVisible: boolean;
  audioBarDismissed: boolean;
  onCopy: () => void;
  onShare: () => void;
  onToggleSave: () => void;
  onClear: () => void;
}

const VerseActionBar: React.FC<VerseActionBarProps> = ({
  selectedVerses,
  isAllSaved,
  saving,
  audioBarVisible,
  audioBarDismissed,
  onCopy,
  onShare,
  onToggleSave,
  onClear,
}) => {
  if (selectedVerses.length === 0 || typeof document === 'undefined') return null;

  const groups = groupSelectedVerses(selectedVerses);
  const label = groups.length === 1
    ? groups[0].reference
    : `${selectedVerses.length} verses selected`;

  const bottom = audioBarVisible
    ? (audioBarDismissed
      ? 'calc(var(--selah-bottom-nav-height, 4rem) + 4.5rem + env(safe-area-inset-bottom, 0px))'
      : 'calc(var(--selah-bottom-nav-height, 4rem) + 10.5rem + env(safe-area-inset-bottom, 0px))')
    : 'calc(var(--selah-bottom-nav-height, 4rem) + 0.75rem + env(safe-area-inset-bottom, 0px))';

  return createPortal(
    <div
      role="toolbar"
      aria-label="Verse actions"
      className="selah-verse-bar fixed left-3 right-3 z-[60] mx-auto max-w-lg rounded-2xl px-3.5 py-2.5 animate-fade-in"
      style={{ bottom }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-yellow-400">{label}</p>
          <p className="text-[11px] text-gray-400">
            {selectedVerses.length === 1 ? 'Tap more verses to multi-select' : `${selectedVerses.length} verses selected`}
          </p>
        </div>

        <button
          type="button"
          onClick={onClear}
          aria-label="Clear selected verses"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-400 hover:bg-gray-700/60 hover:text-white"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>

      <div className="mt-2.5 flex items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={onCopy}
          className="selah-btn-secondary flex min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border border-gray-600 bg-gray-800 px-2 py-2 text-xs font-semibold text-gray-100 hover:border-yellow-500/70 sm:gap-1.5 sm:px-3 sm:text-sm"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
          </svg>
          Copy
        </button>

        <button
          type="button"
          onClick={onShare}
          className="selah-btn-secondary flex min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border border-gray-600 bg-gray-800 px-2 py-2 text-xs font-semibold text-gray-100 hover:border-yellow-500/70 sm:gap-1.5 sm:px-3 sm:text-sm"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
            <circle cx="18" cy="5" r="3" />
            <circle cx="6" cy="12" r="3" />
            <circle cx="18" cy="19" r="3" />
            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
            <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
          </svg>
          Share
        </button>

        <button
          type="button"
          onClick={onToggleSave}
          disabled={saving}
          className={`selah-btn-primary flex min-w-0 flex-1 items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-bold transition-colors disabled:opacity-60 sm:gap-1.5 sm:px-3 sm:text-sm ${
            isAllSaved
              ? 'bg-green-600 hover:bg-green-500 text-white'
              : 'bg-yellow-500 hover:bg-yellow-400 text-gray-900'
          }`}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill={isAllSaved ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="shrink-0"
          >
            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
          </svg>
          {isAllSaved ? 'Saved' : 'Save'}
        </button>
      </div>
    </div>,
    document.body
  );
};

export default VerseActionBar;
