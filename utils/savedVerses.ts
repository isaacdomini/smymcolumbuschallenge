import { apiFetch } from '../services/api';
import { storage } from './storage';
import { BookmarkPayload, SavedVerse, makeBookmarkKey } from './verses';
import {
  MAX_BOOKMARK_TEXT_LENGTH,
  MAX_MERGE_BATCH,
  extractAcceptedMergeKeys,
  filterOutAcceptedKeys,
  mergeVisibleBookmarks,
  validateBookmarkPayload,
} from './savedVersesHelpers';

export {
  MAX_BOOKMARK_BOOK_ID_LENGTH,
  MAX_BOOKMARK_BOOK_NAME_LENGTH,
  MAX_BOOKMARK_REFERENCE_LENGTH,
  MAX_BOOKMARK_TEXT_LENGTH,
  MAX_MERGE_BATCH,
  extractAcceptedMergeKeys,
  filterOutAcceptedKeys,
  mergeVisibleBookmarks,
  validateBookmarkPayload,
} from './savedVersesHelpers';

export const SAVED_VERSES_STORAGE_KEY = 'selah-saved-verses';
const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

const listeners = new Set<() => void>();

export function subscribeSavedVerses(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function notifySavedVersesChanged() {
  listeners.forEach(fn => fn());
}

function isValidLocalVerse(item: unknown): item is SavedVerse {
  if (!item || typeof item !== 'object') return false;
  const v = item as Record<string, unknown>;
  return (
    typeof v.dayNumber === 'number' &&
    v.dayNumber >= 1 &&
    v.dayNumber <= 365 &&
    (v.lang === 'en' || v.lang === 'ml' || v.lang === 'hi' || v.lang === 'es') &&
    typeof v.bookId === 'string' &&
    typeof v.bookName === 'string' &&
    typeof v.chapter === 'number' &&
    typeof v.verseStart === 'number' &&
    typeof v.verseEnd === 'number' &&
    typeof v.reference === 'string' &&
    typeof v.text === 'string'
  );
}

export function readLocalBookmarks(): SavedVerse[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_VERSES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidLocalVerse).map(v => ({
      ...v,
      highlightColor: v.highlightColor || 'amber',
      createdAt: v.createdAt || new Date().toISOString(),
      source: 'local' as const,
    }));
  } catch {
    return [];
  }
}

export function writeLocalBookmarks(items: SavedVerse[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SAVED_VERSES_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota / privacy errors
  }
  notifySavedVersesChanged();
}

export function clearLocalBookmarks(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SAVED_VERSES_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function removeLocalBookmarksByKeys(keys: Set<string>): SavedVerse[] {
  if (keys.size === 0) return readLocalBookmarks();
  const remaining = filterOutAcceptedKeys(readLocalBookmarks(), keys);
  if (remaining.length === 0) {
    clearLocalBookmarks();
    notifySavedVersesChanged();
  } else {
    writeLocalBookmarks(remaining);
  }
  return remaining;
}

export function addLocalBookmark(payload: BookmarkPayload): SavedVerse[] {
  const validated = validateBookmarkPayload(payload);
  if (!validated) {
    if (typeof payload.text === 'string' && payload.text.trim().length > MAX_BOOKMARK_TEXT_LENGTH) {
      throw new Error('This selection is too long to save as one bookmark.');
    }
    throw new Error('Invalid bookmark payload');
  }

  const existing = readLocalBookmarks();
  const key = makeBookmarkKey(validated);
  const found = existing.find(item => makeBookmarkKey(item) === key);
  if (found) return existing;

  const nextItem: SavedVerse = {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    dayNumber: validated.dayNumber,
    lang: validated.lang,
    bookId: validated.bookId,
    bookName: validated.bookName,
    chapter: validated.chapter,
    verseStart: validated.verseStart,
    verseEnd: validated.verseEnd,
    reference: validated.reference,
    text: validated.text,
    highlightColor: validated.highlightColor || 'amber',
    createdAt: new Date().toISOString(),
    source: 'local',
  };
  const next = [nextItem, ...existing];
  writeLocalBookmarks(next);
  return next;
}

export function removeLocalBookmark(id: string | number): SavedVerse[] {
  const next = readLocalBookmarks().filter(item => String(item.id) !== String(id));
  writeLocalBookmarks(next);
  return next;
}

async function authHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const token = await storage.get('token');
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch { }
  return headers;
}

export async function fetchServerBookmarks(dayNumber?: number): Promise<SavedVerse[]> {
  const qs = dayNumber ? `?day=${encodeURIComponent(String(dayNumber))}` : '';
  const res = await apiFetch(`${API_BASE_URL}/bible-reading/bookmarks${qs}`, {
    headers: await authHeaders(),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  const list = Array.isArray(json.bookmarks) ? json.bookmarks : [];
  return list.map((b: SavedVerse) => ({ ...b, source: 'server' as const }));
}

export async function saveServerBookmark(payload: BookmarkPayload): Promise<SavedVerse> {
  const res = await apiFetch(`${API_BASE_URL}/bible-reading/bookmarks`, {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return { ...json.bookmark, source: 'server' as const };
}

export async function deleteServerBookmark(id: string | number): Promise<void> {
  const res = await apiFetch(`${API_BASE_URL}/bible-reading/bookmarks/${encodeURIComponent(String(id))}`, {
    method: 'DELETE',
    headers: await authHeaders(),
  });
  if (!res.ok && res.status !== 404) throw new Error(`HTTP ${res.status}`);
}

export interface MergeBookmarksResult {
  bookmarks: SavedVerse[];
  mergedCount: number;
  acceptedKeys: string[];
  rejectedCount: number;
  truncatedCount: number;
}

export async function mergeLocalBookmarksToServer(
  localItems: SavedVerse[],
  options?: {
    isStillOwner?: () => boolean;
    onBatchAccepted?: (acceptedKeys: string[]) => void;
  }
): Promise<MergeBookmarksResult> {
  const allPayloads: BookmarkPayload[] = localItems.map(b => ({
    dayNumber: b.dayNumber,
    lang: b.lang,
    bookId: b.bookId,
    bookName: b.bookName,
    chapter: b.chapter,
    verseStart: b.verseStart,
    verseEnd: b.verseEnd,
    reference: b.reference,
    text: b.text,
    highlightColor: b.highlightColor || 'amber',
  }));

  let latestBookmarks: SavedVerse[] = [];
  let totalMergedCount = 0;
  let totalRejectedCount = 0;
  let totalTruncatedCount = 0;
  const acceptedKeys = new Set<string>();

  for (let i = 0; i < allPayloads.length; i += MAX_MERGE_BATCH) {
    if (options?.isStillOwner && !options.isStillOwner()) {
      break;
    }
    const batch = allPayloads.slice(i, i + MAX_MERGE_BATCH);
    const res = await apiFetch(`${API_BASE_URL}/bible-reading/bookmarks/merge`, {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ bookmarks: batch }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const list = Array.isArray(json.bookmarks) ? json.bookmarks : [];
    latestBookmarks = list.map((b: SavedVerse) => ({ ...b, source: 'server' as const }));
    totalMergedCount += typeof json.mergedCount === 'number' ? json.mergedCount : 0;
    totalRejectedCount += typeof json.rejectedCount === 'number' ? json.rejectedCount : 0;
    totalTruncatedCount += typeof json.truncatedCount === 'number' ? json.truncatedCount : 0;
    const batchAccepted = extractAcceptedMergeKeys(json, batch);
    for (const key of batchAccepted) acceptedKeys.add(key);
    if (batchAccepted.length > 0 && (!options?.isStillOwner || options.isStillOwner())) {
      options?.onBatchAccepted?.(batchAccepted);
    }
  }

  return {
    bookmarks: latestBookmarks,
    mergedCount: totalMergedCount,
    acceptedKeys: Array.from(acceptedKeys),
    rejectedCount: totalRejectedCount,
    truncatedCount: totalTruncatedCount,
  };
}
