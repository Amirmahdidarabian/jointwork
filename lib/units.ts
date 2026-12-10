/**
 * Canonical measurement unit normalization and equivalence checks shared across
 * BIM quantity takeoff, Schedule of Rates mappings, cost estimation, and procurement.
 */

const PERSIAN_ARABIC_DIGITS: Record<string, string> = {
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

const UNIT_ALIAS_MAP: Record<string, string> = {
  // Area -> مترمربع
  m2: 'مترمربع',
  sqm: 'مترمربع',
  sqmeter: 'مترمربع',
  sqmetre: 'مترمربع',
  squaremeter: 'مترمربع',
  squaremetre: 'مترمربع',
  مترمربع: 'مترمربع',
  م2: 'مترمربع',
  متر2: 'مترمربع',

  // Volume -> مترمکعب
  m3: 'مترمکعب',
  cbm: 'مترمکعب',
  cum: 'مترمکعب',
  cubicmeter: 'مترمکعب',
  cubicmetre: 'مترمکعب',
  مترمکعب: 'مترمکعب',
  م3: 'مترمکعب',
  متر3: 'مترمکعب',

  // Length -> مترطول
  m: 'مترطول',
  lm: 'مترطول',
  ml: 'مترطول',
  rm: 'مترطول',
  meter: 'مترطول',
  metre: 'مترطول',
  متر: 'مترطول',
  مترطول: 'مترطول',

  // Mass (kg) -> کیلوگرم
  kg: 'کیلوگرم',
  kgs: 'کیلوگرم',
  kilogram: 'کیلوگرم',
  kilograms: 'کیلوگرم',
  کیلوگرم: 'کیلوگرم',
  کیلو: 'کیلوگرم',
  کگ: 'کیلوگرم',

  // Mass (ton) -> تن
  t: 'تن',
  ton: 'تن',
  tons: 'تن',
  tonne: 'تن',
  tonnes: 'تن',
  تن: 'تن',

  // Count -> عدد
  no: 'عدد',
  nos: 'عدد',
  ea: 'عدد',
  each: 'عدد',
  pc: 'عدد',
  pcs: 'عدد',
  piece: 'عدد',
  pieces: 'عدد',
  unit: 'عدد',
  units: 'عدد',
  count: 'عدد',
  عدد: 'عدد',
  دستگاه: 'عدد',

  // Lump sum -> مقطوع
  ls: 'مقطوع',
  lump: 'مقطوع',
  lumpsum: 'مقطوع',
  مقطوع: 'مقطوع',
};

function sanitizeUnitKey(raw: string): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .replace(/[۰-۹٠-٩]/g, (ch) => PERSIAN_ARABIC_DIGITS[ch] ?? ch)
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/²/g, '2')
    .replace(/³/g, '3')
    .replace(/[\u200c\u200f\s._^/-]+/g, '');
}

export function normalizeMeasurementUnit(unit: string): string {
  const trimmed = (unit || '').trim();
  if (!trimmed) return '';
  const key = sanitizeUnitKey(trimmed);
  return UNIT_ALIAS_MAP[key] ?? trimmed;
}

export function areUnitsEquivalent(unitA: string, unitB: string): boolean {
  const normA = normalizeMeasurementUnit(unitA);
  const normB = normalizeMeasurementUnit(unitB);
  if (!normA || !normB) return false;
  return normA === normB;
}
