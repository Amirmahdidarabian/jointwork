const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export const JALALI_MONTHS = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];

export const PERSIAN_WEEKDAYS = [
  'یکشنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنجشنبه',
  'جمعه',
  'شنبه',
];

export function toPersianDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)] ?? d);
}

export function toEnglishDigits(input: string): string {
  return input
    .replace(/[۰-۹]/g, (ch) => String(PERSIAN_DIGITS.indexOf(ch)))
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660));
}

// Accurate Gregorian to Jalali conversion (Kazimierz M. Borkowski algorithm)
export function gregorianToJalali(gy: number, gm: number, gd: number): [number, number, number] {
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy: number;
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days =
    355666 +
    365 * gy +
    Math.floor((gy2 + 3) / 4) -
    Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) +
    gd +
    g_d_m[gm - 1];
  jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let jm: number;
  let jd: number;
  if (days < 186) {
    jm = 1 + Math.floor(days / 31);
    jd = 1 + (days % 31);
  } else {
    jm = 7 + Math.floor((days - 186) / 30);
    jd = 1 + ((days - 186) % 30);
  }
  return [jy, jm, jd];
}

// Accurate Jalali to Gregorian conversion (inverse Borkowski algorithm)
export function jalaliToGregorian(jy: number, jm: number, jd: number): [number, number, number] {
  const jy2 = jy + 1595;
  let days =
    -355668 +
    365 * jy2 +
    Math.floor(jy2 / 33) * 8 +
    Math.floor(((jy2 % 33) + 3) / 4) +
    jd +
    (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days += 1;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const leap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
  const salA = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 1;
  for (; gm <= 12 && gd > salA[gm]; gm += 1) {
    gd -= salA[gm];
  }
  return [gy, gm, gd];
}

export function isJalaliLeapYear(jy: number): boolean {
  const [gy, gm, gd] = jalaliToGregorian(jy, 12, 30);
  const [ry, rm, rd] = gregorianToJalali(gy, gm, gd);
  return ry === jy && rm === 12 && rd === 30;
}

export function getJalaliMonthLength(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isJalaliLeapYear(jy) ? 30 : 29;
}

export function jalaliToISODate(jy: number, jm: number, jd: number): string {
  const [gy, gm, gd] = jalaliToGregorian(jy, jm, jd);
  return `${String(gy).padStart(4, '0')}-${String(gm).padStart(2, '0')}-${String(gd).padStart(2, '0')}`;
}

export function parseISODate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

export function formatISODate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayISODate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidISODate(iso: string | undefined | null): boolean {
  if (!iso || typeof iso !== 'string') return false;
  const trimmed = iso.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const [y, m, d] = trimmed.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
}

export function formatJalaliDate(iso: string): string {
  if (!iso) return '—';
  const dt = parseISODate(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const [jy, jm, jd] = gregorianToJalali(
    dt.getUTCFullYear(),
    dt.getUTCMonth() + 1,
    dt.getUTCDate()
  );
  const s = `${jy}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`;
  return toPersianDigits(s);
}

export function formatJalaliShort(iso: string): string {
  if (!iso) return '—';
  const dt = parseISODate(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const [, jm, jd] = gregorianToJalali(
    dt.getUTCFullYear(),
    dt.getUTCMonth() + 1,
    dt.getUTCDate()
  );
  return `${toPersianDigits(jd)} ${JALALI_MONTHS[jm - 1] ?? ''}`;
}

export function formatJalaliDateTime(iso: string): string {
  if (!iso) return '—';
  const datePart = formatJalaliDate(iso);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return datePart;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${datePart} · ${toPersianDigits(`${hh}:${mm}`)}`;
}

export function formatTimePersian(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return toPersianDigits(`${hh}:${mm}`);
}

export function formatSecondsMMSS(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = String(Math.floor(safe / 60)).padStart(2, '0');
  const s = String(safe % 60).padStart(2, '0');
  return toPersianDigits(`${m}:${s}`);
}

export const formatSecondsPersian = formatSecondsMMSS;

export function getPersianWeekday(iso: string): string {
  const dt = parseISODate(iso);
  return PERSIAN_WEEKDAYS[dt.getUTCDay()] ?? '';
}

// Iranian work calendar: Friday (day === 5 in UTC) is the weekly holiday.
export function isWorkday(date: Date, extraHolidays: Set<string> = new Set()): boolean {
  if (date.getUTCDay() === 5) return false;
  if (extraHolidays.has(formatISODate(date))) return false;
  return true;
}

export function nextWorkday(iso: string, extraHolidays: Set<string> = new Set()): string {
  const dt = parseISODate(iso);
  while (!isWorkday(dt, extraHolidays)) {
    dt.setUTCDate(dt.getUTCDate() + 1);
  }
  return formatISODate(dt);
}

/**
 * Adds N workdays to an ISO date.
 * If durationDays === 1, start and end can be the same workday; for calendar end calculation,
 * addWorkdays(start, durationDays - 1) gives inclusive end date.
 */
export function addWorkdays(
  iso: string,
  workdays: number,
  extraHolidays: Set<string> = new Set()
): string {
  const dt = parseISODate(iso);
  if (workdays === 0) {
    return nextWorkday(iso, extraHolidays);
  }
  const step = workdays > 0 ? 1 : -1;
  let remaining = Math.abs(workdays);
  while (remaining > 0) {
    dt.setUTCDate(dt.getUTCDate() + step);
    if (isWorkday(dt, extraHolidays)) {
      remaining -= 1;
    }
  }
  return formatISODate(dt);
}

export function diffWorkdays(
  fromIso: string,
  toIso: string,
  extraHolidays: Set<string> = new Set()
): number {
  const a = parseISODate(fromIso);
  const b = parseISODate(toIso);
  if (a.getTime() === b.getTime()) return 0;
  const sign = b > a ? 1 : -1;
  const start = sign > 0 ? new Date(a) : new Date(b);
  const end = sign > 0 ? new Date(b) : new Date(a);
  let count = 0;
  while (start < end) {
    start.setUTCDate(start.getUTCDate() + 1);
    if (isWorkday(start, extraHolidays)) count += 1;
  }
  return count * sign;
}

export function diffCalendarDays(fromIso: string, toIso: string): number {
  const a = parseISODate(fromIso).getTime();
  const b = parseISODate(toIso).getTime();
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}
