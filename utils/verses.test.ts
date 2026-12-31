import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBookmarkPayloadsFromSelection,
  findCoveringBookmark,
  formatVerseCopyText,
  formatVerseNumbers,
  formatVerseReference,
  isVerseBookmarked,
  makeBookmarkKey,
  makeVerseAnchorId,
  normalizeVerseText,
  splitContiguousVerseRuns,
  type SavedVerse,
  type SelectedVerse,
} from './verses.ts';
import { partitionMergeBatch, validateSavedVerseInput } from '../server/src/services/savedVerses.ts';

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

  it('splits non-contiguous selections into separate contiguous bookmark payloads while keeping grouped copy text', () => {
    const selected: SelectedVerse[] = [
      { dayNumber: 4, lang: 'en', bookId: 'GEN', bookName: 'Genesis', chapter: 6, verse: 11, text: 'Now the earth was corrupt.' },
      { dayNumber: 4, lang: 'en', bookId: 'GEN', bookName: 'Genesis', chapter: 6, verse: 9, text: 'These are the descendants of Noah.' },
      { dayNumber: 4, lang: 'en', bookId: 'GEN', bookName: 'Genesis', chapter: 6, verse: 13, text: 'And God said to Noah.' },
      { dayNumber: 4, lang: 'en', bookId: 'GEN', bookName: 'Genesis', chapter: 6, verse: 14, text: 'Make yourself an ark.' },
      { dayNumber: 4, lang: 'en', bookId: 'GEN', bookName: 'Genesis', chapter: 6, verse: 9, text: 'Duplicate ignored.' },
    ];

    const runs = splitContiguousVerseRuns(selected);
    assert.equal(runs.length, 3);
    assert.deepEqual(runs.map(r => r.map(v => v.verse)), [[9], [11], [13, 14]]);

    const payloads = buildBookmarkPayloadsFromSelection(selected);
    assert.equal(payloads.length, 3);
    assert.deepEqual(payloads.map(p => [p.verseStart, p.verseEnd, p.reference]), [
      [9, 9, 'Genesis 6:9'],
      [11, 11, 'Genesis 6:11'],
      [13, 14, 'Genesis 6:13–14'],
    ]);
    assert.equal(payloads[0].text, 'These are the descendants of Noah.');
    assert.equal(payloads[1].text, 'Now the earth was corrupt.');
    assert.equal(payloads[2].text, 'And God said to Noah. Make yourself an ark.');

    const saved: SavedVerse[] = payloads.map((p, i) => ({
      ...p,
      id: i + 1,
      highlightColor: 'amber',
      createdAt: '2027-01-04T12:00:00.000Z',
    }));
    assert.equal(isVerseBookmarked(saved, 4, 'en', 'GEN', 6, 9), true);
    assert.equal(isVerseBookmarked(saved, 4, 'en', 'GEN', 6, 10), false);
    assert.equal(isVerseBookmarked(saved, 4, 'en', 'GEN', 6, 11), true);
    assert.equal(isVerseBookmarked(saved, 4, 'en', 'GEN', 6, 12), false);
    assert.equal(isVerseBookmarked(saved, 4, 'en', 'GEN', 6, 13), true);
    assert.equal(isVerseBookmarked(saved, 4, 'en', 'GEN', 6, 14), true);

    assert.equal(
      formatVerseCopyText(selected),
      'Genesis 6:9, 11, 13–14 These are the descendants of Noah. Now the earth was corrupt. And God said to Noah. Make yourself an ark.'
    );
  });

  it('finds covering bookmarks and prefers exact range matches', () => {
    const broader: SavedVerse = {
      id: 1,
      dayNumber: 4,
      lang: 'en',
      bookId: 'GEN',
      bookName: 'Genesis',
      chapter: 6,
      verseStart: 9,
      verseEnd: 11,
      reference: 'Genesis 6:9–11',
      text: 'Verses 9 to 11',
      highlightColor: 'amber',
      createdAt: '2027-01-04T12:00:00.000Z',
    };
    const exact: SavedVerse = {
      id: 2,
      dayNumber: 4,
      lang: 'en',
      bookId: 'GEN',
      bookName: 'Genesis',
      chapter: 6,
      verseStart: 10,
      verseEnd: 10,
      reference: 'Genesis 6:10',
      text: 'Verse 10',
      highlightColor: 'amber',
      createdAt: '2027-01-04T12:01:00.000Z',
    };
    const [single10] = buildBookmarkPayloadsFromSelection([
      { dayNumber: 4, lang: 'en', bookId: 'GEN', bookName: 'Genesis', chapter: 6, verse: 10, text: 'Verse 10' },
    ]);
    const [range9to12] = buildBookmarkPayloadsFromSelection([
      { dayNumber: 4, lang: 'en', bookId: 'GEN', bookName: 'Genesis', chapter: 6, verse: 9, text: '9' },
      { dayNumber: 4, lang: 'en', bookId: 'GEN', bookName: 'Genesis', chapter: 6, verse: 10, text: '10' },
      { dayNumber: 4, lang: 'en', bookId: 'GEN', bookName: 'Genesis', chapter: 6, verse: 11, text: '11' },
      { dayNumber: 4, lang: 'en', bookId: 'GEN', bookName: 'Genesis', chapter: 6, verse: 12, text: '12' },
    ]);

    assert.equal(findCoveringBookmark([broader], single10)?.id, 1);
    assert.equal(findCoveringBookmark([broader, exact], single10)?.id, 2);
    assert.equal(findCoveringBookmark([broader], range9to12), null);
    assert.equal(findCoveringBookmark([broader], { ...single10, lang: 'ml' }), null);
    assert.equal(findCoveringBookmark([broader], { ...single10, dayNumber: 5 }), null);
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

  it('partitions merge batches into accepted keys, rejected count, and truncated count', () => {
    const oversized = { ...valid, verseStart: 12, verseEnd: 12, text: 'a'.repeat(10001) };
    const secondValid = { ...valid, verseStart: 10, verseEnd: 10, reference: 'Genesis 6:10' };
    const thirdValid = { ...valid, verseStart: 11, verseEnd: 11, reference: 'Genesis 6:11' };

    const res = partitionMergeBatch([valid, oversized, secondValid, thirdValid], 3);
    assert.equal(res.valid.length, 2);
    assert.deepEqual(res.acceptedKeys, ['4:en:GEN:6:9-9', '4:en:GEN:6:10-10']);
    assert.equal(res.rejectedCount, 1);
    assert.equal(res.truncatedCount, 1);
  });
});
