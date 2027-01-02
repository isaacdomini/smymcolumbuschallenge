import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_BOOKMARK_TEXT_LENGTH,
  extractAcceptedMergeKeys,
  filterOutAcceptedKeys,
  mergeVisibleBookmarks,
  validateBookmarkPayload,
} from './savedVersesHelpers.ts';
import type { SavedVerse } from './verses.ts';

const baseBookmark: SavedVerse = {
  id: 'local-1',
  dayNumber: 4,
  lang: 'en',
  bookId: 'GEN',
  bookName: 'Genesis',
  chapter: 6,
  verseStart: 9,
  verseEnd: 9,
  reference: 'Genesis 6:9',
  text: 'These are the descendants of Noah.',
  highlightColor: 'amber',
  createdAt: '2027-01-04T12:00:00.000Z',
  source: 'local',
};

describe('savedVersesHelpers', () => {
  it('validates local payloads against server limits', () => {
    assert.ok(validateBookmarkPayload(baseBookmark));
    assert.ok(validateBookmarkPayload({ ...baseBookmark, lang: 'ml' }));
    assert.ok(validateBookmarkPayload({ ...baseBookmark, lang: 'hi' }));
    assert.ok(validateBookmarkPayload({ ...baseBookmark, lang: 'es' }));
    assert.equal(validateBookmarkPayload({ ...baseBookmark, text: 'x'.repeat(MAX_BOOKMARK_TEXT_LENGTH + 1) }), null);
    assert.equal(validateBookmarkPayload({ ...baseBookmark, chapter: 1.5 }), null);
    assert.equal(validateBookmarkPayload({ ...baseBookmark, dayNumber: 366 }), null);
    assert.equal(validateBookmarkPayload({ ...baseBookmark, verseStart: 10, verseEnd: 9 }), null);
  });

  it('keeps unsynced local bookmarks when merging with server list', () => {
    const serverItem: SavedVerse = {
      ...baseBookmark,
      id: 10,
      source: 'server',
      createdAt: '2027-01-04T11:00:00.000Z',
    };
    const unsyncedLocal: SavedVerse = {
      ...baseBookmark,
      id: 'local-2',
      verseStart: 12,
      verseEnd: 12,
      reference: 'Genesis 6:12',
      createdAt: '2027-01-04T13:00:00.000Z',
      source: 'local',
    };

    const merged = mergeVisibleBookmarks([serverItem], [baseBookmark, unsyncedLocal]);
    assert.equal(merged.length, 2);
    assert.deepEqual(merged.map(b => b.id), ['local-2', 10]);
  });

  it('clears only accepted keys after merge and falls back safely when acceptedKeys is absent', () => {
    const localA = baseBookmark;
    const localB: SavedVerse = {
      ...baseBookmark,
      id: 'local-2',
      verseStart: 12,
      verseEnd: 12,
      reference: 'Genesis 6:12',
      text: 'x'.repeat(MAX_BOOKMARK_TEXT_LENGTH + 5),
    };

    const fromAccepted = extractAcceptedMergeKeys(
      { acceptedKeys: ['4:en:GEN:6:9-9'], bookmarks: [] },
      [localA, localB]
    );
    assert.deepEqual(fromAccepted, ['4:en:GEN:6:9-9']);

    const remaining = filterOutAcceptedKeys([localA, localB], new Set(fromAccepted));
    assert.deepEqual(remaining.map(b => b.id), ['local-2']);

    const fallback = extractAcceptedMergeKeys(
      { bookmarks: [{ ...localA, id: 99, source: 'server' }] },
      [localA, localB]
    );
    assert.deepEqual(fallback, ['4:en:GEN:6:9-9']);
  });
});
