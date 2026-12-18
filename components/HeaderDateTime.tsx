'use client';

import { useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3 } from 'lucide-react';
import {
  formatISODate, formatJalaliDate, formatJalaliShort, formatTimePersian,
  gregorianToJalali, JALALI_MONTHS, PERSIAN_WEEKDAYS, toPersianDigits,
} from '@/lib/jalali';

// Store calendar days in UTC so month navigation is independent of daylight saving time.
function localCalendarDate(value: Date) {
  return new Date(Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()));
}

function jalaliParts(date: Date) {
  return gregorianToJalali(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function addDays(date: Date, count: number) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + count);
  return result;
}

function startOfMonth(date: Date) {
  return addDays(date, 1 - jalaliParts(date)[2]);
}

function nextMonth(date: Date) {
  return startOfMonth(addDays(date, 31));
}

const weekdays = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];
const fullWeekdays = [PERSIAN_WEEKDAYS[6], ...PERSIAN_WEEKDAYS.slice(0, 6)];

export function HeaderDateTime() {
  const [now, setNow] = useState<Date | null>(null);
  const [month, setMonth] = useState<Date | null>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const open = month !== null;

  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: Event) => {
      if (!wrapper.current?.contains(event.target as Node)) setMonth(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMonth(null);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const today = now ? localCalendarDate(now) : null;
  const todayISO = today ? formatISODate(today) : '';
  const time = now ? formatTimePersian(now.toISOString()) : '–:–';
  const monthTitle = month ? jalaliParts(month) : null;
  const dayCount = month ? Math.round((nextMonth(month).getTime() - month.getTime()) / 86400000) : 0;
  const firstWeekday = month ? (month.getUTCDay() + 1) % 7 : 0;
  const cells = Array.from({ length: Math.ceil((firstWeekday + dayCount) / 7) * 7 }, (_, index) => {
    const day = index - firstWeekday + 1;
    return day >= 1 && day <= dayCount ? day : null;
  });

  return (
    <div ref={wrapper} className="relative shrink-0">
      <button ref={trigger} type="button" aria-label="ساعت و تقویم شمسی" aria-expanded={open}
        aria-controls="header-calendar" title={today ? `${formatJalaliDate(todayISO)} · ${time}` : 'ساعت و تقویم شمسی'}
        onClick={() => setMonth(open ? null : startOfMonth(localCalendarDate(new Date())))}
        className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-1.5 text-xs text-slate-600 transition-colors hover:bg-slate-100 sm:gap-2 sm:px-2.5">
        <Clock3 className="hidden size-3.5 text-slate-400 min-[420px]:block" aria-hidden="true" />
        <time dir="ltr" className="hidden whitespace-nowrap font-semibold tabular-nums text-[#0F2537] min-[420px]:inline" dateTime={now?.toISOString()}>{time}</time>
        <span className="hidden h-4 w-px bg-slate-200 sm:block" aria-hidden="true" />
        <CalendarDays className="size-3.5 text-[#0E7C7B]" aria-hidden="true" />
        <time className="hidden whitespace-nowrap sm:inline" dateTime={todayISO || undefined}>{today ? formatJalaliShort(todayISO) : '…'}</time>
      </button>

      {month && monthTitle && <div id="header-calendar" role="region" aria-label="تقویم شمسی"
        className="fixed top-[calc(3rem+0.5rem)] left-1/2 z-40 w-[min(18rem,calc(100vw-1rem))] -translate-x-1/2 rounded-xl border border-slate-200 bg-white p-3 shadow-lg sm:absolute sm:top-full sm:left-auto sm:right-0 sm:mt-2 sm:translate-x-0">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-600">{today ? fullWeekdays[(today.getUTCDay() + 1) % 7] + '، ' + formatJalaliDate(todayISO) : ''}</div>
            <div className="flex items-center gap-1.5 mt-1 text-[#0F2537]">
              <Clock3 className="size-3.5 text-[#0E7C7B]" aria-hidden="true" />
              <time dir="ltr" className="text-lg leading-none font-semibold tabular-nums" dateTime={now?.toISOString()}>{time}{now && ':' + toPersianDigits(String(now.getSeconds()).padStart(2, '0'))}</time>
            </div>
          </div>
          <button type="button" onClick={() => setMonth(startOfMonth(localCalendarDate(new Date())))}
            className="rounded-lg bg-slate-50 px-2 py-1 text-xs font-semibold text-[#0E7C7B] hover:bg-slate-100">امروز</button>
        </div>

        <div className="my-2 flex items-center justify-between gap-2">
          <button type="button" aria-label="ماه قبل" title="ماه قبل" onClick={() => setMonth(startOfMonth(addDays(month, -1)))}
            className="flex size-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"><ChevronRight className="size-4" aria-hidden="true" /></button>
          <h2 className="text-sm font-bold text-[#0F2537]">{JALALI_MONTHS[monthTitle[1] - 1]} {toPersianDigits(monthTitle[0])}</h2>
          <button type="button" aria-label="ماه بعد" title="ماه بعد" onClick={() => setMonth(nextMonth(month))}
            className="flex size-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"><ChevronLeft className="size-4" aria-hidden="true" /></button>
        </div>

        <table className="w-full table-fixed text-center text-xs tabular-nums text-slate-700">
          <thead><tr>{weekdays.map((day, index) => <th key={day} scope="col" title={fullWeekdays[index]} className="pb-2 font-medium text-slate-500">{day}</th>)}</tr></thead>
          <tbody>{Array.from({ length: cells.length / 7 }, (_, week) => <tr key={week}>
            {cells.slice(week * 7, week * 7 + 7).map((day, index) => {
              const isToday = day !== null && todayISO === formatISODate(addDays(month, day - 1));
              return <td key={index} className="p-0.5">
                <span aria-current={isToday ? 'date' : undefined}
                  className={`flex h-8 items-center justify-center rounded-lg ${isToday ? 'bg-[#0E7C7B] font-bold text-white' : index === 6 ? 'text-rose-600' : ''}`}>
                  {day !== null && toPersianDigits(day)}
                </span>
              </td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>}
    </div>
  );
}
