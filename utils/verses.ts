export type VerseLang = 'en' | 'ml';

export interface SelectedVerse {
  dayNumber: number;
  lang: VerseLang;
  bookId: string;
  bookName: string;
  chapter: number;
  verse: number;
  text: string;
}

export interface BookmarkPayload {
  dayNumber: number;
  lang: VerseLang;
  bookId: string;
  bookName: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  reference: string;
  text: string;
  highlightColor?: string;
}

export interface SavedVerse extends BookmarkPayload {
  id: string | number;
  highlightColor: string;
  createdAt: string;
  source?: 'local' | 'server';
}

export function normalizeVerseText(text: string): string {
  return text.replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim();
}

export function makeVerseSelectionKey(bookId: string, chapter: number, verse: number): string {
  return `${bookId}:${chapter}:${verse}`;
}

export function makeBookmarkKey(input: {
  dayNumber: number;
  lang: string;
  bookId: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
}): string {
  return `${input.dayNumber}:${input.lang}:${input.bookId}:${input.chapter}:${input.verseStart}-${input.verseEnd}`;
}

export function formatVerseNumbers(verseNumbers: number[]): string {
  const uniqueSorted = Array.from(new Set(verseNumbers.filter(n => Number.isInteger(n) && n >= 1))).sort((a, b) => a - b);
  if (uniqueSorted.length === 0) return '';

  const ranges: string[] = [];
  let start = uniqueSorted[0];
  let end = uniqueSorted[0];

  for (let i = 1; i < uniqueSorted.length; i++) {
    const current = uniqueSorted[i];
    if (current === end + 1) {
      end = current;
    } else {
      ranges.push(start === end ? `${start}` : `${start}–${end}`);
      start = current;
      end = current;
    }
  }
  ranges.push(start === end ? `${start}` : `${start}–${end}`);
  return ranges.join(', ');
}

export function formatVerseReference(bookName: string, chapter: number, verseNumbers: number[]): string {
  const formatted = formatVerseNumbers(verseNumbers);
  if (!formatted) return `${bookName} ${chapter}`;
  return `${bookName} ${chapter}:${formatted}`;
}

export interface VerseGroup {
  dayNumber: number;
  lang: VerseLang;
  bookId: string;
  bookName: string;
  chapter: number;
  verses: SelectedVerse[];
  verseStart: number;
  verseEnd: number;
  reference: string;
  text: string;
}

/**
 * Groups selected verses by (dayNumber, lang, bookId, chapter), sorted in reading order.
 */
export function groupSelectedVerses(selected: SelectedVerse[]): VerseGroup[] {
  const byKey = new Map<string, SelectedVerse[]>();
  const order: string[] = [];
  for (const v of selected) {
    const key = `${v.dayNumber}:${v.lang}:${v.bookId}:${v.chapter}`;
    if (!byKey.has(key)) {
      byKey.set(key, []);
      order.push(key);
    }
    byKey.get(key)!.push(v);
  }

  return order.map(key => {
    const verses = [...byKey.get(key)!].sort((a, b) => a.verse - b.verse);
    const first = verses[0];
    const nums = verses.map(v => v.verse);
    return {
      dayNumber: first.dayNumber,
      lang: first.lang,
      bookId: first.bookId,
      bookName: first.bookName,
      chapter: first.chapter,
      verses,
      verseStart: Math.min(...nums),
      verseEnd: Math.max(...nums),
      reference: formatVerseReference(first.bookName, first.chapter, nums),
      text: verses.map(v => normalizeVerseText(v.text)).join(' '),
    };
  });
}

export function formatVerseCopyText(selected: SelectedVerse[]): string {
  const groups = groupSelectedVerses(selected);
  if (groups.length === 0) return '';
  return groups
    .map(g => `${g.reference} ${g.text}`)
    .join('\n\n');
}

export function buildBookmarkPayloadsFromSelection(selected: SelectedVerse[]): BookmarkPayload[] {
  return groupSelectedVerses(selected).map(g => ({
    dayNumber: g.dayNumber,
    lang: g.lang,
    bookId: g.bookId,
    bookName: g.bookName,
    chapter: g.chapter,
    verseStart: g.verseStart,
    verseEnd: g.verseEnd,
    reference: g.reference,
    text: g.text,
    highlightColor: 'amber',
  }));
}

export function isVerseBookmarked(
  bookmarks: SavedVerse[],
  dayNumber: number,
  lang: VerseLang,
  bookId: string,
  chapter: number,
  verse: number
): boolean {
  return bookmarks.some(
    b =>
      b.dayNumber === dayNumber &&
      b.lang === lang &&
      b.bookId === bookId &&
      b.chapter === chapter &&
      verse >= b.verseStart &&
      verse <= b.verseEnd
  );
}

/**
 * Returns true if the user currently has a non-empty text selection in the browser.
 * Used so tapping a verse never hijacks native copy/highlight text selection.
 */
export function isTextSelectionActive(): boolean {
  if (typeof window === 'undefined' || !window.getSelection) return false;
  const sel = window.getSelection();
  return !!sel && sel.toString().trim().length > 0;
}

export function makeVerseAnchorId(bookId: string, chapter: number, verse: number): string {
  return `v-${bookId}-${chapter}-${verse}`;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
