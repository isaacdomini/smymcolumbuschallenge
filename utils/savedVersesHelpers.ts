import { BookmarkPayload, SavedVerse, makeBookmarkKey } from './verses.ts';

export const MAX_MERGE_BATCH = 500;
export const MAX_BOOKMARK_TEXT_LENGTH = 10000;
export const MAX_BOOKMARK_BOOK_ID_LENGTH = 64;
export const MAX_BOOKMARK_BOOK_NAME_LENGTH = 120;
export const MAX_BOOKMARK_REFERENCE_LENGTH = 200;
const ALLOWED_COLORS = new Set(['amber', 'green', 'blue', 'pink']);

export function validateBookmarkPayload(payload: BookmarkPayload): BookmarkPayload | null {
  const dayNumber = Number(payload.dayNumber);
  const chapter = Number(payload.chapter);
  const verseStart = Number(payload.verseStart);
  const verseEnd = Number(payload.verseEnd);
  const lang = payload.lang === 'ml' ? 'ml' : payload.lang === 'hi' ? 'hi' : payload.lang === 'es' ? 'es' : payload.lang === 'en' ? 'en' : null;
  const bookId = typeof payload.bookId === 'string' ? payload.bookId.trim() : '';
  const bookName = typeof payload.bookName === 'string' ? payload.bookName.trim() : '';
  const reference = typeof payload.reference === 'string' ? payload.reference.trim() : '';
  const text = typeof payload.text === 'string' ? payload.text.trim() : '';
  const rawColor = typeof payload.highlightColor === 'string' ? payload.highlightColor.trim().toLowerCase() : 'amber';
  const highlightColor = ALLOWED_COLORS.has(rawColor) ? rawColor : 'amber';

  if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 365) return null;
  if (!lang) return null;
  if (!bookId || bookId.length > MAX_BOOKMARK_BOOK_ID_LENGTH) return null;
  if (!bookName || bookName.length > MAX_BOOKMARK_BOOK_NAME_LENGTH) return null;
  if (!Number.isInteger(chapter) || chapter < 1) return null;
  if (!Number.isInteger(verseStart) || verseStart < 1) return null;
  if (!Number.isInteger(verseEnd) || verseEnd < verseStart) return null;
  if (!reference || reference.length > MAX_BOOKMARK_REFERENCE_LENGTH) return null;
  if (!text || text.length > MAX_BOOKMARK_TEXT_LENGTH) return null;

  return { dayNumber, lang, bookId, bookName, chapter, verseStart, verseEnd, reference, text, highlightColor };
}

export function mergeVisibleBookmarks(serverItems: SavedVerse[], localItems: SavedVerse[]): SavedVerse[] {
  if (localItems.length === 0) return serverItems;
  const serverKeys = new Set(serverItems.map(makeBookmarkKey));
  const unsynced = localItems.filter(item => !serverKeys.has(makeBookmarkKey(item)));
  if (unsynced.length === 0) return serverItems;
  return [...unsynced, ...serverItems].sort((a, b) => {
    const aTime = Date.parse(a.createdAt || '');
    const bTime = Date.parse(b.createdAt || '');
    if (Number.isNaN(aTime) && Number.isNaN(bTime)) return 0;
    if (Number.isNaN(aTime)) return 1;
    if (Number.isNaN(bTime)) return -1;
    return bTime - aTime;
  });
}

export function filterOutAcceptedKeys(localItems: SavedVerse[], acceptedKeys: Set<string>): SavedVerse[] {
  if (acceptedKeys.size === 0) return localItems;
  return localItems.filter(item => !acceptedKeys.has(makeBookmarkKey(item)));
}

export function extractAcceptedMergeKeys(
  json: { acceptedKeys?: unknown; bookmarks?: unknown },
  sentPayloads: BookmarkPayload[]
): string[] {
  if (Array.isArray(json.acceptedKeys)) {
    return json.acceptedKeys.filter((k): k is string => typeof k === 'string');
  }
  // Fallback for older servers that don't return acceptedKeys: only clear items confirmed present in bookmarks.
  const serverList = Array.isArray(json.bookmarks) ? (json.bookmarks as SavedVerse[]) : [];
  const serverKeys = new Set(serverList.map(makeBookmarkKey));
  return sentPayloads.map(makeBookmarkKey).filter(k => serverKeys.has(k));
}
