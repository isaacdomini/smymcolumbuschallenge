import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DailyReadingResponse, Lang, formatDate } from './bibleReadingShared';

interface ReadingCalendarProps {
  data: DailyReadingResponse | null;
  lang: Lang;
  today: string;
  visible: boolean;
  onShow: () => void;
  completedDays: Set<number>;
  showProgress: boolean;
  onSelect: (day: number) => void;
  children?: React.ReactNode;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const FULL_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Use UTC date-only values so daylight saving changes never shift a reading.
function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function parseDate(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function monthOf(date: string): number {
  const [y, m] = date.split('-').map(Number);
  return y * 12 + m - 1;
}

function monthLabel(month: number): string {
  return new Date(Date.UTC(Math.floor(month / 12), month % 12, 1)).toLocaleDateString('en-US', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  });
}

const ReadingCalendar: React.FC<ReadingCalendarProps> = ({
  data, lang, today, visible, onShow, completedDays, showProgress, onSelect, children,
}) => {
  const [month, setMonth] = useState<number | null>(null);
  const previousDay = useRef<number | null>(null);

  // The reading response gives the date of this day in the current annual cycle.
  const start = data ? (data.is_preview ? data.starts_on : addDays(data.date, 1 - data.day)) : null;
  const total = data?.total_days ?? 0;

  const days = useMemo(() => {
    if (!start) return [];
    const entries = Array.from({ length: total }, (_, i) => ({ date: addDays(start, i), day: i + 1 }));
    // The plan restarts each January. In a leap year, Dec 31 repeats the last reading.
    if (entries.length > 0 && start.endsWith('-01-01')) {
      const last = entries[entries.length - 1];
      for (let next = addDays(last.date, 1); next.slice(0, 4) === start.slice(0, 4); next = addDays(next, 1)) {
        entries.push({ date: next, day: last.day });
      }
    }
    return entries;
  }, [start, total]);

  const selectedDay = data?.day ?? null;
  const selectedDate = data?.date ?? null;
  useEffect(() => {
    if (selectedDay === null || selectedDate === null) return;
    if (previousDay.current !== null && previousDay.current !== selectedDay) {
      setMonth(monthOf(selectedDate));
    }
    previousDay.current = selectedDay;
  }, [selectedDay, selectedDate]);

  if (!data || days.length === 0) {
    return visible ? <p className="mt-4 text-sm text-gray-400">Loading calendar…</p> : null;
  }

  const firstMonth = monthOf(days[0].date);
  const lastMonth = monthOf(days[days.length - 1].date);
  const todayMonth = Math.max(firstMonth, Math.min(lastMonth, monthOf(today)));
  const current = Math.max(firstMonth, Math.min(lastMonth, month ?? todayMonth));
  const months = Array.from({ length: lastMonth - firstMonth + 1 }, (_, i) => firstMonth + i);
  const monthDays = days.filter(d => monthOf(d.date) === current);
  const leading = monthDays.length ? parseDate(monthDays[0].date).getUTCDay() : 0;
  const cells: (null | { date: string; day: number })[] = [
    ...Array.from({ length: leading }, () => null),
    ...monthDays,
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const monthSelect = (
    <select
      id="biy-month-select"
      aria-label="Go to month"
      value={current}
      onChange={e => {
        setMonth(Number(e.target.value));
        if (!visible) onShow();
      }}
      className="selah-input reading-calendar-select bg-gray-900 border border-gray-600 rounded-md px-3 py-2 text-sm sm:text-base font-semibold text-gray-100 min-w-0 max-w-full"
    >
      {months.map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}
    </select>
  );

  if (!visible) {
    return (
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label htmlFor="biy-month-select" className="text-sm text-gray-300">Go to month</label>
        {monthSelect}
      </div>
    );
  }

  const arrowClass = "reading-calendar-arrow w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-md bg-gray-900 border border-gray-700 text-yellow-400 hover:border-yellow-500 disabled:opacity-30 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-yellow-400";

  return (
    <div id="biy-calendar" className="reading-calendar mt-4">
      <div className="flex items-center justify-between gap-2 mb-3">
        <button type="button" aria-label="Previous month" disabled={current <= firstMonth}
          onClick={() => setMonth(Math.max(firstMonth, current - 1))} className={arrowClass}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
        </button>
        <div className="min-w-0">{monthSelect}</div>
        <button type="button" aria-label="Next month" disabled={current >= lastMonth}
          onClick={() => setMonth(Math.min(lastMonth, current + 1))} className={arrowClass}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
        </button>
      </div>

      <div role="grid" aria-label={monthLabel(current)} className="space-y-1">
        <div role="row" className="grid grid-cols-7 gap-1">
          {WEEKDAYS.map((w, i) => (
            <div key={w} role="columnheader" aria-label={FULL_WEEKDAYS[i]} className="text-center text-xs font-semibold text-gray-400 py-1">{w}</div>
          ))}
        </div>
        {Array.from({ length: cells.length / 7 }, (_, row) => (
          <div role="row" key={row} className="grid grid-cols-7 gap-1">
            {cells.slice(row * 7, row * 7 + 7).map((cell, col) => {
              if (!cell) return <div role="gridcell" key={'empty-' + col} />;
              const done = showProgress && completedDays.has(cell.day);
              const isViewing = data.day === cell.day;
              const isToday = !data.is_preview && cell.date === today;
              const label = 'Day ' + cell.day + ', ' + formatDate(cell.date, lang)
                + (done ? ' (completed)' : '') + (isToday ? ' (today)' : '');
              return (
                <div role="gridcell" aria-selected={isViewing} key={cell.date} className="min-w-0">
                  <button
                    type="button"
                    data-day={cell.day}
                    data-date={cell.date}
                    onClick={() => onSelect(cell.day)}
                    title={label}
                    aria-label={label}
                    aria-current={isToday ? 'date' : undefined}
                    className={'reading-calendar-day w-full min-h-11 sm:min-h-12 rounded-md text-sm font-semibold border transition-colors flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-yellow-400 '
                      + (done ? 'is-completed bg-green-600/80 border-green-500 text-white' : 'bg-gray-900 border-gray-700 text-gray-300 hover:border-yellow-500')
                      + (isViewing ? ' is-selected ring-2 ring-yellow-400' : '')
                      + (isToday ? ' is-today border-yellow-500 underline underline-offset-4' : '')}
                  >
                    {Number(cell.date.slice(8, 10))}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="text-gray-300">
          Selected: <span className="font-semibold text-yellow-400">Day {data.day}</span>
          {' · '}{parseDate(data.date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}
        </p>
        {current !== todayMonth && (
          <button type="button" onClick={() => setMonth(todayMonth)} className="text-yellow-400 hover:underline py-1">
            {data.is_preview ? 'Go to start' : 'Back to this month'}
          </button>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-gray-400">
        {showProgress && <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm bg-green-600/80 border border-green-500" />Completed</span>}
        <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm border-2 border-yellow-400" />Selected</span>
        {!data.is_preview && <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm border border-yellow-500" />Today</span>}
      </div>
      {children}
    </div>
  );
};

export default ReadingCalendar;
