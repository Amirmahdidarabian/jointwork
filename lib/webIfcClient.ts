'use client';

import type { BimElementQuantity, BimExtractedSchedule, BimStoryLevel } from './types';
import { computeElementTakeoffValue } from './bim';
import {
  buildSchedulesFromElementPropertySets,
  decodeStepString,
  pickPrimaryIfcQuantity,
  REVIT_NO_QUANTITIES_WARNING,
  type IfcPropValue,
  type IfcUnitFactors,
} from './ifcSemantics';

export interface LiveIfcMeshPayload {
  expressId: number;
  baseElevationMm?: number;
  importedStories?: BimStoryLevel[];
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  color: [number, number, number, number];
  ifcType?: string;
}

export interface WebIfcParseResult {
  schemaVersion: string;
  unitDetected: IfcUnitFactors['unitDetected'];
  elements: BimElementQuantity[];
  meshes: LiveIfcMeshPayload[];
  schedules: BimExtractedSchedule[];
  stories: BimStoryLevel[];
  scaleFactor: number;
  hasExplicitQuantities: boolean;
  hasPropertySets: boolean;
  warnings: string[];
}

function transformPoint(
  m: ArrayLike<number>,
  x: number,
  y: number,
  z: number
): [number, number, number] {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

function transformNormal(
  m: ArrayLike<number>,
  nx: number,
  ny: number,
  nz: number
): [number, number, number] {
  const tx = m[0] * nx + m[4] * ny + m[8] * nz;
  const ty = m[1] * nx + m[5] * ny + m[9] * nz;
  const tz = m[2] * nx + m[6] * ny + m[10] * nz;
  const len = Math.hypot(tx, ty, tz) || 1;
  return [tx / len, ty / len, tz / len];
}

const IFC_PRODUCT_CODES = [
  { key: 'IFCWALLSTANDARDCASE', label: 'IfcWall' },
  { key: 'IFCWALL', label: 'IfcWall' },
  { key: 'IFCCURTAINWALL', label: 'IfcCurtainWall' },
  { key: 'IFCSLAB', label: 'IfcSlab' },
  { key: 'IFCSLABSTANDARDCASE', label: 'IfcSlab' },
  { key: 'IFCCOLUMN', label: 'IfcColumn' },
  { key: 'IFCCOLUMNSTANDARDCASE', label: 'IfcColumn' },
  { key: 'IFCBEAM', label: 'IfcBeam' },
  { key: 'IFCBEAMSTANDARDCASE', label: 'IfcBeam' },
  { key: 'IFCFOOTING', label: 'IfcFooting' },
  { key: 'IFCDOOR', label: 'IfcDoor' },
  { key: 'IFCDOORSTANDARDCASE', label: 'IfcDoor' },
  { key: 'IFCWINDOW', label: 'IfcWindow' },
  { key: 'IFCWINDOWSTANDARDCASE', label: 'IfcWindow' },
  { key: 'IFCROOF', label: 'IfcRoof' },
  { key: 'IFCSTAIR', label: 'IfcStair' },
  { key: 'IFCSTAIRFLIGHT', label: 'IfcStairFlight' },
  { key: 'IFCRAMP', label: 'IfcRamp' },
  { key: 'IFCPLATE', label: 'IfcPlate' },
  { key: 'IFCMEMBER', label: 'IfcMember' },
  { key: 'IFCFURNISHINGELEMENT', label: 'IfcFurniture' },
  { key: 'IFCFURNITURE', label: 'IfcFurniture' },
  { key: 'IFCSANITARYTERMINAL', label: 'IfcSanitaryTerminal' },
  { key: 'IFCPIPESEGMENT', label: 'IfcPipeSegment' },
  { key: 'IFCDUCTSEGMENT', label: 'IfcDuctSegment' },
  { key: 'IFCCABLECARRIERSEGMENT', label: 'IfcCableCarrierSegment' },
  { key: 'IFCFLOWTERMINAL', label: 'IfcFlowTerminal' },
  { key: 'IFCBUILDINGELEMENTPROXY', label: 'IfcBuildingElementProxy' },
  { key: 'IFCCOVERING', label: 'IfcCovering' },
  { key: 'IFCRAILING', label: 'IfcRailing' },
  { key: 'IFCSPACE', label: 'IfcSpace' },
] as const;

const PREFIX_MUL: Record<string, number> = {
  MILLI: 1e-3,
  CENTI: 1e-2,
  DECI: 1e-1,
  DECA: 10,
  HECTO: 100,
  KILO: 1e3,
};

function getRefId(node: unknown): number | null {
  if (!node || typeof node !== 'object') return null;
  const obj = node as { type?: number; value?: unknown; expressID?: number };
  if (typeof obj.expressID === 'number' && Number.isFinite(obj.expressID)) return obj.expressID;
  if (typeof obj.value === 'number' && Number.isFinite(obj.value) && obj.type === 5) return obj.value;
  if (typeof obj.value === 'number' && Number.isFinite(obj.value) && obj.type === undefined) return obj.value;
  return null;
}

function unwrapWebIfcValue(node: unknown): IfcPropValue | null {
  if (node === null || node === undefined) return null;
  if (typeof node === 'string') return decodeStepString(node);
  if (typeof node === 'number') return Number.isFinite(node) ? node : null;
  if (typeof node === 'boolean') return node;
  if (Array.isArray(node)) {
    const items = node
      .map((item) => unwrapWebIfcValue(item))
      .filter((v): v is IfcPropValue => v !== null && v !== '');
    return items.length > 0 ? items.join(', ') : null;
  }
  if (typeof node === 'object') {
    const obj = node as { value?: unknown; type?: number; name?: string };
    if (obj.value === 'T' || obj.value === 'TRUE') return true;
    if (obj.value === 'F' || obj.value === 'FALSE') return false;
    if (obj.value === 'UNKNOWN' || obj.value === 'UNSET') return null;
    if (obj.value !== undefined) return unwrapWebIfcValue(obj.value);
  }
  return null;
}

function unwrapString(node: unknown): string {
  const v = unwrapWebIfcValue(node);
  return v === null ? '' : String(v).trim();
}

function unwrapNumber(node: unknown): number | null {
  const v = unwrapWebIfcValue(node);
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const n = Number(v.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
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

export async function parseIfcInBrowserWithWebIfc(file: File): Promise<WebIfcParseResult> {
  const buffer = new Uint8Array(await file.arrayBuffer());
  return parseIfcBufferWithWebIfc(buffer);
}

export async function parseIfcBufferWithWebIfc(
  buffer: Uint8Array,
  wasmPath = '/wasm/'
): Promise<WebIfcParseResult> {
  const warnings: string[] = [];
  const webIfc = await import('web-ifc');
  const ifcApi = new webIfc.IfcAPI();
  if (wasmPath) {
    ifcApi.SetWasmPath(wasmPath, true);
  }
  await ifcApi.Init();

  const modelID = ifcApi.OpenModel(buffer, {
    COORDINATE_TO_ORIGIN: true,
  });

  try {
    let schemaVersion = 'IFC4';
    try {
      const schema = ifcApi.GetModelSchema(modelID);
      if (schema) schemaVersion = String(schema);
    } catch {
      // default IFC4
    }

    const webIfcRecord = webIfc as unknown as Record<string, number>;

    // Only units from IfcProject.UnitsInContext apply globally. Property units may differ.
    const projectUnits = new Set<number>();
    const projectIds = ifcApi.GetLineIDsWithType(modelID,webIfcRecord.IFCPROJECT);
    if (projectIds.size()) {
      const project=ifcApi.GetLine(modelID,projectIds.get(0),false);
      if (project?.UnitsInContext?.value) {
        const assignment=ifcApi.GetLine(modelID,project.UnitsInContext.value,false);
        for (const ref of assignment?.Units || []) projectUnits.add(ref.value);
      }
    }
    // 1. Detect declared IFC units (length, area, volume, mass)
    const units: IfcUnitFactors = {
      unitDetected: 'unknown',
      lengthToM: 1,
      areaToM2: 1,
      volumeToM3: 1,
      massToKg: 1,
    };
    try {
      if (webIfcRecord.IFCSIUNIT) {
        const siIds = ifcApi.GetLineIDsWithType(modelID, webIfcRecord.IFCSIUNIT);
        for (let i = 0; i < siIds.size(); i++) {
          if (projectUnits.size && !projectUnits.has(siIds.get(i))) continue;
          const line = ifcApi.GetLine(modelID, siIds.get(i), false) as {
            UnitType?: { value?: string };
            Prefix?: { value?: string };
            Name?: { value?: string };
          };
          const unitType = String(line?.UnitType?.value || '').toUpperCase();
          const prefix = String(line?.Prefix?.value || '').toUpperCase();
          const name = String(line?.Name?.value || '').toUpperCase();
          const mul = prefix ? (PREFIX_MUL[prefix] ?? 1) : 1;
          if (unitType === 'LENGTHUNIT' && name === 'METRE') {
            units.lengthToM = mul;
            units.unitDetected = prefix === 'MILLI' ? 'mm' : 'm';
          } else if (unitType === 'AREAUNIT' && name === 'SQUARE_METRE') {
            units.areaToM2 = mul * mul;
          } else if (unitType === 'VOLUMEUNIT' && name === 'CUBIC_METRE') {
            units.volumeToM3 = mul * mul * mul;
          } else if (unitType === 'MASSUNIT' && name === 'GRAM') {
            units.massToKg = mul / 1000;
          }
        }
      }
      if (webIfcRecord.IFCCONVERSIONBASEDUNIT) {
        const cbIds = ifcApi.GetLineIDsWithType(modelID, webIfcRecord.IFCCONVERSIONBASEDUNIT);
        for (let i = 0; i < cbIds.size(); i++) {
          if (projectUnits.size && !projectUnits.has(cbIds.get(i))) continue;
          const line = ifcApi.GetLine(modelID, cbIds.get(i), false) as {
            UnitType?: { value?: string };
            Name?: { value?: string };
          };
          const unitType = String(line?.UnitType?.value || '').toUpperCase();
          const name = unwrapString(line?.Name).toUpperCase();
          if (unitType === 'LENGTHUNIT' && name.includes('FOOT')) {
            units.lengthToM = 0.3048;
            units.unitDetected = 'ft';
          } else if (unitType === 'AREAUNIT' && name.includes('FOOT')) {
            units.areaToM2 = 0.09290304;
          } else if (unitType === 'VOLUMEUNIT' && name.includes('FOOT')) {
            units.volumeToM3 = 0.0283168466;
          }
        }
      }
    } catch {
      // keep default unit factors
    }

    // 2. Build expressId -> metadata map for Revit/IFC architectural, structural, and MEP elements
    const metaByExpressId = new Map<
      number,
      { globalId: string; name: string; ifcType: string; storey?: string; ifcTypeName?: string }
    >();

    for (const def of IFC_PRODUCT_CODES) {
      const typeCode = webIfcRecord[def.key];
      if (!typeCode) continue;
      try {
        const ids = ifcApi.GetLineIDsWithType(modelID, typeCode);
        const count = Math.min(ids.size(), 3000);
        for (let i = 0; i < count; i++) {
          const expressId = ids.get(i);
          try {
            const line = ifcApi.GetLine(modelID, expressId, false) as {
              GlobalId?: unknown;
              Name?: unknown;
              ObjectType?: unknown;
            };
            const globalId = unwrapString(line?.GlobalId) || `IFC_${expressId}`;
            const name = unwrapString(line?.Name) || `${def.label} #${expressId}`;
            const objType = unwrapString(line?.ObjectType);
            metaByExpressId.set(expressId, {
              globalId,
              name,
              ifcType: def.label,
              ifcTypeName: objType || undefined,
            });
          } catch {
            metaByExpressId.set(expressId, {
              globalId: `IFC_${expressId}`,
              name: `${def.label} #${expressId}`,
              ifcType: def.label,
            });
          }
        }
      } catch {
        // ignore missing entity class
      }
    }

    // 3. Extract IFCBUILDINGSTOREY and map products via IFCRELCONTAINEDINSPATIALSTRUCTURE
    const storeyById = new Map<number, { name: string; elevationM: number }>();
    try {
      if (webIfcRecord.IFCBUILDINGSTOREY) {
        const stIds = ifcApi.GetLineIDsWithType(modelID, webIfcRecord.IFCBUILDINGSTOREY);
        for (let i = 0; i < stIds.size(); i++) {
          const sid = stIds.get(i);
          const line = ifcApi.GetLine(modelID, sid, false) as {
            Name?: unknown;
            LongName?: unknown;
            Elevation?: unknown;
          };
          const name = unwrapString(line?.Name) || unwrapString(line?.LongName) || `Storey #${sid}`;
          const elevRaw = unwrapNumber(line?.Elevation);
          storeyById.set(sid, {
            name,
            elevationM: elevRaw !== null ? roundQty(elevRaw * units.lengthToM) : 0,
          });
        }
      }
      if (webIfcRecord.IFCRELCONTAINEDINSPATIALSTRUCTURE) {
        const relIds = ifcApi.GetLineIDsWithType(modelID, webIfcRecord.IFCRELCONTAINEDINSPATIALSTRUCTURE);
        for (let i = 0; i < relIds.size(); i++) {
          const rel = ifcApi.GetLine(modelID, relIds.get(i), false) as {
            RelatingStructure?: unknown;
            RelatedElements?: unknown[];
          };
          const sid = getRefId(rel?.RelatingStructure);
          const st = sid !== null ? storeyById.get(sid) : undefined;
          if (!st || !Array.isArray(rel?.RelatedElements)) continue;
          for (const item of rel.RelatedElements) {
            const eid = getRefId(item);
            if (eid === null) continue;
            const meta = metaByExpressId.get(eid);
            if (meta) meta.storey = st.name;
          }
        }
      }
    } catch {
      // ignore missing spatial relations
    }

    // 4. Read IfcElementQuantity (BaseQuantities) & IfcPropertySet via IsDefinedBy / IfcRelDefinesByProperties + IfcRelDefinesByType
    const quantitiesByExpressId = new Map<number, { setName: string; values: Record<string, number> }>();
    const propertySetsByExpressId = new Map<number, Record<string, Record<string, IfcPropValue>>>();
    const qtoCache = new Map<number, { name: string; values: Record<string, number> } | null>();
    const psetCache = new Map<number, { name: string; values: Record<string, IfcPropValue> } | null>();

    const readQuantityList = (rawQuantities: unknown[], target: Record<string, number>, depth = 0) => {
      if (depth > 4) return;
      for (const qRef of rawQuantities) {
        const qid = getRefId(qRef);
        const qLine =
          qid !== null
            ? (ifcApi.GetLine(modelID, qid, false) as Record<string, unknown> | null)
            : qRef && typeof qRef === 'object'
              ? (qRef as Record<string, unknown>)
              : null;
        if (!qLine) continue;

        if (Array.isArray(qLine.HasQuantities)) {
          readQuantityList(qLine.HasQuantities, target, depth + 1);
          continue;
        }
        const qName = unwrapString(qLine.Name);
        if (!qName) continue;

        if (qLine.AreaValue !== undefined) {
          const n = unwrapNumber(qLine.AreaValue);
          if (n !== null && Number.isFinite(n)) target[qName] = roundQty(n * units.areaToM2);
        } else if (qLine.VolumeValue !== undefined) {
          const n = unwrapNumber(qLine.VolumeValue);
          if (n !== null && Number.isFinite(n)) target[qName] = roundQty(n * units.volumeToM3);
        } else if (qLine.LengthValue !== undefined) {
          const n = unwrapNumber(qLine.LengthValue);
          if (n !== null && Number.isFinite(n)) target[qName] = roundQty(n * units.lengthToM);
        } else if (qLine.WeightValue !== undefined) {
          const n = unwrapNumber(qLine.WeightValue);
          if (n !== null && Number.isFinite(n)) target[qName] = roundQty(n * units.massToKg);
        } else if (qLine.CountValue !== undefined) {
          const n = unwrapNumber(qLine.CountValue);
          if (n !== null && Number.isFinite(n)) target[qName] = roundQty(n);
        } else if (qLine.TimeValue !== undefined) {
          const n = unwrapNumber(qLine.TimeValue);
          if (n !== null && Number.isFinite(n)) target[qName] = roundQty(n);
        }
      }
    };

    const resolvePropertyDefinition = (defId: number): {
      kind: 'qto' | 'pset';
      name: string;
      qtoValues?: Record<string, number>;
      propValues?: Record<string, IfcPropValue>;
    } | null => {
      if (qtoCache.has(defId)) {
        const hit = qtoCache.get(defId);
        return hit ? { kind: 'qto', name: hit.name, qtoValues: hit.values } : null;
      }
      if (psetCache.has(defId)) {
        const hit = psetCache.get(defId);
        return hit ? { kind: 'pset', name: hit.name, propValues: hit.values } : null;
      }
      try {
        const defLine = ifcApi.GetLine(modelID, defId, false) as Record<string, unknown> | null;
        if (!defLine) {
          qtoCache.set(defId, null);
          return null;
        }
        const name = unwrapString(defLine.Name);
        if (Array.isArray(defLine.Quantities)) {
          const values: Record<string, number> = {};
          readQuantityList(defLine.Quantities, values);
          const entry = Object.keys(values).length > 0 ? { name: name || 'BaseQuantities', values } : null;
          qtoCache.set(defId, entry);
          return entry ? { kind: 'qto', name: entry.name, qtoValues: entry.values } : null;
        }
        if (Array.isArray(defLine.HasProperties)) {
          const values: Record<string, IfcPropValue> = {};
          for (const pRef of defLine.HasProperties) {
            const pid = getRefId(pRef);
            const pLine =
              pid !== null
                ? (ifcApi.GetLine(modelID, pid, false) as Record<string, unknown> | null)
                : pRef && typeof pRef === 'object'
                  ? (pRef as Record<string, unknown>)
                  : null;
            if (!pLine) continue;
            const pName = unwrapString(pLine.Name);
            if (!pName) continue;
            const val =
              unwrapWebIfcValue(pLine.NominalValue) ??
              unwrapWebIfcValue(pLine.EnumerationValues) ??
              unwrapWebIfcValue(pLine.ListValues) ??
              unwrapWebIfcValue(pLine.SetPointValue) ??
              unwrapWebIfcValue(pLine.UpperBoundValue) ??
              unwrapWebIfcValue(pLine.LowerBoundValue);
            if (val !== null && val !== '') {
              values[pName] = val;
            }
          }
          const entry = name && Object.keys(values).length > 0 ? { name, values } : null;
          psetCache.set(defId, entry);
          return entry ? { kind: 'pset', name: entry.name, propValues: entry.values } : null;
        }
      } catch {
        // ignore malformed property definition
      }
      qtoCache.set(defId, null);
      return null;
    };

    const mergeDefIntoProduct = (expressId: number, defId: number) => {
      const resolved = resolvePropertyDefinition(defId);
      if (!resolved) return;
      if (resolved.kind === 'qto' && resolved.qtoValues) {
        const cur = quantitiesByExpressId.get(expressId) || { setName: resolved.name, values: {} };
        if (!cur.setName || /basequantities/i.test(resolved.name)) {
          cur.setName = resolved.name;
        }
        Object.assign(cur.values, resolved.qtoValues);
        quantitiesByExpressId.set(expressId, cur);
      } else if (resolved.kind === 'pset' && resolved.propValues) {
        const cur = propertySetsByExpressId.get(expressId) || {};
        cur[resolved.name] = { ...(cur[resolved.name] || {}), ...resolved.propValues };
        propertySetsByExpressId.set(expressId, cur);
      }
    };

    let hasExplicitQuantities = false;
    let hasPropertySets = false;

    // Type-level property sets first (overridden by instance-level)
    try {
      if (webIfcRecord.IFCRELDEFINESBYTYPE) {
        const relTypeIds = ifcApi.GetLineIDsWithType(modelID, webIfcRecord.IFCRELDEFINESBYTYPE);
        for (let i = 0; i < relTypeIds.size(); i++) {
          const rel = ifcApi.GetLine(modelID, relTypeIds.get(i), false) as {
            RelatingType?: unknown;
            RelatedObjects?: unknown[];
          };
          const typeId = getRefId(rel?.RelatingType);
          if (typeId === null || !Array.isArray(rel?.RelatedObjects)) continue;
          const typeLine = ifcApi.GetLine(modelID, typeId, false) as {
            Name?: unknown;
            HasPropertySets?: unknown[];
          } | null;
          const typeName = unwrapString(typeLine?.Name);
          const hasPsets = Array.isArray(typeLine?.HasPropertySets) ? typeLine!.HasPropertySets : [];
          for (const objRef of rel.RelatedObjects) {
            const eid = getRefId(objRef);
            if (eid === null) continue;
            const meta = metaByExpressId.get(eid);
            if (meta && typeName && !meta.ifcTypeName) meta.ifcTypeName = typeName;
            for (const pRef of hasPsets) {
              const defId = getRefId(pRef);
              if (defId !== null) mergeDefIntoProduct(eid, defId);
            }
          }
        }
      }
    } catch {
      // ignore missing type relations
    }

    // Instance-level IfcRelDefinesByProperties (IsDefinedBy -> IfcElementQuantity / IfcPropertySet)
    try {
      if (webIfcRecord.IFCRELDEFINESBYPROPERTIES) {
        const relPropIds = ifcApi.GetLineIDsWithType(modelID, webIfcRecord.IFCRELDEFINESBYPROPERTIES);
        for (let i = 0; i < relPropIds.size(); i++) {
          const rel = ifcApi.GetLine(modelID, relPropIds.get(i), false) as {
            RelatingPropertyDefinition?: unknown;
            RelatedObjects?: unknown[];
          };
          const defId = getRefId(rel?.RelatingPropertyDefinition);
          if (defId === null || !Array.isArray(rel?.RelatedObjects)) continue;
          for (const objRef of rel.RelatedObjects) {
            const eid = getRefId(objRef);
            if (eid !== null) mergeDefIntoProduct(eid, defId);
          }
        }
      }
    } catch {
      // ignore missing property relations
    }

    // Also inspect whether any IfcElementQuantity exists globally in model
    try {
      if (webIfcRecord.IFCELEMENTQUANTITY) {
        const qtoIds = ifcApi.GetLineIDsWithType(modelID, webIfcRecord.IFCELEMENTQUANTITY);
        if (qtoIds.size() > 0) hasExplicitQuantities = true;
      }
      if (webIfcRecord.IFCPROPERTYSET) {
        const psetIds = ifcApi.GetLineIDsWithType(modelID, webIfcRecord.IFCPROPERTYSET);
        if (psetIds.size() > 0) hasPropertySets = true;
      }
    } catch {
      // ignore
    }
    if (quantitiesByExpressId.size > 0) hasExplicitQuantities = true;
    if (propertySetsByExpressId.size > 0) hasPropertySets = true;

    // 5. Stream geometry meshes from web-ifc
    interface RawMeshBucket {
      expressId: number;
      positions: number[];
      normals: number[];
      indices: number[];
      color: [number, number, number, number];
      minX: number;
      minY: number;
      minZ: number;
      maxX: number;
      maxY: number;
      maxZ: number;
    }

    const buckets = new Map<number, RawMeshBucket>();
    let globalMinX = Infinity;
    let globalMinY = Infinity;
    let globalMinZ = Infinity;
    let globalMaxX = -Infinity;
    let globalMaxY = -Infinity;
    let globalMaxZ = -Infinity;

    // Stream the whole model. A prefix of the stream silently loses entire categories.
    ifcApi.StreamAllMeshes(modelID, (flatMesh) => {
      const expressId = flatMesh.expressID;
      const geoms = flatMesh.geometries;
      const gCount = geoms.size();
      if (gCount === 0) return;

      for (let i = 0; i < gCount; i++) {
        const placed = geoms.get(i);
        const geom = ifcApi.GetGeometry(modelID, placed.geometryExpressID);
        const verts = ifcApi.GetVertexArray(geom.GetVertexData(), geom.GetVertexDataSize());
        const inds = ifcApi.GetIndexArray(geom.GetIndexData(), geom.GetIndexDataSize());
        if (!verts || verts.length < 6 || !inds || inds.length < 3) {
          geom.delete();
          continue;
        }

        let bucket = buckets.get(expressId);
        if (!bucket) {
          bucket = {
            expressId,
            positions: [],
            normals: [],
            indices: [],
            color: [placed.color.x, placed.color.y, placed.color.z, placed.color.w],
            minX: Infinity,
            minY: Infinity,
            minZ: Infinity,
            maxX: -Infinity,
            maxY: -Infinity,
            maxZ: -Infinity,
          };
          buckets.set(expressId, bucket);
        }

        const baseVertexOffset = bucket.positions.length / 3;
        const mat = placed.flatTransformation;
        const vertCount = Math.floor(verts.length / 6);

        for (let v = 0; v < vertCount; v++) {
          const px = verts[v * 6];
          const py = verts[v * 6 + 1];
          const pz = verts[v * 6 + 2];
          const nx = verts[v * 6 + 3];
          const ny = verts[v * 6 + 4];
          const nz = verts[v * 6 + 5];

          const [tx, ty, tz] = transformPoint(mat, px, py, pz);
          const [tnx, tny, tnz] = transformNormal(mat, nx, ny, nz);

          bucket.positions.push(tx, ty, tz);
          bucket.normals.push(tnx, tny, tnz);

          if (tx < bucket.minX) bucket.minX = tx;
          if (ty < bucket.minY) bucket.minY = ty;
          if (tz < bucket.minZ) bucket.minZ = tz;
          if (tx > bucket.maxX) bucket.maxX = tx;
          if (ty > bucket.maxY) bucket.maxY = ty;
          if (tz > bucket.maxZ) bucket.maxZ = tz;

          if (tx < globalMinX) globalMinX = tx;
          if (ty < globalMinY) globalMinY = ty;
          if (tz < globalMinZ) globalMinZ = tz;
          if (tx > globalMaxX) globalMaxX = tx;
          if (ty > globalMaxY) globalMaxY = ty;
          if (tz > globalMaxZ) globalMaxZ = tz;
        }

        for (let k = 0; k < inds.length; k++) {
          bucket.indices.push(inds[k] + baseVertexOffset);
        }

        geom.delete();
      }
    });

    // StreamAllMeshes applies the project's SI length factor by default.
    const scaleFactor = 1;
    const originY = ifcApi.GetCoordinationMatrix(modelID)[13] || 0;
    const centerX = Number.isFinite(globalMinX) ? (globalMinX + globalMaxX) / 2 : 0;
    const groundY = Number.isFinite(globalMinY) ? globalMinY : 0;
    const centerZ = Number.isFinite(globalMinZ) ? (globalMinZ + globalMaxZ) / 2 : 0;

    const meshes: LiveIfcMeshPayload[] = [];
    const elements: BimElementQuantity[] = [];

    for (const bucket of buckets.values()) {
      const posArr = new Float32Array(bucket.positions.length);
      for (let i = 0; i < bucket.positions.length; i += 3) {
        posArr[i] = (bucket.positions[i] - centerX) * scaleFactor;
        posArr[i + 1] = (bucket.positions[i + 1] - groundY) * scaleFactor;
        posArr[i + 2] = (bucket.positions[i + 2] - centerZ) * scaleFactor;
      }
      const normArr = new Float32Array(bucket.normals);
      const indArr = new Uint32Array(bucket.indices);
      const meta = metaByExpressId.get(bucket.expressId);

      meshes.push({
        expressId: bucket.expressId,
        baseElevationMm: Math.round((groundY - originY) * 1000),
        positions: posArr,
        normals: normArr,
        indices: indArr,
        color: bucket.color,
        ifcType: meta?.ifcType,
      });

      const dx = Math.max(0.12, (bucket.maxX - bucket.minX) * scaleFactor);
      const dy = Math.max(0.12, (bucket.maxY - bucket.minY) * scaleFactor);
      const dz = Math.max(0.12, (bucket.maxZ - bucket.minZ) * scaleFactor);
      const cx = Math.round(((bucket.minX + bucket.maxX) / 2 - centerX) * scaleFactor * 100) / 100;
      const cy = Math.round(((bucket.minY + bucket.maxY) / 2 - groundY) * scaleFactor * 100) / 100;
      const cz = Math.round(((bucket.minZ + bucket.maxZ) / 2 - centerZ) * scaleFactor * 100) / 100;

      const dims: [number, number, number] = [
        Math.round(dx * 100) / 100,
        Math.round(dy * 100) / 100,
        Math.round(dz * 100) / 100,
      ];
      const ifcType = meta?.ifcType || (dy < 0.6 && dx * dz > 4 ? 'IfcSlab' : 'IfcWall');
      const calc = computeElementTakeoffValue(ifcType, dims);
      const qtoEntry = quantitiesByExpressId.get(bucket.expressId);
      const primaryQto = qtoEntry ? pickPrimaryIfcQuantity(ifcType, qtoEntry.values) : null;
      const psetMap = propertySetsByExpressId.get(bucket.expressId);
      const commonPsets = psetMap ? extractCommonPsetFields(psetMap) : undefined;

      const geometryDerivedValue = calc.value;
      const ifcExportedValue = primaryQto?.value;
      const discrepancy =
        ifcExportedValue !== undefined && primaryQto?.quantityType === calc.quantityType
          ? Math.round(Math.abs(ifcExportedValue - geometryDerivedValue) * 1000) / 1000
          : undefined;

      if (elements.length < 2000) {
        elements.push({
          globalId: meta?.globalId || `IFC_${bucket.expressId}`,
          expressId: bucket.expressId,
          name: meta?.name || `${ifcType} #${bucket.expressId}`,
          ifcType,
          ifcTypeName: meta?.ifcTypeName,
          storey: meta?.storey || (cy > 3.1 ? 'طبقه اول' : 'طبقه همکف'),
          quantityType: primaryQto?.quantityType || calc.quantityType,
          originalUnit: primaryQto?.originalUnit || calc.originalUnit,
          normalizedUnit: primaryQto?.normalizedUnit || calc.normalizedUnit,
          value: ifcExportedValue ?? geometryDerivedValue,
          source: ifcExportedValue !== undefined ? 'ifc_model' : 'geometry_derived',
          ifcExportedValue,
          ifcQuantitySet: qtoEntry?.setName,
          ifcQuantityName: primaryQto?.quantityName,
          ifcQuantities: qtoEntry?.values && Object.keys(qtoEntry.values).length > 0 ? qtoEntry.values : undefined,
          ifcPropertySets: psetMap && Object.keys(psetMap).length > 0 ? psetMap : undefined,
          psets: commonPsets && Object.keys(commonPsets).length > 0 ? commonPsets : undefined,
          geometryDerivedValue,
          geometryMethod: 'web_ifc_bbox',
          quantityDiscrepancy: discrepancy,
          originKind: 'ifc_reference',
          layerId: 'lyr_ifc_ref',
          layerName: 'مرجع IFC (فقط‌خواندنی)',
          position: [cx, cy, cz],
          dimensions: dims,
        });
      }
    }

    // Reconstruct Revit schedules across ALL products with property sets (even unmeshed items)
    const scheduleSourceItems: Array<{
      globalId: string;
      name: string;
      ifcType: string;
      storey: string;
      ifcPropertySets?: Record<string, Record<string, IfcPropValue>>;
    }> = [];
    for (const [eid, psets] of propertySetsByExpressId.entries()) {
      const meta = metaByExpressId.get(eid);
      scheduleSourceItems.push({
        globalId: meta?.globalId || `IFC_${eid}`,
        name: meta?.name || `Element #${eid}`,
        ifcType: meta?.ifcType || 'IfcBuildingElementProxy',
        storey: meta?.storey || 'طبقه همکف',
        ifcPropertySets: psets,
      });
    }
    const schedules = buildSchedulesFromElementPropertySets(scheduleSourceItems);

    if (!hasExplicitQuantities) {
      warnings.push(REVIT_NO_QUANTITIES_WARNING);
    }

    const sortedStories = Array.from(storeyById.values()).sort((a, b) => a.elevationM - b.elevationM);
    const stories: BimStoryLevel[] = sortedStories.map((st, idx) => {
      const nextElev = sortedStories[idx + 1]?.elevationM;
      const heightToNext =
        nextElev !== undefined && nextElev - st.elevationM >= 1.5
          ? Math.round((nextElev - st.elevationM) * 100) / 100
          : 3.2;
      return {
        id: `st_ifc_${idx}`,
        index: idx,
        name: st.name,
        elevation: st.elevationM,
        heightToNext,
        visible: true,
      };
    });

    if (meshes.length) meshes[0].importedStories = stories;
    return {
      schemaVersion,
      unitDetected: units.unitDetected,
      elements,
      meshes,
      schedules,
      stories,
      scaleFactor,
      hasExplicitQuantities,
      hasPropertySets,
      warnings,
    };
  } finally {
    try {
      ifcApi.CloseModel(modelID);
    } catch {
      // ignore close errors
    }
  }
}
