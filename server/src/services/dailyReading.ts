import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// Bible in a Year (BIY) daily reading data.
// The three source JSON files live in server/data/bible and are only read on the
// server, so none of the ~23 MB ends up in the client bundle.

type Lang = 'en' | 'ml';
type Version = 'nrsvue' | 'poc';

interface Localized { en: string; ml: string }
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
    const file = version === 'poc' ? 'poc-bible-catholic.json' : 'nrsvue-bible-catholic.json';
    const data = JSON.parse(fs.readFileSync(path.join(dataDir(), file), 'utf8')) as { books: Book[] };
    bibles[version] = new Map(data.books.map(b => [b.id, b]));
  }
  return bibles[version]!;
}

// --- Schedule -------------------------------------------------------------

/** Today's calendar date (YYYY-MM-DD) in America/New_York. */
export function todayInPlanZone(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: PLAN_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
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
  const versions: Version[] = ['nrsvue', 'poc'];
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
    passages[version] = { book_name: book?.name ?? reading.book_name[version === 'poc' ? 'ml' : 'en'], chapters };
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

export function getDailyReading(requestedDay: number | null, now: Date = new Date()) {
  const today = todayInPlanZone(now);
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
  };
}
