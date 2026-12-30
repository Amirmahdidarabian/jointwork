'use client';

import type { BimElementQuantity } from './types';
import { computeElementTakeoffValue } from './bim';

export interface LiveIfcMeshPayload {
  expressId: number;
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  color: [number, number, number, number];
  ifcType?: string;
}

export interface WebIfcParseResult {
  schemaVersion: string;
  elements: BimElementQuantity[];
  meshes: LiveIfcMeshPayload[];
  scaleFactor: number;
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
  { key: 'IFCSLAB', label: 'IfcSlab' },
  { key: 'IFCCOLUMN', label: 'IfcColumn' },
  { key: 'IFCBEAM', label: 'IfcBeam' },
  { key: 'IFCDOOR', label: 'IfcDoor' },
  { key: 'IFCWINDOW', label: 'IfcWindow' },
  { key: 'IFCROOF', label: 'IfcRoof' },
  { key: 'IFCSTAIR', label: 'IfcStair' },
  { key: 'IFCFURNITURE', label: 'IfcFurniture' },
  { key: 'IFCSANITARYTERMINAL', label: 'IfcSanitaryTerminal' },
  { key: 'IFCBUILDINGELEMENTPROXY', label: 'IfcBuildingElementProxy' },
  { key: 'IFCCOVERING', label: 'IfcCovering' },
  { key: 'IFCRAILING', label: 'IfcRailing' },
  { key: 'IFCSPACE', label: 'IfcSpace' },
] as const;

export async function parseIfcInBrowserWithWebIfc(file: File): Promise<WebIfcParseResult> {
  const warnings: string[] = [];
  const buffer = new Uint8Array(await file.arrayBuffer());
  const webIfc = await import('web-ifc');
  const ifcApi = new webIfc.IfcAPI();
  ifcApi.SetWasmPath('/wasm/', true);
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

    // Build expressId -> metadata map for key architectural elements
    const metaByExpressId = new Map<
      number,
      { globalId: string; name: string; ifcType: string }
    >();
    const webIfcRecord = webIfc as unknown as Record<string, number>;

    for (const def of IFC_PRODUCT_CODES) {
      const typeCode = webIfcRecord[def.key];
      if (!typeCode) continue;
      try {
        const ids = ifcApi.GetLineIDsWithType(modelID, typeCode);
        const count = Math.min(ids.size(), 250);
        for (let i = 0; i < count; i++) {
          const expressId = ids.get(i);
          try {
            const line = ifcApi.GetLine(modelID, expressId, false) as {
              GlobalId?: { value?: string };
              Name?: { value?: string };
            };
            const globalId = line?.GlobalId?.value || `IFC_${expressId}`;
            const name = line?.Name?.value || `${def.label} #${expressId}`;
            metaByExpressId.set(expressId, {
              globalId,
              name,
              ifcType: def.label,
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

    // Stream geometry meshes from web-ifc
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
    let totalVertices = 0;
    const MAX_VERTICES = 140000;

    ifcApi.StreamAllMeshes(modelID, (flatMesh) => {
      if (totalVertices > MAX_VERTICES) return;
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
        totalVertices += vertCount;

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

    if (totalVertices > MAX_VERTICES) {
      warnings.push('مدل IFC بسیار حجیم بود؛ بخش اصلی هندسه برای نمایش روان در مرورگر بهینه‌سازی شد.');
    }

    const spanX = Number.isFinite(globalMaxX - globalMinX) ? globalMaxX - globalMinX : 10;
    const spanY = Number.isFinite(globalMaxY - globalMinY) ? globalMaxY - globalMinY : 4;
    const spanZ = Number.isFinite(globalMaxZ - globalMinZ) ? globalMaxZ - globalMinZ : 10;
    const maxSpan = Math.max(spanX, spanY, spanZ);
    // Auto-detect millimeters vs meters
    const scaleFactor = maxSpan > 250 ? 0.001 : 1;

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

      if (elements.length < 180) {
        elements.push({
          globalId: meta?.globalId || `IFC_${bucket.expressId}`,
          expressId: bucket.expressId,
          name: meta?.name || `${ifcType} #${bucket.expressId}`,
          ifcType,
          storey: cy > 3.1 ? 'طبقه اول' : 'طبقه همکف',
          quantityType: calc.quantityType,
          originalUnit: calc.originalUnit,
          normalizedUnit: calc.normalizedUnit,
          value: calc.value,
          source: 'ifc_model',
          position: [cx, cy, cz],
          dimensions: dims,
        });
      }
    }

    return {
      schemaVersion,
      elements,
      meshes,
      scaleFactor,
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
