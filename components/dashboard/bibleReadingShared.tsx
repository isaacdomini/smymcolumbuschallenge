import React, { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../../services/api';
import {
  SelectedVerse,
  isTextSelectionActive,
  makeVerseAnchorId,
  makeVerseSelectionKey,
} from '../../utils/verses';

export type Lang = 'en' | 'ml' | 'hi' | 'es';
export type Version = 'nrsvue' | 'poc' | 'hindi' | 'torres_amat';

export interface Localized { en: string; ml: string; hi?: string; es?: string }
export interface Verse { verse: number; text: string; headings?: string[] }
export interface PassageChapter { chapter: number; is_full_chapter: boolean; verses: Verse[] }
export interface Passage { book_name: string; chapters: PassageChapter[] }
export interface Reading {
  slot: string;
  book_id: string;
  book_name: Localized;
  label: Localized;
  is_narrative: boolean;
  is_connected_psalm: boolean;
  passages: { nrsvue: Passage; poc: Passage; hindi?: Passage; torres_amat?: Passage };
}

export function versionForLang(lang: Lang): Version {
  return lang === 'ml' ? 'poc' : lang === 'hi' ? 'hindi' : lang === 'es' ? 'torres_amat' : 'nrsvue';
}

export function localizedText(loc: Localized | undefined | null, lang: Lang): string {
  if (!loc) return '';
  return loc[lang] || loc.en;
}
export interface DailyReadingResponse {
  day: number;
  total_days: number;
  date: string;
  today_day: number;
  today_date: string;
  is_preview: boolean;
  starts_on: string;
  title: Localized;
  period: { id: string; name: Localized; color: string; text_color: string } | null;
  is_messianic_checkpoint: boolean;
  slot_labels: Record<string, Localized>;
  readings: Reading[];
  media?: {
    en: { audioUrl: string; episodeUrl: string; youtubeUrl: string; title: string } | null;
    ml: { audioUrl: string; episodeUrl: string; youtubeId: string; youtubeUrl: string; title: string } | null;
    hi?: { audioUrl: string | null; episodeUrl: string | null; youtubeId: string | null; youtubeUrl: string | null; title: string } | null;
    es?: { audioUrl: string; episodeUrl: string; youtubeId: string | null; youtubeUrl: string | null; title: string } | null;
  } | null;
}

export const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
const LANG_KEY = 'smym-biy-language';
const PLAN_TIME_ZONE = 'America/New_York';

/** The device's IANA time zone, falling back to the plan's zone if it can't be detected. */
export function deviceTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) {
      new Intl.DateTimeFormat('en-US', { timeZone: tz });
      return tz;
    }
  } catch { }
  return PLAN_TIME_ZONE;
}

/** Today's calendar date (YYYY-MM-DD) on this device, so the reading day rolls over at local midnight. */
export function todayOnDevice(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: deviceTimeZone(), year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date());
  } catch {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
}

/** Adds the device time zone to a daily-reading API URL. */
export function withDeviceTimeZone(url: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}tz=${encodeURIComponent(deviceTimeZone())}`;
}

export const UI = {
  dayOf: {
    en: (d: number, t: number) => `Day ${d} of ${t}`,
    ml: (d: number, t: number) => `ദിവസം ${d} / ${t}`,
    hi: (d: number, t: number) => `दिन ${d} / ${t}`,
    es: (d: number, t: number) => `Día ${d} de ${t}`,
  },
  preview: {
    en: 'Starts Jan 1, 2027 · Previewing Day 1',
    ml: '2027 ജനുവരി 1 മുതൽ · ദിവസം 1 പ്രിവ്യൂ',
    hi: '1 जनवरी 2027 से शुरू · दिन 1 पूर्वावलोकन',
    es: 'Comienza el 1 ene 2027 · Vista previa Día 1',
  },
  today: { en: 'Today', ml: 'ഇന്ന്', hi: 'आज', es: 'Hoy' },
  backToToday: { en: 'Back to today', ml: 'ഇന്നത്തെ വായനയിലേക്ക്', hi: 'आज के पाठ पर लौटें', es: 'Volver a hoy' },
  prev: { en: 'Previous day', ml: 'മുമ്പത്തെ ദിവസം', hi: 'पिछला दिन', es: 'Día anterior' },
  next: { en: 'Next day', ml: 'അടുത്ത ദിവസം', hi: 'अगला दिन', es: 'Día siguiente' },
  chapter: { en: 'Chapter', ml: 'അദ്ധ്യായം', hi: 'अध्याय', es: 'Capítulo' },
  error: {
    en: "Couldn't load today's reading.",
    ml: 'ഇന്നത്തെ വായന ലഭ്യമായില്ല.',
    hi: 'आज का पाठ लोड नहीं हो सका।',
    es: 'No se pudo cargar la lectura de hoy.',
  },
  retry: { en: 'Try again', ml: 'വീണ്ടും ശ്രമിക്കുക', hi: 'फिर से प्रयास करें', es: 'Reintentar' },
  narrative: { en: 'Narrative', ml: 'ചരിത്ര വിവരണം', hi: 'कथा', es: 'Narrativa' },
};

export function readStoredLang(): Lang {
  try {
    const v = localStorage.getItem(LANG_KEY);
    if (v === 'ml' || v === 'hi' || v === 'es' || v === 'en') return v;
  } catch { }
  return 'en';
}

export function formatDate(dateStr: string, lang: Lang): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const locale = lang === 'ml' ? 'ml-IN' : lang === 'hi' ? 'hi-IN' : lang === 'es' ? 'es-ES' : 'en-US';
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(locale, {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
  });
}

const VerseText: React.FC<{ text: string }> = ({ text }) => {
  const lines = text.split('\n');
  return (
    <>
      {lines.map((line, i) => (
        <React.Fragment key={i}>
          {i > 0 && <br />}
          {i > 0 ? <span className="inline-block pl-5">{line.replace(/^\s+/, '')}</span> : line}
        </React.Fragment>
      ))}
    </>
  );
};

interface PassageViewProps {
  passage: Passage;
  lang: Lang;
  dayNumber?: number;
  bookId?: string;
  selectedKeys?: Set<string>;
  bookmarkedCheck?: (bookId: string, chapter: number, verse: number) => boolean;
  flashAnchorId?: string | null;
  onToggleVerse?: (verse: SelectedVerse) => void;
}

export const PassageView: React.FC<PassageViewProps> = ({
  passage,
  lang,
  dayNumber,
  bookId,
  selectedKeys,
  bookmarkedCheck,
  flashAnchorId,
  onToggleVerse,
}) => {
  const ml = lang === 'ml';
  const hi = lang === 'hi';
  const showChapterHeadings = passage.chapters.length > 1;
  const interactive = !!onToggleVerse && dayNumber !== undefined && !!bookId;

  return (
    <div lang={lang} className={`selah-reading-text ${ml ? 'is-ml' : hi ? 'is-hi leading-relaxed' : ''}`}>
      {passage.chapters.map((ch, ci) => (
        <div key={`${ch.chapter}-${ci}`} className={ci > 0 ? 'mt-5' : ''}>
          {showChapterHeadings && (
            <h4 className="text-yellow-400 font-semibold text-sm uppercase tracking-wide mb-2">
              {passage.book_name} {ch.chapter}
            </h4>
          )}
          <div className="space-y-1.5">
            {ch.verses.map((v, vi) => {
              const key = bookId ? makeVerseSelectionKey(bookId, ch.chapter, v.verse) : '';
              const isSelected = interactive && !!selectedKeys?.has(key);
              const isBookmarked = interactive && !!bookmarkedCheck?.(bookId!, ch.chapter, v.verse);
              const anchorId = bookId ? makeVerseAnchorId(bookId, ch.chapter, v.verse) : undefined;
              const isFlash = !!anchorId && flashAnchorId === anchorId;

              const handleClick = () => {
                if (!interactive) return;
                // Preserve native drag/long-press text selection so copy from OS menu always works.
                if (isTextSelectionActive()) return;
                onToggleVerse!({
                  dayNumber: dayNumber!,
                  lang,
                  bookId: bookId!,
                  bookName: passage.book_name,
                  chapter: ch.chapter,
                  verse: v.verse,
                  text: v.text,
                });
              };

              const handleKeyDown = (e: React.KeyboardEvent<HTMLParagraphElement>) => {
                if (!interactive) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onToggleVerse!({
                    dayNumber: dayNumber!,
                    lang,
                    bookId: bookId!,
                    bookName: passage.book_name,
                    chapter: ch.chapter,
                    verse: v.verse,
                    text: v.text,
                  });
                }
              };

              return (
                <React.Fragment key={`${v.verse}-${vi}`}>
                  {v.headings?.map((h, hi) => (
                    <h5 key={hi} className="text-yellow-300 font-semibold pt-3 pb-1 text-[1.05em]">{h}</h5>
                  ))}
                  <p
                    id={anchorId}
                    role={interactive ? 'button' : undefined}
                    onClick={interactive ? handleClick : undefined}
                    onKeyDown={interactive ? handleKeyDown : undefined}
                    tabIndex={interactive ? 0 : undefined}
                    aria-pressed={interactive ? isSelected : undefined}
                    className={`select-text text-gray-200 ${interactive ? 'selah-verse' : ''} ${isBookmarked ? 'is-bookmarked' : ''} ${isSelected ? 'is-selected' : ''} ${isFlash ? 'is-flash' : ''}`}
                  >
                    <sup className="relative -top-[0.28em] text-yellow-500 font-bold mr-1.5 text-[0.68em] inline-flex items-center gap-0.5 leading-none">
                      <span>{v.verse}</span>
                      {isBookmarked && (
                        <svg
                          width="10"
                          height="10"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                          aria-label="Saved verse"
                          className="inline text-yellow-500"
                        >
                          <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                        </svg>
                      )}
                    </sup>
                    <VerseText text={v.text} />
                  </p>
                </React.Fragment>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
};

