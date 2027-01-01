import React, { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../hooks/useAuth';
import { useSavedVerses } from '../../hooks/useSavedVerses';
import { copyTextToClipboard, makeVerseAnchorId } from '../../utils/verses';
import { shareContent } from '../../services/share';
import { triggerLightHaptic } from '../../services/haptics';
import AuthModal from '../auth/AuthModal';

interface SavedVersesPageProps {
  navigate: (path: string) => void;
}

function formatSavedDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

const SavedVersesPage: React.FC<SavedVersesPageProps> = ({ navigate }) => {
  const { user, isLoading: authLoading } = useAuth();
  const { bookmarks, loading, error, removeBookmark, reload } = useSavedVerses();
  const [query, setQuery] = useState('');
  const [authOpen, setAuthOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return bookmarks;
    return bookmarks.filter(b =>
      b.reference.toLowerCase().includes(q) ||
      b.text.toLowerCase().includes(q) ||
      b.bookName.toLowerCase().includes(q) ||
      `day ${b.dayNumber}`.includes(q)
    );
  }, [bookmarks, query]);

  const handleCopy = async (reference: string, text: string) => {
    const ok = await copyTextToClipboard(`${reference} ${text}`);
    if (ok) {
      triggerLightHaptic();
      toast.success('Copied to clipboard');
    } else {
      toast.error('Could not copy verse');
    }
  };

  const handleShare = async (reference: string, text: string, dayNumber: number, lang: string) => {
    const url = `${window.location.origin}/bible-in-a-year/${dayNumber}?lang=${lang}`;
    const outcome = await shareContent({
      title: reference,
      text: `${reference} ${text}`,
      url,
      dialogTitle: `Share ${reference}`,
    });
    if (outcome === 'unavailable') {
      await handleCopy(reference, text);
    }
  };

  const handleRemove = async (id: string | number, reference: string) => {
    try {
      await removeBookmark(id);
      toast.success(`Removed ${reference}`);
    } catch {
      toast.error('Could not remove verse');
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 text-left">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-yellow-400">Saved Verses</h1>
        {bookmarks.length > 0 && (
          <span className="selah-chip rounded-full border border-gray-600 bg-gray-800 px-3 py-1 text-xs font-semibold text-gray-300 tabular-nums">
            {bookmarks.length} saved
          </span>
        )}
      </div>

      {!authLoading && !user && (
        <div className="flex flex-col gap-3 rounded-xl border border-blue-600/60 bg-blue-900/40 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-white">Saved on this device</p>
            <p className="text-xs text-blue-200">Log in to sync your saved verses across devices.</p>
          </div>
          <button
            type="button"
            onClick={() => setAuthOpen(true)}
            className="selah-btn-primary shrink-0 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-500"
          >
            Log In
          </button>
        </div>
      )}

      {bookmarks.length > 0 && (
        <div>
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search saved verses…"
            aria-label="Search saved verses"
            className="selah-input w-full rounded-xl border border-gray-600 bg-gray-800 px-4 py-2.5 text-sm text-gray-100 placeholder-gray-400 focus:border-yellow-500 focus:outline-none"
          />
        </div>
      )}

      {loading && bookmarks.length === 0 && (
        <div className="selah-card rounded-xl border border-gray-700 bg-gray-800 p-8 text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-b-2 border-yellow-400" />
        </div>
      )}

      {error && !loading && (
        <div className="selah-card rounded-xl border border-gray-700 bg-gray-800 p-6 text-center">
          <p className="mb-3 text-sm text-red-400">{error}</p>
          <button
            type="button"
            onClick={() => reload()}
            className="selah-btn-primary rounded-lg bg-yellow-500 px-4 py-2 text-sm font-bold text-gray-900 hover:bg-yellow-400"
          >
            Try again
          </button>
        </div>
      )}

      {!loading && !error && bookmarks.length === 0 && (
        <div className="selah-card rounded-xl border border-gray-700 bg-gray-800 p-8 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-yellow-500/15 text-yellow-400">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
            </svg>
          </div>
          <h2 className="text-lg font-bold text-white">No saved verses yet</h2>
          <p className="mt-1 text-sm text-gray-400">
            Tap any verse while reading to highlight, copy, or bookmark it here.
          </p>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="selah-btn-primary mt-5 rounded-lg bg-yellow-500 px-5 py-2.5 text-sm font-bold text-gray-900 hover:bg-yellow-400"
          >
            Go to Readings
          </button>
        </div>
      )}

      {!loading && bookmarks.length > 0 && filtered.length === 0 && (
        <div className="selah-card rounded-xl border border-gray-700 bg-gray-800 p-6 text-center text-sm text-gray-400">
          No saved verses match “{query.trim()}”.
        </div>
      )}

      <div className="space-y-3">
        {filtered.map(bookmark => {
          const anchor = makeVerseAnchorId(bookmark.bookId, bookmark.chapter, bookmark.verseStart);
          const targetPath = `/bible-in-a-year/${bookmark.dayNumber}?lang=${encodeURIComponent(bookmark.lang)}#${anchor}`;
          return (
            <article
              key={`${bookmark.source || 'local'}-${bookmark.id}`}
              className="selah-card rounded-xl border border-gray-700 bg-gray-800 p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 lang={bookmark.lang} className="text-base font-bold text-yellow-400">
                    {bookmark.reference}
                  </h2>
                  <span className="selah-chip rounded-md bg-gray-700 px-2 py-0.5 text-xs font-semibold text-gray-200">
                    Day {bookmark.dayNumber}
                  </span>
                  {bookmark.lang === 'ml' && (
                    <span lang="ml" className="rounded-md bg-yellow-500/15 px-2 py-0.5 text-xs font-semibold text-yellow-300">
                      മലയാളം
                    </span>
                  )}
                </div>
                {bookmark.createdAt && (
                  <span className="text-xs text-gray-400">{formatSavedDate(bookmark.createdAt)}</span>
                )}
              </div>

              <blockquote
                lang={bookmark.lang}
                className="selah-reading-text mt-3 border-l-2 border-yellow-500/70 pl-3.5 text-gray-200"
              >
                {bookmark.text}
              </blockquote>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigate(targetPath)}
                  className="selah-btn-primary rounded-lg bg-yellow-500 px-3.5 py-2 text-xs font-bold text-gray-900 hover:bg-yellow-400 sm:text-sm"
                >
                  Open Day {bookmark.dayNumber} →
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy(bookmark.reference, bookmark.text)}
                  className="selah-btn-secondary inline-flex items-center gap-1.5 rounded-lg border border-gray-600 bg-gray-900 px-3 py-2 text-xs font-semibold text-gray-200 hover:border-yellow-500/60 sm:text-sm"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                  </svg>
                  Copy
                </button>
                <button
                  type="button"
                  onClick={() => handleShare(bookmark.reference, bookmark.text, bookmark.dayNumber, bookmark.lang)}
                  className="selah-btn-secondary inline-flex items-center gap-1.5 rounded-lg border border-gray-600 bg-gray-900 px-3 py-2 text-xs font-semibold text-gray-200 hover:border-yellow-500/60 sm:text-sm"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
                  onClick={() => handleRemove(bookmark.id, bookmark.reference)}
                  className="ml-auto rounded-lg px-3 py-2 text-xs font-semibold text-red-400 hover:bg-red-500/10 sm:text-sm"
                >
                  Remove
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {authOpen && <AuthModal onClose={() => setAuthOpen(false)} />}
    </div>
  );
};

export default SavedVersesPage;
