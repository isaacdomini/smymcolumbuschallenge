import pool from '../db/pool.js';

export interface SavedVerseInput {
  dayNumber: number;
  lang: 'en' | 'ml' | 'hi' | 'es';
  bookId: string;
  bookName: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  reference: string;
  text: string;
  highlightColor?: string;
}

export interface SavedVerseRow {
  id: number;
  dayNumber: number;
  lang: 'en' | 'ml' | 'hi' | 'es';
  bookId: string;
  bookName: string;
  chapter: number;
  verseStart: number;
  verseEnd: number;
  reference: string;
  text: string;
  highlightColor: string;
  createdAt: string;
}

function mapRow(row: any): SavedVerseRow {
  return {
    id: Number(row.id),
    dayNumber: Number(row.day_number),
    lang: row.lang === 'ml' ? 'ml' : row.lang === 'hi' ? 'hi' : row.lang === 'es' ? 'es' : 'en',
    bookId: String(row.book_id),
    bookName: String(row.book_name),
    chapter: Number(row.chapter),
    verseStart: Number(row.verse_start),
    verseEnd: Number(row.verse_end),
    reference: String(row.reference),
    text: String(row.text),
    highlightColor: String(row.highlight_color || 'amber'),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

const ALLOWED_COLORS = new Set(['amber', 'green', 'blue', 'pink']);

export function validateSavedVerseInput(raw: unknown): SavedVerseInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  const dayNumber = Number(v.dayNumber);
  const chapter = Number(v.chapter);
  const verseStart = Number(v.verseStart);
  const verseEnd = Number(v.verseEnd);
  const lang = v.lang === 'ml' ? 'ml' : v.lang === 'hi' ? 'hi' : v.lang === 'es' ? 'es' : v.lang === 'en' ? 'en' : null;
  const bookId = typeof v.bookId === 'string' ? v.bookId.trim() : '';
  const bookName = typeof v.bookName === 'string' ? v.bookName.trim() : '';
  const reference = typeof v.reference === 'string' ? v.reference.trim() : '';
  const text = typeof v.text === 'string' ? v.text.trim() : '';
  const rawColor = typeof v.highlightColor === 'string' ? v.highlightColor.trim().toLowerCase() : 'amber';
  const highlightColor = ALLOWED_COLORS.has(rawColor) ? rawColor : 'amber';

  if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > 365) return null;
  if (!lang) return null;
  if (!bookId || bookId.length > 64) return null;
  if (!bookName || bookName.length > 120) return null;
  if (!Number.isInteger(chapter) || chapter < 1) return null;
  if (!Number.isInteger(verseStart) || verseStart < 1) return null;
  if (!Number.isInteger(verseEnd) || verseEnd < verseStart) return null;
  if (!reference || reference.length > 200) return null;
  if (!text || text.length > 10000) return null;

  return { dayNumber, lang, bookId, bookName, chapter, verseStart, verseEnd, reference, text, highlightColor };
}

export function partitionMergeBatch(rawList: unknown[], maxBatch = 500): {
  valid: SavedVerseInput[];
  acceptedKeys: string[];
  rejectedCount: number;
  truncatedCount: number;
} {
  const batch = rawList.slice(0, maxBatch);
  const truncatedCount = Math.max(0, rawList.length - maxBatch);
  const valid: SavedVerseInput[] = [];
  const acceptedKeys: string[] = [];
  let rejectedCount = 0;

  for (const item of batch) {
    const parsed = validateSavedVerseInput(item);
    if (parsed) {
      valid.push(parsed);
      acceptedKeys.push(
        `${parsed.dayNumber}:${parsed.lang}:${parsed.bookId}:${parsed.chapter}:${parsed.verseStart}-${parsed.verseEnd}`
      );
    } else {
      rejectedCount++;
    }
  }

  return { valid, acceptedKeys, rejectedCount, truncatedCount };
}

export async function listSavedVerses(userId: string, dayNumber?: number): Promise<SavedVerseRow[]> {
  if (dayNumber !== undefined) {
    const result = await pool.query(
      `SELECT id, day_number, lang, book_id, book_name, chapter, verse_start, verse_end, reference, text, highlight_color, created_at
       FROM saved_verses
       WHERE user_id = $1 AND day_number = $2
       ORDER BY created_at DESC, id DESC`,
      [userId, dayNumber]
    );
    return result.rows.map(mapRow);
  }
  const result = await pool.query(
    `SELECT id, day_number, lang, book_id, book_name, chapter, verse_start, verse_end, reference, text, highlight_color, created_at
     FROM saved_verses
     WHERE user_id = $1
     ORDER BY created_at DESC, id DESC`,
    [userId]
  );
  return result.rows.map(mapRow);
}

export async function upsertSavedVerse(
  userId: string,
  input: SavedVerseInput
): Promise<{ bookmark: SavedVerseRow; created: boolean }> {
  const inserted = await pool.query(
    `INSERT INTO saved_verses (user_id, day_number, lang, book_id, book_name, chapter, verse_start, verse_end, reference, text, highlight_color)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (user_id, day_number, lang, book_id, chapter, verse_start, verse_end) DO NOTHING
     RETURNING id, day_number, lang, book_id, book_name, chapter, verse_start, verse_end, reference, text, highlight_color, created_at`,
    [
      userId,
      input.dayNumber,
      input.lang,
      input.bookId,
      input.bookName,
      input.chapter,
      input.verseStart,
      input.verseEnd,
      input.reference,
      input.text,
      input.highlightColor || 'amber',
    ]
  );

  if (inserted.rows.length > 0) {
    return { bookmark: mapRow(inserted.rows[0]), created: true };
  }

  const existing = await pool.query(
    `SELECT id, day_number, lang, book_id, book_name, chapter, verse_start, verse_end, reference, text, highlight_color, created_at
     FROM saved_verses
     WHERE user_id = $1 AND day_number = $2 AND lang = $3 AND book_id = $4 AND chapter = $5 AND verse_start = $6 AND verse_end = $7
     LIMIT 1`,
    [userId, input.dayNumber, input.lang, input.bookId, input.chapter, input.verseStart, input.verseEnd]
  );
  return { bookmark: mapRow(existing.rows[0]), created: false };
}

export async function mergeSavedVerses(
  userId: string,
  inputs: SavedVerseInput[]
): Promise<{ bookmarks: SavedVerseRow[]; mergedCount: number }> {
  let mergedCount = 0;
  for (const input of inputs) {
    const { created } = await upsertSavedVerse(userId, input);
    if (created) mergedCount++;
  }
  const bookmarks = await listSavedVerses(userId);
  return { bookmarks, mergedCount };
}

export async function deleteSavedVerse(userId: string, id: number): Promise<boolean> {
  const result = await pool.query(
    'DELETE FROM saved_verses WHERE id = $1 AND user_id = $2',
    [id, userId]
  );
  return (result.rowCount ?? 0) > 0;
}
