import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBookmarkPayloadsFromSelection,
  formatVerseCopyText,
  formatVerseNumbers,
  formatVerseReference,
  isVerseBookmarked,
  makeBookmarkKey,
  makeVerseAnchorId,
  normalizeVerseText,
  type SavedVerse,
  type SelectedVerse,
} from './verses.ts';
import { validateSavedVerseInput } from '../server/src/services/savedVerses.ts';

describe('verse formatting', () => {
  it('formats single, contiguous, and non-contiguous verse numbers', () => {
    assert.equal(formatVerseNumbers([9]), '9');
    assert.equal(formatVerseNumbers([9, 10, 11]), '9–11');
    assert.equal(formatVerseNumbers([11, 9, 10, 9]), '9–11');
    assert.equal(formatVerseNumbers([9, 11, 13, 14, 15]), '9, 11, 13–15');
    assert.equal(formatVerseNumbers([]), '');
  });

  it('formats verse references cleanly', () => {
    assert.equal(formatVerseReference('Genesis', 6, [9]), 'Genesis 6:9');
    assert.equal(formatVerseReference('Genesis', 6, [9, 10]), 'Genesis 6:9–10');
    assert.equal(formatVerseReference('Psalm', 23, [1, 4]), 'Psalm 23:1, 4');
    assert.equal(formatVerseReference('Genesis', 6, []), 'Genesis 6');
  });

  it('collapses internal poetry line breaks for copy text', () => {
    assert.equal(normalizeVerseText('The Lord is my shepherd;\n   I shall not want.'), 'The Lord is my shepherd; I shall not want.');
  });

  it('builds copy text across multi-selected verses and separate chapters', () => {
    const selected: SelectedVerse[] = [
      { dayNumber: 4, lang: 'en', bookId: 'GEN', bookName: 'Genesis', chapter: 6, verse: 10, text: 'And Noah had three sons.' },
      { dayNumber: 4, lang: 'en', bookId: 'GEN', bookName: 'Genesis', chapter: 6, verse: 9, text: 'These are the\ndescendants of Noah.' },
      { dayNumber: 4, lang: 'en', bookId: 'PSA', bookName: 'Psalms', chapter: 23, verse: 1, text: 'The Lord is my shepherd.' },
    ];
    assert.equal(
      formatVerseCopyText(selected),
      'Genesis 6:9–10 These are the descendants of Noah. And Noah had three sons.\n\nPsalms 23:1 The Lord is my shepherd.'
    );
  });

  it('builds bookmark payloads and matches saved ranges', () => {
    const selected: SelectedVerse[] = [
      { dayNumber: 4, lang: 'en', bookId: 'GEN', bookName: 'Genesis', chapter: 6, verse: 9, text: 'These are the descendants of Noah.' },
      { dayNumber: 4, lang: 'en', bookId: 'GEN', bookName: 'Genesis', chapter: 6, verse: 10, text: 'And Noah had three sons.' },
    ];
    const payloads = buildBookmarkPayloadsFromSelection(selected);
    assert.equal(payloads.length, 1);
    assert.equal(payloads[0].verseStart, 9);
    assert.equal(payloads[0].verseEnd, 10);
    assert.equal(payloads[0].reference, 'Genesis 6:9–10');
    assert.equal(makeVerseAnchorId('GEN', 6, 9), 'v-GEN-6-9');

    const saved: SavedVerse[] = [
      {
        ...payloads[0],
        id: 1,
        highlightColor: 'amber',
        createdAt: '2027-01-04T12:00:00.000Z',
      },
    ];
    assert.equal(isVerseBookmarked(saved, 4, 'en', 'GEN', 6, 9), true);
    assert.equal(isVerseBookmarked(saved, 4, 'en', 'GEN', 6, 10), true);
    assert.equal(isVerseBookmarked(saved, 4, 'en', 'GEN', 6, 11), false);
    assert.equal(isVerseBookmarked(saved, 4, 'ml', 'GEN', 6, 9), false);
    assert.equal(makeBookmarkKey(saved[0]), '4:en:GEN:6:9-10');
  });
});

describe('validateSavedVerseInput', () => {
  const valid = {
    dayNumber: 4,
    lang: 'en',
    bookId: 'GEN',
    bookName: 'Genesis',
    chapter: 6,
    verseStart: 9,
    verseEnd: 9,
    reference: 'Genesis 6:9',
    text: 'These are the descendants of Noah.',
  };

  it('accepts valid English and Malayalam bookmarks', () => {
    const en = validateSavedVerseInput(valid);
    assert.ok(en);
    assert.equal(en.highlightColor, 'amber');

    const ml = validateSavedVerseInput({ ...valid, lang: 'ml', highlightColor: 'green' });
    assert.ok(ml);
    assert.equal(ml.lang, 'ml');
    assert.equal(ml.highlightColor, 'green');
  });

  it('falls back unknown highlight colors to amber', () => {
    const res = validateSavedVerseInput({ ...valid, highlightColor: 'purple' });
    assert.ok(res);
    assert.equal(res.highlightColor, 'amber');
  });

  it('rejects out-of-range days, inverted verse ranges, bad langs, and empty text', () => {
    assert.equal(validateSavedVerseInput({ ...valid, dayNumber: 0 }), null);
    assert.equal(validateSavedVerseInput({ ...valid, dayNumber: 366 }), null);
    assert.equal(validateSavedVerseInput({ ...valid, verseStart: 10, verseEnd: 9 }), null);
    assert.equal(validateSavedVerseInput({ ...valid, lang: 'fr' }), null);
    assert.equal(validateSavedVerseInput({ ...valid, text: '   ' }), null);
    assert.equal(validateSavedVerseInput({ ...valid, reference: '' }), null);
    assert.equal(validateSavedVerseInput(null), null);
  });
});
