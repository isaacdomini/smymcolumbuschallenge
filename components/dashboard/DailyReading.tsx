import React, { useEffect, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { apiFetch } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { storage } from '../../utils/storage';
import {
  API_BASE_URL, DailyReadingResponse, Lang, UI, formatDate, localizedText, readStoredLang, todayOnDevice, versionForLang, withDeviceTimeZone,
} from './bibleReadingShared';
import ShareAppButton from './ShareAppButton';

interface DailyReadingProps {
  navigate?: (path: string, state?: any) => void;
}

/** Home page snippet of today's Bible in a Year reading, linking to the full page. */
const DailyReading: React.FC<DailyReadingProps> = ({ navigate }) => {
  const { user } = useAuth();
  const [lang] = useState<Lang>(readStoredLang);
  const [data, setData] = useState<DailyReadingResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [completedToday, setCompletedToday] = useState(false);
  const loadedDate = useRef<string | null>(null);

  useEffect(() => {
    const refreshIfDayChanged = () => {
      if (document.visibilityState === 'hidden') return;
      const today = todayOnDevice();
      if (loadedDate.current && loadedDate.current !== today) {
        loadedDate.current = today;
        setReloadKey(k => k + 1);
      }
    };
    const interval = window.setInterval(refreshIfDayChanged, 60 * 1000);
    document.addEventListener('visibilitychange', refreshIfDayChanged);
    window.addEventListener('focus', refreshIfDayChanged);
    const resumeListener = CapacitorApp.addListener('resume', refreshIfDayChanged);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshIfDayChanged);
      window.removeEventListener('focus', refreshIfDayChanged);
      resumeListener.then(handle => handle.remove()).catch(() => { });
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    apiFetch(withDeviceTimeZone(`${API_BASE_URL}/daily-reading`))
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((json: DailyReadingResponse) => {
        if (cancelled) return;
        loadedDate.current = todayOnDevice();
        setData(json);
      })
      .catch(() => { if (!cancelled) setError(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [reloadKey]);

  useEffect(() => {
    let cancelled = false;
    if (!user || !data) { setCompletedToday(false); return; }
    (async () => {
      try {
        const token = await storage.get('token');
        const res = await apiFetch(withDeviceTimeZone(`${API_BASE_URL}/bible-reading/progress`), {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled) setCompletedToday(Array.isArray(json.completedDays) && json.completedDays.includes(data.day));
      } catch { }
    })();
    return () => { cancelled = true; };
  }, [user, data]);

  const version = versionForLang(lang);
  const ml = lang === 'ml';
  const hi = lang === 'hi';
  const es = lang === 'es';
  const indic = ml || hi;

  const openFull = () => {
    const path = data ? `/bible-in-a-year/${data.day}` : '/bible-in-a-year';
    if (navigate) navigate(path);
    else window.location.href = path;
  };

  // Short excerpt: first verse or two of the first reading
  const excerpt = (() => {
    if (!data || data.readings.length === 0) return '';
    const first = data.readings[0].passages[version];
    const verses = first?.chapters?.flatMap(ch => ch.verses) ?? [];
    const text = verses.slice(0, 2).map(v => v.text.replace(/\s*\n\s*/g, ' ')).join(' ');
    return text.length > 220 ? text.slice(0, 217).trimEnd() + '…' : text;
  })();

  return (
    <section id="daily-reading" className="selah-card mb-8 bg-gray-800 rounded-lg shadow-lg overflow-hidden border border-gray-700 text-left" aria-label="Bible in a Year daily reading">
      <div className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wider leading-snug text-yellow-500 font-bold">Bible in a Year · ബൈബിൾ ഒരു വർഷം കൊണ്ട്</p>
            <h2 lang={lang} className={`font-bold text-white mt-2 ${indic ? 'text-xl leading-relaxed' : 'text-2xl'}`}>
              {data ? localizedText(data.title, lang) : (ml ? 'ബൈബിൾ ഒരു വർഷം കൊണ്ട്' : hi ? 'एक वर्ष में बाइबिल' : es ? 'La Biblia en un Año' : 'The Bible in a Year')}
            </h2>
          </div>
          {user && completedToday && (
            <span className="inline-flex items-center gap-1 bg-green-600/20 text-green-300 border border-green-600/40 text-sm font-semibold px-2.5 py-1 rounded-full">
              ✓ Completed
            </span>
          )}
        </div>

        {loading && !data && (
          <div className="py-6 text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-yellow-400 mx-auto"></div>
          </div>
        )}
        {error && !loading && (
          <div className="py-4 text-center">
            <p lang={lang} className="text-red-400 mb-3">{UI.error[lang]}</p>
            <button onClick={() => setReloadKey(k => k + 1)} className="selah-btn-primary bg-yellow-500 hover:bg-yellow-600 text-gray-900 font-bold py-2 px-5 rounded-lg">
              {UI.retry[lang]}
            </button>
          </div>
        )}

        {data && !error && (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span lang={lang} className="selah-chip bg-gray-700 text-white text-sm font-semibold px-2.5 py-1 rounded-md">
                {UI.dayOf[lang](data.day, data.total_days)}
              </span>
              <span lang={lang} className="text-gray-300 text-sm">{formatDate(data.date, lang)}</span>
              {data.is_preview && data.day === 1 && (
                <span lang={lang} className="text-xs sm:text-sm font-semibold px-2.5 py-1 rounded-md bg-yellow-500/15 text-yellow-300 border border-yellow-500/40">
                  {UI.preview[lang]}
                </span>
              )}
            </div>

            <ul className="mt-3 space-y-1">
              {data.readings.map((reading, i) => (
                <li key={i} lang={lang} className={`text-gray-100 ${reading.is_narrative ? 'font-semibold' : ''} ${reading.is_connected_psalm ? 'italic' : ''} ${indic ? 'leading-relaxed' : ''}`}>
                  {localizedText(reading.label, lang)}
                </li>
              ))}
            </ul>

            {excerpt && (
              <p lang={lang} className="selah-reading-excerpt mt-3 text-gray-400 italic line-clamp-3">
                “{excerpt}”
              </p>
            )}

            <div className="mt-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <button
                type="button"
                onClick={openFull}
                className="selah-btn-primary bg-yellow-500 hover:bg-yellow-400 text-gray-900 font-bold py-2.5 px-5 rounded-lg transition-colors"
              >
                Read Today's Full Reading →
              </button>
              <ShareAppButton />
              {!user && (
                <span className="text-xs text-gray-400">Log in to keep track of your reading progress.</span>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
};

export default DailyReading;
