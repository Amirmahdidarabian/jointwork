/**
 * Jointwork BIM Coordinate Frames, Survey Control Math, Strict Persian/Arabic Numeric Parsing,
 * and Display Unit Formatting.
 *
 * Canonical Internal Frame: right-handed Cartesian in metres (X = East-local, Y = North-local, Z = Elevation Up).
 * Three.js Scene Frame: right-handed (X = East-local, Y = Elevation Up, Z = South-local = -Y_eng).
 *
 * Transformation convention (exact right-handed, positive theta CCW looking down from +Z):
 *   Forward: target(p)   = q + s * Rz(theta) * (p - a)
 *   Inverse: internal(t) = a + Rz(-theta) * (t - q) / s
 *   Height:  target.z    = q.z + s * (p.z - a.z)
 */

export type Vec3 = [number, number, number];
export type Vec2 = [number, number];

export type CoordinateFrameId = 'internal' | 'project' | 'user_temp' | 'survey';
export type DisplayLengthUnit = 'm' | 'mm' | 'ft';

export interface ProjectOriginConfig {
  internalAnchor: Vec3;
  rotationDeg: number; // positive CCW looking down from +Z
  revision: number;
  updatedBy: string;
  updatedAt: string;
  note?: string;
}

export interface SurveyControlConfig {
  configured: boolean;
  internalAnchor: Vec3; // canonical internal metres
  targetSurvey: Vec3; // [Easting, Northing, Elevation] in metres
  scale: number; // normally 1.0 for metre-normalized frames
  rotationDeg: number; // grid orientation angle theta (positive CCW from +Z)
  angleConvention: 'ccw_from_plus_z';
  horizontalCrs: string; // e.g. 'EPSG:32639' or 'LOCAL_GRID'
  verticalDatum: string; // e.g. 'MSL_PERSIAN_GULF' or 'LOCAL_BENCHMARK'
  verticalStatus: 'known' | 'assumed' | 'unspecified';
  toleranceMeters: number; // max residual allowed for 2-point benchmark check
  sourceNote: string;
  revision: number;
  updatedBy: string;
  updatedAt: string;
}

export interface CoordinateRevisionSnapshot {
  revision: number;
  kind: 'project_origin' | 'survey_control' | 'rollback';
  projectOrigin: ProjectOriginConfig;
  surveyControl: SurveyControlConfig;
  actorId: string;
  actorLabel: string;
  note: string;
  createdAt: string;
}

export interface ProjectCoordinateSystem {
  projectId: string;
  revision: number;
  projectOrigin: ProjectOriginConfig;
  surveyControl: SurveyControlConfig;
  history: CoordinateRevisionSnapshot[];
}

export interface UserTemporaryOrigin {
  active: boolean;
  internalAnchor: Vec3;
  rotationDeg: number;
}

export interface IfcGeoreferenceMetadata {
  status: 'georeferenced' | 'unspecified' | 'ambiguous';
  crsName?: string;
  eastings?: number;
  northings?: number;
  orthogonalHeight?: number;
  xAxisAbscissa?: number;
  xAxisOrdinate?: number;
  scale?: number;
  rotationDeg?: number;
  rawSummary: string;
}

export function createDefaultCoordinateSystem(projectId: string): ProjectCoordinateSystem {
  const now = '2026-12-01T08:00:00.000Z';
  const projectOrigin: ProjectOriginConfig = {
    internalAnchor: [0, 0, 0],
    rotationDeg: 0,
    revision: 1,
    updatedBy: 'usr_pm',
    updatedAt: now,
    note: 'مبدأ اولیه منطبق بر مبدأ داخلی مدل',
  };
  const surveyControl: SurveyControlConfig = {
    configured: false,
    internalAnchor: [0, 0, 0],
    targetSurvey: [0, 0, 0],
    scale: 1,
    rotationDeg: 0,
    angleConvention: 'ccw_from_plus_z',
    horizontalCrs: 'LOCAL_GRID',
    verticalDatum: 'LOCAL_BENCHMARK',
    verticalStatus: 'unspecified',
    toleranceMeters: 0.02,
    sourceNote: 'هنوز نقطه نقشه‌برداری رسمی ثبت نشده است',
    revision: 1,
    updatedBy: 'usr_pm',
    updatedAt: now,
  };
  return {
    projectId,
    revision: 1,
    projectOrigin,
    surveyControl,
    history: [
      {
        revision: 1,
        kind: 'project_origin',
        projectOrigin,
        surveyControl,
        actorId: 'usr_pm',
        actorLabel: 'سیستم',
        note: 'مقداردهی اولیه دستگاه مختصات پروژه',
        createdAt: now,
      },
    ],
  };
}

/**
 * Convert Three.js [X, Y_up, Z_south] <-> Canonical Engineering Internal [X_east, Y_north, Z_up].
 */
export function threeToCanonical(pos: Vec3): Vec3 {
  return [roundCoord(pos[0]), roundCoord(-pos[2]), roundCoord(pos[1])];
}

export function canonicalToThree(p: Vec3): Vec3 {
  return [roundCoord(p[0]), roundCoord(p[2]), roundCoord(-p[1])];
}

export function roundCoord(val: number, decimals = 6): number {
  const factor = Math.pow(10, decimals);
  const res = Math.round(val * factor) / factor;
  return Object.is(res, -0) ? 0 : res;
}

/**
 * Normalize Persian (۰-۹) and Arabic-Indic (٠-٩) digits and validate strictly.
 * Rejects empty, ambiguous multiple separators, or non-numeric strings instead of substituting zero.
 */
export function normalizeEngineeringDigits(raw: string): string {
  const persian = '۰۱۲۳۴۵۶۷۸۹';
  const arabic = '٠١٢٣٤٥٦٧٨٩';
  let out = raw.trim();
  for (let i = 0; i < 10; i++) {
    out = out.replaceAll(persian[i], String(i)).replaceAll(arabic[i], String(i));
  }
  // Normalize Unicode minus and Persian decimal slash/comma if unambiguous
  out = out.replaceAll('−', '-').replaceAll('–', '-').replaceAll('٫', '.');
  return out;
}

export function parseStrictNumericInput(
  raw: string
): { ok: true; value: number } | { ok: false; error: string } {
  const normalized = normalizeEngineeringDigits(raw);
  if (!normalized) {
    return { ok: false, error: 'مقدار عددی وارد نشده است.' };
  }
  // Reject commas used ambiguously or multiple dots/slashes
  if (normalized.includes(',') || normalized.includes('،') || normalized.includes('/')) {
    return {
      ok: false,
      error: 'جداکننده اعشار نامعتبر یا مبهم است؛ فقط از نقطه (.) یا ممیز فارسی (٫) استفاده کنید.',
    };
  }
  if (!/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(normalized)) {
    return { ok: false, error: `مقدار «${raw}» یک عدد معتبر نیست.` };
  }
  const num = Number(normalized);
  if (!Number.isFinite(num)) {
    return { ok: false, error: 'مقدار عددی خارج از محدوده مجاز است.' };
  }
  return { ok: true, value: num };
}

/**
 * Display unit conversions (boundary only — canonical internal frame is ALWAYS metres).
 */
export const METERS_PER_UNIT: Record<DisplayLengthUnit, number> = {
  m: 1,
  mm: 0.001,
  ft: 0.3048,
};

export function metersToDisplayUnit(meters: number, unit: DisplayLengthUnit): number {
  const factor = METERS_PER_UNIT[unit];
  const decimals = unit === 'mm' ? 1 : 3;
  return roundCoord(meters / factor, decimals);
}

export function displayUnitToMeters(value: number, unit: DisplayLengthUnit): number {
  return roundCoord(value * METERS_PER_UNIT[unit], 6);
}

export function formatCoordTupleLtr(p: Vec3, unit: DisplayLengthUnit): string {
  const decimals = unit === 'mm' ? 1 : 3;
  const fx = metersToDisplayUnit(p[0], unit).toFixed(decimals);
  const fy = metersToDisplayUnit(p[1], unit).toFixed(decimals);
  const fz = metersToDisplayUnit(p[2], unit).toFixed(decimals);
  return `(${fx}, ${fy}, ${fz}) ${unit}`;
}

/**
 * Exact right-handed 2D rotation around +Z (positive theta = CCW looking down from +Z).
 */
function rotateZ(dx: number, dy: number, thetaDeg: number): [number, number] {
  const rad = (thetaDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [dx * c - dy * s, dx * s + dy * c];
}

/**
 * Forward transform: target(p) = q + s * Rz(theta) * (p - a)
 * Height: target.z = q.z + s * (p.z - a.z)
 */
export function forwardTransformPoint(
  p: Vec3,
  params: {
    internalAnchor: Vec3;
    targetOrigin: Vec3;
    rotationDeg: number;
    scale?: number;
  }
): Vec3 {
  const s = params.scale ?? 1;
  if (!Number.isFinite(s) || s <= 0) {
    throw new Error('ضریب مقیاس مختصات باید عددی مثبت باشد.');
  }
  const dx = p[0] - params.internalAnchor[0];
  const dy = p[1] - params.internalAnchor[1];
  const dz = p[2] - params.internalAnchor[2];
  const [rx, ry] = rotateZ(dx, dy, params.rotationDeg);
  return [
    roundCoord(params.targetOrigin[0] + s * rx, 6),
    roundCoord(params.targetOrigin[1] + s * ry, 6),
    roundCoord(params.targetOrigin[2] + s * dz, 6),
  ];
}

/**
 * Inverse transform: internal(t) = a + Rz(-theta) * (t - q) / s
 * Height: internal.z = a.z + (t.z - q.z) / s
 */
export function inverseTransformPoint(
  t: Vec3,
  params: {
    internalAnchor: Vec3;
    targetOrigin: Vec3;
    rotationDeg: number;
    scale?: number;
  }
): Vec3 {
  const s = params.scale ?? 1;
  if (!Number.isFinite(s) || s <= 0) {
    throw new Error('ضریب مقیاس مختصات باید عددی مثبت باشد.');
  }
  const dx = (t[0] - params.targetOrigin[0]) / s;
  const dy = (t[1] - params.targetOrigin[1]) / s;
  const dz = (t[2] - params.targetOrigin[2]) / s;
  const [rx, ry] = rotateZ(dx, dy, -params.rotationDeg);
  return [
    roundCoord(params.internalAnchor[0] + rx, 6),
    roundCoord(params.internalAnchor[1] + ry, 6),
    roundCoord(params.internalAnchor[2] + dz, 6),
  ];
}

/**
 * Transform a canonical internal point into any of the 4 Jointwork coordinate frames.
 */
export function internalToFrame(
  p: Vec3,
  frame: CoordinateFrameId,
  coordSys: ProjectCoordinateSystem,
  userTemp?: UserTemporaryOrigin | null
): Vec3 {
  if (frame === 'internal') return [roundCoord(p[0]), roundCoord(p[1]), roundCoord(p[2])];
  if (frame === 'project') {
    return forwardTransformPoint(p, {
      internalAnchor: coordSys.projectOrigin.internalAnchor,
      targetOrigin: [0, 0, 0],
      rotationDeg: coordSys.projectOrigin.rotationDeg,
      scale: 1,
    });
  }
  if (frame === 'user_temp') {
    if (!userTemp?.active) return [roundCoord(p[0]), roundCoord(p[1]), roundCoord(p[2])];
    return forwardTransformPoint(p, {
      internalAnchor: userTemp.internalAnchor,
      targetOrigin: [0, 0, 0],
      rotationDeg: userTemp.rotationDeg,
      scale: 1,
    });
  }
  // Survey control frame
  if (!coordSys.surveyControl.configured) {
    return [roundCoord(p[0]), roundCoord(p[1]), roundCoord(p[2])];
  }
  return forwardTransformPoint(p, {
    internalAnchor: coordSys.surveyControl.internalAnchor,
    targetOrigin: coordSys.surveyControl.targetSurvey,
    rotationDeg: coordSys.surveyControl.rotationDeg,
    scale: coordSys.surveyControl.scale,
  });
}

/**
 * Two-point horizontal orientation solver + residual check against tolerance.
 * Given internal anchor a1 -> survey q1, and second internal benchmark a2 -> survey q2:
 * Computes theta (CCW looking down from +Z) and distance residual |d_survey - s * d_internal|.
 * Rejects coincident points or contradictory benchmarks exceeding project tolerance.
 */
export function solveTwoPointSurveyAlignment(params: {
  a1: Vec3;
  q1: Vec3;
  a2: Vec3;
  q2: Vec3;
  scale?: number;
  toleranceMeters: number;
}): {
  valid: boolean;
  rotationDeg: number;
  internalSpanM: number;
  surveySpanM: number;
  horizontalResidualM: number;
  verticalResidualM: number;
  error?: string;
} {
  const s = params.scale ?? 1;
  const idx = params.a2[0] - params.a1[0];
  const idy = params.a2[1] - params.a1[1];
  const sdx = params.q2[0] - params.q1[0];
  const sdy = params.q2[1] - params.q1[1];

  const internalSpanM = Math.hypot(idx, idy);
  const surveySpanM = Math.hypot(sdx, sdy);

  if (internalSpanM < 0.1 || surveySpanM < 0.1) {
    return {
      valid: false,
      rotationDeg: 0,
      internalSpanM: roundCoord(internalSpanM, 4),
      surveySpanM: roundCoord(surveySpanM, 4),
      horizontalResidualM: 0,
      verticalResidualM: 0,
      error: 'دو نقطه مبنا بیش از حد نزدیک یا منطبق هستند؛ فاصله افقی باید حداقل ۰.۱ متر باشد.',
    };
  }

  const angInternal = Math.atan2(idy, idx);
  const angSurvey = Math.atan2(sdy, sdx);
  let thetaDeg = ((angSurvey - angInternal) * 180) / Math.PI;
  // Normalize to (-180, 180]
  while (thetaDeg > 180) thetaDeg -= 360;
  while (thetaDeg <= -180) thetaDeg += 360;
  thetaDeg = roundCoord(thetaDeg, 4);

  const predictedQ2 = forwardTransformPoint(params.a2, {
    internalAnchor: params.a1,
    targetOrigin: params.q1,
    rotationDeg: thetaDeg,
    scale: s,
  });

  const horizontalResidualM = roundCoord(
    Math.hypot(predictedQ2[0] - params.q2[0], predictedQ2[1] - params.q2[1]),
    4
  );
  const verticalResidualM = roundCoord(Math.abs(predictedQ2[2] - params.q2[2]), 4);

  const tol = Math.max(0.001, params.toleranceMeters);
  if (horizontalResidualM > tol || verticalResidualM > tol) {
    return {
      valid: false,
      rotationDeg: thetaDeg,
      internalSpanM: roundCoord(internalSpanM, 4),
      surveySpanM: roundCoord(surveySpanM, 4),
      horizontalResidualM,
      verticalResidualM,
      error: `خطای باقیمانده نقطه کنترل دوم (افقی ${horizontalResidualM}m / قائم ${verticalResidualM}m) از تلورانس مجاز پروژه (${tol}m) بیشتر است. انتشار متوقف شد.`,
    };
  }

  return {
    valid: true,
    rotationDeg: thetaDeg,
    internalSpanM: roundCoord(internalSpanM, 4),
    surveySpanM: roundCoord(surveySpanM, 4),
    horizontalResidualM,
    verticalResidualM,
  };
}

/**
 * Inspect IFC STEP content for verifiable IfcMapConversion & IfcProjectedCRS entities.
 * Never fabricates georeference if absent or ambiguous.
 */
export function extractIfcGeoreference(ifcText: string): IfcGeoreferenceMetadata {
  const crsMatch = ifcText.match(/#\d+\s*=\s*IFCPROJECTEDCRS\s*\(\s*'([^']*)'/i);
  const mapMatch = ifcText.match(
    /#\d+\s*=\s*IFCMAPCONVERSION\s*\(\s*[^,]+,\s*[^,]+,\s*([+-]?\d+(?:\.\d*)?)\s*,\s*([+-]?\d+(?:\.\d*)?)\s*,\s*([+-]?\d+(?:\.\d*)?)(?:\s*,\s*([^,]+))?(?:\s*,\s*([^,]+))?(?:\s*,\s*([^)]+))?\)/i
  );

  if (!mapMatch && !crsMatch) {
    return {
      status: 'unspecified',
      rawSummary: 'زمین‌مرجع نامشخص (IfcMapConversion / IfcProjectedCRS در فایل یافت نشد)',
    };
  }

  if (!mapMatch) {
    return {
      status: 'ambiguous',
      crsName: crsMatch?.[1] || undefined,
      rawSummary: `CRS (${crsMatch?.[1] || 'نامشخص'}) یافت شد اما IfcMapConversion موجود نیست — زمین‌مرجع نامشخص`,
    };
  }

  const eastings = Number(mapMatch[1]);
  const northings = Number(mapMatch[2]);
  const orthogonalHeight = Number(mapMatch[3]);
  const abscissa = mapMatch[4] && mapMatch[4].trim() !== '$' ? Number(mapMatch[4]) : 1;
  const ordinate = mapMatch[5] && mapMatch[5].trim() !== '$' ? Number(mapMatch[5]) : 0;
  const scale = mapMatch[6] && mapMatch[6].trim() !== '$' ? Number(mapMatch[6]) : 1;

  if (!Number.isFinite(eastings) || !Number.isFinite(northings) || !Number.isFinite(orthogonalHeight)) {
    return {
      status: 'ambiguous',
      crsName: crsMatch?.[1],
      rawSummary: 'مقادیر IfcMapConversion نامعتبر یا مبهم هستند — زمین‌مرجع نامشخص',
    };
  }

  const rotationDeg =
    Number.isFinite(abscissa) && Number.isFinite(ordinate) && (abscissa !== 0 || ordinate !== 0)
      ? roundCoord((Math.atan2(ordinate, abscissa) * 180) / Math.PI, 4)
      : 0;

  return {
    status: 'georeferenced',
    crsName: crsMatch?.[1] || 'IFC_PROJECTED_CRS',
    eastings,
    northings,
    orthogonalHeight,
    xAxisAbscissa: Number.isFinite(abscissa) ? abscissa : 1,
    xAxisOrdinate: Number.isFinite(ordinate) ? ordinate : 0,
    scale: Number.isFinite(scale) && scale > 0 ? scale : 1,
    rotationDeg,
    rawSummary: `${crsMatch?.[1] || 'IfcProjectedCRS'} · E=${eastings}, N=${northings}, H=${orthogonalHeight}, θ=${rotationDeg}°`,
  };
}
