import type {
  BimDrawingSheet,
  BimElementQuantity,
  BimExtractedSchedule,
  BimExtractedScheduleRow,
} from './types';

export type IfcPropValue = string | number | boolean;

export interface IfcUnitFactors {
  unitDetected: 'm' | 'mm' | 'ft' | 'unknown';
  lengthToM: number;
  areaToM2: number;
  volumeToM3: number;
  massToKg: number;
}

export interface IfcProductSemantics {
  expressId: number;
  globalId: string;
  ifcType: string;
  name: string;
  storey?: string;
  storeyElevationM?: number;
  ifcTypeName?: string;
  quantities: Record<string, number>;
  quantitySetName?: string;
  propertySets: Record<string, Record<string, IfcPropValue>>;
  psets: NonNullable<BimElementQuantity['psets']>;
}

export interface IfcTextSemanticsResult {
  schemaVersion: string;
  units: IfcUnitFactors;
  storeys: Array<{ expressId: number; name: string; elevationM: number }>;
  semanticsByExpressId: Map<number, IfcProductSemantics>;
  hasExplicitQuantities: boolean;
  hasPropertySets: boolean;
  quantitySetCount: number;
  propertySetCount: number;
  schedules: BimExtractedSchedule[];
}

export interface CategoryTakeoffSummaryRow {
  category: string;
  labelFa: string;
  elementCount: number;
  qtoElementCount: number;
  totalAreaM2: number;
  totalVolumeM3: number;
  totalLengthM: number;
  totalWeightKg: number;
  totalCount: number;
  types: Array<{ name: string; count: number }>;
}

export interface ParsedSheetManifestItem {
  code: string;
  title: string;
  file: string;
  discipline: string;
  scale: string;
  linkedView?: string;
  notes?: string;
}

export const REVIT_NO_QUANTITIES_WARNING =
  'Quantities در فایل یافت نشد — هنگام Export از Revit گزینه Export quantities را فعال کنید.';

export const REVIT_NO_SHEETS_INFO =
  'شیت‌ها ذاتاً در فرمت IFC ذخیره نمی‌شوند؛ برای مشاهده نقشه‌های اجرایی، فایل‌های PDF یا DWG (به‌همراه فایل اختیاری sheets.json) را جداگانه پیوست کنید.';

/* ================= STEP STRING & ARGUMENT PARSING ================= */

export function decodeStepString(raw: string): string {
  if (!raw) return '';
  let out = raw.replace(/''/g, "'");
  out = out.replace(/\\X2\\([0-9A-Fa-f]+)\\X0\\/g, (_, hex: string) => {
    let decoded = '';
    for (let i = 0; i + 3 < hex.length; i += 4) {
      decoded += String.fromCharCode(Number.parseInt(hex.slice(i, i + 4), 16));
    }
    return decoded;
  });
  out = out.replace(/\\X\\([0-9A-Fa-f]{2})/g, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16))
  );
  return out;
}

export interface StepEntityRef {
  ref: number;
}
export interface StepEnumVal {
  enum: string;
}
export interface StepTypedVal {
  typeName: string;
  value: StepArg;
}
export type StepArg =
  | null
  | string
  | number
  | boolean
  | StepEntityRef
  | StepEnumVal
  | StepTypedVal
  | StepArg[];

export interface StepEntityRecord {
  id: number;
  type: string;
  args: StepArg[];
}

function isStepRef(v: StepArg | undefined): v is StepEntityRef {
  return Boolean(v && typeof v === 'object' && 'ref' in v);
}

function isStepEnum(v: StepArg | undefined): v is StepEnumVal {
  return Boolean(v && typeof v === 'object' && 'enum' in v);
}

function isStepTyped(v: StepArg | undefined): v is StepTypedVal {
  return Boolean(v && typeof v === 'object' && 'typeName' in v && 'value' in v);
}

function parseStepValue(text: string, cursor: { pos: number }): StepArg {
  const len = text.length;
  while (cursor.pos < len) {
    const ch = text[cursor.pos];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') cursor.pos += 1;
    else break;
  }
  const ch = text[cursor.pos];
  if (ch === '(') {
    return parseStepArgList(text, cursor);
  }
  if (ch === "'") {
    cursor.pos += 1;
    let buf = '';
    while (cursor.pos < len) {
      const next = text.indexOf("'", cursor.pos);
      if (next < 0) {
        buf += text.slice(cursor.pos);
        cursor.pos = len;
        break;
      }
      buf += text.slice(cursor.pos, next);
      if (text[next + 1] === "'") {
        buf += "'";
        cursor.pos = next + 2;
      } else {
        cursor.pos = next + 1;
        break;
      }
    }
    return decodeStepString(buf);
  }
  if (ch === '#') {
    cursor.pos += 1;
    const start = cursor.pos;
    while (cursor.pos < len && text[cursor.pos] >= '0' && text[cursor.pos] <= '9') {
      cursor.pos += 1;
    }
    const id = Number.parseInt(text.slice(start, cursor.pos), 10);
    return Number.isFinite(id) ? { ref: id } : null;
  }
  if (ch === '$' || ch === '*') {
    cursor.pos += 1;
    return null;
  }
  if (ch === '.') {
    const close = text.indexOf('.', cursor.pos + 1);
    if (close < 0) {
      cursor.pos = len;
      return null;
    }
    const val = text.slice(cursor.pos + 1, close).toUpperCase();
    cursor.pos = close + 1;
    if (val === 'T') return true;
    if (val === 'F') return false;
    return { enum: val };
  }

  const start = cursor.pos;
  while (cursor.pos < len) {
    const c = text[cursor.pos];
    if (c === ',' || c === ')' || c === '(') break;
    cursor.pos += 1;
  }
  const token = text.slice(start, cursor.pos).trim();
  if (text[cursor.pos] === '(' && /^[A-Z][A-Z0-9_]*$/i.test(token)) {
    const inner = parseStepArgList(text, cursor);
    return {
      typeName: token.toUpperCase(),
      value: inner.length === 1 ? inner[0] : inner,
    };
  }
  const num = Number(token);
  if (token !== '' && Number.isFinite(num)) return num;
  return token || null;
}

function parseStepArgList(text: string, cursor: { pos: number }): StepArg[] {
  const args: StepArg[] = [];
  if (text[cursor.pos] !== '(') return args;
  cursor.pos += 1;
  const len = text.length;
  while (cursor.pos < len) {
    while (cursor.pos < len) {
      const c = text[cursor.pos];
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n') cursor.pos += 1;
      else break;
    }
    if (cursor.pos >= len) break;
    const c = text[cursor.pos];
    if (c === ')') {
      cursor.pos += 1;
      break;
    }
    if (c === ',') {
      cursor.pos += 1;
      continue;
    }
    args.push(parseStepValue(text, cursor));
  }
  return args;
}

function unwrapPrimitive(arg: StepArg | undefined): IfcPropValue | null {
  if (arg === null || arg === undefined) return null;
  if (typeof arg === 'string' || typeof arg === 'number' || typeof arg === 'boolean') return arg;
  if (isStepEnum(arg)) {
    if (arg.enum === 'T' || arg.enum === 'TRUE') return true;
    if (arg.enum === 'F' || arg.enum === 'FALSE') return false;
    if (arg.enum === 'UNKNOWN' || arg.enum === 'UNSET') return '';
    return arg.enum;
  }
  if (isStepTyped(arg)) {
    return unwrapPrimitive(arg.value);
  }
  if (Array.isArray(arg)) {
    const parts = arg
      .map((item) => unwrapPrimitive(item))
      .filter((v): v is IfcPropValue => v !== null && v !== '');
    return parts.length > 0 ? parts.join(', ') : null;
  }
  return null;
}

function unwrapString(arg: StepArg | undefined): string {
  const v = unwrapPrimitive(arg);
  return v === null || v === undefined ? '' : String(v).trim();
}

function unwrapNumber(arg: StepArg | undefined): number | null {
  const v = unwrapPrimitive(arg);
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const parsed = Number(v.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

const RELEVANT_STEP_TYPES = new Set([
  'IFCSIUNIT',
  'IFCCONVERSIONBASEDUNIT',
  'IFCMEASUREWITHUNIT',
  'IFCUNITASSIGNMENT',
  'IFCPROJECT',
  'IFCBUILDINGSTOREY',
  'IFCRELCONTAINEDINSPATIALSTRUCTURE',
  'IFCRELDEFINESBYPROPERTIES',
  'IFCRELDEFINESBYTYPE',
  'IFCELEMENTQUANTITY',
  'IFCPHYSICALCOMPLEXQUANTITY',
  'IFCQUANTITYLENGTH',
  'IFCQUANTITYAREA',
  'IFCQUANTITYVOLUME',
  'IFCQUANTITYCOUNT',
  'IFCQUANTITYWEIGHT',
  'IFCQUANTITYTIME',
  'IFCPROPERTYSET',
  'IFCPROPERTYSINGLEVALUE',
  'IFCPROPERTYENUMERATEDVALUE',
  'IFCPROPERTYBOUNDEDVALUE',
  'IFCPROPERTYLISTVALUE',
  // Product entities & types
  'IFCWALL',
  'IFCWALLSTANDARDCASE',
  'IFCCURTAINWALL',
  'IFCSLAB',
  'IFCSLABSTANDARDCASE',
  'IFCSLABELEMENTEDCASE',
  'IFCROOF',
  'IFCCOLUMN',
  'IFCCOLUMNSTANDARDCASE',
  'IFCBEAM',
  'IFCBEAMSTANDARDCASE',
  'IFCDOOR',
  'IFCDOORSTANDARDCASE',
  'IFCWINDOW',
  'IFCWINDOWSTANDARDCASE',
  'IFCOPENINGELEMENT',
  'IFCSTAIR',
  'IFCSTAIRFLIGHT',
  'IFCRAMP',
  'IFCRAILING',
  'IFCCOVERING',
  'IFCPLATE',
  'IFCMEMBER',
  'IFCFOOTING',
  'IFCFURNISHINGELEMENT',
  'IFCFURNITURE',
  'IFCSANITARYTERMINAL',
  'IFCPIPESEGMENT',
  'IFCDUCTSEGMENT',
  'IFCCABLECARRIERSEGMENT',
  'IFCFLOWTERMINAL',
  'IFCSPACE',
  'IFCBUILDINGELEMENTPROXY',
]);

function isRelevantTypeEntity(typeName: string): boolean {
  return typeName.endsWith('TYPE') || typeName.endsWith('STYLE');
}

/**
 * Memory-safe targeted STEP DATA parser: scans entity headers without materializing
 * millions of geometric vertex/Cartesian point tuples in RAM.
 */
export function parseRelevantStepEntities(ifcContent: string): Map<number, StepEntityRecord> {
  const entities = new Map<number, StepEntityRecord>();
  const dataIdx = ifcContent.indexOf('DATA;');
  const startOffset = dataIdx >= 0 ? dataIdx + 5 : 0;
  const endIdx = ifcContent.indexOf('ENDSEC;', startOffset);
  const stopOffset = endIdx >= 0 ? endIdx : ifcContent.length;

  let pos = startOffset;
  while (pos < stopOffset) {
    const hash = ifcContent.indexOf('#', pos);
    if (hash < 0 || hash >= stopOffset) break;

    let idEnd = hash + 1;
    while (idEnd < stopOffset && ifcContent[idEnd] >= '0' && ifcContent[idEnd] <= '9') idEnd += 1;
    if (idEnd === hash + 1) {
      pos = hash + 1;
      continue;
    }

    let eq = idEnd;
    while (eq < stopOffset && (ifcContent[eq] === ' ' || ifcContent[eq] === '\t')) eq += 1;
    if (ifcContent[eq] !== '=') {
      pos = idEnd;
      continue;
    }

    let typeStart = eq + 1;
    while (typeStart < stopOffset && (ifcContent[typeStart] === ' ' || ifcContent[typeStart] === '\t')) {
      typeStart += 1;
    }
    let typeEnd = typeStart;
    while (
      typeEnd < stopOffset &&
      ((ifcContent[typeEnd] >= 'A' && ifcContent[typeEnd] <= 'Z') ||
        (ifcContent[typeEnd] >= 'a' && ifcContent[typeEnd] <= 'z') ||
        (ifcContent[typeEnd] >= '0' && ifcContent[typeEnd] <= '9') ||
        ifcContent[typeEnd] === '_')
    ) {
      typeEnd += 1;
    }

    const typeName = ifcContent.slice(typeStart, typeEnd).toUpperCase();
    let paren = typeEnd;
    while (paren < stopOffset && (ifcContent[paren] === ' ' || ifcContent[paren] === '\t')) {
      paren += 1;
    }

    if (ifcContent[paren] !== '(') {
      pos = typeEnd + 1;
      continue;
    }

    if (!RELEVANT_STEP_TYPES.has(typeName) && !isRelevantTypeEntity(typeName)) {
      // Skip geometry entity quickly respecting single-quoted strings
      let skip = paren + 1;
      let inStr = false;
      while (skip < stopOffset) {
        const ch = ifcContent[skip];
        if (ch === "'") {
          if (inStr && ifcContent[skip + 1] === "'") {
            skip += 2;
            continue;
          }
          inStr = !inStr;
        } else if (!inStr && ch === ';') {
          skip += 1;
          break;
        }
        skip += 1;
      }
      pos = skip;
      continue;
    }

    const id = Number.parseInt(ifcContent.slice(hash + 1, idEnd), 10);
    const cursor = { pos: paren };
    const args = parseStepArgList(ifcContent, cursor);
    entities.set(id, { id, type: typeName, args });

    const semi = ifcContent.indexOf(';', cursor.pos);
    pos = semi >= 0 ? semi + 1 : cursor.pos;
  }

  return entities;
}

/* ================= NORMALIZATION & UNIT CONVERSION ================= */

const IFC_PREFIX_MULTIPLIERS: Record<string, number> = {
  MILLI: 1e-3,
  CENTI: 1e-2,
  DECI: 1e-1,
  DECA: 10,
  HECTO: 100,
  KILO: 1e3,
};

export function normalizeIfcClassName(rawType: string): string {
  const upper = rawType.toUpperCase().replace(/^IFC/, '').replace(/STANDARDCASE$/, '').replace(/ELEMENTEDCASE$/, '');
  const map: Record<string, string> = {
    WALL: 'IfcWall',
    CURTAINWALL: 'IfcCurtainWall',
    SLAB: 'IfcSlab',
    ROOF: 'IfcRoof',
    COLUMN: 'IfcColumn',
    BEAM: 'IfcBeam',
    DOOR: 'IfcDoor',
    WINDOW: 'IfcWindow',
    OPENINGELEMENT: 'IfcOpeningElement',
    STAIR: 'IfcStair',
    STAIRFLIGHT: 'IfcStairFlight',
    RAMP: 'IfcRamp',
    RAILING: 'IfcRailing',
    COVERING: 'IfcCovering',
    PLATE: 'IfcPlate',
    MEMBER: 'IfcMember',
    FOOTING: 'IfcFooting',
    FURNISHINGELEMENT: 'IfcFurniture',
    FURNITURE: 'IfcFurniture',
    SANITARYTERMINAL: 'IfcSanitaryTerminal',
    PIPESEGMENT: 'IfcPipeSegment',
    DUCTSEGMENT: 'IfcDuctSegment',
    CABLECARRIERSEGMENT: 'IfcCableCarrierSegment',
    FLOWTERMINAL: 'IfcFlowTerminal',
    SPACE: 'IfcSpace',
    BUILDINGELEMENTPROXY: 'IfcBuildingElementProxy',
  };
  return map[upper] || `Ifc${upper.charAt(0).toUpperCase()}${upper.slice(1).toLowerCase()}`;
}

export function detectUnitsFromStepEntities(entities: Map<number, StepEntityRecord>): IfcUnitFactors {
  const factors: IfcUnitFactors = {
    unitDetected: 'unknown',
    lengthToM: 1,
    areaToM2: 1,
    volumeToM3: 1,
    massToKg: 1,
  };

  for (const ent of entities.values()) {
    if (ent.type === 'IFCSIUNIT') {
      const unitType = isStepEnum(ent.args[1]) ? ent.args[1].enum : '';
      const prefix = isStepEnum(ent.args[2]) ? ent.args[2].enum : '';
      const unitName = isStepEnum(ent.args[3]) ? ent.args[3].enum : '';
      const prefixMul = prefix ? (IFC_PREFIX_MULTIPLIERS[prefix] ?? 1) : 1;

      if (unitType === 'LENGTHUNIT' && unitName === 'METRE') {
        factors.lengthToM = prefixMul;
        factors.unitDetected = prefix === 'MILLI' ? 'mm' : 'm';
      } else if (unitType === 'AREAUNIT' && unitName === 'SQUARE_METRE') {
        factors.areaToM2 = prefixMul * prefixMul;
      } else if (unitType === 'VOLUMEUNIT' && unitName === 'CUBIC_METRE') {
        factors.volumeToM3 = prefixMul * prefixMul * prefixMul;
      } else if (unitType === 'MASSUNIT' && unitName === 'GRAM') {
        factors.massToKg = prefixMul / 1000;
      }
    } else if (ent.type === 'IFCCONVERSIONBASEDUNIT') {
      const unitType = isStepEnum(ent.args[1]) ? ent.args[1].enum : '';
      const name = unwrapString(ent.args[2]).toUpperCase();
      if (unitType === 'LENGTHUNIT') {
        if (name.includes('FOOT')) {
          factors.lengthToM = 0.3048;
          factors.unitDetected = 'ft';
        } else if (name.includes('INCH')) {
          factors.lengthToM = 0.0254;
          factors.unitDetected = 'unknown';
        }
      } else if (unitType === 'AREAUNIT' && name.includes('FOOT')) {
        factors.areaToM2 = 0.09290304;
      } else if (unitType === 'VOLUMEUNIT' && name.includes('FOOT')) {
        factors.volumeToM3 = 0.0283168466;
      }
    }
  }

  return factors;
}

function roundQty(val: number): number {
  return Math.round(val * 1000) / 1000;
}

function extractCommonPsetFields(
  propertySets: Record<string, Record<string, IfcPropValue>>
): NonNullable<BimElementQuantity['psets']> {
  const result: NonNullable<BimElementQuantity['psets']> = {};
  for (const [psetName, props] of Object.entries(propertySets)) {
    const isCommon = /common$/i.test(psetName) || psetName.toLowerCase().includes('common');
    for (const [key, val] of Object.entries(props)) {
      const k = key.toLowerCase().replace(/[^a-z0-9]/g, '');
      if ((k === 'isexternal' || k === 'external') && result.isExternal === undefined && isCommon) {
        if (typeof val === 'boolean') result.isExternal = val;
        else if (typeof val === 'string') result.isExternal = /^(true|yes|1|\.t\.)$/i.test(val.trim());
      } else if (k === 'loadbearing' && result.loadBearing === undefined && isCommon) {
        if (typeof val === 'boolean') result.loadBearing = val;
        else if (typeof val === 'string') result.loadBearing = /^(true|yes|1|\.t\.)$/i.test(val.trim());
      } else if (k === 'firerating' && !result.fireRating && val !== '') {
        result.fireRating = String(val).slice(0, 32);
      } else if (k === 'acousticrating' && !result.acousticRating && val !== '') {
        result.acousticRating = String(val).slice(0, 32);
      } else if (k === 'reference' && !result.reference && val !== '') {
        result.reference = String(val).slice(0, 32);
      }
    }
  }
  return result;
}

function collectQuantitiesFromEntity(
  ent: StepEntityRecord,
  entities: Map<number, StepEntityRecord>,
  units: IfcUnitFactors,
  target: Record<string, number>,
  depth = 0
): void {
  if (depth > 4) return;
  const qList = Array.isArray(ent.args[5])
    ? ent.args[5]
    : Array.isArray(ent.args[3])
      ? ent.args[3]
      : [];
  for (const item of qList) {
    if (!isStepRef(item)) continue;
    const qEnt = entities.get(item.ref);
    if (!qEnt) continue;
    if (qEnt.type === 'IFCPHYSICALCOMPLEXQUANTITY') {
      collectQuantitiesFromEntity(qEnt, entities, units, target, depth + 1);
      continue;
    }
    const qName = unwrapString(qEnt.args[0]);
    const rawNum = unwrapNumber(qEnt.args[3]);
    if (!qName || rawNum === null || !Number.isFinite(rawNum)) continue;

    let normalized = rawNum;
    if (qEnt.type === 'IFCQUANTITYLENGTH') {
      normalized = rawNum * units.lengthToM;
    } else if (qEnt.type === 'IFCQUANTITYAREA') {
      // Revit IFC4 Qto areas are normally in m² unless area unit is scaled
      normalized = rawNum * units.areaToM2;
    } else if (qEnt.type === 'IFCQUANTITYVOLUME') {
      normalized = rawNum * units.volumeToM3;
    } else if (qEnt.type === 'IFCQUANTITYWEIGHT') {
      normalized = rawNum * units.massToKg;
    }
    target[qName] = roundQty(normalized);
  }
}

function collectPropertiesFromPset(
  ent: StepEntityRecord,
  entities: Map<number, StepEntityRecord>
): Record<string, IfcPropValue> {
  const props: Record<string, IfcPropValue> = {};
  const list = Array.isArray(ent.args[4]) ? ent.args[4] : [];
  for (const item of list) {
    if (!isStepRef(item)) continue;
    const pEnt = entities.get(item.ref);
    if (!pEnt) continue;
    const pName = unwrapString(pEnt.args[0]);
    if (!pName) continue;
    let val: IfcPropValue | null = null;
    if (pEnt.type === 'IFCPROPERTYSINGLEVALUE') {
      val = unwrapPrimitive(pEnt.args[2]);
    } else if (pEnt.type === 'IFCPROPERTYENUMERATEDVALUE') {
      val = unwrapPrimitive(pEnt.args[2]);
    } else if (pEnt.type === 'IFCPROPERTYLISTVALUE') {
      val = unwrapPrimitive(pEnt.args[2]);
    } else if (pEnt.type === 'IFCPROPERTYBOUNDEDVALUE') {
      val = unwrapPrimitive(pEnt.args[2]) ?? unwrapPrimitive(pEnt.args[3]) ?? unwrapPrimitive(pEnt.args[4]);
    }
    if (val !== null && val !== '') {
      props[pName] = val;
    }
  }
  return props;
}

/* ================= PRIMARY METRIC SELECTION ================= */

export function isQuantityAreaName(name: string): boolean {
  return /area/i.test(name);
}
export function isQuantityVolumeName(name: string): boolean {
  return /volume/i.test(name);
}
export function isQuantityLengthName(name: string): boolean {
  return /length|perimeter|height|width|thickness|depth/i.test(name);
}

/**
 * Infers normalized SI unit label for an IFC quantity or schedule column name.
 * Note: values stored by Jointwork are normalized to m / m² / m³ / kg / EA / h.
 */
export function getQuantityUnitInfo(name: string): { symbol: string; fa: string } {
  const n = name.trim();
  const lower = n.toLowerCase();
  if (/(_mm|\(mm\)|\bmm\b)/.test(lower)) return { symbol: 'mm', fa: 'میلی‌متر' };
  if (/(_cm|\(cm\)|\bcm\b)/.test(lower)) return { symbol: 'cm', fa: 'سانتی‌متر' };
  if (/(_m2|m²|\(m2\))/.test(lower)) return { symbol: 'm²', fa: 'مترمربع' };
  if (/(_m3|m³|\(m3\))/.test(lower)) return { symbol: 'm³', fa: 'مترمکعب' };
  if (/(_kg|\(kg\))/.test(lower)) return { symbol: 'kg', fa: 'کیلوگرم' };
  if (/area/i.test(n)) return { symbol: 'm²', fa: 'مترمربع' };
  if (/volume/i.test(n)) return { symbol: 'm³', fa: 'مترمکعب' };
  if (/length|perimeter|height|width|thickness|depth|elevation|offset/i.test(n)) {
    return { symbol: 'm', fa: 'متر' };
  }
  if (/weight|mass/i.test(n)) return { symbol: 'kg', fa: 'کیلوگرم' };
  if (/^count$|quantitycount|numberof/i.test(n.replace(/\s+/g, ''))) {
    return { symbol: 'EA', fa: 'عدد' };
  }
  if (/^time$|duration/i.test(n)) return { symbol: 'h', fa: 'ساعت' };
  return { symbol: '', fa: '' };
}

/**
 * Appends an explicit unit suffix to CSV export headers when missing (e.g. "Length" -> "Length (m)").
 */
export function formatScheduleHeaderWithUnit(columnName: string): string {
  const col = columnName.trim();
  if (!col) return col;
  // Already carries an explicit unit marker like "(m²)", "_m2", "(mm)", "(kg)", etc.
  if (/(\([^)]*(mm|cm|m2|m²|m3|m³|m|kg|ea|h|متر|عدد|کیلوگرم)[^)]*\)|_(mm|cm|m2|m3|m|kg))$/i.test(col)) {
    return col;
  }
  const unit = getQuantityUnitInfo(col);
  return unit.symbol ? `${col} (${unit.symbol})` : col;
}

export function pickPrimaryIfcQuantity(
  ifcType: string,
  quantities: Record<string, number>
): {
  quantityName: string;
  value: number;
  quantityType: BimElementQuantity['quantityType'];
  originalUnit: string;
  normalizedUnit: string;
} | null {
  const entries = Object.entries(quantities).filter(([, v]) => Number.isFinite(v) && v > 0);
  if (entries.length === 0) return null;

  const lookup = (candidates: string[]): [string, number] | null => {
    for (const c of candidates) {
      const hit = entries.find(([k]) => k.toLowerCase() === c.toLowerCase());
      if (hit) return hit;
    }
    return null;
  };

  const lower = ifcType.toLowerCase();

  // Doors / Windows / Furniture / Proxies stay counted in EA for BOQ rate compatibility
  if (/door|window|opening|furniture|sanitaryterminal/.test(lower)) {
    const countHit = lookup(['Count']);
    if (countHit) {
      return {
        quantityName: countHit[0],
        value: Math.round(countHit[1]),
        quantityType: 'count',
        originalUnit: 'EA',
        normalizedUnit: 'عدد',
      };
    }
    return null;
  }

  if (/column|beam|member|footing/.test(lower)) {
    const vol =
      lookup(['NetVolume', 'GrossVolume', 'Volume']) ||
      entries.find(([k]) => /volume/i.test(k));
    if (vol) {
      return {
        quantityName: vol[0],
        value: roundQty(vol[1]),
        quantityType: 'volume',
        originalUnit: 'm3',
        normalizedUnit: 'مترمکعب',
      };
    }
    const len = lookup(['Length']) || entries.find(([k]) => /^length$/i.test(k));
    if (len) {
      return {
        quantityName: len[0],
        value: roundQty(len[1]),
        quantityType: 'length',
        originalUnit: 'm',
        normalizedUnit: 'مترطول',
      };
    }
  }

  if (/slab|roof|floor|covering|space|plate/.test(lower)) {
    const area =
      lookup(['NetArea', 'GrossArea', 'NetFloorArea', 'GrossFloorArea', 'NetSurfaceArea', 'Area']) ||
      entries.find(([k]) => /area/i.test(k));
    if (area) {
      return {
        quantityName: area[0],
        value: roundQty(area[1]),
        quantityType: 'area',
        originalUnit: 'm2',
        normalizedUnit: 'مترمربع',
      };
    }
    const vol = lookup(['NetVolume', 'GrossVolume', 'Volume']) || entries.find(([k]) => /volume/i.test(k));
    if (vol) {
      return {
        quantityName: vol[0],
        value: roundQty(vol[1]),
        quantityType: 'volume',
        originalUnit: 'm3',
        normalizedUnit: 'مترمکعب',
      };
    }
  }

  if (/railing|pipe|duct|cablecarrier/.test(lower)) {
    const len = lookup(['Length', 'NetLength', 'GrossLength']) || entries.find(([k]) => /length/i.test(k));
    if (len) {
      return {
        quantityName: len[0],
        value: roundQty(len[1]),
        quantityType: 'length',
        originalUnit: 'm',
        normalizedUnit: 'مترطول',
      };
    }
  }

  // Walls, curtain walls, stairs, generic elements: prefer NetSideArea -> GrossSideArea -> Area -> Volume -> Length
  const wallArea =
    lookup(['NetSideArea', 'GrossSideArea', 'NetArea', 'GrossArea', 'NetSurfaceArea', 'Area']) ||
    entries.find(([k]) => /area/i.test(k));
  if (wallArea) {
    return {
      quantityName: wallArea[0],
      value: roundQty(wallArea[1]),
      quantityType: 'area',
      originalUnit: 'm2',
      normalizedUnit: 'مترمربع',
    };
  }

  const fallbackVol = lookup(['NetVolume', 'GrossVolume', 'Volume']) || entries.find(([k]) => /volume/i.test(k));
  if (fallbackVol) {
    return {
      quantityName: fallbackVol[0],
      value: roundQty(fallbackVol[1]),
      quantityType: 'volume',
      originalUnit: 'm3',
      normalizedUnit: 'مترمکعب',
    };
  }

  const fallbackLen = lookup(['Length', 'Perimeter']) || entries.find(([k]) => /length/i.test(k));
  if (fallbackLen) {
    return {
      quantityName: fallbackLen[0],
      value: roundQty(fallbackLen[1]),
      quantityType: 'length',
      originalUnit: 'm',
      normalizedUnit: 'مترطول',
    };
  }

  const fallbackCount = lookup(['Count']);
  if (fallbackCount) {
    return {
      quantityName: fallbackCount[0],
      value: Math.round(fallbackCount[1]),
      quantityType: 'count',
      originalUnit: 'EA',
      normalizedUnit: 'عدد',
    };
  }

  return null;
}

/* ================= SCHEDULE RECONSTRUCTION FROM IFC PROPERTY SETS ================= */

function isStandardCommonOrQtoPset(psetName: string): boolean {
  const n = psetName.trim();
  if (/^Qto_/i.test(n)) return true;
  if (/^Pset_.*Common$/i.test(n)) return true;
  return false;
}

export function isLikelyRevitSchedulePset(psetName: string): boolean {
  const n = psetName.trim();
  if (isStandardCommonOrQtoPset(n)) return false;
  if (/schedule|takeoff|boq|table|جدول|متره/i.test(n)) return true;
  return !/^Pset_/i.test(n);
}

/**
 * Builds tabular BimExtractedSchedule records from element property sets.
 * Prioritizes Revit's "Export schedules as property sets" PSets and also exposes
 * any custom/grouped property sets so zero exported schedule data is dropped.
 */
export function buildSchedulesFromElementPropertySets(
  elements: Array<{
    globalId: string;
    name: string;
    ifcType: string;
    storey: string;
    ifcPropertySets?: Record<string, Record<string, IfcPropValue>>;
  }>
): BimExtractedSchedule[] {
  const byPsetName = new Map<
    string,
    { columns: Set<string>; rows: BimExtractedScheduleRow[] }
  >();

  for (const el of elements) {
    const psets = el.ifcPropertySets;
    if (!psets) continue;
    for (const [rawName, props] of Object.entries(psets)) {
      const psetName = rawName.trim();
      if (!psetName || isStandardCommonOrQtoPset(psetName)) continue;
      const entries = Object.entries(props).filter(([, v]) => v !== '' && v !== undefined && v !== null);
      if (entries.length === 0) continue;

      let bucket = byPsetName.get(psetName);
      if (!bucket) {
        bucket = { columns: new Set<string>(['نام المان', 'دسته', 'طبقه']), rows: [] };
        byPsetName.set(psetName, bucket);
      }

      const values: Record<string, IfcPropValue> = {
        'نام المان': el.name,
        'دسته': el.ifcType,
        'طبقه': el.storey,
      };
      for (const [k, v] of entries) {
        bucket.columns.add(k);
        values[k] = v;
      }
      bucket.rows.push({
        globalId: el.globalId,
        elementName: el.name,
        values,
      });
    }
  }

  const schedules: BimExtractedSchedule[] = [];
  const sortedNames = Array.from(byPsetName.keys()).sort((a, b) => {
    const aSched = isLikelyRevitSchedulePset(a) ? 0 : 1;
    const bSched = isLikelyRevitSchedulePset(b) ? 0 : 1;
    if (aSched !== bSched) return aSched - bSched;
    return a.localeCompare(b);
  });

  for (const name of sortedNames.slice(0, 40)) {
    const bucket = byPsetName.get(name)!;
    const safeId = `sch_ifc_${name.replace(/[^a-zA-Z0-9_\u0600-\u06FF]+/g, '_').slice(0, 40)}_${schedules.length}`;
    schedules.push({
      id: safeId,
      name,
      source: 'ifc_pset',
      columns: Array.from(bucket.columns).slice(0, 40),
      rows: bucket.rows.slice(0, 500),
    });
  }

  return schedules;
}

/* ================= FULL STEP SEMANTICS GRAPH EXTRACTION ================= */

export function extractIfcSemanticsFromText(ifcContent: string): IfcTextSemanticsResult {
  const schemaMatch = ifcContent.match(/FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i);
  const schemaVersion = schemaMatch?.[1] || 'IFC4';

  const entities = parseRelevantStepEntities(ifcContent);
  const units = detectUnitsFromStepEntities(entities);

  // Storeys & spatial containment
  const storeyById = new Map<number, { expressId: number; name: string; elevationM: number }>();
  for (const ent of entities.values()) {
    if (ent.type === 'IFCBUILDINGSTOREY') {
      const name = unwrapString(ent.args[2]) || unwrapString(ent.args[7]) || `Storey #${ent.id}`;
      const rawElev = unwrapNumber(ent.args[9]);
      const elevationM = rawElev !== null ? roundQty(rawElev * units.lengthToM) : 0;
      storeyById.set(ent.id, { expressId: ent.id, name, elevationM });
    }
  }

  const productToStorey = new Map<number, { name: string; elevationM: number }>();
  for (const ent of entities.values()) {
    if (ent.type !== 'IFCRELCONTAINEDINSPATIALSTRUCTURE') continue;
    const relating = ent.args[5];
    if (!isStepRef(relating)) continue;
    const st = storeyById.get(relating.ref);
    if (!st) continue;
    const relatedList = Array.isArray(ent.args[4]) ? ent.args[4] : [];
    for (const rel of relatedList) {
      if (isStepRef(rel)) {
        productToStorey.set(rel.ref, { name: st.name, elevationM: st.elevationM });
      }
    }
  }

  // Pre-parse all IfcElementQuantity and IfcPropertySet entities by expressId
  const qtoDefs = new Map<number, { name: string; values: Record<string, number> }>();
  const psetDefs = new Map<number, { name: string; values: Record<string, IfcPropValue> }>();

  for (const ent of entities.values()) {
    if (ent.type === 'IFCELEMENTQUANTITY') {
      const name = unwrapString(ent.args[2]) || 'BaseQuantities';
      const values: Record<string, number> = {};
      collectQuantitiesFromEntity(ent, entities, units, values);
      if (Object.keys(values).length > 0) {
        qtoDefs.set(ent.id, { name, values });
      }
    } else if (ent.type === 'IFCPROPERTYSET') {
      const name = unwrapString(ent.args[2]);
      if (!name) continue;
      const values = collectPropertiesFromPset(ent, entities);
      if (Object.keys(values).length > 0) {
        psetDefs.set(ent.id, { name, values });
      }
    }
  }

  // Build product semantics map
  const semanticsByExpressId = new Map<number, IfcProductSemantics>();
  const ensureSemantics = (expressId: number): IfcProductSemantics | null => {
    const existing = semanticsByExpressId.get(expressId);
    if (existing) return existing;
    const ent = entities.get(expressId);
    if (!ent) return null;
    if (
      !RELEVANT_STEP_TYPES.has(ent.type) ||
      ent.type.startsWith('IFCREL') ||
      ent.type.startsWith('IFCPROPERTY') ||
      ent.type.startsWith('IFCQUANTITY') ||
      ent.type.startsWith('IFCSI') ||
      ent.type.startsWith('IFCCONVERSION') ||
      ent.type === 'IFCELEMENTQUANTITY' ||
      ent.type === 'IFCBUILDINGSTOREY' ||
      ent.type === 'IFCPROJECT' ||
      ent.type === 'IFCUNITASSIGNMENT' ||
      ent.type === 'IFCMEASUREWITHUNIT'
    ) {
      return null;
    }
    const storeyInfo = productToStorey.get(expressId);
    const sem: IfcProductSemantics = {
      expressId,
      globalId: unwrapString(ent.args[0]) || `GID_${expressId}`,
      ifcType: normalizeIfcClassName(ent.type),
      name: unwrapString(ent.args[2]) || `${normalizeIfcClassName(ent.type)} #${expressId}`,
      storey: storeyInfo?.name,
      storeyElevationM: storeyInfo?.elevationM,
      quantities: {},
      propertySets: {},
      psets: {},
    };
    semanticsByExpressId.set(expressId, sem);
    return sem;
  };

  // Pre-seed all discovered product entities
  for (const id of entities.keys()) {
    ensureSemantics(id);
  }

  const mergePropDefInto = (target: IfcProductSemantics, defId: number) => {
    const qto = qtoDefs.get(defId);
    if (qto) {
      if (!target.quantitySetName || /basequantities/i.test(qto.name)) {
        target.quantitySetName = qto.name;
      }
      for (const [k, v] of Object.entries(qto.values)) {
        target.quantities[k] = v;
      }
      return;
    }
    const pset = psetDefs.get(defId);
    if (pset) {
      target.propertySets[pset.name] = {
        ...(target.propertySets[pset.name] || {}),
        ...pset.values,
      };
    }
  };

  // 1. Follow IFCRELDEFINESBYTYPE first so instance-level properties override type-level defaults
  for (const ent of entities.values()) {
    if (ent.type !== 'IFCRELDEFINESBYTYPE') continue;
    const typeRef = ent.args[5];
    if (!isStepRef(typeRef)) continue;
    const typeEnt = entities.get(typeRef.ref);
    if (!typeEnt) continue;
    const typeName = unwrapString(typeEnt.args[2]);
    // HasPropertySets is typically arg index 5 on IfcTypeObject
    const hasPsets = Array.isArray(typeEnt.args[5]) ? typeEnt.args[5] : [];
    const relatedList = Array.isArray(ent.args[4]) ? ent.args[4] : [];
    for (const rel of relatedList) {
      if (!isStepRef(rel)) continue;
      const sem = ensureSemantics(rel.ref);
      if (!sem) continue;
      if (typeName && !sem.ifcTypeName) sem.ifcTypeName = typeName;
      for (const pRef of hasPsets) {
        if (isStepRef(pRef)) mergePropDefInto(sem, pRef.ref);
      }
    }
  }

  // 2. Follow IFCRELDEFINESBYPROPERTIES (IsDefinedBy -> IfcElementQuantity / IfcPropertySet)
  for (const ent of entities.values()) {
    if (ent.type !== 'IFCRELDEFINESBYPROPERTIES') continue;
    const defRef = ent.args[5];
    if (!isStepRef(defRef)) continue;
    const relatedList = Array.isArray(ent.args[4]) ? ent.args[4] : [];
    for (const rel of relatedList) {
      if (!isStepRef(rel)) continue;
      const sem = ensureSemantics(rel.ref);
      if (!sem) continue;
      mergePropDefInto(sem, defRef.ref);
    }
  }

  // Populate common pset summary fields
  let hasAnyQto = false;
  let hasAnyPset = false;
  for (const sem of semanticsByExpressId.values()) {
    if (Object.keys(sem.quantities).length > 0) hasAnyQto = true;
    if (Object.keys(sem.propertySets).length > 0) {
      hasAnyPset = true;
      sem.psets = extractCommonPsetFields(sem.propertySets);
    }
  }

  const schedules = buildSchedulesFromElementPropertySets(
    Array.from(semanticsByExpressId.values()).map((s) => ({
      globalId: s.globalId,
      name: s.name,
      ifcType: s.ifcType,
      storey: s.storey || 'طبقه همکف',
      ifcPropertySets: s.propertySets,
    }))
  );

  return {
    schemaVersion,
    units,
    storeys: Array.from(storeyById.values()).sort((a, b) => a.elevationM - b.elevationM),
    semanticsByExpressId,
    hasExplicitQuantities: hasAnyQto || qtoDefs.size > 0,
    hasPropertySets: hasAnyPset || psetDefs.size > 0,
    quantitySetCount: qtoDefs.size,
    propertySetCount: psetDefs.size,
    schedules,
  };
}

/* ================= PER-CATEGORY TAKEOFF SUMMARY ================= */

const CATEGORY_LABELS_FA: Record<string, string> = {
  IfcWall: 'دیوار',
  IfcCurtainWall: 'دیوار پرده‌ای (Curtain Wall)',
  IfcSlab: 'دال / کف',
  IfcRoof: 'بام / سقف شیب‌دار',
  IfcColumn: 'ستون',
  IfcBeam: 'تیر',
  IfcFooting: 'فونداسیون',
  IfcDoor: 'درب',
  IfcWindow: 'پنجره',
  IfcStair: 'پله',
  IfcStairFlight: 'رمپ / بازوی پله',
  IfcRailing: 'نرده',
  IfcCovering: 'نازک‌کاری / سقف کاذب',
  IfcPlate: 'صفحه / پنل',
  IfcMember: 'عضو سازه‌ای فرعی',
  IfcFurniture: 'مبلمان / تجهیزات',
  IfcSanitaryTerminal: 'تجهیزات بهداشتی',
  IfcPipeSegment: 'لوله‌کشی',
  IfcDuctSegment: 'کانال‌کشی',
  IfcCableCarrierSegment: 'سینی کابل',
  IfcFlowTerminal: 'پایانه تأسیساتی',
  IfcSpace: 'فضا / اتاق',
  IfcBuildingElementProxy: 'المان عمومی (Proxy)',
};

export function buildCategoryTakeoffSummary(
  elements: BimElementQuantity[]
): CategoryTakeoffSummaryRow[] {
  const byCat = new Map<
    string,
    CategoryTakeoffSummaryRow & { typeCounts: Map<string, number> }
  >();

  for (const el of elements) {
    const cat = el.ifcType || 'IfcBuildingElementProxy';
    let row = byCat.get(cat);
    if (!row) {
      row = {
        category: cat,
        labelFa: CATEGORY_LABELS_FA[cat] || cat,
        elementCount: 0,
        qtoElementCount: 0,
        totalAreaM2: 0,
        totalVolumeM3: 0,
        totalLengthM: 0,
        totalWeightKg: 0,
        totalCount: 0,
        types: [],
        typeCounts: new Map<string, number>(),
      };
      byCat.set(cat, row);
    }

    row.elementCount += 1;
    const typeLabel = el.ifcTypeName || el.typeCode || el.material || el.name;
    if (typeLabel) {
      row.typeCounts.set(typeLabel, (row.typeCounts.get(typeLabel) || 0) + 1);
    }

    const q = el.ifcQuantities || {};
    const hasQto =
      el.ifcExportedValue !== undefined ||
      Object.keys(q).length > 0 ||
      el.source === 'ifc_model';
    if (hasQto) row.qtoElementCount += 1;

    // Area: prefer explicit Net/Gross Side or Floor Area, else element value if unit is area
    const areaVal =
      q.NetSideArea ??
      q.NetArea ??
      q.NetFloorArea ??
      q.GrossSideArea ??
      q.GrossArea ??
      q.GrossFloorArea ??
      q.Area ??
      (el.quantityType === 'area' && !el.missingQuantity ? el.value : 0);
    if (Number.isFinite(areaVal) && areaVal > 0) {
      row.totalAreaM2 = roundQty(row.totalAreaM2 + areaVal);
    }

    // Volume: prefer NetVolume -> GrossVolume -> Volume, else element value if unit is volume
    const volVal =
      q.NetVolume ??
      q.GrossVolume ??
      q.Volume ??
      (el.quantityType === 'volume' && !el.missingQuantity ? el.value : 0);
    if (Number.isFinite(volVal) && volVal > 0) {
      row.totalVolumeM3 = roundQty(row.totalVolumeM3 + volVal);
    }

    // Length
    const lenVal =
      q.Length ??
      q.NetLength ??
      q.GrossLength ??
      (el.quantityType === 'length' && !el.missingQuantity ? el.value : 0);
    if (Number.isFinite(lenVal) && lenVal > 0) {
      row.totalLengthM = roundQty(row.totalLengthM + lenVal);
    }

    // Weight
    const weightVal = q.NetWeight ?? q.GrossWeight ?? q.Weight ?? 0;
    if (Number.isFinite(weightVal) && weightVal > 0) {
      row.totalWeightKg = roundQty(row.totalWeightKg + weightVal);
    }

    if (el.quantityType === 'count' || /door|window|furniture|sanitary|terminal/i.test(cat)) {
      row.totalCount += el.quantityType === 'count' && !el.missingQuantity ? Math.max(1, Math.round(el.value)) : 1;
    }
  }

  return Array.from(byCat.values())
    .map(({ typeCounts, ...rest }) => ({
      ...rest,
      types: Array.from(typeCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([name, count]) => ({ name, count })),
    }))
    .sort((a, b) => b.elementCount - a.elementCount);
}

/* ================= REVIT SHEETS.JSON MANIFEST PARSER ================= */

export function parseSheetsManifestJson(rawJson: string): {
  sheets: ParsedSheetManifestItem[];
  warnings: string[];
} {
  const warnings: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.replace(/^\uFEFF/, ''));
  } catch {
    return { sheets: [], warnings: ['ساختار JSON فایل sheets.json معتبر نیست.'] };
  }

  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { sheets?: unknown }).sheets)
      ? ((parsed as { sheets: unknown[] }).sheets)
      : null;

  if (!list) {
    return { sheets: [], warnings: ['فایل sheets.json باید دارای آرایه "sheets" باشد.'] };
  }

  const sheets: ParsedSheetManifestItem[] = [];
  list.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const obj = entry as Record<string, unknown>;
    const rawName = String(obj.name || obj.title || '').trim();
    const rawCode = String(obj.code || obj.number || '').trim();
    const rawFile = String(obj.file || obj.fileName || '').trim();
    if (!rawFile && !rawName && !rawCode) {
      warnings.push(`ردیف ${idx + 1} در sheets.json فاقد نام و نام فایل است.`);
      return;
    }

    // Derive code from "A-101 - Floor Plan" if code wasn't explicitly set
    let code = rawCode;
    let title = String(obj.title || rawName || rawFile).trim();
    if (!code && rawName) {
      const m = rawName.match(/^([A-Za-z]{1,4}[-.\s]?\d{2,4}[A-Za-z]?)\s*[-–—:]\s*(.+)$/);
      if (m) {
        code = m[1].trim();
        title = m[2].trim();
      } else {
        code = `SH-${String(idx + 1).padStart(2, '0')}`;
      }
    }
    if (!code) code = `SH-${String(idx + 1).padStart(2, '0')}`;

    sheets.push({
      code: code.slice(0, 32),
      title: (title || code).slice(0, 140),
      file: rawFile.slice(0, 200),
      discipline: String(obj.discipline || 'Architecture').trim().slice(0, 60),
      scale: String(obj.scale || '—').trim().slice(0, 32),
      linkedView: obj.linkedView ? String(obj.linkedView).trim().slice(0, 80) : undefined,
      notes: obj.notes ? String(obj.notes).trim().slice(0, 200) : undefined,
    });
  });

  return { sheets, warnings };
}

export function detectSheetSourceByFileName(
  fileName: string
): BimDrawingSheet['source'] {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'attached_pdf';
  if (lower.endsWith('.dwg')) return 'attached_dwg';
  if (lower.endsWith('.dxf')) return 'attached_dxf';
  return 'attached_image';
}

/* ================= RFC-4180 CSV PARSER (FOR REVIT SCHEDULE CSV EXPORTS) ================= */

export function parseCsvMatrix(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
  if (!cleaned.trim()) return [];
  // Detect delimiter (comma vs semicolon vs tab) from first non-empty line
  const firstLine = cleaned.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const delim = tabCount > commaCount && tabCount > semiCount ? '\t' : semiCount > commaCount ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && cleaned[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}
