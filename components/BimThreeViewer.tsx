'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  RotateCcw,
  Maximize2,
  Minimize2,
  Scissors,
  ArrowLeftRight,
  Eye,
  EyeOff,
  Layers,
  Move,
  RotateCw,
  ArrowUpRight,
  Copy,
  Trash2,
  Crosshair,
} from 'lucide-react';
import type {
  BimElementQuantity,
  BimModelVersion,
  BimStoryLevel,
  ConstructionComposite,
} from '@/lib/types';
import type { LiveIfcMeshPayload } from '@/lib/webIfcClient';
import {
  computeMiteredWallGeometries,
  createRectangularWallsFromCorners,
  createSlabFromCorners,
  createWallOrBeamFromPoints,
  findArchiCadSnap,
  getCompositeForElement,
  type ArchiCadToolId,
  type GeometryMethod,
  type MiteredWallGeometry,
  type ReferenceLineMode,
  type SnapOptions,
  type SnapResult,
} from '@/lib/bimCad';
import { computeElementTakeoffValue } from '@/lib/bim';
import { normalizeEngineeringDigits, threeToCanonical, type Vec3 } from '@/lib/bimCoordinates';
import { toPersianDigits } from '@/lib/jalali';

export interface SketchUpSectionState {
  active: boolean;
  visible: boolean;
  axis: 'y' | 'x' | 'z';
  offset: number;
  reversed: boolean;
}

type CameraPreset = 'iso' | 'top' | 'front' | 'side' | 'fit' | 'fit_selection';

export type PetPaletteAction = 'move' | 'rotate' | 'stretch' | 'offset' | 'duplicate' | 'delete';

interface BimThreeViewerProps {
  version: BimModelVersion;
  elements: BimElementQuantity[];
  stories: BimStoryLevel[];
  composites: ConstructionComposite[];
  baselineVersion?: BimModelVersion;
  liveIfcMeshes?: LiveIfcMeshPayload[] | null;
  selectedGlobalId?: string | null;
  selectedGlobalIds?: string[];
  hiddenIds?: string[];
  hiddenLayerIds?: string[];
  isolatedIds?: string[] | null;
  compactMode?: boolean;
  onExpandWorkbench?: () => void;
  wireframeMode?: boolean;
  coordinatePickActive?: boolean;
  onPickCoordinatePoint?: (ptCanonical: Vec3, snapLabel: string) => void;
  activeTool: ArchiCadToolId;
  geometryMethod: GeometryMethod;
  activeStorey: string;
  storeyBaseY: number;
  baseOffset: number;
  activeComposite: ConstructionComposite;
  activeLayerName: string;
  activeLayerId?: string;
  activeTypeId?: string;
  drawThickness: number;
  drawHeight: number;
  referenceLine: ReferenceLineMode;
  snapOptions: SnapOptions;
  sectionPlane: SketchUpSectionState;
  canEdit?: boolean;
  isDirty?: boolean;
  fitNonce?: number;
  fitSelectionNonce?: number;
  onChangeSectionPlane: (next: SketchUpSectionState) => void;
  onSelectElement?: (element: BimElementQuantity, additive?: boolean) => void;
  onClearSelection?: () => void;
  onAddElement?: (el: BimElementQuantity) => void;
  onAddElements?: (els: BimElementQuantity[]) => void;
  onPetPaletteAction?: (action: PetPaletteAction, elementId: string) => void;
  onCursorCoordsChange?: (info: { x: number; y: number; z: number; snapLabel: string }) => void;
}

const _tmpBox = new THREE.Box3();
const _tmpCenter = new THREE.Vector3();
const _tmpSize = new THREE.Vector3();
const _tmpVec = new THREE.Vector3();
const _workPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

/**
 * Shared Unit Geometry & Cached PBR Material Pool — eliminates GPU allocation churn & shader recompilation.
 */
class BimSceneAssetPool {
  readonly unitBox = new THREE.BoxGeometry(1, 1, 1);
  readonly unitEdges = new THREE.EdgesGeometry(this.unitBox);
  readonly edgeMatDefault: THREE.LineBasicMaterial;
  readonly edgeMatGhost: THREE.LineBasicMaterial;
  readonly edgeMatSelected: THREE.LineBasicMaterial;
  private matCache = new Map<string, THREE.MeshStandardMaterial>();
  readonly clipPlanes: THREE.Plane[];
  private isSoftwareGl: boolean;

  constructor(clipPlane: THREE.Plane, isSoftwareGl: boolean) {
    this.clipPlanes = [clipPlane];
    this.isSoftwareGl = isSoftwareGl;
    this.edgeMatDefault = new THREE.LineBasicMaterial({
      color: '#334155',
      transparent: true,
      opacity: 0.38,
      clippingPlanes: this.clipPlanes,
    });
    this.edgeMatGhost = new THREE.LineBasicMaterial({
      color: '#EA580C',
      transparent: true,
      opacity: 0.78,
      clippingPlanes: this.clipPlanes,
    });
    this.edgeMatSelected = new THREE.LineBasicMaterial({
      color: '#00D8FF',
      transparent: false,
      clippingPlanes: this.clipPlanes,
    });
  }

  getMaterial(color: string, roughness: number, metalness: number, opacity = 1): THREE.MeshStandardMaterial {
    const key = `${color}|${roughness.toFixed(2)}|${metalness.toFixed(2)}|${opacity.toFixed(2)}`;
    const cached = this.matCache.get(key);
    if (cached) return cached;
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      transparent: opacity < 0.99,
      opacity,
      side: THREE.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      clippingPlanes: this.clipPlanes,
      clipShadows: !this.isSoftwareGl,
    });
    this.matCache.set(key, mat);
    return mat;
  }

  dispose() {
    this.unitBox.dispose();
    this.unitEdges.dispose();
    this.edgeMatDefault.dispose();
    this.edgeMatGhost.dispose();
    this.edgeMatSelected.dispose();
    for (const m of this.matCache.values()) m.dispose();
    this.matCache.clear();
  }
}

/**
 * Builds a clean, flat-shaded 6-face prism BufferGeometry from a 2D mitered world XZ quad.
 * Marked with userData.disposable = true so model rebuilds dispose it cleanly.
 */
function createMiteredPrismGeometry(
  quad: [[number, number], [number, number], [number, number], [number, number]],
  yBottom: number,
  yTop: number
): THREE.BufferGeometry {
  // Ensure consistent CW winding when viewed from +Y
  let area2 = 0;
  for (let i = 0; i < 4; i++) {
    const [x1, z1] = quad[i];
    const [x2, z2] = quad[(i + 1) % 4];
    area2 += x1 * z2 - x2 * z1;
  }
  const pts = area2 >= 0 ? quad : ([quad[0], quad[3], quad[2], quad[1]] as typeof quad);

  const positions: number[] = [];
  const normals: number[] = [];

  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    nx: number,
    ny: number,
    nz: number
  ) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  };

  // Top face (+Y)
  const t0: [number, number, number] = [pts[0][0], yTop, pts[0][1]];
  const t1: [number, number, number] = [pts[1][0], yTop, pts[1][1]];
  const t2: [number, number, number] = [pts[2][0], yTop, pts[2][1]];
  const t3: [number, number, number] = [pts[3][0], yTop, pts[3][1]];
  pushTri(t0, t3, t2, 0, 1, 0);
  pushTri(t0, t2, t1, 0, 1, 0);

  // Bottom face (-Y)
  const b0: [number, number, number] = [pts[0][0], yBottom, pts[0][1]];
  const b1: [number, number, number] = [pts[1][0], yBottom, pts[1][1]];
  const b2: [number, number, number] = [pts[2][0], yBottom, pts[2][1]];
  const b3: [number, number, number] = [pts[3][0], yBottom, pts[3][1]];
  pushTri(b0, b1, b2, 0, -1, 0);
  pushTri(b0, b2, b3, 0, -1, 0);

  // 4 vertical side faces with exact outward flat normals
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const pA = pts[i];
    const pB = pts[j];
    const ex = pB[0] - pA[0];
    const ez = pB[1] - pA[1];
    const len = Math.hypot(ex, ez) || 1;
    const nx = ez / len;
    const nz = -ex / len;
    const sb0: [number, number, number] = [pA[0], yBottom, pA[1]];
    const sb1: [number, number, number] = [pB[0], yBottom, pB[1]];
    const st1: [number, number, number] = [pB[0], yTop, pB[1]];
    const st0: [number, number, number] = [pA[0], yTop, pA[1]];
    pushTri(sb0, st0, st1, nx, 0, nz);
    pushTri(sb0, st1, sb1, nx, 0, nz);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.computeBoundingSphere();
  geom.userData.disposable = true;
  return geom;
}

/**
 * Clean architectural perimeter edge segments for a mitered wall (omits internal corner seam lines!).
 */
function createMiteredWallOutlineGeometry(
  miter: MiteredWallGeometry,
  yPad = 0.004
): THREE.BufferGeometry {
  const [q0, q1, q2, q3] = miter.outerQuad;
  const yb = miter.yBottom - yPad;
  const yt = miter.yTop + yPad;
  const pts: number[] = [];
  const seg = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
    pts.push(ax, ay, az, bx, by, bz);
  };

  // Long outer & inner horizontal edges (top and bottom)
  seg(q0[0], yt, q0[1], q1[0], yt, q1[1]);
  seg(q0[0], yb, q0[1], q1[0], yb, q1[1]);
  seg(q3[0], yt, q3[1], q2[0], yt, q2[1]);
  seg(q3[0], yb, q3[1], q2[0], yb, q2[1]);

  // Vertical corner edges
  seg(q0[0], yb, q0[1], q0[0], yt, q0[1]);
  seg(q1[0], yb, q1[1], q1[0], yt, q1[1]);
  seg(q2[0], yb, q2[1], q2[0], yt, q2[1]);
  seg(q3[0], yb, q3[1], q3[0], yt, q3[1]);

  // End-cap horizontal edges ONLY on unjoined free ends (keeps miter corners razor clean!)
  if (!miter.startJoined) {
    seg(q0[0], yt, q0[1], q3[0], yt, q3[1]);
    seg(q0[0], yb, q0[1], q3[0], yb, q3[1]);
  }
  if (!miter.endJoined) {
    seg(q1[0], yt, q1[1], q2[0], yt, q2[1]);
    seg(q1[0], yb, q1[1], q2[0], yb, q2[1]);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  geom.userData.disposable = true;
  return geom;
}

function buildOptimizedCompositeElement(
  el: BimElementQuantity,
  comp: ConstructionComposite,
  pool: BimSceneAssetPool,
  flags: {
    isRelocated: boolean;
    isQtyChanged: boolean;
    isAdded: boolean;
    isSoftwareGl: boolean;
    miteredWall?: MiteredWallGeometry;
  }
): { group: THREE.Group; hitMesh: THREE.Mesh } {
  const [rawW, rawH, rawD] = el.dimensions;
  const w = Math.max(0.12, rawW);
  const h = Math.max(0.12, rawH);
  const d = Math.max(0.12, rawD);
  const lower = el.ifcType.toLowerCase();
  const overrideTint = flags.isRelocated ? '#D97706' : flags.isQtyChanged || flags.isAdded ? '#0D9488' : null;

  // Mitered multi-layer wall rendered directly in world coordinates — ZERO corner notches, ZERO overlap, ZERO Z-fighting!
  if (lower.includes('wall') && flags.miteredWall) {
    const miter = flags.miteredWall;
    const group = new THREE.Group();
    group.userData = { element: el };

    let mainBandMesh: THREE.Mesh | null = null;
    for (const band of miter.bands) {
      const geom = createMiteredPrismGeometry(band.quad, miter.yBottom, miter.yTop);
      const mat = pool.getMaterial(overrideTint || band.color, band.roughness, 0.04);
      const mesh = new THREE.Mesh(geom, mat);
      if (!flags.isSoftwareGl) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
      mesh.userData = { element: el };
      group.add(mesh);
      if (!mainBandMesh) mainBandMesh = mesh;
    }

    // Crisp single perimeter wireframe (omits internal corner crossing lines!)
    const outlineGeom = createMiteredWallOutlineGeometry(miter);
    const edges = new THREE.LineSegments(outlineGeom, pool.edgeMatDefault);
    group.add(edges);

    // Full-wall invisible hit proxy if multiple thin skins exist so clicking anywhere on the wall always hits it
    if (miter.bands.length > 1) {
      const hitGeom = createMiteredPrismGeometry(miter.outerQuad, miter.yBottom, miter.yTop);
      const hitMat = pool.getMaterial('#ffffff', 1, 0, 0);
      hitMat.visible = false;
      const proxy = new THREE.Mesh(hitGeom, hitMat);
      proxy.userData = { element: el };
      group.add(proxy);
      return { group, hitMesh: proxy };
    }

    return { group, hitMesh: mainBandMesh! };
  }

  const group = new THREE.Group();
  group.position.set(el.position[0], el.position[1], el.position[2]);
  if (el.rotationY) group.rotation.y = el.rotationY;
  group.userData = { element: el };

  const addScaledBox = (
    sx: number,
    sy: number,
    sz: number,
    px: number,
    py: number,
    pz: number,
    mat: THREE.MeshStandardMaterial,
    castShadow = false
  ) => {
    const m = new THREE.Mesh(pool.unitBox, mat);
    m.scale.set(sx, sy, sz);
    m.position.set(px, py, pz);
    if (!flags.isSoftwareGl) {
      m.castShadow = castShadow;
      m.receiveShadow = true;
    }
    group.add(m);
    return m;
  };

  let hitMesh: THREE.Mesh;

  if (lower.includes('slab') || lower.includes('roof')) {
    // Layered horizontal slab/roof assembly (finish top coat, insulation/membrane edge, structural concrete core)
    const topColor = overrideTint || comp.layers[0]?.color || '#E5DDD3';
    const midLayer = comp.layers.find((l) => l.role === 'insulation' || l.role === 'membrane');
    const coreColor = overrideTint || comp.layers.find((l) => l.role === 'core')?.color || '#94A3B8';

    const topH = Math.max(0.03, h * 0.18);
    const midH = midLayer ? Math.max(0.03, h * 0.18) : 0;
    const coreH = Math.max(0.05, h - topH - midH);

    const coreMesh = addScaledBox(
      w,
      coreH,
      d,
      0,
      -h / 2 + coreH / 2,
      0,
      pool.getMaterial(coreColor, 0.84, 0.04),
      false
    );
    coreMesh.userData = { element: el };

    if (midLayer) {
      addScaledBox(
        w + 0.01,
        midH,
        d + 0.01,
        0,
        -h / 2 + coreH + midH / 2,
        0,
        pool.getMaterial(midLayer.color, 0.72, 0.06),
        false
      );
    }

    const topMesh = addScaledBox(
      w + 0.02,
      topH,
      d + 0.02,
      0,
      h / 2 - topH / 2,
      0,
      pool.getMaterial(topColor, 0.52, 0.08),
      false
    );
    topMesh.userData = { element: el };
    hitMesh = topMesh;
  } else if (lower.includes('column')) {
    hitMesh = addScaledBox(
      w,
      h,
      d,
      0,
      0,
      0,
      pool.getMaterial(overrideTint || '#94A3B8', 0.65, 0.1),
      true
    );
    hitMesh.userData = { element: el };
    addScaledBox(w * 1.18, 0.14, d * 1.18, 0, -h / 2 + 0.07, 0, pool.getMaterial('#475569', 0.45, 0.2));
    addScaledBox(w * 1.18, 0.12, d * 1.18, 0, h / 2 - 0.06, 0, pool.getMaterial('#64748B', 0.45, 0.2));
  } else if (lower.includes('beam')) {
    hitMesh = addScaledBox(
      w,
      h,
      d,
      0,
      0,
      0,
      pool.getMaterial(overrideTint || '#8A99AA', 0.62, 0.12),
      true
    );
    hitMesh.userData = { element: el };
  } else if (lower.includes('door')) {
    hitMesh = addScaledBox(
      w,
      h,
      d,
      0,
      0,
      0,
      pool.getMaterial(overrideTint || '#A97142', 0.58, 0.06),
      true
    );
    hitMesh.userData = { element: el };
    const frameMat = pool.getMaterial('#2D3B4A', 0.35, 0.35);
    addScaledBox(w + 0.08, 0.08, d + 0.06, 0, h / 2, 0, frameMat);
    addScaledBox(0.07, h, d + 0.06, -w / 2, 0, 0, frameMat);
    addScaledBox(0.07, h, d + 0.06, w / 2, 0, 0, frameMat);
    addScaledBox(0.05, 0.15, d + 0.12, w * 0.32, -0.05, 0, pool.getMaterial('#E2E8F0', 0.2, 0.85));
  } else {
    // Thermal-break double-glazed Window
    hitMesh = addScaledBox(
      w,
      h,
      d * 0.35,
      0,
      0,
      0,
      pool.getMaterial(overrideTint || '#60A5FA', 0.14, 0.22, 0.46),
      false
    );
    hitMesh.userData = { element: el };
    const mullionMat = pool.getMaterial('#334155', 0.3, 0.45);
    addScaledBox(w + 0.1, 0.07, d + 0.1, 0, -h / 2, 0, mullionMat);
    addScaledBox(w + 0.06, 0.06, d + 0.06, 0, h / 2, 0, mullionMat);
    addScaledBox(0.06, h, d + 0.05, -w / 2, 0, 0, mullionMat);
    addScaledBox(0.06, h, d + 0.05, w / 2, 0, 0, mullionMat);
    addScaledBox(0.05, h, d + 0.04, 0, 0, 0, mullionMat);
  }

  // Single crisp scaled architectural wireframe edge per element (reuses shared unitEdges!)
  const edges = new THREE.LineSegments(pool.unitEdges, pool.edgeMatDefault);
  edges.scale.set(w + 0.004, h + 0.004, d + 0.004);
  group.add(edges);

  return { group, hitMesh };
}

function buildSketchUpSectionGizmo(
  axis: 'y' | 'x' | 'z',
  offset: number,
  reversed: boolean,
  spanA: number,
  spanB: number,
  center: THREE.Vector3
): { gizmo: THREE.Group; dragHandle: THREE.Mesh } {
  const gizmo = new THREE.Group();
  const w = Math.max(10, spanA + 3.4);
  const h = Math.max(8, spanB + 3.4);

  const sheetMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({
      color: '#F97316',
      transparent: true,
      opacity: 0.13,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  sheetMesh.userData = { isSectionDragHandle: true };
  gizmo.add(sheetMesh);

  const borderPts = [
    new THREE.Vector3(-w / 2, -h / 2, 0),
    new THREE.Vector3(w / 2, -h / 2, 0),
    new THREE.Vector3(w / 2, h / 2, 0),
    new THREE.Vector3(-w / 2, h / 2, 0),
    new THREE.Vector3(-w / 2, -h / 2, 0),
  ];
  gizmo.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(borderPts),
      new THREE.LineBasicMaterial({ color: '#EA580C' })
    )
  );

  const arrowDir = reversed ? 1 : -1;
  const arrowMat = new THREE.MeshStandardMaterial({
    color: '#F97316',
    emissive: '#9A3412',
    emissiveIntensity: 0.25,
    roughness: 0.35,
  });
  const plateGeom = new THREE.BoxGeometry(0.42, 0.42, 0.08);
  const coneGeom = new THREE.ConeGeometry(0.24, 0.65, 8);
  for (const [cx, cy] of [
    [-w / 2, -h / 2],
    [w / 2, -h / 2],
    [w / 2, h / 2],
    [-w / 2, h / 2],
  ] as [number, number][]) {
    const ag = new THREE.Group();
    ag.position.set(cx, cy, 0);
    ag.add(new THREE.Mesh(plateGeom, arrowMat));
    const cone = new THREE.Mesh(coneGeom, arrowMat);
    cone.rotation.x = arrowDir > 0 ? Math.PI / 2 : -Math.PI / 2;
    cone.position.z = arrowDir * 0.42;
    ag.add(cone);
    gizmo.add(ag);
  }

  if (axis === 'y') {
    gizmo.rotation.x = -Math.PI / 2;
    gizmo.position.set(center.x, offset, center.z);
  } else if (axis === 'x') {
    gizmo.rotation.y = Math.PI / 2;
    gizmo.position.set(offset, center.y, center.z);
  } else {
    gizmo.position.set(center.x, center.y, offset);
  }

  return { gizmo, dragHandle: sheetMesh };
}

export const BimThreeViewer = React.memo(function BimThreeViewer({
  version,
  elements,
  stories,
  composites,
  baselineVersion,
  liveIfcMeshes,
  selectedGlobalId,
  selectedGlobalIds = [],
  hiddenIds = [],
  hiddenLayerIds = [],
  isolatedIds = null,
  compactMode = false,
  onExpandWorkbench,
  wireframeMode = false,
  coordinatePickActive = false,
  onPickCoordinatePoint,
  activeTool,
  geometryMethod,
  activeStorey,
  storeyBaseY,
  baseOffset,
  activeComposite,
  activeLayerName,
  activeLayerId,
  activeTypeId,
  drawThickness,
  drawHeight,
  referenceLine,
  snapOptions,
  sectionPlane,
  canEdit = true,
  isDirty = false,
  fitNonce = 0,
  fitSelectionNonce = 0,
  onChangeSectionPlane,
  onSelectElement,
  onClearSelection,
  onAddElement,
  onAddElements,
  onPetPaletteAction,
  onCursorCoordsChange,
}: BimThreeViewerProps) {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showRawIfcMesh, setShowRawIfcMesh] = useState(true);
  const [showLevelPlanes, setShowLevelPlanes] = useState(true);
  const [measurePoints, setMeasurePoints] = useState<[number, number, number][]>([]);
  const [drawAnchor, setDrawAnchor] = useState<{ tool: ArchiCadToolId; point: [number, number] } | null>(null);
  const drawStart = drawAnchor && drawAnchor.tool === activeTool ? drawAnchor.point : null;
  const setDrawStart = (pt: [number, number] | null) =>
    setDrawAnchor(pt ? { tool: activeTool, point: pt } : null);
  const [liveSnap, setLiveSnap] = useState<SnapResult | null>(null);
  const [trackerLengthInput, setTrackerLengthInput] = useState('');
  const [webglError, setWebglError] = useState<string | null>(null);
  const [petPalette, setPetPalette] = useState<{
    x: number;
    y: number;
    elementId: string;
    context: 'edge' | 'vertex';
  } | null>(null);

  const effectiveSelectedIds = selectedGlobalIds.length > 0
    ? selectedGlobalIds
    : selectedGlobalId
      ? [selectedGlobalId]
      : [];

  const propsRef = useRef({
    elements,
    composites,
    activeTool,
    geometryMethod,
    activeStorey,
    storeyBaseY,
    baseOffset,
    activeComposite,
    activeLayerName,
    activeLayerId,
    activeTypeId,
    drawThickness,
    drawHeight,
    referenceLine,
    snapOptions,
    sectionPlane,
    canEdit,
    compactMode,
    coordinatePickActive,
    onPickCoordinatePoint,
    drawStart,
    effectiveSelectedIds,
    onChangeSectionPlane,
    onSelectElement,
    onClearSelection,
    onAddElement,
    onAddElements,
    onCursorCoordsChange,
  });
  useEffect(() => {
    propsRef.current = {
      elements,
      composites,
      activeTool,
      geometryMethod,
      activeStorey,
      storeyBaseY,
      baseOffset,
      activeComposite,
      activeLayerName,
      activeLayerId,
      activeTypeId,
      drawThickness,
      drawHeight,
      referenceLine,
      snapOptions,
      sectionPlane,
      canEdit,
      compactMode,
      coordinatePickActive,
      onPickCoordinatePoint,
      drawStart,
      effectiveSelectedIds,
      onChangeSectionPlane,
      onSelectElement,
      onClearSelection,
      onAddElement,
      onAddElements,
      onCursorCoordsChange,
    };
  });

  const sceneCtxRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    pool: BimSceneAssetPool;
    grid: THREE.GridHelper;
    modelRoot: THREE.Group;
    levelPlanesGroup: THREE.Group;
    selectionGroup: THREE.Group;
    sectionGroup: THREE.Group;
    sectionDragMesh: THREE.Mesh | null;
    draftGroup: THREE.Group;
    measureGroup: THREE.Group;
    interactables: THREE.Mesh[];
    clipPlane: THREE.Plane;
    isSoftwareGl: boolean;
    requestRender: () => void;
    applyCameraPreset: (preset: CameraPreset) => void;
  } | null>(null);

  const hasLiveIfcMeshes = Boolean(liveIfcMeshes && liveIfcMeshes.length > 0);
  const isDrawingTool =
    !compactMode &&
    !coordinatePickActive &&
    (activeTool === 'wall' ||
      activeTool === 'column' ||
      activeTool === 'beam' ||
      activeTool === 'slab' ||
      activeTool === 'roof' ||
      activeTool === 'door' ||
      activeTool === 'window');

  // ArchiCAD Direct Keyboard Tracker (supports English, Persian ۰-۹, Arabic ٠-٩ digits) + Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.key === 'Escape') {
        if (petPalette) {
          setPetPalette(null);
          return;
        }
        setDrawStart(null);
        setMeasurePoints([]);
        setTrackerLengthInput('');
        return;
      }
      if (drawStart && (activeTool === 'wall' || activeTool === 'beam')) {
        const norm = normalizeEngineeringDigits(e.key);
        if (/^[0-9.]$/.test(norm)) {
          setTrackerLengthInput((prev) => prev + norm);
        } else if (e.key === 'Backspace') {
          setTrackerLengthInput((prev) => prev.slice(0, -1));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawStart, activeTool, petPalette]);

  // 1. Mount WebGLRenderer & Scene ONCE
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      queueMicrotask(() => setWebglError('مرورگر فعلی از نمایش سه‌بعدی WebGL پشتیبانی نمی‌کند.'));
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 920, container.clientHeight || 620);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#EEF4F8');
    scene.fog = new THREE.Fog('#EEF4F8', 48, 160);

    let envTex: THREE.Texture | null = null;
    if (!isSoftwareGl) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;
      pmrem.dispose();
    }

    const camera = new THREE.PerspectiveCamera(
      42,
      (container.clientWidth || 920) / (container.clientHeight || 620),
      0.1,
      360
    );
    camera.position.set(14, 11, 15);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 1.8, 0);
    controls.maxPolarAngle = Math.PI / 2 - 0.015;
    controls.minDistance = 2.0;
    controls.maxDistance = 140;
    controls.update();

    const hemi = new THREE.HemisphereLight('#FFFFFF', '#B7C6D4', 0.94);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight('#FFF7EA', 1.35);
    keyLight.position.set(18, 28, 16);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -26;
      keyLight.shadow.camera.right = 26;
      keyLight.shadow.camera.top = 26;
      keyLight.shadow.camera.bottom = -26;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#D2E8FF', 0.48);
    rimLight.position.set(-16, 12, -14);
    scene.add(rimLight);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(140, 140),
      new THREE.MeshStandardMaterial({ color: '#E4EDF3', roughness: 0.92, metalness: 0.02 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.04;
    if (!isSoftwareGl) ground.receiveShadow = true;
    scene.add(ground);

    const grid = new THREE.GridHelper(56, 56, '#8BA0B4', '#CBD6E0');
    grid.position.y = -0.01;
    scene.add(grid);

    const axesHelper = new THREE.AxesHelper(2.4);
    axesHelper.position.set(-10, 0.02, -8);
    scene.add(axesHelper);

    const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 9999);
    const pool = new BimSceneAssetPool(clipPlane, isSoftwareGl);

    const modelRoot = new THREE.Group();
    scene.add(modelRoot);
    const levelPlanesGroup = new THREE.Group();
    scene.add(levelPlanesGroup);
    const selectionGroup = new THREE.Group();
    scene.add(selectionGroup);
    const sectionGroup = new THREE.Group();
    scene.add(sectionGroup);
    const draftGroup = new THREE.Group();
    scene.add(draftGroup);
    const measureGroup = new THREE.Group();
    scene.add(measureGroup);

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 70);
        return;
      }
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const st = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 70);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = window.requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    const applyCameraPreset = (preset: CameraPreset) => {
      if (preset === 'fit_selection' && selectionGroup.children.length > 0) {
        _tmpBox.setFromObject(selectionGroup);
      } else {
        _tmpBox.setFromObject(modelRoot);
      }
      if (_tmpBox.isEmpty()) {
        _tmpCenter.set(0, 1.8, 0);
        _tmpSize.set(12, 4, 9);
      } else {
        _tmpBox.getCenter(_tmpCenter);
        _tmpBox.getSize(_tmpSize);
      }
      const radius = Math.max(
        preset === 'fit_selection' ? 2.6 : 4.8,
        Math.hypot(_tmpSize.x, _tmpSize.y, _tmpSize.z) * (preset === 'fit_selection' ? 0.9 : 0.68)
      );
      controls.target.copy(_tmpCenter);
      if (preset === 'top') {
        camera.position.set(_tmpCenter.x, _tmpCenter.y + radius * 1.95, _tmpCenter.z + 0.02);
      } else if (preset === 'front') {
        camera.position.set(_tmpCenter.x, _tmpCenter.y + radius * 0.25, _tmpCenter.z + radius * 1.85);
      } else if (preset === 'side') {
        camera.position.set(_tmpCenter.x + radius * 1.85, _tmpCenter.y + radius * 0.25, _tmpCenter.z);
      } else {
        camera.position.set(
          _tmpCenter.x + radius * 1.32,
          _tmpCenter.y + radius * 0.92,
          _tmpCenter.z + radius * 1.42
        );
      }
      controls.update();
      requestRender();
    };

    controls.addEventListener('change', requestRender);

    const ctxObj = {
      renderer,
      scene,
      camera,
      controls,
      pool,
      grid,
      modelRoot,
      levelPlanesGroup,
      selectionGroup,
      sectionGroup,
      sectionDragMesh: null as THREE.Mesh | null,
      draftGroup,
      measureGroup,
      interactables: [] as THREE.Mesh[],
      clipPlane,
      isSoftwareGl,
      requestRender,
      applyCameraPreset,
    };
    sceneCtxRef.current = ctxObj;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };
    let draggingSection = false;
    let dragStartScreenY = 0;
    let dragStartOffset = 0;
    let lastMoveTs = 0;

    const updatePointer = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const adaptiveTol = () => {
      const camDist = camera.position.distanceTo(controls.target);
      return Math.max(0.14, Math.min(0.65, camDist * 0.022));
    };

    const handlePointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
      const p = propsRef.current;
      if (p.compactMode) return;
      if (p.sectionPlane.active && p.sectionPlane.visible && ctxObj.sectionDragMesh && p.activeTool === 'section') {
        updatePointer(e);
        raycaster.setFromCamera(pointer, camera);
        const secHits = raycaster.intersectObject(ctxObj.sectionDragMesh, false);
        if (secHits.length > 0) {
          draggingSection = true;
          dragStartScreenY = e.clientY;
          dragStartOffset = p.sectionPlane.offset;
          controls.enabled = false;
          renderer.domElement.style.cursor = 'ns-resize';
          return;
        }
      }

      // If left-clicking with a 2-point drawing tool and no start point yet, capture start immediately so BOTH click-click and drag-release work!
      const isTwoPointTool =
        !p.coordinatePickActive &&
        (p.activeTool === 'wall' ||
          p.activeTool === 'beam' ||
          p.activeTool === 'slab' ||
          p.activeTool === 'roof');
      if (e.button === 0 && p.canEdit && isTwoPointTool && !p.drawStart) {
        updatePointer(e);
        raycaster.setFromCamera(pointer, camera);
        _workPlane.set(new THREE.Vector3(0, 1, 0), -(p.storeyBaseY + p.baseOffset));
        if (raycaster.ray.intersectPlane(_workPlane, _tmpVec)) {
          const snap = findArchiCadSnap(
            [_tmpVec.x, _tmpVec.z],
            p.elements,
            { ...p.snapOptions, toleranceMeters: adaptiveTol(), shiftLock: e.shiftKey },
            null
          );
          propsRef.current.drawStart = snap.point;
          setDrawAnchor({ tool: p.activeTool, point: snap.point });
          setLiveSnap(snap);
        }
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const p = propsRef.current;
      if (draggingSection) {
        const dy = dragStartScreenY - e.clientY;
        const deltaMeters = Math.round((dy / 36) * 4) / 4;
        const clamped = Math.max(-14, Math.min(20, Math.round((dragStartOffset + deltaMeters) * 100) / 100));
        p.onChangeSectionPlane({ ...p.sectionPlane, offset: clamped });
        return;
      }

      const now = performance.now();
      if (now - lastMoveTs < 48) return;
      lastMoveTs = now;

      if (p.compactMode) return;

      const drawingActive =
        !p.coordinatePickActive &&
        (p.activeTool === 'wall' ||
          p.activeTool === 'column' ||
          p.activeTool === 'beam' ||
          p.activeTool === 'slab' ||
          p.activeTool === 'roof' ||
          p.activeTool === 'door' ||
          p.activeTool === 'window');

      // Only pay raycast + parent coordinate updates when actively drawing or picking coordinates
      if (!drawingActive && !p.coordinatePickActive) return;

      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      _workPlane.set(new THREE.Vector3(0, 1, 0), -(p.storeyBaseY + p.baseOffset));
      if (raycaster.ray.intersectPlane(_workPlane, _tmpVec)) {
        const snap = findArchiCadSnap(
          [_tmpVec.x, _tmpVec.z],
          p.elements,
          { ...p.snapOptions, toleranceMeters: adaptiveTol(), shiftLock: e.shiftKey },
          drawingActive ? p.drawStart : null
        );
        if (drawingActive) setLiveSnap(snap);
        p.onCursorCoordsChange?.({
          x: snap.point[0],
          y: p.storeyBaseY + p.baseOffset,
          z: snap.point[1],
          snapLabel: snap.label,
        });
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (draggingSection) {
        draggingSection = false;
        controls.enabled = true;
        renderer.domElement.style.cursor = '';
        return;
      }

      const p = propsRef.current;
      const moveDist = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);

      if (p.compactMode) return;

      // Coordinate known-point picking mode
      if (p.coordinatePickActive && e.button === 0 && moveDist <= 6 && p.onPickCoordinatePoint) {
        updatePointer(e);
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(ctxObj.interactables, false);
        if (hits.length > 0) {
          const pt = hits[0].point;
          p.onPickCoordinatePoint(threeToCanonical([pt.x, pt.y, pt.z]), 'رأس/سطح المان');
          return;
        }
        _workPlane.set(new THREE.Vector3(0, 1, 0), -(p.storeyBaseY + p.baseOffset));
        if (raycaster.ray.intersectPlane(_workPlane, _tmpVec)) {
          const snap = findArchiCadSnap(
            [_tmpVec.x, _tmpVec.z],
            p.elements,
            { ...p.snapOptions, toleranceMeters: adaptiveTol(), shiftLock: e.shiftKey },
            null
          );
          p.onPickCoordinatePoint(
            threeToCanonical([snap.point[0], p.storeyBaseY + p.baseOffset, snap.point[1]]),
            snap.label
          );
        }
        return;
      }

      const drawingActive =
        e.button === 0 &&
        p.canEdit &&
        (p.activeTool === 'wall' ||
          p.activeTool === 'column' ||
          p.activeTool === 'beam' ||
          p.activeTool === 'slab' ||
          p.activeTool === 'roof' ||
          p.activeTool === 'door' ||
          p.activeTool === 'window');

      // Right-click (non-drag) on an element opens the contextual Pet Palette
      if (e.button === 2 && moveDist <= 6 && !drawingActive) {
        updatePointer(e);
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(ctxObj.interactables, false);
        if (hits.length > 0) {
          const hitEl = hits[0].object.userData?.element as BimElementQuantity | undefined;
          if (hitEl) {
            p.onSelectElement?.(hitEl, false);
            const rect = renderer.domElement.getBoundingClientRect();
            const relX = Math.max(12, Math.min(rect.width - 230, e.clientX - rect.left + 8));
            const relY = Math.max(12, Math.min(rect.height - 92, e.clientY - rect.top - 12));
            const distToCenter = Math.hypot(
              hits[0].point.x - hitEl.position[0],
              hits[0].point.z - hitEl.position[2]
            );
            const halfSpan = Math.max(hitEl.dimensions[0], hitEl.dimensions[2]) * 0.35;
            setPetPalette({
              x: relX,
              y: relY,
              elementId: hitEl.globalId,
              context: distToCenter >= halfSpan ? 'vertex' : 'edge',
            });
            return;
          }
        }
        setPetPalette(null);
        return;
      }

      // In select/orbit mode ignore camera drags; in drawing mode allow click-click AND drag-release!
      if (!drawingActive && moveDist > 6) return;

      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);

      if (drawingActive && p.onAddElement) {
        _workPlane.set(new THREE.Vector3(0, 1, 0), -(p.storeyBaseY + p.baseOffset));
        if (raycaster.ray.intersectPlane(_workPlane, _tmpVec)) {
          const snap = findArchiCadSnap(
            [_tmpVec.x, _tmpVec.z],
            p.elements,
            { ...p.snapOptions, toleranceMeters: adaptiveTol(), shiftLock: e.shiftKey },
            p.drawStart
          );
          const comp = p.activeComposite;
          const basePsets = {
            isExternal: comp.isExternal,
            loadBearing: comp.loadBearing,
            fireRating: comp.fireRating,
            acousticRating: comp.acousticRating,
            reference: comp.code,
          };

          if (p.activeTool === 'column') {
            const dims: [number, number, number] = [0.4, p.drawHeight, 0.4];
            const calc = computeElementTakeoffValue('IfcColumn', dims);
            p.onAddElement({
              globalId: `AC_COL_${Date.now().toString(36).toUpperCase()}`,
              expressId: Math.floor(2000 + Math.random() * 7500),
              name: `ستون ${comp.code} #${p.elements.length + 1}`,
              ifcType: 'IfcColumn',
              storey: p.activeStorey,
              quantityType: calc.quantityType,
              originalUnit: calc.originalUnit,
              normalizedUnit: calc.normalizedUnit,
              value: calc.value,
              source: 'geometry_derived',
              position: [snap.point[0], Math.round((p.storeyBaseY + p.baseOffset + p.drawHeight / 2) * 100) / 100, snap.point[1]],
              dimensions: dims,
              rotationY: 0,
              compositeId: comp.id,
              layerName: p.activeLayerName,
              baseOffset: p.baseOffset,
              typeCode: comp.code,
              material: comp.layers.find((l) => l.role === 'core')?.name || comp.name,
              psets: basePsets,
            });
            return;
          }

          if (p.activeTool === 'door' || p.activeTool === 'window') {
            const isDoor = p.activeTool === 'door';
            const host = snap.hostElement;
            const dims: [number, number, number] = isDoor ? [1.1, 2.1, 0.24] : [1.8, 1.4, 0.22];
            const calc = computeElementTakeoffValue(isDoor ? 'IfcDoor' : 'IfcWindow', dims);
            const rotY = host
              ? host.rotationY ?? (host.dimensions[2] > host.dimensions[0] ? Math.PI / 2 : 0)
              : 0;
            p.onAddElement({
              globalId: `AC_${isDoor ? 'DOR' : 'WIN'}_${Date.now().toString(36).toUpperCase()}`,
              expressId: Math.floor(2000 + Math.random() * 7500),
              name: isDoor ? `درب ${comp.code} #${p.elements.length + 1}` : `پنجره ${comp.code} #${p.elements.length + 1}`,
              ifcType: isDoor ? 'IfcDoor' : 'IfcWindow',
              storey: p.activeStorey,
              quantityType: calc.quantityType,
              originalUnit: calc.originalUnit,
              normalizedUnit: calc.normalizedUnit,
              value: calc.value,
              source: 'geometry_derived',
              position: [
                snap.point[0],
                Math.round((p.storeyBaseY + p.baseOffset + (isDoor ? 1.05 : 1.65)) * 100) / 100,
                snap.point[1],
              ],
              dimensions: dims,
              rotationY: rotY,
              compositeId: comp.id,
              layerName: p.activeLayerName,
              baseOffset: p.baseOffset,
              typeCode: comp.code,
              material: comp.layers[0]?.name || comp.name,
              psets: basePsets,
            });
            return;
          }

          if (!p.drawStart) {
            setDrawAnchor({ tool: p.activeTool, point: snap.point });
            return;
          }
          // Avoid finishing on the initial pointerdown-click release at the exact same point
          if (Math.hypot(snap.point[0] - p.drawStart[0], snap.point[1] - p.drawStart[1]) < 0.25) {
            return;
          }
          if (p.activeTool === 'slab' || p.activeTool === 'roof') {
            const isRoof = p.activeTool === 'roof';
            const created = createSlabFromCorners(p.drawStart, snap.point, {
              name: isRoof ? `دال بام ${comp.code} #${p.elements.length + 1}` : `دال کف ${comp.code} #${p.elements.length + 1}`,
              storey: p.activeStorey,
              storeyBaseY: isRoof ? p.storeyBaseY + p.drawHeight : p.storeyBaseY,
              baseOffset: p.baseOffset,
              thickness: p.drawThickness,
              compositeId: comp.id,
              layerName: p.activeLayerName,
              typeCode: comp.code,
              material: comp.layers.find((l) => l.role === 'core')?.name || comp.name,
              psets: basePsets,
            });
            if (created) p.onAddElement(created);
            setDrawAnchor(null);
          } else if (p.activeTool === 'wall' && p.geometryMethod === 'rectangle' && p.onAddElements) {
            const walls = createRectangularWallsFromCorners(p.drawStart, snap.point, {
              namePrefix: comp.isExternal ? 'دیوار خارجی' : 'دیوار داخلی',
              storey: p.activeStorey,
              storeyBaseY: p.storeyBaseY,
              baseOffset: p.baseOffset,
              height: p.drawHeight,
              thickness: p.drawThickness,
              referenceLine: p.referenceLine,
              compositeId: comp.id,
              layerName: p.activeLayerName,
              typeCode: comp.code,
              material: comp.layers.find((l) => l.role === 'core')?.name || comp.name,
              psets: basePsets,
            });
            if (walls.length > 0) p.onAddElements(walls);
            setDrawAnchor(null);
          } else {
            const isBeam = p.activeTool === 'beam';
            const created = createWallOrBeamFromPoints(p.drawStart, snap.point, {
              ifcType: isBeam ? 'IfcBeam' : 'IfcWall',
              name: isBeam
                ? `تیر ${comp.code} #${p.elements.length + 1}`
                : `${comp.isExternal ? 'دیوار خارجی' : 'تیغه داخلی'} ${comp.code} #${p.elements.length + 1}`,
              storey: p.activeStorey,
              storeyBaseY: p.storeyBaseY,
              baseOffset: p.baseOffset,
              height: p.drawHeight,
              thickness: p.drawThickness,
              referenceLine: p.referenceLine,
              compositeId: comp.id,
              layerName: p.activeLayerName,
              typeCode: comp.code,
              material: comp.layers.find((l) => l.role === 'core')?.name || comp.name,
              psets: basePsets,
            });
            if (created) {
              p.onAddElement(created);
              setDrawAnchor(
                p.geometryMethod === 'chained' ? { tool: p.activeTool, point: snap.point } : null
              );
            }
          }
          return;
        }
      }

      const hits = raycaster.intersectObjects(ctxObj.interactables, false);
      if (hits.length === 0) {
        setPetPalette(null);
        if (e.button === 0 && !e.shiftKey && !drawingActive) {
          p.onClearSelection?.();
        }
        return;
      }

      if (p.activeTool === 'measure') {
        const pt = hits[0].point;
        const coord: [number, number, number] = [
          Math.round(pt.x * 100) / 100,
          Math.round(pt.y * 100) / 100,
          Math.round(pt.z * 100) / 100,
        ];
        setMeasurePoints((prev) => (prev.length >= 2 ? [coord] : [...prev, coord]));
        return;
      }

      const hitEl = hits[0].object.userData?.element as BimElementQuantity | undefined;
      if (hitEl && p.onSelectElement) {
        setPetPalette(null);
        p.onSelectElement(hitEl, e.shiftKey || e.ctrlKey || e.metaKey);
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      if (!propsRef.current.compactMode) {
        e.preventDefault();
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('contextmenu', handleContextMenu);

    const resizeObserver = new ResizeObserver(() => {
      if (disposed || !container) return;
      const w = Math.max(280, container.clientWidth);
      const h = Math.max(260, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', requestRender);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('contextmenu', handleContextMenu);
      controls.dispose();
      envTex?.dispose();
      pool.dispose();
      renderer.dispose();
      sceneCtxRef.current = null;
    };
  }, []);

  // 2. Rebuild BIM model ONLY when geometry/elements/composites/visibility actually change
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;

    while (ctx.modelRoot.children.length > 0) {
      const child = ctx.modelRoot.children[0];
      ctx.modelRoot.remove(child);
      child.traverse((obj) => {
        if ((obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) && obj.geometry?.userData?.disposable) {
          obj.geometry.dispose();
        }
      });
    }
    ctx.interactables = [];

    const hiddenStoreyNames = new Set(stories.filter((s) => !s.visible).map((s) => s.name));
    const hiddenLayerSet = new Set(hiddenLayerIds);
    const isolatedSet = isolatedIds && isolatedIds.length > 0 ? new Set(isolatedIds) : null;
    const isElementHidden = (el: BimElementQuantity) => {
      if (isolatedSet && !isolatedSet.has(el.globalId)) return true;
      if (hiddenIds.includes(el.globalId) || hiddenStoreyNames.has(el.storey)) return true;
      if (el.layerId && hiddenLayerSet.has(el.layerId)) return true;
      return false;
    };

    const useRawIfc = Boolean(hasLiveIfcMeshes && showRawIfcMesh && !isDirty);

    if (useRawIfc && liveIfcMeshes) {
      const elByExpress = new Map(elements.map((e) => [e.expressId, e]));
      for (const m of liveIfcMeshes) {
        const linkedEl = elByExpress.get(m.expressId);
        if (linkedEl && isElementHidden(linkedEl)) continue;

        const geom = new THREE.BufferGeometry();
        geom.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
        geom.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3));
        geom.setIndex(new THREE.BufferAttribute(m.indices, 1));
        geom.computeBoundingSphere();
        geom.userData.disposable = true;

        const [r, g, b, a] = m.color;
        const hex = `#${new THREE.Color(r, g, b).getHexString()}`;
        const mat = ctx.pool.getMaterial(hex, a < 0.9 ? 0.2 : 0.72, 0.08, a < 0.95 ? Math.max(0.35, a) : 1);
        mat.wireframe = wireframeMode;
        const mesh = new THREE.Mesh(geom, mat);
        if (linkedEl) {
          mesh.userData = { element: linkedEl };
          ctx.interactables.push(mesh);
        }
        ctx.modelRoot.add(mesh);
      }
    } else {
      const visibleElements = elements.filter((el) => !isElementHidden(el));
      const miteredWalls = computeMiteredWallGeometries(visibleElements, composites);
      const baselineByGid = new Map((baselineVersion?.elements ?? []).map((e) => [e.globalId, e]));

      for (const el of visibleElements) {
        const baseEl = baselineByGid.get(el.globalId);
        const isRelocated = Boolean(
          baseEl &&
            Math.hypot(
              baseEl.position[0] - el.position[0],
              baseEl.position[1] - el.position[1],
              baseEl.position[2] - el.position[2]
            ) >= 0.05
        );
        const isQtyChanged = Boolean(baseEl && Math.abs(baseEl.value - el.value) > 0.01);
        const isAdded = Boolean(baselineVersion && !baseEl);
        const comp = getCompositeForElement(el, composites);

        const { group, hitMesh } = buildOptimizedCompositeElement(el, comp, ctx.pool, {
          isRelocated,
          isQtyChanged,
          isAdded,
          isSoftwareGl: ctx.isSoftwareGl,
          miteredWall: miteredWalls.get(el.globalId),
        });
        group.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            obj.material.wireframe = wireframeMode;
          }
        });
        ctx.modelRoot.add(group);
        ctx.interactables.push(hitMesh);

        if (isRelocated && baseEl) {
          const ghostEdges = new THREE.LineSegments(ctx.pool.unitEdges, ctx.pool.edgeMatGhost);
          ghostEdges.scale.set(
            Math.max(0.14, baseEl.dimensions[0]),
            Math.max(0.14, baseEl.dimensions[1]),
            Math.max(0.14, baseEl.dimensions[2])
          );
          ghostEdges.position.set(baseEl.position[0], baseEl.position[1], baseEl.position[2]);
          ctx.modelRoot.add(ghostEdges);
        }
      }
    }

    ctx.requestRender();
  }, [
    elements,
    stories,
    composites,
    baselineVersion,
    liveIfcMeshes,
    hasLiveIfcMeshes,
    showRawIfcMesh,
    isDirty,
    hiddenIds,
    hiddenLayerIds,
    isolatedIds,
    wireframeMode,
  ]);

  // 3. Decoupled Multi-Selection Highlight (uses exact mitered outline for walls!)
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    while (ctx.selectionGroup.children.length > 0) {
      const ch = ctx.selectionGroup.children[0];
      ctx.selectionGroup.remove(ch);
      if (ch instanceof THREE.LineSegments && ch.geometry?.userData?.disposable) {
        ch.geometry.dispose();
      }
    }
    const selSet = new Set(effectiveSelectedIds);
    const hasSelectedWall = elements.some(
      (el) => selSet.has(el.globalId) && el.ifcType.toLowerCase().includes('wall')
    );
    const miteredWalls = hasSelectedWall ? computeMiteredWallGeometries(elements, composites) : null;

    for (const sel of elements) {
      if (!selSet.has(sel.globalId)) continue;
      const miter = miteredWalls?.get(sel.globalId);
      if (miter) {
        const outlineGeom = createMiteredWallOutlineGeometry(miter, 0.018);
        const wire = new THREE.LineSegments(outlineGeom, ctx.pool.edgeMatSelected);
        ctx.selectionGroup.add(wire);
      } else {
        const wire = new THREE.LineSegments(ctx.pool.unitEdges, ctx.pool.edgeMatSelected);
        wire.scale.set(
          Math.max(0.16, sel.dimensions[0]) + 0.04,
          Math.max(0.16, sel.dimensions[1]) + 0.04,
          Math.max(0.16, sel.dimensions[2]) + 0.04
        );
        wire.position.set(sel.position[0], sel.position[1], sel.position[2]);
        if (sel.rotationY) wire.rotation.y = sel.rotationY;
        ctx.selectionGroup.add(wire);
      }
    }
    ctx.requestRender();
  }, [selectedGlobalId, selectedGlobalIds, elements, composites]);

  // 4. Story Level Datum Frames & Active Workplane Grid Position
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    ctx.grid.position.y = storeyBaseY - 0.01;
    while (ctx.levelPlanesGroup.children.length > 0) {
      const ch = ctx.levelPlanesGroup.children[0];
      ctx.levelPlanesGroup.remove(ch);
      if (ch instanceof THREE.Line) {
        ch.geometry.dispose();
        (ch.material as THREE.Material).dispose();
      }
    }
    if (showLevelPlanes) {
      for (const st of stories) {
        if (!st.visible) continue;
        const isCurrent = st.name === activeStorey;
        const r = 10;
        const pts = [
          new THREE.Vector3(-r, st.elevation, -r),
          new THREE.Vector3(r, st.elevation, -r),
          new THREE.Vector3(r, st.elevation, r),
          new THREE.Vector3(-r, st.elevation, r),
          new THREE.Vector3(-r, st.elevation, -r),
        ];
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({
            color: isCurrent ? '#0E7C7B' : '#94A3B8',
            transparent: true,
            opacity: isCurrent ? 0.65 : 0.28,
          })
        );
        ctx.levelPlanesGroup.add(line);
      }
    }
    ctx.requestRender();
  }, [stories, activeStorey, storeyBaseY, showLevelPlanes]);

  // 5. Auto-fit camera on version change or Fit All trigger
  useEffect(() => {
    sceneCtxRef.current?.applyCameraPreset('fit');
  }, [version.id, hasLiveIfcMeshes, fitNonce]);

  // 5b. Fit camera tightly around selected element(s)
  useEffect(() => {
    if (fitSelectionNonce > 0) {
      sceneCtxRef.current?.applyCameraPreset('fit_selection');
    }
  }, [fitSelectionNonce]);

  // 6. Decoupled SketchUp Section Plane (ZERO model rebuild — instant slicing!)
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;

    while (ctx.sectionGroup.children.length > 0) {
      const ch = ctx.sectionGroup.children[0];
      ctx.sectionGroup.remove(ch);
      ch.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material?.dispose();
        }
      });
    }
    ctx.sectionDragMesh = null;

    if (sectionPlane.active) {
      const sign = sectionPlane.reversed ? 1 : -1;
      if (sectionPlane.axis === 'y') {
        ctx.clipPlane.set(new THREE.Vector3(0, sign, 0), -sign * sectionPlane.offset);
      } else if (sectionPlane.axis === 'x') {
        ctx.clipPlane.set(new THREE.Vector3(sign, 0, 0), -sign * sectionPlane.offset);
      } else {
        ctx.clipPlane.set(new THREE.Vector3(0, 0, sign), -sign * sectionPlane.offset);
      }

      if (sectionPlane.visible) {
        _tmpBox.setFromObject(ctx.modelRoot);
        if (_tmpBox.isEmpty()) {
          _tmpCenter.set(0, 1.8, 0);
          _tmpSize.set(12, 4, 10);
        } else {
          _tmpBox.getCenter(_tmpCenter);
          _tmpBox.getSize(_tmpSize);
        }
        const spanA = sectionPlane.axis === 'x' ? _tmpSize.z : _tmpSize.x;
        const spanB = sectionPlane.axis === 'y' ? _tmpSize.z : _tmpSize.y;
        const { gizmo, dragHandle } = buildSketchUpSectionGizmo(
          sectionPlane.axis,
          sectionPlane.offset,
          sectionPlane.reversed,
          spanA,
          spanB,
          _tmpCenter
        );
        ctx.sectionGroup.add(gizmo);
        ctx.sectionDragMesh = dragHandle;
      }
    } else {
      ctx.clipPlane.set(new THREE.Vector3(0, -1, 0), 9999);
    }

    ctx.requestRender();
  }, [sectionPlane, elements.length]);

  // 7. ArchiCAD 3D Smart Snap Marker + Orange Guide Lines + Live Rubber-band Drawing Ghost
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;

    while (ctx.draftGroup.children.length > 0) {
      const ch = ctx.draftGroup.children[0];
      ctx.draftGroup.remove(ch);
      ch.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material?.dispose();
        }
      });
    }

    const workY = storeyBaseY + baseOffset;
    if (isDrawingTool && liveSnap) {
      const markerColor =
        liveSnap.kind === 'endpoint'
          ? '#10B981'
          : liveSnap.kind === 'midpoint' || liveSnap.kind === 'division'
            ? '#06B6D4'
            : liveSnap.kind === 'guide' || liveSnap.kind === 'extension'
              ? '#F97316'
              : '#0E7C7B';
      const marker = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.08, 0.24),
        new THREE.MeshBasicMaterial({ color: markerColor })
      );
      marker.position.set(liveSnap.point[0], workY + 0.06, liveSnap.point[1]);
      ctx.draftGroup.add(marker);

      for (const [gA, gB] of liveSnap.guideLines) {
        ctx.draftGroup.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(gA[0], workY + 0.04, gA[1]),
              new THREE.Vector3(gB[0], workY + 0.04, gB[1]),
            ]),
            new THREE.LineBasicMaterial({ color: '#F97316' })
          )
        );
      }

      if (drawStart && activeTool === 'wall' && geometryMethod === 'rectangle') {
        const minX = Math.min(drawStart[0], liveSnap.point[0]);
        const maxX = Math.max(drawStart[0], liveSnap.point[0]);
        const minZ = Math.min(drawStart[1], liveSnap.point[1]);
        const maxZ = Math.max(drawStart[1], liveSnap.point[1]);
        const rw = maxX - minX;
        const rd = maxZ - minZ;
        if (rw >= 0.4 && rd >= 0.4) {
          const mat = new THREE.MeshStandardMaterial({ color: '#0EA5E9', transparent: true, opacity: 0.36 });
          const midY = workY + drawHeight / 2;
          const t = drawThickness;
          const addGhost = (sx: number, sy: number, sz: number, px: number, py: number, pz: number) => {
            const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
            m.position.set(px, py, pz);
            ctx.draftGroup.add(m);
          };
          // Clean non-overlapping perimeter preview while dragging
          addGhost(rw + t, drawHeight, t, (minX + maxX) / 2, midY, minZ);
          addGhost(rw + t, drawHeight, t, (minX + maxX) / 2, midY, maxZ);
          if (rd > t) {
            addGhost(t, drawHeight, rd - t, minX, midY, (minZ + maxZ) / 2);
            addGhost(t, drawHeight, rd - t, maxX, midY, (minZ + maxZ) / 2);
          }
        }
      } else if (drawStart && (activeTool === 'wall' || activeTool === 'beam')) {
        const dx = liveSnap.point[0] - drawStart[0];
        const dz = liveSnap.point[1] - drawStart[1];
        const len = Math.hypot(dx, dz);
        if (len >= 0.2) {
          const previewH = activeTool === 'beam' ? 0.35 : drawHeight;
          const previewY = activeTool === 'beam' ? workY + drawHeight - 0.18 : workY + drawHeight / 2;
          const ghost = new THREE.Mesh(
            new THREE.BoxGeometry(len, previewH, drawThickness),
            new THREE.MeshStandardMaterial({ color: '#0EA5E9', transparent: true, opacity: 0.42 })
          );
          ghost.position.set((drawStart[0] + liveSnap.point[0]) / 2, previewY, (drawStart[1] + liveSnap.point[1]) / 2);
          ghost.rotation.y = -Math.atan2(dz, dx);
          ctx.draftGroup.add(ghost);

          ctx.draftGroup.add(
            new THREE.Line(
              new THREE.BufferGeometry().setFromPoints([
                new THREE.Vector3(drawStart[0], workY + 0.08, drawStart[1]),
                new THREE.Vector3(liveSnap.point[0], workY + 0.08, liveSnap.point[1]),
              ]),
              new THREE.LineBasicMaterial({ color: '#0284C7' })
            )
          );
        }
      } else if (drawStart && (activeTool === 'slab' || activeTool === 'roof')) {
        const w = Math.abs(liveSnap.point[0] - drawStart[0]);
        const d = Math.abs(liveSnap.point[1] - drawStart[1]);
        if (w >= 0.3 && d >= 0.3) {
          const ghost = new THREE.Mesh(
            new THREE.BoxGeometry(w, drawThickness, d),
            new THREE.MeshStandardMaterial({ color: '#0EA5E9', transparent: true, opacity: 0.38 })
          );
          ghost.position.set(
            (drawStart[0] + liveSnap.point[0]) / 2,
            (activeTool === 'roof' ? workY + drawHeight : workY) + drawThickness / 2,
            (drawStart[1] + liveSnap.point[1]) / 2
          );
          ctx.draftGroup.add(ghost);
        }
      }
    }

    ctx.requestRender();
  }, [isDrawingTool, liveSnap, drawStart, activeTool, geometryMethod, drawHeight, drawThickness, storeyBaseY, baseOffset]);

  // 7b. Switch OrbitControls Left-Button off while a drawing tool is active (Left = Draw, Right = Orbit, Wheel = Zoom)
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    if (isDrawingTool && canEdit) {
      ctx.controls.mouseButtons = {
        LEFT: null as unknown as THREE.MOUSE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.ROTATE,
      };
      ctx.renderer.domElement.style.cursor = 'crosshair';
    } else {
      ctx.controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN,
      };
      ctx.renderer.domElement.style.cursor = '';
    }
  }, [isDrawingTool, canEdit]);

  // 8. 2-point Distance Measure Markers
  useEffect(() => {
    const ctx = sceneCtxRef.current;
    if (!ctx) return;
    while (ctx.measureGroup.children.length > 0) {
      const ch = ctx.measureGroup.children[0];
      ctx.measureGroup.remove(ch);
      if (ch instanceof THREE.Mesh || ch instanceof THREE.Line) {
        ch.geometry?.dispose();
        if (Array.isArray(ch.material)) ch.material.forEach((m) => m.dispose());
        else ch.material?.dispose();
      }
    }
    const sphereGeom = new THREE.SphereGeometry(0.12, 12, 12);
    const sphereMat = new THREE.MeshStandardMaterial({ color: '#E11D48', roughness: 0.3 });
    for (const pt of measurePoints) {
      const m = new THREE.Mesh(sphereGeom, sphereMat);
      m.position.set(pt[0], pt[1], pt[2]);
      ctx.measureGroup.add(m);
    }
    if (measurePoints.length === 2) {
      ctx.measureGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(...measurePoints[0]),
            new THREE.Vector3(...measurePoints[1]),
          ]),
          new THREE.LineBasicMaterial({ color: '#E11D48' })
        )
      );
    }
    ctx.requestRender();
  }, [measurePoints]);

  const handleTrackerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const len = Number(normalizeEngineeringDigits(trackerLengthInput));
    if (!drawStart || !liveSnap || !Number.isFinite(len) || len < 0.2 || !onAddElement) return;
    const dx = liveSnap.point[0] - drawStart[0];
    const dz = liveSnap.point[1] - drawStart[1];
    const curLen = Math.hypot(dx, dz) || 1;
    const ux = curLen > 0.05 ? dx / curLen : 1;
    const uz = curLen > 0.05 ? dz / curLen : 0;
    const endPt: [number, number] = [
      Math.round((drawStart[0] + ux * len) * 100) / 100,
      Math.round((drawStart[1] + uz * len) * 100) / 100,
    ];
    const isBeam = activeTool === 'beam';
    const created = createWallOrBeamFromPoints(drawStart, endPt, {
      ifcType: isBeam ? 'IfcBeam' : 'IfcWall',
      name: isBeam ? `تیر ${activeComposite.code} #${elements.length + 1}` : `دیوار ${activeComposite.code} #${elements.length + 1}`,
      storey: activeStorey,
      storeyBaseY,
      baseOffset,
      height: drawHeight,
      thickness: drawThickness,
      referenceLine,
      compositeId: activeComposite.id,
      layerName: activeLayerName,
      typeCode: activeComposite.code,
      material: activeComposite.layers.find((l) => l.role === 'core')?.name || activeComposite.name,
      psets: {
        isExternal: activeComposite.isExternal,
        loadBearing: activeComposite.loadBearing,
        fireRating: activeComposite.fireRating,
        acousticRating: activeComposite.acousticRating,
        reference: activeComposite.code,
      },
    });
    if (created) {
      created.layerId = activeLayerId || (isBeam ? 'lyr_struct' : 'lyr_wall_ext');
      created.typeId = activeTypeId;
      created.originKind = 'native';
      onAddElement(created);
      setDrawStart(geometryMethod === 'chained' ? endPt : null);
      setTrackerLengthInput('');
    }
  };

  const measuredDistance =
    measurePoints.length === 2
      ? Math.round(
          Math.hypot(
            measurePoints[1][0] - measurePoints[0][0],
            measurePoints[1][1] - measurePoints[0][1],
            measurePoints[1][2] - measurePoints[0][2]
          ) * 100
        ) / 100
      : null;

  return (
    <div
      className={`bg-[#EEF4F8] overflow-hidden flex flex-col relative ${
        isFullscreen && !compactMode ? 'fixed inset-3 z-50 rounded-xl border border-slate-300 shadow-2xl' : 'h-full w-full'
      }`}
    >
      {/* Expanded-mode slim camera & datum bar (hidden in Compact Mode for pure viewport!) */}
      {!compactMode && (
        <div className="px-3 py-1 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-[11px]" dir="rtl">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowLevelPlanes((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded transition-colors font-medium ${
                showLevelPlanes
                  ? 'bg-slate-200/80 text-[#0F2537]'
                  : 'text-slate-500 hover:bg-slate-200/50'
              }`}
            >
              <Layers className="w-3 h-3" />
              <span>خطوط تراز</span>
            </button>
            {hasLiveIfcMeshes && !isDirty && (
              <button
                type="button"
                onClick={() => setShowRawIfcMesh((v) => !v)}
                className="px-2 py-0.5 rounded bg-slate-200/80 text-[#0F2537] font-medium"
              >
                {showRawIfcMesh ? 'هندسه خام IFC' : 'المان‌های قابل‌ویرایش'}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1">
            {(
              [
                { id: 'fit', label: 'جاگذاری' },
                { id: 'iso', label: 'ایزومتریک' },
                { id: 'top', label: 'بالا' },
                { id: 'front', label: 'جلو' },
                { id: 'side', label: 'جانبی' },
              ] as const
            ).map((cam) => (
              <button
                key={cam.id}
                type="button"
                onClick={() => sceneCtxRef.current?.applyCameraPreset(cam.id)}
                className="px-2 py-0.5 rounded hover:bg-slate-200/70 text-slate-600 hover:text-[#0F2537] font-medium transition-colors"
              >
                {cam.label}
              </button>
            ))}
            <span className="h-3.5 w-px bg-slate-300 mx-0.5" />
            <button
              type="button"
              onClick={() => {
                setMeasurePoints([]);
                setDrawStart(null);
                setPetPalette(null);
                sceneCtxRef.current?.applyCameraPreset('fit');
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-slate-200/70 text-slate-600"
              title="بازنشانی دید"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded hover:bg-slate-200/70 text-slate-700 font-medium"
              title={isFullscreen ? 'خروج تمام‌صفحه' : 'تمام‌صفحه'}
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      )}

      {/* Coordinate Known-Point Picking Banner */}
      {!compactMode && coordinatePickActive && (
        <div
          dir="rtl"
          className="px-3.5 py-1.5 bg-sky-600 text-white flex items-center justify-between gap-2 text-xs font-semibold"
        >
          <span className="flex items-center gap-1.5">
            <Crosshair className="w-4 h-4" />
            حالت انتخاب نقطهٔ معلوم فعال است — روی یک رأس یا سطح مدل کلیک کنید تا مختصات دقیق آن ثبت شود (Esc برای انصراف)
          </span>
        </div>
      )}

      {/* Active ArchiCAD 3D Drawing Tool Banner */}
      {!compactMode && isDrawingTool && canEdit && (
        <div
          dir="rtl"
          data-testid="3d-drawing-banner"
          className="px-3.5 py-1.5 bg-[#E6F6F3] border-b border-[#0E7C7B]/30 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#0B5D56]"
        >
          <span className="font-bold">
            {activeTool === 'column'
              ? 'ابزار ستون فعال است — روی صفحه کار کلیک چپ کنید تا ستون در تراز فعال قرار گیرد'
              : activeTool === 'door' || activeTool === 'window'
                ? `ابزار ${activeTool === 'door' ? 'درب' : 'پنجره'} فعال است — روی دیوار مورد نظر کلیک چپ کنید`
                : drawStart
                  ? 'نقطه دوم را کلیک کنید (یا طول دقیق را با ارقام فارسی/انگلیسی تایپ و Enter بزنید · Esc برای پایان)'
                  : `ابزار ${
                      activeTool === 'wall'
                        ? geometryMethod === 'rectangle'
                          ? 'دیوار مستطیلی ۴ وجهی'
                          : 'دیوار'
                        : activeTool === 'beam'
                          ? 'تیر'
                          : activeTool === 'slab'
                            ? 'دال کف'
                            : 'بام'
                    } فعال است — کلیک چپ و کشیدن (یا دو کلیک) روی صفحه کار`}
          </span>
          <span className="text-[10px] text-slate-600">
            چرخش دوربین: کلیک راست · زوم: اسکرول ماوس
          </span>
        </div>
      )}

      {/* SketchUp Interactive Section Plane Control Strip */}
      {!compactMode && sectionPlane.active && (
        <div dir="rtl" className="px-3.5 py-2 bg-orange-50 border-b border-orange-200 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 font-bold text-orange-900">
              <Scissors className="w-4 h-4 text-orange-600" />
              صفحه برش سه‌بعدی فعال (3D Cutaway)
            </span>
            <div className="inline-flex rounded-lg border border-orange-200 bg-white p-0.5 text-[11px]">
              {(
                [
                  { id: 'y', label: 'افقی (پلان Y)' },
                  { id: 'x', label: 'طولی (X)' },
                  { id: 'z', label: 'عرضی (Z)' },
                ] as const
              ).map((ax) => (
                <button
                  key={ax.id}
                  type="button"
                  onClick={() =>
                    onChangeSectionPlane({
                      ...sectionPlane,
                      axis: ax.id,
                      offset: ax.id === 'y' ? Math.max(1.5, storeyBaseY + 2.2) : 0,
                    })
                  }
                  className={`px-2 py-0.5 rounded font-semibold ${
                    sectionPlane.axis === ax.id
                      ? 'bg-orange-600 text-white'
                      : 'text-orange-900 hover:bg-orange-50'
                  }`}
                >
                  {ax.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                onChangeSectionPlane({ ...sectionPlane, reversed: !sectionPlane.reversed })
              }
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-orange-300 bg-white hover:bg-orange-100 text-orange-900 text-[11px] font-semibold"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>معکوس جهت برش</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onChangeSectionPlane({ ...sectionPlane, visible: !sectionPlane.visible })
              }
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-orange-300 bg-white hover:bg-orange-100 text-orange-900 text-[11px] font-semibold"
            >
              {sectionPlane.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{sectionPlane.visible ? 'مخفی‌کردن قاب برش' : 'نمایش قاب برش'}</span>
            </button>
          </div>
          <div className="flex items-center gap-2 min-w-[220px]">
            <span className="text-[11px] font-semibold text-orange-950 whitespace-nowrap tabular-nums">
              تراز برش: {toPersianDigits(sectionPlane.offset)} متر
            </span>
            <input
              type="range"
              aria-label="تراز صفحه برش سه‌بعدی"
              min={sectionPlane.axis === 'y' ? 0.2 : -12}
              max={sectionPlane.axis === 'y' ? 16 : 12}
              step={0.1}
              value={sectionPlane.offset}
              onChange={(e) =>
                onChangeSectionPlane({ ...sectionPlane, offset: Number(e.target.value) })
              }
              className="flex-1 accent-orange-600 cursor-pointer"
            />
          </div>
        </div>
      )}

      {/* Unobstructed High-Performance Single WebGL Canvas */}
      <div className="relative flex-1 min-h-[280px] w-full">
        {webglError ? (
          <div className="h-full min-h-[280px] flex items-center justify-center p-6 text-xs text-slate-600">
            {webglError}
          </div>
        ) : (
          <div
            ref={canvasMountRef}
            data-testid="bim-webgl-viewport"
            className={`w-full h-full min-h-[280px] ${
              coordinatePickActive || isDrawingTool
                ? 'cursor-crosshair'
                : activeTool === 'section' && sectionPlane.active
                  ? 'cursor-ns-resize'
                  : 'cursor-grab active:cursor-grabbing'
            }`}
          />
        )}

        {/* COMPACT MODE ONLY: Single Top-Right Expand Overlay Button — ZERO authoring chrome */}
        {compactMode && onExpandWorkbench && (
          <button
            type="button"
            dir="rtl"
            onClick={onExpandWorkbench}
            data-testid="expand-bim-workbench-btn"
            className="absolute top-3 right-3 z-20 inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900/95 px-3.5 py-2 text-xs font-bold text-white shadow-lg transition hover:bg-[#0E7C7B] hover:border-[#0E7C7B]"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>بزرگ‌نمایی میزکار BIM</span>
          </button>
        )}

        {/* EXPANDED MODE ONLY: Contextual Pet Palette clamped inside canvas */}
        {!compactMode && petPalette && canEdit && onPetPaletteAction && (
          <div
            dir="rtl"
            data-testid="bim-pet-palette"
            style={{ left: petPalette.x, top: petPalette.y }}
            className="absolute z-30 rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-white shadow-xl"
          >
            <div className="mb-1 flex items-center justify-between gap-2 px-1 text-[10px] text-slate-300">
              <span>پت‌پالت ({petPalette.context === 'vertex' ? 'گره / رأس' : 'لبه المان'})</span>
              <button
                type="button"
                onClick={() => setPetPalette(null)}
                className="text-slate-400 hover:text-white"
                aria-label="بستن پت‌پالت"
              >
                ×
              </button>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="جابجایی (+0.5m)"
                onClick={() => {
                  onPetPaletteAction('move', petPalette.elementId);
                  setPetPalette(null);
                }}
                className="flex flex-col items-center rounded px-2 py-1 text-[10px] hover:bg-[#0E7C7B]"
              >
                <Move className="h-3.5 w-3.5" />
                <span>جابجایی</span>
              </button>
              <button
                type="button"
                title="چرخش ۱۵ درجه"
                onClick={() => {
                  onPetPaletteAction('rotate', petPalette.elementId);
                  setPetPalette(null);
                }}
                className="flex flex-col items-center rounded px-2 py-1 text-[10px] hover:bg-[#0E7C7B]"
              >
                <RotateCw className="h-3.5 w-3.5" />
                <span>چرخش</span>
              </button>
              {petPalette.context === 'vertex' ? (
                <button
                  type="button"
                  title="کشش و تغییر طول (+0.5m)"
                  onClick={() => {
                    onPetPaletteAction('stretch', petPalette.elementId);
                    setPetPalette(null);
                  }}
                  className="flex flex-col items-center rounded px-2 py-1 text-[10px] hover:bg-[#0E7C7B]"
                >
                  <ArrowUpRight className="h-3.5 w-3.5" />
                  <span>تغییر طول</span>
                </button>
              ) : (
                <button
                  type="button"
                  title="آفست لبه (+0.25m)"
                  onClick={() => {
                    onPetPaletteAction('offset', petPalette.elementId);
                    setPetPalette(null);
                  }}
                  className="flex flex-col items-center rounded px-2 py-1 text-[10px] hover:bg-[#0E7C7B]"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  <span>آفست</span>
                </button>
              )}
              <button
                type="button"
                title="تکثیر المان"
                onClick={() => {
                  onPetPaletteAction('duplicate', petPalette.elementId);
                  setPetPalette(null);
                }}
                className="flex flex-col items-center rounded px-2 py-1 text-[10px] hover:bg-[#0E7C7B]"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>تکثیر</span>
              </button>
              <button
                type="button"
                title="حذف المان"
                onClick={() => {
                  onPetPaletteAction('delete', petPalette.elementId);
                  setPetPalette(null);
                }}
                className="flex flex-col items-center rounded px-2 py-1 text-[10px] text-rose-300 hover:bg-rose-600 hover:text-white"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>حذف</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom 3D Tracker Strip (Expanded Mode only) */}
      {!compactMode && (activeTool === 'measure' || (drawStart && (activeTool === 'wall' || activeTool === 'beam')) || (liveSnap && isDrawingTool)) && (
        <div dir="rtl" className="px-3.5 py-1.5 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-3 flex-wrap text-slate-700">
            {activeTool === 'measure' && (
              <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-bold">
                {measuredDistance !== null
                  ? `فاصله اندازه‌گیری‌شده: ${toPersianDigits(measuredDistance)} متر`
                  : measurePoints.length === 1
                    ? 'نقطه اول ثبت شد — روی نقطه دوم کلیک کنید'
                    : 'روی دو نقطه از مدل کلیک کنید'}
              </span>
            )}
            {liveSnap && isDrawingTool && (
              <div className="flex items-center gap-2 font-mono" dir="ltr">
                <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-semibold">
                  Snap: {liveSnap.label}
                </span>
                {liveSnap.distanceFromOrigin !== undefined && (
                  <span className="px-2 py-0.5 rounded bg-sky-50 text-sky-800 font-bold">
                    D: {liveSnap.distanceFromOrigin.toFixed(2)}m · A: {liveSnap.angleDeg}°
                  </span>
                )}
              </div>
            )}
          </div>

          {drawStart && (activeTool === 'wall' || activeTool === 'beam') && (
            <form onSubmit={handleTrackerSubmit} className="flex items-center gap-1.5">
              <span className="font-semibold text-sky-800">ترکر دقیق طول (متر):</span>
              <input
                type="text"
                inputMode="decimal"
                value={trackerLengthInput}
                onChange={(e) => setTrackerLengthInput(e.target.value)}
                placeholder="مثلاً 4.5 یا ۴.۵"
                className="w-24 rounded border border-sky-400 px-2 py-0.5 text-xs font-mono"
                dir="ltr"
              />
              <button
                type="submit"
                className="px-2.5 py-0.5 rounded bg-sky-600 text-white font-semibold hover:bg-sky-700"
              >
                ثبت (Enter)
              </button>
              <button
                type="button"
                onClick={() => setDrawStart(null)}
                className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 hover:bg-slate-200"
              >
                پایان
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
});
