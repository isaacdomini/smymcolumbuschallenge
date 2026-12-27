import React, { useEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { apiFetch } from '../../services/api';

type Lang = 'en' | 'ml';

interface Localized { en: string; ml: string }
interface Verse { verse: number; text: string; headings?: string[] }
interface PassageChapter { chapter: number; is_full_chapter: boolean; verses: Verse[] }
interface Passage { book_name: string; chapters: PassageChapter[] }
interface Reading {
  slot: string;
  book_id: string;
  book_name: Localized;
  label: Localized;
  is_narrative: boolean;
  is_connected_psalm: boolean;
  passages: { nrsvue: Passage; poc: Passage };
}
interface DailyReadingResponse {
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
}

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
const LANG_KEY = 'smym-biy-language';
const PLAN_TIME_ZONE = 'America/New_York';

/** Today's calendar date (YYYY-MM-DD) in the plan's time zone, same as the server uses. */
function todayInPlanZone(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: PLAN_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
}

const UI = {
  dayOf: { en: (d: number, t: number) => `Day ${d} of ${t}`, ml: (d: number, t: number) => `ദിവസം ${d} / ${t}` },
  preview: { en: 'Starts Jan 1, 2027 · Previewing Day 1', ml: '2027 ജനുവരി 1 മുതൽ · ദിവസം 1 പ്രിവ്യൂ' },
  today: { en: 'Today', ml: 'ഇന്ന്' },
  backToToday: { en: 'Back to today', ml: 'ഇന്നത്തെ വായനയിലേക്ക്' },
  prev: { en: 'Previous day', ml: 'മുമ്പത്തെ ദിവസം' },
  next: { en: 'Next day', ml: 'അടുത്ത ദിവസം' },
  chapter: { en: 'Chapter', ml: 'അദ്ധ്യായം' },
  error: { en: "Couldn't load today's reading.", ml: 'ഇന്നത്തെ വായന ലഭ്യമായില്ല.' },
  retry: { en: 'Try again', ml: 'വീണ്ടും ശ്രമിക്കുക' },
  narrative: { en: 'Narrative', ml: 'ചരിത്ര വിവരണം' },
};

function readStoredLang(): Lang {
  try {
    const v = localStorage.getItem(LANG_KEY);
    if (v === 'ml' || v === 'en') return v;
  } catch { }
  return 'en';
}

function formatDate(dateStr: string, lang: Lang): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(lang === 'ml' ? 'ml-IN' : 'en-US', {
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

const PassageView: React.FC<{ passage: Passage; lang: Lang }> = ({ passage, lang }) => {
  const ml = lang === 'ml';
  const showChapterHeadings = passage.chapters.length > 1;
  return (
    <div lang={lang} className={ml ? 'text-[1.1rem] leading-[2.05]' : 'text-[1.05rem] leading-relaxed'}>
      {passage.chapters.map((ch, ci) => (
        <div key={`${ch.chapter}-${ci}`} className={ci > 0 ? 'mt-5' : ''}>
          {showChapterHeadings && (
            <h4 className="text-yellow-400 font-semibold text-sm uppercase tracking-wide mb-2">
              {passage.book_name} {ch.chapter}
            </h4>
          )}
          <div className="space-y-1.5">
            {ch.verses.map((v, vi) => (
              <React.Fragment key={`${v.verse}-${vi}`}>
                {v.headings?.map((h, hi) => (
                  <h5 key={hi} className="text-yellow-300 font-semibold pt-3 pb-1 text-[1.05em]">{h}</h5>
                ))}
                <p className="text-gray-200">
                  <sup className="text-yellow-500 font-bold mr-1.5 text-[0.75em]">{v.verse}</sup>
                  <VerseText text={v.text} />
                </p>
              </React.Fragment>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};

const DailyReading: React.FC = () => {
  const [lang, setLang] = useState<Lang>(readStoredLang);
  const [day, setDay] = useState<number | null>(null); // null = today's reading
  const [data, setData] = useState<DailyReadingResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState<Record<number, boolean>>({ 0: true });
  const [reloadKey, setReloadKey] = useState(0);
  // Plan-zone date the current data was loaded for, so we can tell when the day rolled over
  const loadedDate = useRef<string | null>(null);

  // Keep "today" current if the page stays open past midnight or the app is
  // resumed the next day (native resume, tab becoming visible, window focus).
  useEffect(() => {
    const refreshIfDayChanged = () => {
      if (document.visibilityState === 'hidden') return;
      const today = todayInPlanZone();
      if (loadedDate.current && loadedDate.current !== today) {
        loadedDate.current = today;
        // If the user was browsing another day, jump back to the new today
        setDay(null);
        setReloadKey(k => k + 1);
      }
    };

    const interval = window.setInterval(refreshIfDayChanged, 60 * 1000);
    document.addEventListener('visibilitychange', refreshIfDayChanged);
    window.addEventListener('focus', refreshIfDayChanged);
    window.addEventListener('pageshow', refreshIfDayChanged);
    const resumeListener = CapacitorApp.addListener('resume', refreshIfDayChanged);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshIfDayChanged);
      window.removeEventListener('focus', refreshIfDayChanged);
      window.removeEventListener('pageshow', refreshIfDayChanged);
      resumeListener.then(handle => handle.remove()).catch(() => { });
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    const url = day === null ? `${API_BASE_URL}/daily-reading` : `${API_BASE_URL}/daily-reading/${day}`;
    apiFetch(url)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((json: DailyReadingResponse) => {
        if (cancelled) return;
        loadedDate.current = todayInPlanZone();
        setData(json);
        setOpen({ 0: true });
      })
      .catch(() => { if (!cancelled) setError(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [day, reloadKey]);

  const chooseLang = (l: Lang) => {
    setLang(l);
    try { localStorage.setItem(LANG_KEY, l); } catch { }
  };

  const version = lang === 'ml' ? 'poc' : 'nrsvue';
  const ml = lang === 'ml';
  const viewingOtherDay = useMemo(() => !!data && day !== null && data.day !== data.today_day, [data, day]);

  const goTo = (d: number) => {
    if (!data) return;
    const clamped = Math.max(1, Math.min(data.total_days, d));
    setDay(clamped === data.today_day ? null : clamped);
  };

  const langButton = (l: Lang, label: string) => (
    <button
      type="button"
      onClick={() => chooseLang(l)}
      aria-pressed={lang === l}
      lang={l}
      className={`px-3 py-1.5 text-sm font-semibold rounded-md transition-colors ${lang === l ? 'bg-yellow-500 text-gray-900' : 'text-gray-300 hover:text-white'}`}
    >
      {label}
    </button>
  );

  return (
    <section id="daily-reading" className="mb-8 bg-gray-800 rounded-lg shadow-lg overflow-hidden border border-gray-700 text-left" aria-label="Bible in a Year daily reading">
      <div className="p-4 sm:p-6 border-b border-gray-700">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wider text-yellow-500 font-bold">Bible in a Year · ബൈബിൾ ഒരു വർഷം കൊണ്ട്</p>
            <h2 lang={lang} className={`font-bold text-white mt-1 ${ml ? 'text-xl leading-relaxed' : 'text-2xl'}`}>
              {data ? data.title[lang] : (ml ? 'ബൈബിൾ ഒരു വർഷം കൊണ്ട്' : 'The Bible in a Year')}
            </h2>
          </div>
          <div className="flex bg-gray-900 border border-gray-600 rounded-lg p-0.5 shrink-0" role="group" aria-label="Language">
            {langButton('en', 'English')}
            {langButton('ml', 'മലയാളം')}
          </div>
        </div>

        {data && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span lang={lang} className="bg-gray-700 text-white text-sm font-semibold px-2.5 py-1 rounded-md">
              {UI.dayOf[lang](data.day, data.total_days)}
            </span>
            <span lang={lang} className="text-gray-300 text-sm">{formatDate(data.date, lang)}</span>
            {data.period && (
              <span
                lang={lang}
                className={`text-sm font-semibold px-2.5 py-1 rounded-full border border-white/20 ${ml ? 'leading-relaxed' : ''}`}
                style={{ backgroundColor: data.period.color, color: data.period.text_color }}
              >
                {data.period.name[lang]}
              </span>
            )}
            {data.is_preview && data.day === 1 && (
              <span lang={lang} className="text-xs sm:text-sm font-semibold px-2.5 py-1 rounded-md bg-yellow-500/15 text-yellow-300 border border-yellow-500/40">
                {UI.preview[lang]}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="divide-y divide-gray-700">
        {loading && !data && (
          <div className="p-6 text-center text-gray-400">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-yellow-400 mx-auto"></div>
          </div>
        )}
        {error && !loading && (
          <div className="p-6 text-center">
            <p lang={lang} className="text-red-400 mb-3">{UI.error[lang]}</p>
            <button onClick={() => setReloadKey(k => k + 1)} className="bg-yellow-500 hover:bg-yellow-600 text-gray-900 font-bold py-2 px-5 rounded-lg">
              {UI.retry[lang]}
            </button>
          </div>
        )}
        {data && !error && data.readings.map((reading, i) => {
          const isOpen = !!open[i];
          const slotLabel = data.slot_labels[reading.slot]?.[lang];
          const passage = reading.passages[version];
          return (
            <div key={i}>
              <button
                type="button"
                onClick={() => setOpen(o => ({ ...o, [i]: !o[i] }))}
                aria-expanded={isOpen}
                className="w-full flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 hover:bg-gray-700/50 transition-colors text-left"
              >
                <span className="min-w-0">
                  {slotLabel && <span lang={lang} className="block text-xs text-gray-400 uppercase tracking-wide">{slotLabel}</span>}
                  <span
                    lang={lang}
                    className={`block text-lg text-white ${reading.is_narrative ? 'font-bold' : 'font-medium'} ${reading.is_connected_psalm ? 'italic' : ''} ${ml ? 'leading-relaxed' : ''}`}
                  >
                    {reading.label[lang]}
                  </span>
                </span>
                <svg className={`w-5 h-5 text-gray-400 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
              </button>
              {isOpen && passage && (
                <div className={`px-4 sm:px-6 pb-5 ${loading ? 'opacity-60' : ''}`}>
                  <PassageView passage={passage} lang={lang} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {data && (
        <div className="px-4 sm:px-6 py-3 border-t border-gray-700 flex items-center justify-between gap-2 bg-gray-800/60">
          <button
            type="button"
            onClick={() => goTo(data.day - 1)}
            disabled={data.day <= 1}
            aria-label={UI.prev[lang]}
            className="text-gray-300 hover:text-yellow-400 disabled:opacity-30 disabled:hover:text-gray-300 px-2 py-1 rounded"
          >
            ‹ <span lang={lang} className="text-sm">{UI.prev[lang]}</span>
          </button>
          {viewingOtherDay ? (
            <button type="button" onClick={() => setDay(null)} lang={lang} className="text-sm text-yellow-400 hover:underline">
              {UI.backToToday[lang]}
            </button>
          ) : (
            <span lang={lang} className="text-xs text-gray-500">{UI.today[lang]}</span>
          )}
          <button
            type="button"
            onClick={() => goTo(data.day + 1)}
            disabled={data.day >= data.total_days}
            aria-label={UI.next[lang]}
            className="text-gray-300 hover:text-yellow-400 disabled:opacity-30 disabled:hover:text-gray-300 px-2 py-1 rounded"
          >
            <span lang={lang} className="text-sm">{UI.next[lang]}</span> ›
          </button>
        </div>
      )}
    </section>
  );
};

export default DailyReading;
