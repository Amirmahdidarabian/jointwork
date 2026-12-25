'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  JALALI_MONTHS,
  formatJalaliDate,
  getJalaliMonthLength,
  getTodayISODate,
  gregorianToJalali,
  isValidISODate,
  jalaliToGregorian,
  jalaliToISODate,
  parseISODate,
  toPersianDigits,
} from '@/lib/jalali';

const WEEKDAY_HEADERS = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];

interface JalaliDatePickerProps {
  id?: string;
  value: string;
  onChange: (isoDate: string) => void;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}

function isoToJalaliTuple(iso: string): [number, number, number] {
  const dt = parseISODate(iso);
  return gregorianToJalali(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function JalaliDatePicker({
  id,
  value,
  onChange,
  required = false,
  disabled = false,
  placeholder = 'انتخاب تاریخ شمسی',
  className = '',
}: JalaliDatePickerProps) {
  const todayIso = useMemo(() => getTodayISODate(), []);
  const todayJalali = useMemo(() => isoToJalaliTuple(todayIso), [todayIso]);
  const selectedIso = isValidISODate(value) ? value : '';
  const selectedJalali = useMemo(
    () => (selectedIso ? isoToJalaliTuple(selectedIso) : null),
    [selectedIso]
  );

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(selectedJalali?.[0] ?? todayJalali[0]);
  const [viewMonth, setViewMonth] = useState(selectedJalali?.[1] ?? todayJalali[1]);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const handleToggle = () => {
    if (disabled) return;
    if (!open) {
      const base = selectedJalali ?? todayJalali;
      setViewYear(base[0]);
      setViewMonth(base[1]);
    }
    setOpen((prev) => !prev);
  };

  const handlePrevMonth = () => {
    if (viewMonth === 1) {
      setViewYear((y) => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const yearOptions = useMemo(() => {
    const base = todayJalali[0];
    const start = Math.min(base - 10, viewYear - 2);
    const end = Math.max(base + 15, viewYear + 2);
    const list: number[] = [];
    for (let y = start; y <= end; y += 1) list.push(y);
    return list;
  }, [todayJalali, viewYear]);

  const daysGrid = useMemo(() => {
    const daysInMonth = getJalaliMonthLength(viewYear, viewMonth);
    const [gy, gm, gd] = jalaliToGregorian(viewYear, viewMonth, 1);
    // Convert JS UTC weekday (0=Sun..6=Sat) to Iranian week offset (0=Sat..6=Fri)
    const firstWeekdayOffset = (new Date(Date.UTC(gy, gm - 1, gd)).getUTCDay() + 1) % 7;
    const cells: Array<number | null> = [];
    for (let i = 0; i < firstWeekdayOffset; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
    return cells;
  }, [viewYear, viewMonth]);

  const selectDay = (day: number) => {
    const iso = jalaliToISODate(viewYear, viewMonth, day);
    onChange(iso);
    setOpen(false);
  };

  const handleToday = () => {
    setViewYear(todayJalali[0]);
    setViewMonth(todayJalali[1]);
    onChange(todayIso);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={handleToggle}
        className="w-full h-11 flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 text-sm text-right text-slate-800 transition-all hover:border-slate-300 focus:bg-white focus:border-[#0E7C7B] focus:ring-4 focus:ring-[#0E7C7B]/10 focus:outline-none disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed"
      >
        <span className="inline-flex items-center gap-2.5 min-w-0">
          <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
          <span className={selectedIso ? 'tabular-nums font-medium' : 'text-slate-400'}>
            {selectedIso ? formatJalaliDate(selectedIso) : placeholder}
          </span>
        </span>
      </button>
      {required && !selectedIso && (
        <input
          type="text"
          required
          tabIndex={-1}
          value={selectedIso}
          onChange={() => undefined}
          className="sr-only"
          aria-hidden="true"
        />
      )}

      {open && (
        <div
          role="dialog"
          aria-label="تقویم شمسی"
          dir="rtl"
          className="absolute right-0 top-full mt-1.5 z-40 w-[290px] max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white shadow-lg p-3"
        >
          <div className="flex items-center justify-between gap-1.5 mb-2.5">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="ماه قبل"
              className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-1.5">
              <select
                value={viewMonth}
                onChange={(e) => setViewMonth(Number(e.target.value))}
                aria-label="انتخاب ماه شمسی"
                className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-1 text-xs font-semibold text-slate-800 focus:border-[#0E7C7B] focus:outline-none"
              >
                {JALALI_MONTHS.map((name, idx) => (
                  <option key={name} value={idx + 1}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                aria-label="انتخاب سال شمسی"
                className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-1 text-xs font-semibold text-slate-800 tabular-nums focus:border-[#0E7C7B] focus:outline-none"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {toPersianDigits(y)}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="ماه بعد"
              className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 mb-1">
            {WEEKDAY_HEADERS.map((label, idx) => (
              <div
                key={label}
                className={`text-center text-[11px] font-semibold py-1 ${
                  idx === 6 ? 'text-rose-500' : 'text-slate-500'
                }`}
              >
                {label}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {daysGrid.map((day, idx) => {
              if (day === null) {
                return <div key={`empty-${idx}`} />;
              }
              const isFriday = idx % 7 === 6;
              const isToday =
                todayJalali[0] === viewYear &&
                todayJalali[1] === viewMonth &&
                todayJalali[2] === day;
              const isSelected =
                selectedJalali?.[0] === viewYear &&
                selectedJalali?.[1] === viewMonth &&
                selectedJalali?.[2] === day;

              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => selectDay(day)}
                  className={`h-8 rounded-lg text-xs tabular-nums transition-colors ${
                    isSelected
                      ? 'bg-[#0E7C7B] text-white font-bold shadow-sm'
                      : isToday
                      ? 'bg-[#E6F6F3] text-[#0B5D56] font-bold ring-1 ring-[#0E7C7B]/40'
                      : isFriday
                      ? 'text-rose-600 hover:bg-rose-50'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {toPersianDigits(day)}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 mt-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={handleToday}
              className="text-xs font-semibold text-[#0E7C7B] hover:bg-[#E6F6F3] px-2.5 py-1 rounded-md"
            >
              امروز
            </button>
            <div className="flex items-center gap-1">
              {!required && selectedIso && (
                <button
                  type="button"
                  onClick={() => {
                    onChange('');
                    setOpen(false);
                  }}
                  className="text-xs text-slate-500 hover:text-slate-700 hover:bg-slate-100 px-2 py-1 rounded-md"
                >
                  پاک کردن
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-xs text-slate-500 hover:text-slate-700 hover:bg-slate-100 px-2 py-1 rounded-md"
              >
                بستن
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
