import pool from '../db/pool.js';

export const HINDI_RSS_URL = 'https://feeds.fireside.fm/biyhindi/rss';
export const HINDI_YOUTUBE_ATOM_URL = 'https://www.youtube.com/feeds/videos.xml?channel_id=UCRewmnDpE7xCBRWI79aOxyg';

const FETCH_TIMEOUT_MS = 15000;
const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const DAY_TITLE_RE = /^(?:दिन|Day)\s*([0-9०-९]{1,3})\s*[:\-–—]/iu;

export interface DynamicMediaEntry {
  day: number;
  audioUrl?: string | null;
  episodeUrl?: string | null;
  youtubeId?: string | null;
  youtubeUrl?: string | null;
  title?: string | null;
}

const cache = new Map<number, Omit<DynamicMediaEntry, 'day'>>();

export function getDynamicHindiMedia(day: number): Omit<DynamicMediaEntry, 'day'> | null {
  return cache.get(day) ?? null;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#([0-9]+);/g, (_m, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
}

function safeHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith('https://')) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function devanagariToAsciiDigits(s: string): string {
  return s.replace(/[०-९]/g, ch => String(ch.charCodeAt(0) - 0x0966));
}

export function extractHindiDayNumber(title: string): number | null {
  const match = title.trim().match(DAY_TITLE_RE);
  if (!match) return null;
  const day = Number(devanagariToAsciiDigits(match[1]));
  if (!Number.isInteger(day) || day < 1 || day > 365) return null;
  return day;
}

function tagText(block: string, tagName: string): string | null {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = block.match(re);
  if (!m) return null;
  const decoded = decodeXmlEntities(m[1]);
  return decoded || null;
}

export function parseFiresideRss(xml: string): DynamicMediaEntry[] {
  const items = xml.match(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/gi) ?? [];
  const results: DynamicMediaEntry[] = [];
  for (const item of items) {
    const title = tagText(item, 'title');
    if (!title) continue;
    const day = extractHindiDayNumber(title);
    if (!day) continue;

    const enclosureMatch = item.match(/<enclosure\s[^>]*\burl=["']([^"']+)["'][^>]*>/i);
    const audioUrl = enclosureMatch ? safeHttpsUrl(decodeXmlEntities(enclosureMatch[1])) : null;
    const linkRaw = tagText(item, 'link');
    const episodeUrl = linkRaw ? safeHttpsUrl(linkRaw) : null;
    if (!audioUrl && !episodeUrl) continue;

    results.push({ day, audioUrl, episodeUrl, title });
  }
  return results;
}

export function parseYouTubeAtom(xml: string): DynamicMediaEntry[] {
  const entries = xml.match(/<entry(?:\s[^>]*)?>[\s\S]*?<\/entry>/gi) ?? [];
  const results: DynamicMediaEntry[] = [];
  for (const entry of entries) {
    const title = tagText(entry, 'title');
    if (!title) continue;
    const day = extractHindiDayNumber(title);
    if (!day) continue;

    const videoIdRaw = tagText(entry, 'yt:videoId');
    const youtubeId = videoIdRaw && YOUTUBE_ID_RE.test(videoIdRaw) ? videoIdRaw : null;
    if (!youtubeId) continue;

    results.push({
      day,
      youtubeId,
      youtubeUrl: `https://www.youtube.com/watch?v=${youtubeId}`,
      title,
    });
  }
  return results;
}

function mergeIntoCache(entry: DynamicMediaEntry) {
  const prev = cache.get(entry.day);
  cache.set(entry.day, {
    audioUrl: entry.audioUrl ?? prev?.audioUrl ?? null,
    episodeUrl: entry.episodeUrl ?? prev?.episodeUrl ?? null,
    youtubeId: entry.youtubeId ?? prev?.youtubeId ?? null,
    youtubeUrl: entry.youtubeUrl ?? prev?.youtubeUrl ?? null,
    title: entry.title ?? prev?.title ?? null,
  });
}

async function fetchXml(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Selah-BIY-MediaSync/1.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export async function loadCachedHindiMediaFromDb(): Promise<number> {
  try {
    const result = await pool.query(
      `SELECT day_number, audio_url, episode_url, youtube_id, youtube_url, title
       FROM biy_media_episodes
       WHERE lang = 'hi'`
    );
    for (const row of result.rows) {
      mergeIntoCache({
        day: Number(row.day_number),
        audioUrl: safeHttpsUrl(row.audio_url),
        episodeUrl: safeHttpsUrl(row.episode_url),
        youtubeId: typeof row.youtube_id === 'string' && YOUTUBE_ID_RE.test(row.youtube_id) ? row.youtube_id : null,
        youtubeUrl: safeHttpsUrl(row.youtube_url),
        title: typeof row.title === 'string' ? row.title : null,
      });
    }
    return result.rows.length;
  } catch (err) {
    console.error('[HindiMedia] Failed to load cached episodes from DB:', err);
    return 0;
  }
}

async function upsertEpisodes(entries: DynamicMediaEntry[]): Promise<void> {
  for (const entry of entries) {
    mergeIntoCache(entry);
    await pool.query(
      `INSERT INTO biy_media_episodes (lang, day_number, audio_url, episode_url, youtube_id, youtube_url, title, updated_at)
       VALUES ('hi', $1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)
       ON CONFLICT (lang, day_number) DO UPDATE SET
         audio_url = COALESCE(EXCLUDED.audio_url, biy_media_episodes.audio_url),
         episode_url = COALESCE(EXCLUDED.episode_url, biy_media_episodes.episode_url),
         youtube_id = COALESCE(EXCLUDED.youtube_id, biy_media_episodes.youtube_id),
         youtube_url = COALESCE(EXCLUDED.youtube_url, biy_media_episodes.youtube_url),
         title = COALESCE(EXCLUDED.title, biy_media_episodes.title),
         updated_at = CURRENT_TIMESTAMP`,
      [
        entry.day,
        entry.audioUrl ?? null,
        entry.episodeUrl ?? null,
        entry.youtubeId ?? null,
        entry.youtubeUrl ?? null,
        entry.title ?? null,
      ]
    );
  }
}

let refreshInFlight: Promise<{ rssCount: number; youtubeCount: number }> | null = null;

export async function refreshHindiMediaFeeds(): Promise<{ rssCount: number; youtubeCount: number }> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const [rssResult, ytResult] = await Promise.allSettled([
      fetchXml(HINDI_RSS_URL).then(parseFiresideRss),
      fetchXml(HINDI_YOUTUBE_ATOM_URL).then(parseYouTubeAtom),
    ]);

    const rssEntries = rssResult.status === 'fulfilled' ? rssResult.value : [];
    const ytEntries = ytResult.status === 'fulfilled' ? ytResult.value : [];

    if (rssResult.status === 'rejected') {
      console.error('[HindiMedia] Fireside RSS fetch failed:', rssResult.reason);
    }
    if (ytResult.status === 'rejected') {
      console.error('[HindiMedia] YouTube Atom fetch failed:', ytResult.reason);
    }

    const merged = new Map<number, DynamicMediaEntry>();
    for (const e of rssEntries) {
      merged.set(e.day, { ...merged.get(e.day), ...e });
    }
    for (const e of ytEntries) {
      const prev = merged.get(e.day);
      merged.set(e.day, {
        day: e.day,
        audioUrl: prev?.audioUrl ?? null,
        episodeUrl: prev?.episodeUrl ?? null,
        youtubeId: e.youtubeId ?? prev?.youtubeId ?? null,
        youtubeUrl: e.youtubeUrl ?? prev?.youtubeUrl ?? null,
        title: prev?.title ?? e.title ?? null,
      });
    }

    const list = Array.from(merged.values());
    if (list.length > 0) {
      try {
        await upsertEpisodes(list);
      } catch (err) {
        console.error('[HindiMedia] Failed to persist episodes to DB:', err);
      }
    }

    return { rssCount: rssEntries.length, youtubeCount: ytEntries.length };
  })().finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}
