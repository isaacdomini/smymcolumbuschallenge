import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import toast from 'react-hot-toast';
import { apiFetch } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { useSavedVerses } from '../../hooks/useSavedVerses';
import { storage } from '../../utils/storage';
import { useReadingFontSize } from '../../utils/readingFontSize';
import {
  SelectedVerse,
  buildBookmarkPayloadsFromSelection,
  copyTextToClipboard,
  findCoveringBookmark,
  formatVerseCopyText,
  isVerseBookmarked,
  makeVerseSelectionKey,
} from '../../utils/verses';
import AuthModal from '../auth/AuthModal';
import AttributionFooter from '../AttributionFooter';
import {
  API_BASE_URL, DailyReadingResponse, Lang, PassageView, UI, deviceTimeZone, formatDate, localizedText, readStoredLang, todayOnDevice, versionForLang, withDeviceTimeZone,
} from './bibleReadingShared';
import ShareAppButton from './ShareAppButton';
import BibleReadingAnnouncement from './BibleReadingAnnouncement';
import ReadingCalendar from './ReadingCalendar';
import ReadingDisplayControls from './ReadingDisplayControls';
import VerseActionBar from './VerseActionBar';
import { getStoredLocalRemindersFlag, refreshLocalReadingReminders, subscribeLocalReminderOwnership } from '../../services/localReadingReminders';
import FloatingAudioControls from './FloatingAudioControls';
import NativeAudioControls from './NativeAudioControls';
import ReadingProgressCircle from './ReadingProgressCircle';
import {
  getNativeAudioPosition, isNativeBackgroundAudioAvailable, loadNativeAudio, pauseNativeAudio,
  playNativeAudio, releaseNativeAudio, seekNativeAudio, setNativeAudioEvents,
} from '../../services/nativeAudio';

interface BibleInAYearPageProps {
  navigate: (path: string, state?: any, options?: { replace?: boolean }) => void;
  /** Current app route (including search), so pushState navigations update the displayed day. */
  locationPath?: string;
}

interface Preferences {
  readingRemindersEnabled: boolean;
  morningReminderHour: number | null;
  eveningReminderHour: number | null;
}

const DEFAULT_PREFS: Preferences = { readingRemindersEnabled: true, morningReminderHour: 5, eveningReminderHour: 19 };
const AUTO_COMPLETE_BUFFER_MS = 20_000;

function readLocationParts(locationPath?: string): { pathname: string; search: string; hash: string } {
  const rawLoc = locationPath ?? `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const hashIndex = rawLoc.indexOf('#');
  const hash = hashIndex === -1 ? '' : rawLoc.slice(hashIndex);
  const withoutHash = (hashIndex === -1 ? rawLoc : rawLoc.slice(0, hashIndex)) || '/';
  const qIndex = withoutHash.indexOf('?');
  if (qIndex === -1) return { pathname: withoutHash || '/', search: '', hash };
  return { pathname: withoutHash.slice(0, qIndex) || '/', search: withoutHash.slice(qIndex), hash };
}

function isTodayFullReadingRoute(locationPath?: string): boolean {
  const { pathname } = readLocationParts(locationPath);
  return pathname === '/bible-in-a-year/today' || pathname === '/bible-in-a-year/today/';
}

function isFullReadingRoute(locationPath?: string): boolean {
  const { pathname, search } = readLocationParts(locationPath);
  if (/^\/bible-in-a-year\/(?:\d+|today)(?:\/|$)/.test(pathname)) return true;
  if (pathname === '/bible-in-a-year' && search) {
    const q = new URLSearchParams(search).get('day');
    const n = q ? Number(q) : NaN;
    if (Number.isInteger(n) && n >= 1 && n <= 365) return true;
  }
  return false;
}

function dayFromLocation(locationPath?: string): number | null {
  const { pathname, search } = readLocationParts(locationPath);
  const m = pathname.match(/^\/bible-in-a-year\/(\d+)/);
  const q = new URLSearchParams(search).get('day');
  const raw = m ? m[1] : q;
  if (!raw) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 365 ? n : null;
}

function langFromLocation(locationPath?: string): Lang | null {
  const { search } = readLocationParts(locationPath);
  if (!search) return null;
  const raw = new URLSearchParams(search).get('lang');
  return raw === 'en' || raw === 'ml' || raw === 'hi' || raw === 'es' ? raw : null;
}

function getReadingExcerpt(data: DailyReadingResponse | null, lang: Lang): string {
  if (!data || data.readings.length === 0) return '';
  const version = versionForLang(lang);
  const first = data.readings[0].passages[version];
  const verses = first?.chapters?.flatMap(ch => ch.verses) ?? [];
  const text = verses.slice(0, 2).map(v => v.text.replace(/\s*\n\s*/g, ' ')).join(' ');
  return text.length > 220 ? text.slice(0, 217).trimEnd() + '…' : text;
}

function formatHour(h: number): string {
  const suffix = h < 12 ? 'AM' : 'PM';
  const hr = h % 12 === 0 ? 12 : h % 12;
  return `${hr}:00 ${suffix}`;
}

async function authHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const token = await storage.get('token');
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch { }
  return headers;
}

const BibleInAYearPage: React.FC<BibleInAYearPageProps> = ({ navigate, locationPath }) => {
  const { user } = useAuth();
  const { fontSizeStep } = useReadingFontSize();
  const { bookmarks, saveBookmark, removeBookmark } = useSavedVerses();
  const isFullReading = isFullReadingRoute(locationPath);
  const [lang, setLang] = useState<Lang>(() => langFromLocation(locationPath) ?? readStoredLang());
  const [selectedVersesMap, setSelectedVersesMap] = useState<Map<string, SelectedVerse>>(() => new Map());
  const [savingVerse, setSavingVerse] = useState(false);
  const [flashAnchorId, setFlashAnchorId] = useState<string | null>(null);
  const [day, setDay] = useState<number | null>(() => dayFromLocation(locationPath));
  const [data, setData] = useState<DailyReadingResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [progressReloadKey, setProgressReloadKey] = useState(0);

  const [completedDays, setCompletedDays] = useState<number[]>([]);
  const [progressLoadedFor, setProgressLoadedFor] = useState<string | null>(null);
  const [currentStreak, setCurrentStreak] = useState(0);
  const [longestStreak, setLongestStreak] = useState(0);
  const [streakActiveToday, setStreakActiveToday] = useState(false);
  const [prefs, setPrefs] = useState<Preferences>(DEFAULT_PREFS);
  const [savingDay, setSavingDay] = useState<number | null>(null);
  const [autoCompleteReadyKey, setAutoCompleteReadyKey] = useState<string | null>(null);
  const [celebration, setCelebration] = useState<{ day: number | null; key: number }>({ day: null, key: 0 });
  const [prefsStatus, setPrefsStatus] = useState<string | null>(null);
  const [showGrid, setShowGrid] = useState(!isFullReading);
  const [authOpen, setAuthOpen] = useState(false);
  const prevIsFullReadingRef = useRef(isFullReading);
  const isFullReadingRef = useRef(isFullReading);
  isFullReadingRef.current = isFullReading;
  const pendingMidnightRolloverRef = useRef(isTodayFullReadingRoute(locationPath));
  const programmaticScrollUntilRef = useRef(0);
  const userIdRef = useRef<string | null>(user?.id ?? null);
  userIdRef.current = user?.id ?? null;

  const markProgrammaticScroll = useCallback((durationMs = 800) => {
    programmaticScrollUntilRef.current = Math.max(programmaticScrollUntilRef.current, Date.now() + durationMs);
  }, []);

  const completedDaysRef = useRef<number[]>([]);
  completedDaysRef.current = completedDays;
  const autoCompletedKeysRef = useRef<Set<string>>(new Set());
  const inFlightCompleteDaysRef = useRef<Set<number>>(new Set());
  const progressMutationSeqRef = useRef(0);
  const appliedStreakSeqRef = useRef(0);
  const progressStateVersionRef = useRef(0);
  const dayMutationVersionsRef = useRef<Map<number, { version: number; completed: boolean }>>(new Map());
  const progressUserIdRef = useRef<string | null>(null);
  const readingContentRef = useRef<HTMLDivElement | null>(null);
  const readingEndSentinelRef = useRef<HTMLDivElement | null>(null);

  // Load reading
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    const url = withDeviceTimeZone(day === null ? `${API_BASE_URL}/daily-reading` : `${API_BASE_URL}/daily-reading/${day}`);
    apiFetch(url)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((json: DailyReadingResponse) => {
        if (cancelled) return;
        loadedDate.current = todayOnDevice();
        loadedTodayDay.current = json.today_day;
        setData(json);
        if (pendingMidnightRolloverRef.current) {
          pendingMidnightRolloverRef.current = false;
          if (isFullReadingRef.current) {
            const params = new URLSearchParams(window.location.search);
            params.delete('day');
            const qs = params.toString();
            navigate(`/bible-in-a-year/${json.today_day}${qs ? `?${qs}` : ''}`, undefined, { replace: true });
          }
        }
      })
      .catch(() => { if (!cancelled) setError(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [day, reloadKey]);

  // Device-local date the current reading was loaded for, and the today_day it reported
  const loadedDate = useRef<string | null>(null);
  const loadedTodayDay = useRef<number | null>(null);
  const dayRef = useRef<number | null>(day);
  dayRef.current = day;

  // Keep "today" current if the page stays open past local midnight or the app/tab is
  // resumed the next day. If the user was viewing today, follow the new today.
  useEffect(() => {
    const refreshIfDayChanged = () => {
      if (document.visibilityState === 'hidden') return;
      const today = todayOnDevice();
      if (!loadedDate.current || loadedDate.current === today) return;
      loadedDate.current = today;
      const viewing = dayRef.current;
      const wasViewingToday = viewing === null || viewing === loadedTodayDay.current;
      if (wasViewingToday) {
        setDay(null);
        if (isFullReadingRef.current) {
          pendingMidnightRolloverRef.current = true;
        } else {
          const currentPath = window.location.pathname;
          const isOverviewPath = currentPath === '/' || currentPath === '/bible-in-a-year';
          if (!isOverviewPath || window.location.search.includes('day=')) {
            const params = new URLSearchParams(window.location.search);
            params.delete('day');
            const qs = params.toString();
            navigate(`/${qs ? `?${qs}` : ''}`, undefined, { replace: true });
          }
        }
      }
      setReloadKey(k => k + 1);
      setProgressReloadKey(k => k + 1);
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

  // Load progress for logged-in users
  useEffect(() => {
    let cancelled = false;
    const nextUid = user?.id ?? null;
    if (progressUserIdRef.current !== nextUid) {
      progressUserIdRef.current = nextUid;
      progressMutationSeqRef.current++;
      appliedStreakSeqRef.current = progressMutationSeqRef.current;
      progressStateVersionRef.current++;
      dayMutationVersionsRef.current.clear();
    }
    if (!user) {
      setCompletedDays([]);
      setProgressLoadedFor(null);
      setCurrentStreak(0);
      setLongestStreak(0);
      setStreakActiveToday(false);
      setPrefs(DEFAULT_PREFS);
      return;
    }
    const uid = user.id;
    const loadVersion = progressStateVersionRef.current;
    const loadStreakSeq = ++progressMutationSeqRef.current;
    const loadPrefsSeq = prefsSaveSeq.current;
    (async () => {
      try {
        const res = await apiFetch(withDeviceTimeZone(`${API_BASE_URL}/bible-reading/progress`), { headers: await authHeaders() });
        if (!res.ok) return;
        const json = await res.json();
        if (cancelled || userIdRef.current !== uid) return;
        const serverDays = Array.isArray(json.completedDays) ? json.completedDays : [];
        const merged = new Set<number>(serverDays);
        for (const [mutatedDay, mutation] of dayMutationVersionsRef.current.entries()) {
          if (mutation.version > loadVersion) {
            if (mutation.completed) merged.add(mutatedDay);
            else merged.delete(mutatedDay);
          }
        }
        const mergedDays = Array.from(merged).sort((a, b) => a - b);
        completedDaysRef.current = mergedDays;
        setCompletedDays(mergedDays);
        applyStreakSnapshotIfLatest(json, loadStreakSeq);
        if (json.preferences && prefsSaveSeq.current === loadPrefsSeq) {
          setPrefs(json.preferences);
        }
        setProgressLoadedFor(uid);
      } catch { }
    })();
    return () => { cancelled = true; };
  }, [user, progressReloadKey]);

  // Browser back/forward between days
  useEffect(() => {
    const onPop = () => setDay(dayFromLocation());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Route changes made with pushState (in-app navigate, notification links, appUrlOpen)
  // don't fire popstate, so follow the route the app passes in.
  useEffect(() => {
    if (locationPath === undefined) return;
    const urlLang = langFromLocation(locationPath);
    if (urlLang) setLang(urlLang);
    if (isTodayFullReadingRoute(locationPath)) {
      if (data && loadedDate.current === todayOnDevice()) {
        pendingMidnightRolloverRef.current = false;
        const { search, hash } = readLocationParts(locationPath);
        const params = new URLSearchParams(search);
        params.delete('day');
        const qs = params.toString();
        navigate(`/bible-in-a-year/${data.today_day}${qs ? `?${qs}` : ''}${hash}`, undefined, { replace: true });
        return;
      }
      pendingMidnightRolloverRef.current = true;
      if (dayRef.current !== null) {
        setDay(null);
      } else if (loadedDate.current && loadedDate.current !== todayOnDevice()) {
        setReloadKey(k => k + 1);
      }
      return;
    }
    pendingMidnightRolloverRef.current = false;
    setDay(dayFromLocation(locationPath));
  }, [locationPath]);

  const chooseLang = (l: Lang) => {
    setLang(l);
    try { localStorage.setItem('smym-biy-language', l); } catch { }
    const { pathname, search, hash } = readLocationParts(locationPath);
    const params = new URLSearchParams(search);
    if (params.has('lang')) {
      params.delete('lang');
      const qs = params.toString();
      navigate(`${pathname}${qs ? `?${qs}` : ''}${hash}`, undefined, { replace: true });
    }
  };

  const goToDay = (d: number) => {
    if (!data) return;
    pendingMidnightRolloverRef.current = false;
    const clamped = Math.max(1, Math.min(data.total_days, d));
    setDay(clamped);
    if (isFullReading) {
      navigate(`/bible-in-a-year/${clamped}`);
      markProgrammaticScroll(1200);
      readingTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const openFullReading = () => {
    pendingMidnightRolloverRef.current = false;
    const targetDay = data?.day ?? day;
    navigate(targetDay ? `/bible-in-a-year/${targetDay}` : '/bible-in-a-year/1');
    markProgrammaticScroll(250);
    readingTopRef.current?.scrollIntoView({ behavior: 'auto', block: 'start' });
  };

  const applyDayCompletionChange = useCallback((d: number, completed: boolean) => {
    const nextVersion = ++progressStateVersionRef.current;
    dayMutationVersionsRef.current.set(d, { version: nextVersion, completed });
    setCompletedDays(prev => {
      const has = prev.includes(d);
      const next = completed && !has
        ? [...prev, d].sort((a, b) => a - b)
        : (!completed && has ? prev.filter(dayNumber => dayNumber !== d) : prev);
      completedDaysRef.current = next;
      return next;
    });
  }, []);

  const applyStreakSnapshotIfLatest = useCallback((json: any, reqSeq: number) => {
    if (!json || reqSeq < appliedStreakSeqRef.current) return;
    appliedStreakSeqRef.current = reqSeq;
    if (typeof json.currentStreak === 'number') setCurrentStreak(json.currentStreak);
    if (typeof json.longestStreak === 'number') setLongestStreak(json.longestStreak);
    if (typeof json.streakActiveToday === 'boolean') setStreakActiveToday(json.streakActiveToday);
  }, []);

  const markDayCompleted = useCallback(async (d: number): Promise<boolean> => {
    if (!user) return false;
    if (completedDaysRef.current.includes(d) || inFlightCompleteDaysRef.current.has(d)) return false;
    const uid = user.id;
    const key = `${uid}:${d}`;
    if (autoCompletedKeysRef.current.has(key)) return false;
    inFlightCompleteDaysRef.current.add(d);
    const reqSeq = ++progressMutationSeqRef.current;
    setSavingDay(d);
    try {
      const res = await apiFetch(withDeviceTimeZone(`${API_BASE_URL}/bible-reading/complete`), {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ dayNumber: d, completed: true }),
      });
      if (!res.ok) return false;
      const json = await res.json().catch(() => null);
      if (userIdRef.current !== uid) return false;
      autoCompletedKeysRef.current.add(key);
      applyDayCompletionChange(d, true);
      applyStreakSnapshotIfLatest(json, reqSeq);
      setCelebration(prev => ({ day: d, key: prev.key + 1 }));
      refreshLocalReadingReminders().catch(() => { });
      return true;
    } catch (e) {
      console.error('Failed to auto-complete reading', e);
      return false;
    } finally {
      inFlightCompleteDaysRef.current.delete(d);
      setSavingDay(curr => (curr === d ? null : curr));
    }
  }, [user, applyDayCompletionChange, applyStreakSnapshotIfLatest]);

  const toggleDay = useCallback(async (d: number) => {
    if (!user) { setAuthOpen(true); return; }
    if (inFlightCompleteDaysRef.current.has(d)) return;
    const uid = user.id;
    const completed = !completedDaysRef.current.includes(d);
    if (!completed) {
      // Keep the key marked so scroll-to-complete doesn't immediately re-check a day the user just unmarked.
      autoCompletedKeysRef.current.add(`${uid}:${d}`);
    }
    inFlightCompleteDaysRef.current.add(d);
    const reqSeq = ++progressMutationSeqRef.current;
    setSavingDay(d);
    try {
      const res = await apiFetch(withDeviceTimeZone(`${API_BASE_URL}/bible-reading/complete`), {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ dayNumber: d, completed }),
      });
      if (res.ok) {
        const json = await res.json().catch(() => null);
        if (userIdRef.current !== uid) return;
        autoCompletedKeysRef.current.add(`${uid}:${d}`);
        applyDayCompletionChange(d, completed);
        applyStreakSnapshotIfLatest(json, reqSeq);
        if (completed) setCelebration(prev => ({ day: d, key: prev.key + 1 }));
        // Marking today done cancels its remaining local reminders (and unmarking restores them).
        refreshLocalReadingReminders().catch(() => { });
      }
    } catch (e) {
      console.error('Failed to update reading completion', e);
    } finally {
      inFlightCompleteDaysRef.current.delete(d);
      setSavingDay(curr => (curr === d ? null : curr));
    }
  }, [user, applyDayCompletionChange, applyStreakSnapshotIfLatest]);

  // Save one at a time, in order, so an older response can't overwrite a newer choice.
  const prefsSaveChain = useRef<Promise<void>>(Promise.resolve());
  const prefsSaveSeq = useRef(0);

  const savePrefs = (next: Preferences) => {
    setPrefs(next);
    setPrefsStatus(null);
    const seq = ++prefsSaveSeq.current;
    const queuedUserId = user?.id ?? null;
    const queuedTokenPromise = (async () => {
      if (user?.token) return user.token;
      try { return await storage.get('token'); } catch { return null; }
    })();
    prefsSaveChain.current = prefsSaveChain.current.then(async () => {
      const queuedToken = await queuedTokenPromise;
      const sessionStillOwnsSave = async () => {
        if (!queuedUserId || !queuedToken) return false;
        if (userIdRef.current !== queuedUserId) return false;
        try {
          const currentToken = await storage.get('token');
          return currentToken === queuedToken;
        } catch {
          return false;
        }
      };
      if (!(await sessionStillOwnsSave())) return;
      try {
        const res = await apiFetch(withDeviceTimeZone(`${API_BASE_URL}/bible-reading/preferences`), {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${queuedToken}` },
          body: JSON.stringify(next),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (seq !== prefsSaveSeq.current) return;
        if (!(await sessionStillOwnsSave())) return;
        if (json.preferences) setPrefs(json.preferences);
        setPrefsStatus('Saved');
        refreshLocalReadingReminders().catch(() => { });
      } catch {
        if (seq === prefsSaveSeq.current && userIdRef.current === queuedUserId) {
          setPrefsStatus('Could not save. Please try again.');
        }
      }
    });
  };

  const currentDay = data?.day ?? null;
  const readingCount = data?.readings.length ?? 0;
  const readingBufferKey =
    isFullReading && !loading && !error && currentDay !== null && readingCount > 0
      ? `${currentDay}:${reloadKey}`
      : null;

  // Delay the progress circle and auto-complete after a reading day loads so
  // scrolling down to check the length doesn't mark it completed right away.
  useEffect(() => {
    setAutoCompleteReadyKey(null);
    if (!readingBufferKey) return;
    const timer = window.setTimeout(() => {
      setAutoCompleteReadyKey(readingBufferKey);
    }, AUTO_COMPLETE_BUFFER_MS);
    return () => window.clearTimeout(timer);
  }, [readingBufferKey]);

  const readingBufferReady = readingBufferKey !== null && autoCompleteReadyKey === readingBufferKey;

  // Scroll to complete: watch a sentinel at the end of the displayed reading passages.
  useEffect(() => {
    if (!isFullReading || !readingBufferReady) return;
    if (!user || progressLoadedFor !== user.id) return;
    if (currentDay === null || loading || error || readingCount === 0) return;
    if (completedDaysRef.current.includes(currentDay)) return;
    const key = `${user.id}:${currentDay}`;
    if (autoCompletedKeysRef.current.has(key)) return;

    const sentinel = readingEndSentinelRef.current;
    const readingContainer = readingContentRef.current;
    if (!sentinel || !readingContainer || typeof IntersectionObserver === 'undefined') return;

    let cancelled = false;
    let observer: IntersectionObserver | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let scrollEl: HTMLElement | null = null;
    let scrollTarget: EventTarget = window;
    let shortTimer: number | null = null;
    let hasScrolledDown = false;
    let isIntersectingNow = false;
    let lastScrollTop = 0;
    let downwardScrollAccum = 0;
    let suppressShortTimerAfterFailure = false;
    const SCROLL_DOWN_THRESHOLD_PX = 8;

    const clearShortTimer = () => {
      if (shortTimer !== null) {
        window.clearTimeout(shortTimer);
        shortTimer = null;
      }
    };

    const isProgrammaticScroll = () => Date.now() < programmaticScrollUntilRef.current;

    const clearProgrammaticScroll = () => {
      programmaticScrollUntilRef.current = 0;
    };

    const onUserScrollIntentKey = (e: KeyboardEvent) => {
      if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' '].includes(e.key)) {
        clearProgrammaticScroll();
      }
    };

    const triggerComplete = () => {
      clearShortTimer();
      if (cancelled) return;
      if (completedDaysRef.current.includes(currentDay)) return;
      if (autoCompletedKeysRef.current.has(key)) return;
      observer?.disconnect();
      markDayCompleted(currentDay).then((succeeded) => {
        if (cancelled || succeeded) return;
        if (completedDaysRef.current.includes(currentDay) || autoCompletedKeysRef.current.has(key)) return;
        // Re-arm observation so a subsequent scroll/revisit can retry without looping immediately.
        hasScrolledDown = false;
        downwardScrollAccum = 0;
        isIntersectingNow = false;
        suppressShortTimerAfterFailure = true;
        observer?.observe(sentinel);
      });
    };

    const getViewportBounds = (el: HTMLElement | null) => {
      if (!el || el === document.documentElement || el === document.body) {
        return { top: 0, bottom: window.innerHeight, height: window.innerHeight };
      }
      const rect = el.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, height: rect.height };
    };

    const getRootEl = () =>
      scrollEl && scrollEl !== document.documentElement && scrollEl !== document.body
        ? scrollEl
        : null;

    const isReadingFullyVisible = () => {
      const viewport = getViewportBounds(getRootEl());
      const readingRect = readingContainer.getBoundingClientRect();
      const sentinelRect = sentinel.getBoundingClientRect();
      const tolerance = 8;
      return (
        readingRect.height <= viewport.height + tolerance &&
        readingRect.top >= viewport.top - tolerance &&
        sentinelRect.bottom <= viewport.bottom + tolerance
      );
    };

    const syncShortReadingTimer = () => {
      if (hasScrolledDown || suppressShortTimerAfterFailure) return;
      if (isIntersectingNow && isReadingFullyVisible()) {
        if (shortTimer === null) {
          shortTimer = window.setTimeout(triggerComplete, 2000);
        }
      } else {
        clearShortTimer();
      }
    };

    const onScroll = () => {
      const rootEl = getRootEl();
      const currentTop = Math.max(0, rootEl ? rootEl.scrollTop : window.scrollY);
      const delta = currentTop - lastScrollTop;
      lastScrollTop = currentTop;

      if (isProgrammaticScroll()) {
        syncShortReadingTimer();
        return;
      }

      if (delta > 0) {
        downwardScrollAccum += delta;
        if (downwardScrollAccum >= SCROLL_DOWN_THRESHOLD_PX) {
          hasScrolledDown = true;
        }
      } else if (delta < 0) {
        downwardScrollAccum = Math.max(0, downwardScrollAccum + delta);
      }

      if (hasScrolledDown && isIntersectingNow) {
        triggerComplete();
      } else {
        syncShortReadingTimer();
      }
    };

    const onScrollEnd = () => {
      if (isProgrammaticScroll()) {
        clearProgrammaticScroll();
      }
      syncShortReadingTimer();
    };

    const setup = async () => {
      const ionContent = readingTopRef.current?.closest('ion-content') as (HTMLElement & { getScrollElement?: () => Promise<HTMLElement> }) | null;
      if (ionContent?.getScrollElement) {
        try {
          scrollEl = await ionContent.getScrollElement();
        } catch {
          scrollEl = null;
        }
      }
      if (cancelled) return;

      const rootEl = getRootEl();
      scrollTarget = rootEl ?? window;
      lastScrollTop = Math.max(0, rootEl ? rootEl.scrollTop : window.scrollY);

      scrollTarget.addEventListener('scroll', onScroll, { passive: true });
      scrollTarget.addEventListener('scrollend', onScrollEnd, { passive: true } as AddEventListenerOptions);
      scrollTarget.addEventListener('wheel', clearProgrammaticScroll, { passive: true });
      scrollTarget.addEventListener('touchstart', clearProgrammaticScroll, { passive: true });
      scrollTarget.addEventListener('touchmove', clearProgrammaticScroll, { passive: true });
      window.addEventListener('keydown', onUserScrollIntentKey);

      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          isIntersectingNow = entry.isIntersecting;
          if (!isIntersectingNow) {
            clearShortTimer();
            return;
          }
          if (hasScrolledDown) {
            triggerComplete();
            return;
          }
          syncShortReadingTimer();
        },
        { root: rootEl, threshold: 0.1 }
      );
      observer.observe(sentinel);

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
          syncShortReadingTimer();
        });
        resizeObserver.observe(readingContainer);
      }
    };

    setup();

    return () => {
      cancelled = true;
      clearShortTimer();
      observer?.disconnect();
      resizeObserver?.disconnect();
      scrollTarget.removeEventListener('scroll', onScroll);
      scrollTarget.removeEventListener('scrollend', onScrollEnd);
      scrollTarget.removeEventListener('wheel', clearProgrammaticScroll);
      scrollTarget.removeEventListener('touchstart', clearProgrammaticScroll);
      scrollTarget.removeEventListener('touchmove', clearProgrammaticScroll);
      window.removeEventListener('keydown', onUserScrollIntentKey);
    };
  }, [isFullReading, readingBufferReady, user, progressLoadedFor, currentDay, loading, error, readingCount, lang, markDayCompleted]);

  const version = versionForLang(lang);
  const ml = lang === 'ml';
  const hi = lang === 'hi';
  const es = lang === 'es';
  const indic = ml || hi;
  const completedSet = useMemo(() => new Set(completedDays), [completedDays]);
  const currentDayDone = !!data && completedSet.has(data.day);
  const totalDays = data?.total_days ?? 365;
  const pct = Math.round((completedDays.length / totalDays) * 100);

  const completionButton = (extra = '') => data && user && (
    <button
      type="button"
      onClick={() => toggleDay(data.day)}
      disabled={savingDay === data.day}
      aria-pressed={currentDayDone}
      className={`inline-flex items-center gap-2 font-bold py-2.5 px-5 rounded-lg transition-colors disabled:opacity-60 ${extra} ${
        currentDayDone
          ? 'bg-green-600 hover:bg-green-500 text-white'
          : 'bg-yellow-500 hover:bg-yellow-400 text-gray-900'
      }`}
    >
      <span className={`inline-flex items-center justify-center w-5 h-5 rounded border-2 ${currentDayDone ? 'bg-white border-white text-green-700' : 'border-gray-900'}`}>
        {currentDayDone ? '✓' : ''}
      </span>
      {currentDayDone ? `Day ${data.day} completed` : `Mark Day ${data.day} as completed`}
    </button>
  );

  const guestBanner = !user && (
    <div className="bg-blue-900/40 border border-blue-600/60 rounded-lg p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
      <div>
        <p className="text-white font-semibold text-lg">Log in or sign up to keep track of your progress</p>
        <p className="text-blue-200 text-sm">Save the days you've read, see your progress, and choose when to get reading reminders.</p>
      </div>
      <button
        type="button"
        onClick={() => setAuthOpen(true)}
        className="bg-blue-600 hover:bg-blue-500 text-white font-bold py-2.5 px-5 rounded-lg shrink-0"
      >
        Log In / Sign Up
      </button>
    </div>
  );

  // Only label times as device-local while this device actually schedules its own reminders.
  // Otherwise, the server sends them in the user's synced time zone (defaulting to Eastern Time).
  const [localReminderTimes, setLocalReminderTimes] = useState(false);
  useEffect(() => {
    let active = true;
    const update = () => {
      getStoredLocalRemindersFlag()
        .then(flag => { if (active) setLocalReminderTimes(flag === true); })
        .catch(() => { });
    };
    update();
    const unsubscribe = subscribeLocalReminderOwnership(update);
    return () => { active = false; unsubscribe(); };
  }, [user?.id]);

  const reminderTimeZoneLabel = useMemo(() => {
    const tz = deviceTimeZone();
    try {
      const part = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' })
        .formatToParts(new Date())
        .find(p => p.type === 'timeZoneName')?.value;
      return part ? `${tz} (${part})` : tz;
    } catch {
      return tz;
    }
  }, []);

  const hourOptions = (value: number | null, onChange: (v: number | null) => void, label: string) => (
    <select
      aria-label={label}
      value={value === null ? 'off' : String(value)}
      onChange={e => onChange(e.target.value === 'off' ? null : Number(e.target.value))}
      disabled={!prefs.readingRemindersEnabled}
      className="bg-gray-900 border border-gray-600 rounded-md px-3 py-2 text-gray-100 disabled:opacity-50"
    >
      {Array.from({ length: 24 }, (_, h) => (
        <option key={h} value={h}>{formatHour(h)}</option>
      ))}
      <option value="off">Off</option>
    </select>
  );


  const audioRef = useRef<HTMLAudioElement | null>(null);
  const readingTopRef = useRef<HTMLDivElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const isPlayingRef = useRef(false);
  isPlayingRef.current = isPlaying;
  const [hasStartedAudio, setHasStartedAudio] = useState(false);
  const [pausedFromFloating, setPausedFromFloating] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isFloatingDismissed, setIsFloatingDismissed] = useState(false);
  const audioDay = data?.day ?? null;
  // Native builds that ship the background audio plugin play through it; web and older
  // app builds keep the HTML5 <audio> element.
  const [useNativeAudio, setUseNativeAudio] = useState(isNativeBackgroundAudioAvailable);
  const useNativeAudioRef = useRef(useNativeAudio);
  useNativeAudioRef.current = useNativeAudio;
  // Don't load (and buffer) the episode until the user presses Play, so reading-only visits don't use mobile data.
  const [nativePlaybackRequested, setNativePlaybackRequested] = useState(false);
  const currentTimeRef = useRef(0);
  currentTimeRef.current = currentTime;
  const durationRef = useRef(0);
  durationRef.current = duration;

  const onAudioPlay = () => {
    setIsPlaying(true);
    setHasStartedAudio(true);
    setPausedFromFloating(false);
  };
  const onAudioPause = () => {
    setIsPlaying(false);
  };
  // The native player reports pauses from the lock screen / notification too, so keep
  // the floating controls reachable after any pause once playback has started.
  const onNativePause = () => {
    setIsPlaying(false);
    setPausedFromFloating(true);
  };
  const onAudioEnded = () => {
    setIsPlaying(false);
    setHasStartedAudio(false);
    setPausedFromFloating(false);
    setIsFloatingDismissed(false);
  };
  const onAudioTime = () => {
    const el = audioRef.current;
    if (!el) return;
    setCurrentTime(el.currentTime || 0);
    setDuration(Number.isFinite(el.duration) ? el.duration : 0);
  };

  useEffect(() => {
    setIsPlaying(false);
    setHasStartedAudio(false);
    setPausedFromFloating(false);
    setCurrentTime(0);
    setDuration(0);
    setIsFloatingDismissed(false);
    if (useNativeAudioRef.current) pauseNativeAudio().catch(() => { });
  }, [audioDay, lang]);


  // Lock-screen / notification controls for the Bible in a Year audio.
  const activeMedia = data?.media
    ? (lang === 'ml' ? data.media.ml : lang === 'hi' ? (data.media.hi ?? null) : lang === 'es' ? (data.media.es ?? null) : data.media.en)
    : null;
  const mediaActive = hasStartedAudio && !!data && !!activeMedia?.audioUrl;
  const mediaTitle = data
    ? (activeMedia?.title || `Day ${data.day} — Bible in a Year`)
    : '';
  const mediaDay = data?.day ?? null;

  useEffect(() => {
    if (useNativeAudio || !('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;

    const clearSession = () => {
      try { session.metadata = null; } catch { }
      try { session.playbackState = 'none'; } catch { }
      for (const action of ['play', 'pause', 'seekbackward', 'seekforward', 'seekto', 'stop'] as MediaSessionAction[]) {
        try { session.setActionHandler(action, null); } catch { }
      }
    };

    if (!mediaActive || mediaDay === null) {
      clearSession();
      return;
    }

    const dayLabel = `Day ${mediaDay}`;
    const title = `${dayLabel} — ${mediaTitle || 'Bible in a Year'}`;
    const origin = window.location.origin;
    try {
      session.metadata = new MediaMetadata({
        title,
        artist: lang === 'ml'
          ? 'Fr. Daniel Poovannathil · BIY India'
          : lang === 'hi'
            ? 'Fr. Jacob Arimpur · BIY India'
            : lang === 'es'
              ? 'Fray Sergio Serrano, OP · Ascension'
              : 'Fr. Mike Schmitz · Ascension',
        album: 'Selah — Bible in a Year',
        artwork: [
          { src: `${origin}/icons/icon-192.webp`, sizes: '192x192', type: 'image/webp' },
          { src: `${origin}/icons/icon-512.webp`, sizes: '512x512', type: 'image/webp' },
        ],
      });
    } catch { }

    const setHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try { session.setActionHandler(action, handler); } catch { }
    };
    setHandler('play', () => { audioRef.current?.play().catch(() => { }); });
    setHandler('pause', () => { audioRef.current?.pause(); });
    setHandler('seekbackward', (details) => {
      const el = audioRef.current;
      if (!el) return;
      el.currentTime = Math.max(0, el.currentTime - (details.seekOffset ?? 15));
      setCurrentTime(el.currentTime);
    });
    setHandler('seekforward', (details) => {
      const el = audioRef.current;
      if (!el) return;
      const limit = Number.isFinite(el.duration) ? el.duration : el.currentTime + (details.seekOffset ?? 15);
      el.currentTime = Math.min(limit, el.currentTime + (details.seekOffset ?? 15));
      setCurrentTime(el.currentTime);
    });
    setHandler('seekto', (details) => {
      const el = audioRef.current;
      if (!el || details.seekTime === undefined || !Number.isFinite(details.seekTime)) return;
      const durationNow = Number.isFinite(el.duration) ? el.duration : details.seekTime;
      el.currentTime = Math.max(0, Math.min(details.seekTime, durationNow));
      setCurrentTime(el.currentTime);
    });
    setHandler('stop', () => {
      const el = audioRef.current;
      if (!el) return;
      el.pause();
      el.currentTime = 0;
      setCurrentTime(0);
      setIsPlaying(false);
      setHasStartedAudio(false);
      setPausedFromFloating(false);
    });

    return () => { clearSession(); };
  }, [mediaActive, mediaTitle, mediaDay, lang, useNativeAudio]);

  useEffect(() => {
    if (useNativeAudio || !('mediaSession' in navigator)) return;
    const session = navigator.mediaSession;
    if (!mediaActive) {
      try { session.playbackState = 'none'; } catch { }
      return;
    }
    try { session.playbackState = isPlaying ? 'playing' : 'paused'; } catch { }
    const el = audioRef.current;
    const dur = el && Number.isFinite(el.duration) ? el.duration : duration;
    const pos = el ? el.currentTime : currentTime;
    if (dur > 0 && Number.isFinite(dur) && pos <= dur) {
      try {
        session.setPositionState({
          duration: dur,
          playbackRate: el?.playbackRate || 1,
          position: Math.max(0, pos),
        });
      } catch { }
    }
  }, [mediaActive, isPlaying, currentTime, duration, useNativeAudio]);

  const showFloatingAudio = isPlaying || (hasStartedAudio && pausedFromFloating);

  const nativeTrackUrl = activeMedia?.audioUrl ?? null;
  const nativeArtist = lang === 'ml'
    ? 'Fr. Daniel Poovannathil · BIY India'
    : lang === 'hi'
      ? 'Fr. Jacob Arimpur · BIY India'
      : lang === 'es'
        ? 'Fray Sergio Serrano, OP · Ascension'
        : 'Fr. Mike Schmitz · Ascension';

  // Load the current day's episode into the native player once playback has been requested.
  useEffect(() => {
    if (!isFullReading || !nativePlaybackRequested || !useNativeAudio || !nativeTrackUrl || mediaDay === null) return;
    let cancelled = false;
    loadNativeAudio({
      url: nativeTrackUrl,
      title: 'Day ' + mediaDay + ' — ' + (mediaTitle || 'Bible in a Year'),
      artist: nativeArtist,
      album: 'Selah — Bible in a Year',
      artworkUrl: window.location.origin + '/icons/icon-512.webp',
    }).catch(() => {
      // Plugin missing or failed to start: fall back to the HTML5 player.
      if (!cancelled) setUseNativeAudio(false);
    });
    return () => { cancelled = true; };
  }, [isFullReading, nativePlaybackRequested, useNativeAudio, nativeTrackUrl, mediaDay, mediaTitle, nativeArtist]);

  // Keep the page in sync with the native player, including lock screen / notification controls.
  useEffect(() => {
    if (!isFullReading || !useNativeAudio) return;
    setNativeAudioEvents({
      onReady: () => {
        getNativeAudioPosition().then(pos => { if (pos && pos.duration > 0) setDuration(pos.duration); });
      },
      onEnded: () => { onAudioEnded(); setCurrentTime(0); },
      onStatusChange: (status) => {
        if (status === 'playing') onAudioPlay();
        else if (status === 'paused') onNativePause();
      },
    });
    return () => { setNativeAudioEvents({}); };
  }, [isFullReading, useNativeAudio]);

  // The native player has no timeupdate event, so poll its position while it is loaded.
  useEffect(() => {
    if (!isFullReading || !useNativeAudio || !nativeTrackUrl) return;
    let stopped = false;
    const tick = async () => {
      const pos = await getNativeAudioPosition();
      if (stopped || !pos) return;
      setCurrentTime(pos.currentTime);
      if (pos.duration > 0) setDuration(pos.duration);
      // Playback can also be changed from the lock screen / notification, so follow the player.
      if (pos.isPlaying && !isPlayingRef.current) onAudioPlay();
      else if (!pos.isPlaying && isPlayingRef.current) onNativePause();
    };
    tick();
    const id = window.setInterval(tick, isPlaying ? 500 : 1500);
    return () => { stopped = true; window.clearInterval(id); };
  }, [isFullReading, useNativeAudio, nativeTrackUrl, isPlaying]);

  // Stop native playback when leaving the Bible in a Year page.
  useEffect(() => () => {
    if (useNativeAudioRef.current) releaseNativeAudio().catch(() => { });
  }, []);

  // Reset calendar expansion and stop audio when switching between overview and full reading views.
  useEffect(() => {
    if (prevIsFullReadingRef.current === isFullReading) return;
    prevIsFullReadingRef.current = isFullReading;
    if (!isFullReading) {
      pendingMidnightRolloverRef.current = false;
      setShowGrid(true);
      setIsPlaying(false);
      setHasStartedAudio(false);
      setPausedFromFloating(false);
      setIsFloatingDismissed(false);
      setNativePlaybackRequested(false);
      if (useNativeAudioRef.current) releaseNativeAudio().catch(() => { });
    } else {
      setShowGrid(false);
    }
  }, [isFullReading]);

  const toggleFloatingPlay = () => {
    if (useNativeAudioRef.current) {
      if (isPlaying) {
        setPausedFromFloating(true);
        pauseNativeAudio().catch(() => { });
      } else {
        setNativePlaybackRequested(true);
        // The episode is only loaded on the first Play, so make sure it's loaded before playing.
        const loaded = nativeTrackUrl && mediaDay !== null
          ? loadNativeAudio({
            url: nativeTrackUrl,
            title: 'Day ' + mediaDay + ' — ' + (mediaTitle || 'Bible in a Year'),
            artist: nativeArtist,
            album: 'Selah — Bible in a Year',
            artworkUrl: window.location.origin + '/icons/icon-512.webp',
          })
          : Promise.resolve();
        loaded.then(() => playNativeAudio()).catch(() => {
          // Native playback couldn't start: release the native player and switch to the HTML5 player.
          releaseNativeAudio().catch(() => { });
          setIsPlaying(false);
          setUseNativeAudio(false);
        });
      }
      return;
    }
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => { });
    } else {
      setPausedFromFloating(true);
      el.pause();
    }
  };
  const seekAudioBy = (seconds: number) => {
    if (useNativeAudioRef.current) {
      const base = currentTimeRef.current;
      const limit = durationRef.current > 0 ? durationRef.current : base + seconds;
      const next = Math.max(0, Math.min(limit, base + seconds));
      setCurrentTime(next);
      seekNativeAudio(next).catch(() => { });
      return;
    }
    const el = audioRef.current;
    if (!el) return;
    const next = Math.max(0, Math.min((el.duration || 0) || el.currentTime + seconds, el.currentTime + seconds));
    el.currentTime = next;
    setCurrentTime(el.currentTime);
  };
  const seekAudioTo = (seconds: number) => {
    if (useNativeAudioRef.current) {
      setCurrentTime(seconds);
      seekNativeAudio(seconds).catch(() => { });
      return;
    }
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = seconds;
    setCurrentTime(seconds);
  };

  const excerpt = getReadingExcerpt(data, lang);
  const readFullLabel = data && data.day !== data.today_day
    ? `Read Day ${data.day} Full Reading`
    : "Read Today's Full Reading";

  const languageToggle = (
    <div className="selah-segmented flex flex-wrap justify-center bg-gray-900 border border-gray-600 rounded-lg p-0.5 max-w-full" role="group" aria-label="Language">
      {(['en', 'ml', 'hi', 'es'] as Lang[]).map(l => (
        <button
          key={l}
          type="button"
          onClick={() => chooseLang(l)}
          aria-pressed={lang === l}
          lang={l}
          className={`selah-segmented-btn px-2 sm:px-3 py-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap rounded-md transition-colors ${lang === l ? 'selah-segmented-active bg-yellow-500 text-gray-900' : 'text-gray-300 hover:text-white'}`}
        >
          {l === 'en' ? 'English' : l === 'ml' ? 'മലയാളം' : l === 'hi' ? 'हिन्दी' : 'Español'}
        </button>
      ))}
    </div>
  );

  const selectedVerses = useMemo(() => Array.from(selectedVersesMap.values()), [selectedVersesMap]);
  const selectedVerseKeys = useMemo(() => new Set(selectedVersesMap.keys()), [selectedVersesMap]);

  const clearVerseSelection = useCallback(() => {
    setSelectedVersesMap(new Map());
  }, []);

  // Clear temporary selection when switching day, language, or view.
  useEffect(() => {
    clearVerseSelection();
  }, [currentDay, lang, isFullReading, clearVerseSelection]);

  // Support deep links from Saved Verses (/bible-in-a-year/:day?lang=xx#v-book-ch-verse).
  useEffect(() => {
    if (!isFullReading || !data || loading || error) return;
    const urlLang = langFromLocation(locationPath);
    if (urlLang && lang !== urlLang) return;
    const { hash } = readLocationParts(locationPath);
    if (!hash || !hash.startsWith('#v-')) return;
    const anchorId = hash.slice(1);
    let flashTimer: number | null = null;
    const scrollTimer = window.setTimeout(() => {
      const target = document.getElementById(anchorId);
      if (target) {
        markProgrammaticScroll(1000);
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setFlashAnchorId(anchorId);
        flashTimer = window.setTimeout(() => setFlashAnchorId(null), 1700);
      }
    }, 150);
    return () => {
      window.clearTimeout(scrollTimer);
      if (flashTimer !== null) window.clearTimeout(flashTimer);
    };
  }, [isFullReading, data?.day, loading, error, locationPath, lang, markProgrammaticScroll]);

  const handleToggleVerse = useCallback((verse: SelectedVerse) => {
    const key = makeVerseSelectionKey(verse.bookId, verse.chapter, verse.verse);
    setSelectedVersesMap(prev => {
      const next = new Map(prev);
      if (next.has(key)) next.delete(key);
      else next.set(key, verse);
      return next;
    });
  }, []);

  const bookmarkedCheck = useCallback(
    (bookId: string, chapter: number, verse: number) =>
      data ? isVerseBookmarked(bookmarks, data.day, lang, bookId, chapter, verse) : false,
    [bookmarks, data, lang]
  );

  const selectionPayloads = useMemo(
    () => buildBookmarkPayloadsFromSelection(selectedVerses),
    [selectedVerses]
  );

  const matchingBookmarks = useMemo(() => {
    if (selectionPayloads.length === 0) return [];
    return selectionPayloads.map(payload => findCoveringBookmark(bookmarks, payload));
  }, [selectionPayloads, bookmarks]);

  const isSelectionAllSaved = selectionPayloads.length > 0 && matchingBookmarks.every(Boolean);

  const handleCopySelectedVerses = useCallback(async () => {
    const formatted = formatVerseCopyText(selectedVerses);
    if (!formatted) return;
    const ok = await copyTextToClipboard(formatted);
    if (ok) {
      toast.success(selectedVerses.length === 1 ? 'Verse copied' : `${selectedVerses.length} verses copied`);
    } else {
      toast.error('Could not copy verse');
    }
  }, [selectedVerses]);

  const handleToggleSaveSelectedVerses = useCallback(async () => {
    if (selectionPayloads.length === 0 || savingVerse) return;
    setSavingVerse(true);
    try {
      if (isSelectionAllSaved) {
        const uniqueToRemove = Array.from(
          new Map(
            matchingBookmarks
              .filter((b): b is NonNullable<typeof b> => b !== null)
              .map(b => [String(b.id), b])
          ).values()
        );
        for (const existing of uniqueToRemove) {
          await removeBookmark(existing.id);
        }
        toast.success(
          uniqueToRemove.length === 1
            ? `Removed ${uniqueToRemove[0].reference}`
            : 'Removed saved verses'
        );
      } else {
        for (let i = 0; i < selectionPayloads.length; i++) {
          if (!matchingBookmarks[i]) {
            await saveBookmark(selectionPayloads[i]);
          }
        }
        toast.success(
          selectionPayloads.length === 1
            ? `Saved ${selectionPayloads[0].reference}`
            : `Saved ${selectionPayloads.length} passages`
        );
      }
      clearVerseSelection();
    } catch (err) {
      if (err instanceof Error && err.message.includes('too long')) {
        toast.error(err.message);
      } else {
        toast.error('Could not update saved verses');
      }
    } finally {
      setSavingVerse(false);
    }
  }, [selectionPayloads, savingVerse, isSelectionAllSaved, matchingBookmarks, removeBookmark, saveBookmark, clearVerseSelection]);

  const readingHeaderControls = (
    <div className="flex flex-wrap items-center gap-2 max-w-full">
      <ReadingDisplayControls />
      {languageToggle}
    </div>
  );

  return (
    <div ref={readingTopRef} className={`max-w-4xl mx-auto text-left space-y-5 ${isFullReading && (showFloatingAudio || selectedVerses.length > 0) ? (isFloatingDismissed && selectedVerses.length === 0 ? 'pb-20' : 'pb-48') : ''}`}>
      {isFullReading ? (
        <>
          <button onClick={() => navigate('/')} className="text-gray-400 hover:text-yellow-400 text-sm">← Back to Readings</button>

          {guestBanner}

          <section className="selah-card bg-gray-800 rounded-lg shadow-lg overflow-hidden border border-gray-700" aria-label="Bible in a Year reading">
            <div className="p-5 sm:p-6 border-b border-gray-700">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs uppercase tracking-wider leading-snug text-yellow-500 font-bold min-w-0">Bible in a Year · ബൈബിൾ ഒരു വർഷം കൊണ്ട്</p>
                  {readingHeaderControls}
                </div>
                <h1 lang={lang} className={`font-bold text-white ${indic ? 'text-2xl leading-relaxed' : 'text-2xl sm:text-3xl'}`}>
                  {data ? localizedText(data.title, lang) : (ml ? 'ബൈബിൾ ഒരു വർഷം കൊണ്ട്' : hi ? 'एक वर्ष में बाइबिल' : es ? 'La Biblia en un Año' : 'The Bible in a Year')}
                </h1>
              </div>

              {data && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span lang={lang} className="selah-chip bg-gray-700 text-white text-sm font-semibold px-2.5 py-1 rounded-md">
                    {UI.dayOf[lang](data.day, data.total_days)}
                  </span>
                  <span lang={lang} className="text-gray-300 text-sm">{formatDate(data.date, lang)}</span>
                  {data.day === data.today_day && (
                    <span lang={lang} className="text-xs text-yellow-300 font-semibold">{UI.today[lang]}</span>
                  )}
                  {data.period && (
                    <span
                      lang={lang}
                      className={`text-sm font-semibold px-2.5 py-1 rounded-full border border-white/20 ${indic ? 'leading-relaxed' : ''}`}
                      style={{ backgroundColor: data.period.color, color: data.period.text_color }}
                    >
                      {localizedText(data.period.name, lang)}
                    </span>
                  )}
                  {data.is_preview && data.day === 1 && (
                    <span lang={lang} className="text-xs sm:text-sm font-semibold px-2.5 py-1 rounded-md bg-yellow-500/15 text-yellow-300 border border-yellow-500/40">
                      {UI.preview[lang]}
                    </span>
                  )}
                </div>
              )}

              {data && user && <div className="mt-4">{completionButton()}</div>}
            </div>

      {data && !error && activeMedia && (
        <section className="selah-card bg-gray-800 rounded-lg border border-gray-700 p-5 sm:p-6" aria-label={ml ? 'കേൾക്കുക, കാണുക' : hi ? 'सुनें और देखें' : es ? 'Escuchar y ver' : 'Listen and watch'}>
          <h2 lang={lang} className={`text-lg font-bold text-yellow-400 mb-4 ${indic ? 'leading-relaxed' : ''}`}>
            {ml ? 'കേൾക്കുക & കാണുക' : hi ? 'सुनें और देखें' : es ? 'Escuchar y ver' : 'Listen & Watch'}
          </h2>

          {lang === 'en' && data.media.en && (
            <div className="space-y-4">
              {useNativeAudio ? (
                <NativeAudioControls
                  isPlaying={isPlaying}
                  currentTime={currentTime}
                  duration={duration}
                  onTogglePlay={toggleFloatingPlay}
                  onSeekBy={seekAudioBy}
                  onSeekTo={seekAudioTo}
                />
              ) : (
                <audio
                  ref={audioRef}
                  key={`en-audio-${data.day}`}
                  controls
                  preload="none"
                  className="w-full"
                  src={data.media.en.audioUrl}
                  onPlay={onAudioPlay}
                  onPlaying={onAudioPlay}
                  onPause={onAudioPause}
                  onEnded={onAudioEnded}
                  onTimeUpdate={onAudioTime}
                  onLoadedMetadata={onAudioTime}
                  onDurationChange={onAudioTime}
                  onError={onAudioEnded}
                >
                  Your browser does not support audio playback.
                </audio>
              )}
              <a
                href={data.media.en.youtubeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 bg-yellow-500 hover:bg-yellow-400 text-gray-900 font-bold py-2.5 px-5 rounded-lg transition-colors"
              >
                Watch on YouTube
              </a>
            </div>
          )}

          {lang === 'ml' && data.media.ml && (
            <div className="space-y-4">
              {useNativeAudio ? (
                <NativeAudioControls
                  isPlaying={isPlaying}
                  currentTime={currentTime}
                  duration={duration}
                  onTogglePlay={toggleFloatingPlay}
                  onSeekBy={seekAudioBy}
                  onSeekTo={seekAudioTo}
                />
              ) : (
                <audio
                  ref={audioRef}
                  key={`ml-audio-${data.day}`}
                  controls
                  preload="none"
                  className="w-full"
                  src={data.media.ml.audioUrl}
                  onPlay={onAudioPlay}
                  onPlaying={onAudioPlay}
                  onPause={onAudioPause}
                  onEnded={onAudioEnded}
                  onTimeUpdate={onAudioTime}
                  onLoadedMetadata={onAudioTime}
                  onDurationChange={onAudioTime}
                  onError={onAudioEnded}
                >
                  Your browser does not support audio playback.
                </audio>
              )}
              <div className="relative w-full overflow-hidden rounded-lg bg-black" style={{ paddingTop: '56.25%' }}>
                <iframe
                  key={`ml-video-${data.day}`}
                  className="absolute inset-0 h-full w-full"
                  src={`https://www.youtube-nocookie.com/embed/${data.media.ml.youtubeId}`}
                  title={data.media.ml.title || 'The Bible in a Year – Malayalam'}
                  loading="lazy"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              </div>
              <a
                href={data.media.ml.youtubeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex text-sm text-yellow-400 hover:underline"
              >
                Open on YouTube
              </a>
            </div>
          )}

          {lang === 'hi' && data.media.hi && (
            <div className="space-y-4">
              {data.media.hi.audioUrl && (useNativeAudio ? (
                <NativeAudioControls
                  isPlaying={isPlaying}
                  currentTime={currentTime}
                  duration={duration}
                  onTogglePlay={toggleFloatingPlay}
                  onSeekBy={seekAudioBy}
                  onSeekTo={seekAudioTo}
                />
              ) : (
                <audio
                  ref={audioRef}
                  key={`hi-audio-${data.day}`}
                  controls
                  preload="none"
                  className="w-full"
                  src={data.media.hi.audioUrl}
                  onPlay={onAudioPlay}
                  onPlaying={onAudioPlay}
                  onPause={onAudioPause}
                  onEnded={onAudioEnded}
                  onTimeUpdate={onAudioTime}
                  onLoadedMetadata={onAudioTime}
                  onDurationChange={onAudioTime}
                  onError={onAudioEnded}
                >
                  Your browser does not support audio playback.
                </audio>
              ))}
              {data.media.hi.youtubeId && (
                <div className="relative w-full overflow-hidden rounded-lg bg-black" style={{ paddingTop: '56.25%' }}>
                  <iframe
                    key={`hi-video-${data.day}`}
                    className="absolute inset-0 h-full w-full"
                    src={`https://www.youtube-nocookie.com/embed/${data.media.hi.youtubeId}`}
                    title={data.media.hi.title || 'The Bible in a Year – हिन्दी'}
                    loading="lazy"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                </div>
              )}
              {data.media.hi.youtubeUrl && (
                <a
                  href={data.media.hi.youtubeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex text-sm text-yellow-400 hover:underline"
                >
                  Open on YouTube
                </a>
              )}
            </div>
          )}

          {lang === 'es' && data.media.es && (
            <div className="space-y-4">
              {useNativeAudio ? (
                <NativeAudioControls
                  isPlaying={isPlaying}
                  currentTime={currentTime}
                  duration={duration}
                  onTogglePlay={toggleFloatingPlay}
                  onSeekBy={seekAudioBy}
                  onSeekTo={seekAudioTo}
                />
              ) : (
                <audio
                  ref={audioRef}
                  key={`es-audio-${data.day}`}
                  controls
                  preload="none"
                  className="w-full"
                  src={data.media.es.audioUrl}
                  onPlay={onAudioPlay}
                  onPlaying={onAudioPlay}
                  onPause={onAudioPause}
                  onEnded={onAudioEnded}
                  onTimeUpdate={onAudioTime}
                  onLoadedMetadata={onAudioTime}
                  onDurationChange={onAudioTime}
                  onError={onAudioEnded}
                >
                  Your browser does not support audio playback.
                </audio>
              )}
              {data.media.es.youtubeId && (
                <div className="relative w-full overflow-hidden rounded-lg bg-black" style={{ paddingTop: '56.25%' }}>
                  <iframe
                    key={`es-video-${data.day}`}
                    className="absolute inset-0 h-full w-full"
                    src={`https://www.youtube-nocookie.com/embed/${data.media.es.youtubeId}`}
                    title={data.media.es.title || 'La Biblia en un Año'}
                    loading="lazy"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                </div>
              )}
              <div className="flex flex-wrap items-center gap-4">
                {data.media.es.youtubeUrl && (
                  <a
                    href={data.media.es.youtubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex text-sm text-yellow-400 hover:underline"
                  >
                    Open on YouTube
                  </a>
                )}
                <a
                  href={data.media.es.episodeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex text-sm text-yellow-400 hover:underline"
                >
                  Ascension — La Biblia en un Año
                </a>
              </div>
            </div>
          )}
        </section>
      )}

        <div ref={readingContentRef} className="divide-y divide-gray-700">
          {loading && !data && (
            <div className="p-6 text-center">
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
            const slotLabel = data.slot_labels[reading.slot] ? localizedText(data.slot_labels[reading.slot], lang) : '';
            const passage = reading.passages[version];
            return (
              <div key={i} className="px-4 sm:px-6 py-5">
                {slotLabel && <span lang={lang} className="block text-xs text-gray-400 uppercase tracking-wide">{slotLabel}</span>}
                <h2
                  lang={lang}
                  className={`text-xl text-white mb-3 ${reading.is_narrative ? 'font-bold' : 'font-semibold'} ${reading.is_connected_psalm ? 'italic' : ''} ${indic ? 'leading-relaxed' : ''}`}
                >
                  {localizedText(reading.label, lang)}
                </h2>
                {passage && (
                  <PassageView
                    passage={passage}
                    lang={lang}
                    dayNumber={data.day}
                    bookId={reading.book_id}
                    selectedKeys={selectedVerseKeys}
                    bookmarkedCheck={bookmarkedCheck}
                    flashAnchorId={flashAnchorId}
                    onToggleVerse={handleToggleVerse}
                  />
                )}
              </div>
            );
          })}
          {data && !error && data.readings.length > 0 && (
            <div ref={readingEndSentinelRef} aria-hidden="true" className="h-1 w-full !border-t-0" />
          )}
        </div>

        {data && (
          <div className="px-4 sm:px-6 py-4 border-t border-gray-700 space-y-4">
            {user && <div>{completionButton()}</div>}
            <div><ShareAppButton /></div>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => goToDay(data.day - 1)}
                disabled={data.day <= 1}
                className="text-gray-300 hover:text-yellow-400 disabled:opacity-30 px-2 py-1 rounded"
              >
                ‹ <span lang={lang} className="text-sm">{UI.prev[lang]}</span>
              </button>
              {data.day !== data.today_day ? (
                <button type="button" onClick={() => goToDay(data.today_day)} lang={lang} className="text-sm text-yellow-400 hover:underline">
                  {UI.backToToday[lang]}
                </button>
              ) : (
                <span lang={lang} className="text-xs text-gray-500">{UI.today[lang]}</span>
              )}
              <button
                type="button"
                onClick={() => goToDay(data.day + 1)}
                disabled={data.day >= data.total_days}
                className="text-gray-300 hover:text-yellow-400 disabled:opacity-30 px-2 py-1 rounded"
              >
                <span lang={lang} className="text-sm">{UI.next[lang]}</span> ›
              </button>
            </div>
          </div>
        )}
      </section>
        </>
      ) : (
        <>
          <BibleReadingAnnouncement lang={lang} />

          <section id="daily-reading" className="selah-card bg-gray-800 rounded-lg shadow-lg overflow-hidden border border-gray-700 text-left" aria-label="Bible in a Year daily reading">
            <div className="p-4 sm:p-6">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs uppercase tracking-wider leading-snug text-yellow-500 font-bold min-w-0">Bible in a Year · ബൈബിൾ ഒരു വർഷം കൊണ്ട്</p>
                  {readingHeaderControls}
                </div>
                <h1 lang={lang} className={`font-bold text-white ${indic ? 'text-xl leading-relaxed' : 'text-2xl sm:text-3xl'}`}>
                  {data ? localizedText(data.title, lang) : (ml ? 'ബൈബിൾ ഒരു വർഷം കൊണ്ട്' : hi ? 'एक वर्ष में बाइबिल' : es ? 'La Biblia en un Año' : 'The Bible in a Year')}
                </h1>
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
                    {data.day === data.today_day && (
                      <span lang={lang} className="text-xs text-yellow-300 font-semibold">{UI.today[lang]}</span>
                    )}
                    {data.period && (
                      <span
                        lang={lang}
                        className={`text-xs sm:text-sm font-semibold px-2.5 py-1 rounded-full border border-white/20 ${indic ? 'leading-relaxed' : ''}`}
                        style={{ backgroundColor: data.period.color, color: data.period.text_color }}
                      >
                        {localizedText(data.period.name, lang)}
                      </span>
                    )}
                    {data.is_preview && data.day === 1 && (
                      <span lang={lang} className="text-xs sm:text-sm font-semibold px-2.5 py-1 rounded-md bg-yellow-500/15 text-yellow-300 border border-yellow-500/40">
                        {UI.preview[lang]}
                      </span>
                    )}
                    {user && currentDayDone && (
                      <span className="inline-flex items-center gap-1 bg-green-600/20 text-green-300 border border-green-600/40 text-xs sm:text-sm font-semibold px-2.5 py-1 rounded-full">
                        ✓ Completed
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
                    <p lang={lang} className="selah-reading-excerpt mt-3 text-gray-300/90 italic line-clamp-4">
                      “{excerpt}”
                    </p>
                  )}

                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={openFullReading}
                      className="selah-btn-primary w-full sm:w-auto bg-yellow-500 hover:bg-yellow-400 text-gray-900 font-bold py-2.5 px-5 rounded-lg transition-colors"
                    >
                      {readFullLabel}
                    </button>
                    {data.day !== data.today_day && (
                      <button
                        type="button"
                        onClick={() => setDay(null)}
                        lang={lang}
                        className="text-sm font-medium text-yellow-400 hover:underline"
                      >
                        {UI.backToToday[lang]}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </section>

          {guestBanner}
        </>
      )}

      {/* Day selector: available to everyone */}
      <section className="selah-card bg-gray-800 rounded-lg border border-gray-700 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-white">{user ? 'Your reading progress' : 'Browse calendar'}</h2>
          <button type="button" aria-expanded={showGrid} onClick={() => setShowGrid(g => !g)} className="text-sm text-yellow-400 hover:underline">
            {showGrid ? 'Hide calendar' : 'Show calendar'}
          </button>
        </div>

        {user && (
          <div className="mt-3 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`selah-chip inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-semibold ${
                  currentStreak > 0
                    ? streakActiveToday
                      ? 'border-orange-500/50 bg-orange-500/15 text-orange-300'
                      : 'border-yellow-500/40 bg-yellow-500/10 text-yellow-200'
                    : 'border-gray-600 bg-gray-900/60 text-gray-300'
                }`}
                aria-label={`${currentStreak} day reading streak`}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  className={`shrink-0 ${
                    currentStreak > 0
                      ? streakActiveToday
                        ? 'text-orange-400'
                        : 'text-yellow-300'
                      : 'text-gray-400'
                  }`}
                  aria-hidden="true"
                >
                  <path d="M13.5 2.1c.3-.3.8-.1.8.3.2 2.2 1.2 3.8 2.8 5.4 1.7 1.7 2.9 3.6 2.9 6.2 0 4.4-3.6 8-8 8s-8-3.6-8-8c0-2.1.8-4.1 2.2-5.6.3-.3.8-.1.9.3.1.9.4 1.6.9 2.2-.1-2.9 1.5-5.8 5.5-8.8Zm-1.4 11.4c-.9.8-1.6 1.8-1.6 3 0 1.4 1.1 2.5 2.5 2.5 1.3 0 2.4-1.1 2.4-2.5 0-1.1-.6-2-1.5-2.8-.5-.4-1.3-.5-1.8-.2Z" />
                </svg>
                <span>{currentStreak} day streak</span>
              </span>
              <span className="selah-chip inline-flex items-center gap-1.5 rounded-full border border-gray-600 bg-gray-900/60 px-3 py-1 text-xs font-semibold text-gray-300">
                <span>Longest: {longestStreak} {longestStreak === 1 ? 'day' : 'days'}</span>
              </span>
              {data?.is_preview ? (
                <span className="text-xs text-gray-400">Streaks start Jan 1, 2027</span>
              ) : (
                currentStreak > 0 && !streakActiveToday && (
                  <span className="text-xs text-yellow-300/90">Read today to keep it going</span>
                )
              )}
            </div>
            <div>
              <div className="flex justify-between text-sm text-gray-300 mb-1">
                <span>{completedDays.length} / {totalDays} days completed</span>
                <span>{pct}%</span>
              </div>
              <div className="w-full h-3 bg-gray-700 rounded-full overflow-hidden">
                <div className="h-full bg-green-500 transition-all" style={{ width: `${pct}%` }} />
              </div>
            </div>
          </div>
        )}

        <ReadingCalendar
          data={data}
          lang={lang}
          today={todayOnDevice()}
          visible={showGrid}
          onShow={() => setShowGrid(true)}
          completedDays={completedSet}
          showProgress={!!user}
          onSelect={goToDay}
        >
        {user && data && (
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-gray-300">
            <span>Tap a date to view it.</span>
            <button
              type="button"
              onClick={() => toggleDay(data.day)}
              disabled={savingDay === data.day}
              className="bg-gray-700 hover:bg-gray-600 text-white px-3 py-1.5 rounded-md"
            >
              {currentDayDone ? `Unmark Day ${data.day}` : `Mark Day ${data.day} as done`}
            </button>
          </div>
        )}
        </ReadingCalendar>

      </section>

      {/* Notification settings for logged-in users */}
      {user && (
        <section className="selah-card bg-gray-800 rounded-lg border border-gray-700 p-5 sm:p-6">
          <h2 className="text-lg font-bold text-white">Reading reminder notifications</h2>
          <label className="mt-3 flex items-center gap-2 text-gray-200">
            <input
              type="checkbox"
              checked={prefs.readingRemindersEnabled}
              onChange={e => savePrefs({ ...prefs, readingRemindersEnabled: e.target.checked })}
              className="w-4 h-4"
            />
            Send me Bible in a Year reading reminders
          </label>
          <div className="mt-4 grid sm:grid-cols-2 gap-4">
            <div>
              <p className="text-sm text-gray-300 mb-1">Morning reminder time</p>
              {hourOptions(prefs.morningReminderHour, v => savePrefs({ ...prefs, morningReminderHour: v }), 'Morning reminder time')}
            </div>
            <div>
              <p className="text-sm text-gray-300 mb-1">Evening catch-up reminder time</p>
              {hourOptions(prefs.eveningReminderHour, v => savePrefs({ ...prefs, eveningReminderHour: v }), 'Evening catch-up reminder time')}
              <p className="text-xs text-gray-400 mt-1">Only sent if today's reading isn't marked done yet.</p>
            </div>
          </div>
          <p className="text-xs text-gray-500 mt-3">{localReminderTimes ? "Times are in your device's local time." : `Times are in your local time (${reminderTimeZoneLabel}).`} Defaults are 5:00 AM and 7:00 PM. Choose "Off" to skip a reminder.</p>
          {prefsStatus && <p className={`text-sm mt-2 ${prefsStatus === 'Saved' ? 'text-green-400' : 'text-red-400'}`}>{prefsStatus}</p>}
        </section>
      )}

      <AttributionFooter
        enEpisodeUrl={isFullReading && !error ? data?.media?.en?.episodeUrl : undefined}
        mlEpisodeUrl={isFullReading && !error ? data?.media?.ml?.episodeUrl : undefined}
        hiEpisodeUrl={isFullReading && !error ? (data?.media?.hi?.episodeUrl ?? undefined) : undefined}
        esEpisodeUrl={isFullReading && !error ? (data?.media?.es?.episodeUrl ?? undefined) : undefined}
      />

      {authOpen && <AuthModal onClose={() => setAuthOpen(false)} />}

      {readingBufferReady && data && selectedVerses.length === 0 && (
        <ReadingProgressCircle
          contentRef={readingContentRef}
          scrollAnchorRef={readingTopRef}
          day={data.day}
          completed={currentDayDone}
          celebrationKey={celebration.key}
          celebrationDay={celebration.day}
          audioBarVisible={showFloatingAudio}
          audioBarDismissed={isFloatingDismissed}
          contentKey={`${data.day}-${lang}-${readingCount}-${fontSizeStep}`}
          onScrollToTop={() => {
            const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
            markProgrammaticScroll(reduced ? 250 : 1200);
            readingTopRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
          }}
        />
      )}

      {isFullReading && selectedVerses.length > 0 && (
        <VerseActionBar
          selectedVerses={selectedVerses}
          isAllSaved={isSelectionAllSaved}
          saving={savingVerse}
          audioBarVisible={showFloatingAudio}
          audioBarDismissed={isFloatingDismissed}
          onCopy={handleCopySelectedVerses}
          onToggleSave={handleToggleSaveSelectedVerses}
          onClear={clearVerseSelection}
        />
      )}

      {isFullReading && showFloatingAudio && data && (
        <FloatingAudioControls
          day={data.day}
          languageLabel={lang === 'ml' ? 'Malayalam' : lang === 'hi' ? 'Hindi' : lang === 'es' ? 'Spanish' : 'English'}
          isPlaying={isPlaying}
          currentTime={currentTime}
          duration={duration}
          dismissed={isFloatingDismissed}
          onTogglePlay={toggleFloatingPlay}
          onSeekBy={seekAudioBy}
          onSeekTo={seekAudioTo}
          onDismiss={() => setIsFloatingDismissed(true)}
          onRecall={() => setIsFloatingDismissed(false)}
        />
      )}
    </div>
  );
};

export default BibleInAYearPage;
