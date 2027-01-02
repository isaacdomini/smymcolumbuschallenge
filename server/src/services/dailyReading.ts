import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getDynamicHindiMedia } from './hindiMediaFeed.js';

// Bible in a Year (BIY) daily reading data.
// The Bible JSON files live in server/data/bible and are only read on the
// server, so none of the ~23 MB ends up in the client bundle.

type Lang = 'en' | 'ml' | 'hi' | 'es';
type Version = 'nrsvue' | 'poc' | 'hindi' | 'torres_amat';

interface Localized { en: string; ml: string; hi?: string; es?: string }
interface Range { chapter: number; verse_start: number | null; verse_end: number | null }
interface PlanReading {
  slot: string;
  book_id: string;
  book_number: number;
  book_name: Localized;
  label: Localized;
  plan_ref?: string;
  is_narrative: boolean;
  is_connected_psalm: boolean;
  ranges: Range[];
  overrides?: Partial<Record<Version, Range[]>>;
}
interface PlanDay {
  day: number;
  period_id: string;
  is_messianic_checkpoint?: boolean;
  checkpoint_id?: string;
  readings: PlanReading[];
}
interface Period {
  id: string;
  order: number;
  name: Localized;
  color: string;
  text_color: string;
  day_start: number;
  day_end: number;
  checkpoints?: { id: string; name: Localized; book_id: string; day_start: number; day_end: number }[];
}
interface Verse { verse: number; text: string; headings?: string[] }
interface Chapter { chapter: number; verses: Verse[] }
interface Book { id: string; number: number; name: string; chapters: Chapter[] }

export const PLAN_START = '2027-01-01';
export const PLAN_TIME_ZONE = 'America/New_York';
const TOTAL_DAYS = 365;

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function dataDir(): string {
  const candidates = [
    process.env.BIBLE_DATA_DIR,
    path.join(process.cwd(), 'server', 'data', 'bible'),
    path.join(__dirname, '..', '..', 'data', 'bible'),
    path.join(__dirname, '..', 'data', 'bible'),
  ].filter(Boolean) as string[];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'biy-reading-plan.json'))) return dir;
  }
  throw new Error('Bible data directory not found (looked in: ' + candidates.join(', ') + ')');
}

let plan: { metadata: any; days: PlanDay[] } | null = null;
const bibles: Partial<Record<Version, Map<string, Book>>> = {};

function loadPlan() {
  if (!plan) {
    plan = JSON.parse(fs.readFileSync(path.join(dataDir(), 'biy-reading-plan.json'), 'utf8'));
  }
  return plan!;
}

function loadBible(version: Version): Map<string, Book> {
  if (!bibles[version]) {
    const file = version === 'poc'
      ? 'poc-bible-catholic.json'
      : version === 'hindi'
        ? 'hindi-bible-catholic.json'
        : version === 'torres_amat'
          ? 'torres-amat-bible-catholic.json'
          : 'nrsvue-bible-catholic.json';
    const data = JSON.parse(fs.readFileSync(path.join(dataDir(), file), 'utf8')) as { books: Book[] };
    bibles[version] = new Map(data.books.map(b => [b.id, b]));
  }
  return bibles[version]!;
}


interface MediaSourceEntry {
  audioUrl?: string;
  episodeUrl?: string;
  youtubeUrl?: string;
  youtubeId?: string;
  title?: string;
}

export interface EnglishMedia {
  audioUrl: string;
  episodeUrl: string;
  youtubeUrl: string;
  title: string;
}

export interface MalayalamMedia {
  audioUrl: string;
  episodeUrl: string;
  youtubeId: string;
  youtubeUrl: string;
  title: string;
}

export interface HindiMedia {
  audioUrl: string | null;
  episodeUrl: string | null;
  youtubeId: string | null;
  youtubeUrl: string | null;
  title: string;
}

export interface SpanishMedia {
  audioUrl: string;
  episodeUrl: string;
  youtubeId: string | null;
  youtubeUrl: string | null;
  title: string;
}

export interface DayMedia {
  en: EnglishMedia | null;
  ml: MalayalamMedia | null;
  hi: HindiMedia | null;
  es: SpanishMedia | null;
}

let mediaLookup: Record<string, { en?: MediaSourceEntry; ml?: MediaSourceEntry; hi?: MediaSourceEntry; es?: MediaSourceEntry }> | null = null;

function loadMedia() {
  if (!mediaLookup) {
    try {
      mediaLookup = JSON.parse(fs.readFileSync(path.join(dataDir(), 'biy-media.json'), 'utf8'));
    } catch (err) {
      console.error('Failed to load Bible in a Year media lookup:', err);
      mediaLookup = {};
    }
  }
  return mediaLookup!;
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

function httpsUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('https://')) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function youtubeIdFrom(entry: MediaSourceEntry): string | null {
  if (typeof entry.youtubeId === 'string' && YOUTUBE_ID.test(entry.youtubeId)) return entry.youtubeId;
  const url = httpsUrl(entry.youtubeUrl);
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '');
    let id: string | null = null;
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      id = parsed.searchParams.get('v');
      if (!id && parsed.pathname.startsWith('/embed/')) id = parsed.pathname.split('/')[2] || null;
    } else if (host === 'youtu.be') {
      id = parsed.pathname.replace(/^\//, '') || null;
    }
    return id && YOUTUBE_ID.test(id) ? id : null;
  } catch {
    return null;
  }
}

function mediaForDay(day: number): DayMedia {
  const entry = loadMedia()[String(day)];
  const en = entry?.en;
  const ml = entry?.ml;
  const hiStatic = entry?.hi;
  const hiDynamic = getDynamicHindiMedia(day);
  const enAudio = en ? httpsUrl(en.audioUrl) : null;
  const enEpisode = en ? httpsUrl(en.episodeUrl) : null;
  const enVideoId = en ? youtubeIdFrom(en) : null;
  const mlAudio = ml ? httpsUrl(ml.audioUrl) : null;
  const mlEpisode = ml ? httpsUrl(ml.episodeUrl) : null;
  const mlVideoId = ml ? youtubeIdFrom(ml) : null;
  const hiAudio = httpsUrl(hiDynamic?.audioUrl) ?? (hiStatic ? httpsUrl(hiStatic.audioUrl) : null);
  const hiEpisode = httpsUrl(hiDynamic?.episodeUrl) ?? (hiStatic ? httpsUrl(hiStatic.episodeUrl) : null);
  const hiVideoId = (hiDynamic?.youtubeId && YOUTUBE_ID.test(hiDynamic.youtubeId) ? hiDynamic.youtubeId : null)
    ?? (hiStatic ? youtubeIdFrom(hiStatic) : null);
  const hiTitle = typeof hiDynamic?.title === 'string' && hiDynamic.title
    ? hiDynamic.title
    : (typeof hiStatic?.title === 'string' ? hiStatic.title : '');
  const es = entry?.es;
  const esAudio = es ? httpsUrl(es.audioUrl) : null;
  const esEpisode = es ? httpsUrl(es.episodeUrl) : null;
  const esVideoId = es ? youtubeIdFrom(es) : null;
  return {
    en: en && enAudio && enEpisode && enVideoId ? {
      audioUrl: enAudio,
      episodeUrl: enEpisode,
      youtubeUrl: `https://www.youtube.com/watch?v=${enVideoId}`,
      title: typeof en.title === 'string' ? en.title : '',
    } : null,
    ml: ml && mlAudio && mlEpisode && mlVideoId ? {
      audioUrl: mlAudio,
      episodeUrl: mlEpisode,
      youtubeId: mlVideoId,
      youtubeUrl: `https://www.youtube.com/watch?v=${mlVideoId}`,
      title: typeof ml.title === 'string' ? ml.title : '',
    } : null,
    hi: hiAudio || hiVideoId ? {
      audioUrl: hiAudio,
      episodeUrl: hiEpisode,
      youtubeId: hiVideoId,
      youtubeUrl: hiVideoId ? `https://www.youtube.com/watch?v=${hiVideoId}` : null,
      title: hiTitle,
    } : null,
    es: es && esAudio && esEpisode ? {
      audioUrl: esAudio,
      episodeUrl: esEpisode,
      youtubeId: esVideoId,
      youtubeUrl: esVideoId ? `https://www.youtube.com/watch?v=${esVideoId}` : null,
      title: typeof es.title === 'string' ? es.title : '',
    } : null,
  };
}

// --- Schedule -------------------------------------------------------------

/**
 * Validate an optional IANA time zone (e.g. from ?tz= or body.tz).
 * Returns the trimmed zone name when valid, or null when missing/invalid.
 */
export function parseValidTimeZone(tz: unknown): string | null {
  const value = Array.isArray(tz) ? tz[0] : tz;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 100) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return trimmed;
  } catch {
    return null;
  }
}

/**
 * Validate an optional IANA time zone (e.g. from ?tz=). Missing or invalid values
 * fall back to America/New_York so older callers keep the previous behavior.
 */
export function resolveTimeZone(tz: unknown): string {
  return parseValidTimeZone(tz) ?? PLAN_TIME_ZONE;
}

/** Today's calendar date (YYYY-MM-DD) in the given time zone (default America/New_York). */
export function todayInPlanZone(now: Date = new Date(), timeZone: string = PLAN_TIME_ZONE): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: resolveTimeZone(timeZone), year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find(p => p.type === t)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function dayOfYear(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86400000) + 1;
}

function addDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/**
 * Day 1 = Jan 1, 2027. Before that the plan hasn't started and Day 1 is previewed.
 * Afterwards the plan follows the day of the year; in leap years Dec 31 repeats Day 365.
 */
export function scheduleForDate(dateStr: string) {
  if (dateStr < PLAN_START) {
    return { today_day: 1, is_preview: true, date: dateStr };
  }
  const doy = dayOfYear(dateStr);
  return { today_day: Math.min(doy, TOTAL_DAYS), is_preview: false, date: dateStr };
}

/** Calendar date a given plan day falls on, for the cycle that contains today. */
function dateForDay(day: number, today: string, isPreview: boolean): string {
  const year = isPreview ? 2027 : Number(today.slice(0, 4));
  return addDays(`${year}-01-01`, day - 1);
}

// --- Resolution -----------------------------------------------------------

function resolveReading(reading: PlanReading) {
  const versions: Version[] = ['nrsvue', 'poc', 'hindi', 'torres_amat'];
  const passages: Record<string, any> = {};
  for (const version of versions) {
    const ranges = reading.overrides?.[version] ?? reading.ranges;
    const book = loadBible(version).get(reading.book_id);
    const chapters: any[] = [];
    for (const range of ranges) {
      const chapter = book?.chapters.find(c => c.chapter === range.chapter);
      if (!chapter) continue;
      const verses = chapter.verses
        .filter(v => (range.verse_start == null || v.verse >= range.verse_start) &&
                     (range.verse_end == null || v.verse <= range.verse_end))
        .map(v => v.headings && v.headings.length
          ? { verse: v.verse, text: v.text, headings: v.headings }
          : { verse: v.verse, text: v.text });
      chapters.push({
        chapter: range.chapter,
        is_full_chapter: range.verse_start == null && range.verse_end == null,
        verses,
      });
    }
    const fallbackLang: Lang = version === 'poc'
      ? 'ml'
      : version === 'hindi'
        ? 'hi'
        : version === 'torres_amat'
          ? 'es'
          : 'en';
    passages[version] = { book_name: book?.name ?? reading.book_name[fallbackLang] ?? reading.book_name.en, chapters };
  }
  return {
    slot: reading.slot,
    book_id: reading.book_id,
    book_number: reading.book_number,
    book_name: reading.book_name,
    label: reading.label,
    is_narrative: reading.is_narrative,
    is_connected_psalm: reading.is_connected_psalm,
    passages,
  };
}

const dayCache = new Map<number, any>();

export function getPlanDay(day: number) {
  if (dayCache.has(day)) return dayCache.get(day);
  const p = loadPlan();
  const planDay = p.days.find(d => d.day === day);
  if (!planDay) return null;

  const periods: Period[] = p.metadata.periods;
  const period = periods.find(x => x.id === planDay.period_id) || null;

  const result = {
    day,
    total_days: TOTAL_DAYS,
    period: period ? { id: period.id, name: period.name, color: period.color, text_color: period.text_color } : null,
    is_messianic_checkpoint: !!planDay.is_messianic_checkpoint,
    readings: planDay.readings.map(resolveReading),
  };
  dayCache.set(day, result);
  return result;
}

export function getDailyReading(requestedDay: number | null, now: Date = new Date(), timeZone: string = PLAN_TIME_ZONE) {
  const today = todayInPlanZone(now, timeZone);
  const schedule = scheduleForDate(today);
  const day = requestedDay ?? schedule.today_day;
  const planDay = getPlanDay(day);
  if (!planDay) return null;
  const p = loadPlan();
  return {
    ...planDay,
    date: dateForDay(day, today, schedule.is_preview),
    today_day: schedule.today_day,
    today_date: today,
    is_preview: schedule.is_preview,
    starts_on: PLAN_START,
    title: p.metadata.title,
    subtitle: p.metadata.subtitle,
    slot_labels: p.metadata.slot_labels,
    media: mediaForDay(day),
  };
}

export interface ScheduleTitle { day: number; en: string; ml: string; hi: string; es: string }

let scheduleTitles: ScheduleTitle[] | null = null;

/** Short reading summary for every plan day (e.g. "Genesis 1–2, Psalm 19"), used by local reminders. */
export function getScheduleTitles(): ScheduleTitle[] {
  if (!scheduleTitles) {
    const p = loadPlan();
    scheduleTitles = p.days.map(d => {
      const labels = (lang: Lang) => d.readings.map(r => r.label?.[lang]).filter(Boolean).slice(0, 3).join(', ');
      return { day: d.day, en: labels('en'), ml: labels('ml'), hi: labels('hi') || labels('en'), es: labels('es') || labels('en') };
    });
  }
  return scheduleTitles;
}
