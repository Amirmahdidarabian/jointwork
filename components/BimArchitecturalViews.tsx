'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Printer,
  Compass,
  Layers,
  Scissors,
  Building2,
  FileText,
  Magnet,
  ZoomIn,
  ZoomOut,
  Maximize,
  Eye,
  Upload,
  Download,
  ExternalLink,
  Trash2,
  AlertTriangle,
  FolderOpen,
} from 'lucide-react';
import type {
  BimDrawingSheet,
  BimElementQuantity,
  BimModelVersion,
  BimStoryLevel,
  ConstructionComposite,
  ConstructionHatchType,
} from '@/lib/types';
import {
  computeMiteredWallGeometries,
  createRectangularWallsFromCorners,
  createSlabFromCorners,
  createWallOrBeamFromPoints,
  findArchiCadSnap,
  getCompositeForElement,
  type ArchiCadToolId,
  type GeometryMethod,
  type ReferenceLineMode,
  type SnapOptions,
  type SnapResult,
} from '@/lib/bimCad';
import { computeElementTakeoffValue } from '@/lib/bim';
import { REVIT_NO_SHEETS_INFO } from '@/lib/ifcSemantics';
import { normalizeEngineeringDigits, threeToCanonical, type Vec3 } from '@/lib/bimCoordinates';
import type { SketchUpSectionState } from './BimThreeViewer';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';

export type ArchitecturalViewMode = 'plan' | 'section' | 'elevation' | 'sheet';

interface BimArchitecturalViewsProps {
  mode: ArchitecturalViewMode;
  projectName: string;
  version: BimModelVersion;
  elements: BimElementQuantity[];
  stories: BimStoryLevel[];
  composites: ConstructionComposite[];
  selectedGlobalId?: string | null;
  hiddenIds?: string[];
  hiddenLayerIds?: string[];
  isolatedIds?: string[] | null;
  coordinatePickActive?: boolean;
  onPickCoordinatePoint?: (ptCanonical: Vec3, snapLabel: string) => void;
  activeTool: ArchiCadToolId;
  geometryMethod: GeometryMethod;
  activeStorey: string;
  storeyBaseY: number;
  baseOffset: number;
  activeComposite: ConstructionComposite;
  activeLayerName: string;
  drawThickness: number;
  drawHeight: number;
  referenceLine: ReferenceLineMode;
  snapOptions: SnapOptions;
  sectionPlane: SketchUpSectionState;
  traceEnabled: boolean;
  detailLevel: 'detail' | 'schematic';
  canEdit?: boolean;
  onSelectElement?: (el: BimElementQuantity, additive?: boolean) => void;
  onAddElement?: (el: BimElementQuantity) => void;
  onAddElements?: (els: BimElementQuantity[]) => void;
  onChangeViewMode?: (mode: ArchitecturalViewMode) => void;
  onCursorCoordsChange?: (info: { x: number; y: number; z: number; snapLabel: string }) => void;
  canManageSheets?: boolean;
  busySheets?: boolean;
  onAttachSheetFile?: (file: File) => void;
  onApplySheetsManifestFile?: (file: File) => void;
  onDeleteSheet?: (sheetId: string) => void;
}

interface HitItem {
  el: BimElementQuantity;
  cx: number;
  cy: number;
  hw: number;
  hh: number;
  rotY: number;
}

interface PlanTransform {
  cssW: number;
  cssH: number;
  cx: number;
  cz: number;
  scale: number;
  toX: (wx: number) => number;
  toY: (wz: number) => number;
  fromScreen: (sx: number, sy: number) => [number, number];
}

function getBounds(elements: BimElementQuantity[]) {
  if (elements.length === 0) {
    return { minX: -6, maxX: 6, minY: 0, maxY: 4, minZ: -5, maxZ: 5 };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const el of elements) {
    const [x, y, z] = el.position;
    const [w, h, d] = el.dimensions;
    const rot = el.rotationY ?? 0;
    const cos = Math.abs(Math.cos(rot));
    const sin = Math.abs(Math.sin(rot));
    const effW = w * cos + d * sin;
    const effD = w * sin + d * cos;
    minX = Math.min(minX, x - effW / 2);
    maxX = Math.max(maxX, x + effW / 2);
    minY = Math.min(minY, y - h / 2);
    maxY = Math.max(maxY, y + h / 2);
    minZ = Math.min(minZ, z - effD / 2);
    maxZ = Math.max(maxZ, z + effD / 2);
  }
  return {
    minX: Math.min(minX, -2),
    maxX: Math.max(maxX, 2),
    minY: Math.min(minY, 0),
    maxY: Math.max(maxY, 3.5),
    minZ: Math.min(minZ, -2),
    maxZ: Math.max(maxZ, 2),
  };
}

/**
 * Draws authentic architectural CAD hatch patterns inside a local rect for executive construction details.
 */
export function drawArchitecturalHatch(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  hatch: ConstructionHatchType,
  baseColor: string
) {
  ctx.save();
  ctx.fillStyle = baseColor;
  ctx.fillRect(x, y, w, h);
  if (w < 2.2 || h < 2.2 || hatch === 'solid' || hatch === 'glass' || hatch === 'wood') {
    ctx.restore();
    return;
  }
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  if (hatch === 'insulation') {
    // Classic ArchiCAD/Revit sinusoidal batt insulation wave!
    ctx.strokeStyle = '#92400E';
    ctx.lineWidth = 0.85;
    const alongX = w >= h;
    ctx.beginPath();
    if (alongX) {
      const step = Math.max(4, Math.min(8, h * 0.75));
      for (let px = x; px <= x + w + step; px += step) {
        const up = Math.floor((px - x) / step) % 2 === 0;
        ctx.lineTo(px, up ? y + 1.2 : y + h - 1.2);
      }
    } else {
      const step = Math.max(4, Math.min(8, w * 0.75));
      for (let py = y; py <= y + h + step; py += step) {
        const left = Math.floor((py - y) / step) % 2 === 0;
        ctx.lineTo(left ? x + 1.2 : x + w - 1.2, py);
      }
    }
    ctx.stroke();
  } else if (hatch === 'brick') {
    ctx.strokeStyle = '#7C2D12';
    ctx.lineWidth = 0.7;
    const step = 6;
    for (let d = -h; d < w + h; d += step) {
      ctx.beginPath();
      ctx.moveTo(x + d, y);
      ctx.lineTo(x + d - h, y + h);
      ctx.stroke();
    }
  } else if (hatch === 'concrete') {
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 0.7;
    const step = 7;
    for (let d = -h; d < w + h; d += step) {
      ctx.beginPath();
      ctx.moveTo(x + d, y);
      ctx.lineTo(x + d - h, y + h);
      ctx.stroke();
    }
    // Concrete aggregate speckles
    ctx.fillStyle = '#334155';
    for (let px = x + 3; px < x + w - 2; px += 9) {
      for (let py = y + 3; py < y + h - 2; py += 8) {
        ctx.fillRect(px, py, 1.3, 1.3);
      }
    }
  } else if (hatch === 'diagonal' || hatch === 'steel') {
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 0.65;
    for (let d = -h; d < w + h; d += 5) {
      ctx.beginPath();
      ctx.moveTo(x + d, y);
      ctx.lineTo(x + d - h, y + h);
      ctx.stroke();
    }
  } else if (hatch === 'plaster') {
    ctx.fillStyle = '#64748B';
    for (let px = x + 2; px < x + w - 1; px += 6) {
      for (let py = y + 2; py < y + h - 1; py += 6) {
        ctx.fillRect(px, py, 0.9, 0.9);
      }
    }
  }
  ctx.restore();
}

function renderPlanCanvas(
  canvas: HTMLCanvasElement,
  elements: BimElementQuantity[],
  traceElements: BimElementQuantity[],
  composites: ConstructionComposite[],
  selectedGlobalId: string | null | undefined,
  storeyFilter: string,
  viewState: { zoom: number; panX: number; panY: number },
  detailLevel: 'detail' | 'schematic',
  draftOverlay?: {
    activeTool: ArchiCadToolId;
    geometryMethod: GeometryMethod;
    drawStart: [number, number] | null;
    liveSnap: SnapResult | null;
    drawThickness: number;
    referenceLine: ReferenceLineMode;
    sectionPlane?: SketchUpSectionState;
  }
): { hits: HitItem[]; transform: PlanTransform } {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = canvas.clientWidth || 860;
  const cssH = canvas.clientHeight || 580;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  const ctx = canvas.getContext('2d');

  const filtered =
    storeyFilter === 'all' ? elements : elements.filter((e) => e.storey === storeyFilter);
  const bounds = getBounds(filtered.length > 0 ? filtered : elements);
  const pad = 68;
  const worldW = Math.max(6, bounds.maxX - bounds.minX + 4);
  const worldD = Math.max(6, bounds.maxZ - bounds.minZ + 4);
  const baseScale = Math.min((cssW - pad * 2) / worldW, (cssH - pad * 2) / worldD);
  const scale = baseScale * viewState.zoom;

  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const toX = (wx: number) => cssW / 2 + viewState.panX + (wx - cx) * scale;
  const toY = (wz: number) => cssH / 2 + viewState.panY + (wz - cz) * scale;
  const fromScreen = (sx: number, sy: number): [number, number] => [
    cx + (sx - cssW / 2 - viewState.panX) / scale,
    cz + (sy - cssH / 2 - viewState.panY) / scale,
  ];
  const transform: PlanTransform = { cssW, cssH, cx, cz, scale, toX, toY, fromScreen };

  if (!ctx) return { hits: [], transform };
  ctx.scale(dpr, dpr);

  // ArchiCAD pure architectural white drafting canvas
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, cssW, cssH);

  // Crisp adaptive 1m & 0.25m architectural grid
  const [visMinX, visMinZ] = fromScreen(0, 0);
  const [visMaxX, visMaxZ] = fromScreen(cssW, cssH);
  const gridStep = scale > 90 ? 0.5 : 1;
  ctx.strokeStyle = '#EEF3F7';
  ctx.lineWidth = 1;
  for (let gx = Math.floor(visMinX); gx <= Math.ceil(visMaxX); gx += gridStep) {
    const sx = toX(gx);
    ctx.beginPath();
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, cssH);
    ctx.stroke();
  }
  for (let gz = Math.floor(visMinZ); gz <= Math.ceil(visMaxZ); gz += gridStep) {
    const sy = toY(gz);
    ctx.beginPath();
    ctx.moveTo(0, sy);
    ctx.lineTo(cssW, sy);
    ctx.stroke();
  }

  // ArchiCAD Blue Elevation Camera Markers (North / South / East / West) framing the building!
  const bLeft = toX(bounds.minX - 1.6);
  const bRight = toX(bounds.maxX + 1.6);
  const bTop = toY(bounds.minZ - 1.6);
  const bBottom = toY(bounds.maxZ + 1.6);
  ctx.save();
  ctx.strokeStyle = '#60A5FA';
  ctx.fillStyle = '#60A5FA';
  ctx.lineWidth = 1.1;
  // North elevation line
  ctx.beginPath();
  ctx.moveTo(bLeft + 24, bTop);
  ctx.lineTo(bRight - 24, bTop);
  ctx.stroke();
  ctx.fillRect((bLeft + bRight) / 2 - 14, bTop - 2, 28, 4);
  // South elevation line
  ctx.beginPath();
  ctx.moveTo(bLeft + 24, bBottom);
  ctx.lineTo(bRight - 24, bBottom);
  ctx.stroke();
  ctx.fillRect((bLeft + bRight) / 2 - 14, bBottom - 2, 28, 4);
  // West elevation line
  ctx.beginPath();
  ctx.moveTo(bLeft, bTop + 24);
  ctx.lineTo(bLeft, bBottom - 24);
  ctx.stroke();
  ctx.fillRect(bLeft - 2, (bTop + bBottom) / 2 - 14, 4, 28);
  // East elevation line
  ctx.beginPath();
  ctx.moveTo(bRight, bTop + 24);
  ctx.lineTo(bRight, bBottom - 24);
  ctx.stroke();
  ctx.fillRect(bRight - 2, (bTop + bBottom) / 2 - 14, 4, 28);
  ctx.restore();

  // Structural Axis bubbles (A, B, C & 1, 2, 3)
  const axisX = [bounds.minX, (bounds.minX + bounds.maxX) / 2, bounds.maxX];
  axisX.forEach((ax, i) => {
    const sx = toX(ax);
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(sx, 36);
    ctx.lineTo(sx, cssH - 28);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#0F2537';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(sx, 22, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0F2537';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String.fromCharCode(65 + i), sx, 22);
  });

  const axisZ = [bounds.minZ, (bounds.minZ + bounds.maxZ) / 2, bounds.maxZ];
  axisZ.forEach((az, i) => {
    const sy = toY(az);
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(36, sy);
    ctx.lineTo(cssW - 28, sy);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#0F2537';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(22, sy, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0F2537';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), 22, sy);
  });

  // ArchiCAD Trace & Reference (story below ghost underlay!)
  if (traceElements.length > 0) {
    ctx.save();
    for (const tel of traceElements) {
      const [wx, , wz] = tel.position;
      const [w, , d] = tel.dimensions;
      const pw = Math.max(4, w * scale);
      const ph = Math.max(4, d * scale);
      ctx.save();
      ctx.translate(toX(wx), toY(wz));
      if (tel.rotationY) ctx.rotate(-tel.rotationY);
      ctx.fillStyle = 'rgba(14, 165, 233, 0.12)';
      ctx.strokeStyle = 'rgba(2, 132, 199, 0.45)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.fillRect(-pw / 2, -ph / 2, pw, ph);
      ctx.strokeRect(-pw / 2, -ph / 2, pw, ph);
      ctx.restore();
    }
    ctx.restore();
  }

  const orderWeight = (t: string) => {
    const l = t.toLowerCase();
    if (l.includes('slab') || l.includes('roof')) return 0;
    if (l.includes('beam')) return 1;
    if (l.includes('wall')) return 2;
    if (l.includes('column')) return 3;
    return 4;
  };
  const sorted = [...filtered].sort((a, b) => orderWeight(a.ifcType) - orderWeight(b.ifcType));
  const miteredWalls = computeMiteredWallGeometries(sorted, composites);

  const hits: HitItem[] = [];

  for (const el of sorted) {
    const [wx, , wz] = el.position;
    const [w, , d] = el.dimensions;
    const rotY = el.rotationY ?? 0;
    const scx = toX(wx);
    const scy = toY(wz);
    const pw = Math.max(5, w * scale);
    const ph = Math.max(5, d * scale);
    const isSel = el.globalId === selectedGlobalId;
    const lower = el.ifcType.toLowerCase();
    const comp = getCompositeForElement(el, composites);

    if (lower.includes('wall')) {
      const miter = miteredWalls.get(el.globalId);
      if (miter) {
        const traceQuad = (q: [[number, number], [number, number], [number, number], [number, number]]) => {
          ctx.beginPath();
          ctx.moveTo(toX(q[0][0]), toY(q[0][1]));
          ctx.lineTo(toX(q[1][0]), toY(q[1][1]));
          ctx.lineTo(toX(q[2][0]), toY(q[2][1]));
          ctx.lineTo(toX(q[3][0]), toY(q[3][1]));
          ctx.closePath();
        };

        if (detailLevel === 'detail' && miter.bands.length > 1 && Math.min(pw, ph) >= 5) {
          for (const band of miter.bands) {
            ctx.save();
            traceQuad(band.quad);
            ctx.clip();
            const xs = band.quad.map((p) => toX(p[0]));
            const ys = band.quad.map((p) => toY(p[1]));
            const minBx = Math.min(...xs);
            const maxBx = Math.max(...xs);
            const minBy = Math.min(...ys);
            const maxBy = Math.max(...ys);
            drawArchitecturalHatch(ctx, minBx, minBy, maxBx - minBx, maxBy - minBy, band.hatch, band.color);
            ctx.restore();

            // Subtle internal skin separator along the long faces (never across joined corners)
            ctx.strokeStyle = 'rgba(51, 65, 85, 0.55)';
            ctx.lineWidth = 0.6;
            ctx.beginPath();
            ctx.moveTo(toX(band.quad[0][0]), toY(band.quad[0][1]));
            ctx.lineTo(toX(band.quad[1][0]), toY(band.quad[1][1]));
            ctx.stroke();
          }
        } else {
          traceQuad(miter.outerQuad);
          ctx.fillStyle = isSel ? '#0E7C7B' : comp.isExternal ? '#1E293B' : '#475569';
          ctx.fill();
        }

        // Crisp ArchiCAD architectural cut boundary pen (omits internal corner seams!)
        const [q0, q1, q2, q3] = miter.outerQuad;
        ctx.strokeStyle = isSel ? '#0284C7' : '#0F172A';
        ctx.lineWidth = isSel ? 2.4 : 1.5;
        ctx.beginPath();
        ctx.moveTo(toX(q0[0]), toY(q0[1]));
        ctx.lineTo(toX(q1[0]), toY(q1[1]));
        ctx.moveTo(toX(q3[0]), toY(q3[1]));
        ctx.lineTo(toX(q2[0]), toY(q2[1]));
        if (!miter.startJoined) {
          ctx.moveTo(toX(q0[0]), toY(q0[1]));
          ctx.lineTo(toX(q3[0]), toY(q3[1]));
        }
        if (!miter.endJoined) {
          ctx.moveTo(toX(q1[0]), toY(q1[1]));
          ctx.lineTo(toX(q2[0]), toY(q2[1]));
        }
        ctx.stroke();

        if (isSel) {
          ctx.strokeStyle = '#38BDF8';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo((toX(q0[0]) + toX(q3[0])) / 2, (toY(q0[1]) + toY(q3[1])) / 2);
          ctx.lineTo((toX(q1[0]) + toX(q2[0])) / 2, (toY(q1[1]) + toY(q2[1])) / 2);
          ctx.stroke();

          ctx.fillStyle = '#0E7C7B';
          ctx.font = 'bold 11px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText(`${el.name.slice(0, 24)} (${comp.code})`, scx, Math.max(46, scy - Math.max(pw, ph) / 2 - 5));
        }

        hits.push({ el, cx: scx, cy: scy, hw: pw / 2 + 5, hh: ph / 2 + 5, rotY });
        continue;
      }
    }

    ctx.save();
    ctx.translate(scx, scy);
    if (rotY) ctx.rotate(-rotY);

    const x1 = -pw / 2;
    const y1 = -ph / 2;

    if (lower.includes('slab') || lower.includes('roof')) {
      ctx.fillStyle = isSel ? 'rgba(14,124,123,0.14)' : '#F8FAFC';
      ctx.fillRect(x1, y1, pw, ph);
      ctx.strokeStyle = isSel ? '#0E7C7B' : '#94A3B8';
      ctx.lineWidth = isSel ? 2 : 1;
      ctx.strokeRect(x1, y1, pw, ph);
    } else if (lower.includes('column')) {
      drawArchitecturalHatch(ctx, x1, y1, pw, ph, 'concrete', isSel ? '#0E7C7B' : '#94A3B8');
      ctx.strokeStyle = isSel ? '#F59E0B' : '#0F172A';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(x1, y1, pw, ph);
    } else if (lower.includes('beam')) {
      ctx.save();
      ctx.setLineDash([5, 3]);
      ctx.strokeStyle = isSel ? '#0E7C7B' : '#64748B';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(x1, y1, pw, ph);
      ctx.restore();
    } else if (lower.includes('door')) {
      const span = Math.max(pw, ph);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x1, y1, pw, ph);
      ctx.strokeStyle = isSel ? '#0E7C7B' : '#B45309';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(x1, y1, pw, ph);
      ctx.beginPath();
      ctx.arc(x1, y1, span, 0, Math.PI / 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1, y1 + span);
      ctx.stroke();
    } else {
      ctx.fillStyle = isSel ? '#CCFBF1' : '#E0F2FE';
      ctx.fillRect(x1, y1, pw, ph);
      ctx.strokeStyle = isSel ? '#0E7C7B' : '#0284C7';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(x1, y1, pw, ph);
      ctx.beginPath();
      if (pw >= ph) {
        ctx.moveTo(x1, 0);
        ctx.lineTo(x1 + pw, 0);
      } else {
        ctx.moveTo(0, y1);
        ctx.lineTo(0, y1 + ph);
      }
      ctx.stroke();
    }
    ctx.restore();

    if (isSel) {
      ctx.fillStyle = '#0E7C7B';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`${el.name.slice(0, 24)} (${comp.code})`, scx, Math.max(46, scy - Math.max(pw, ph) / 2 - 5));
    }

    hits.push({ el, cx: scx, cy: scy, hw: pw / 2 + 5, hh: ph / 2 + 5, rotY });
  }

  // SketchUp Section Cut Line overlaid on Plan View
  const sp = draftOverlay?.sectionPlane;
  if (sp && sp.active && (sp.axis === 'x' || sp.axis === 'z')) {
    ctx.save();
    ctx.strokeStyle = '#EA580C';
    ctx.fillStyle = '#EA580C';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 5]);
    if (sp.axis === 'z') {
      const sy = toY(sp.offset);
      ctx.beginPath();
      ctx.moveTo(46, sy);
      ctx.lineTo(cssW - 46, sy);
      ctx.stroke();
      ctx.setLineDash([]);
      const dir = sp.reversed ? 1 : -1;
      for (const tx of [54, cssW - 54]) {
        ctx.beginPath();
        ctx.moveTo(tx, sy);
        ctx.lineTo(tx - 6, sy + dir * 12);
        ctx.lineTo(tx + 6, sy + dir * 12);
        ctx.closePath();
        ctx.fill();
      }
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('SECTION A-A', 64, sy - 6);
    } else {
      const sx = toX(sp.offset);
      ctx.beginPath();
      ctx.moveTo(sx, 46);
      ctx.lineTo(sx, cssH - 46);
      ctx.stroke();
      ctx.setLineDash([]);
      const dir = sp.reversed ? 1 : -1;
      for (const ty of [54, cssH - 54]) {
        ctx.beginPath();
        ctx.moveTo(sx, ty);
        ctx.lineTo(sx + dir * 12, ty - 6);
        ctx.lineTo(sx + dir * 12, ty + 6);
        ctx.closePath();
        ctx.fill();
      }
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('SECTION B-B', sx + 8, 56);
    }
    ctx.restore();
  }

  // ArchiCAD Smart Cursor, Snap Division Ticks, Orange Guides, Blue Reference Line & Live Rubber-band Preview
  const snap = draftOverlay?.liveSnap;
  const drawStart = draftOverlay?.drawStart;
  const tool = draftOverlay?.activeTool;
  if (
    draftOverlay &&
    snap &&
    (tool === 'wall' ||
      tool === 'beam' ||
      tool === 'slab' ||
      tool === 'roof' ||
      tool === 'column' ||
      tool === 'door' ||
      tool === 'window')
  ) {
    // 1. ArchiCAD Snap Division Ticks (25% / 50% / 75%) along hovered wall
    if (snap.divisionTicks && snap.divisionTicks.length > 0) {
      ctx.save();
      ctx.fillStyle = '#0284C7';
      for (const tick of snap.divisionTicks) {
        ctx.beginPath();
        ctx.arc(toX(tick[0]), toY(tick[1]), 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 2. Orange Dashed ArchiCAD Snap Guide Lines
    ctx.save();
    ctx.strokeStyle = '#F97316';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([6, 4]);
    for (const [gA, gB] of snap.guideLines) {
      ctx.beginPath();
      ctx.moveTo(toX(gA[0]), toY(gA[1]));
      ctx.lineTo(toX(gB[0]), toY(gB[1]));
      ctx.stroke();
    }
    ctx.restore();

    // 3. Rubber-band Geometry Preview (Single/Chained Wall, Rectangular 4-Wall Room, Slab/Roof)
    if (drawStart && tool === 'wall' && draftOverlay.geometryMethod === 'rectangle') {
      const rx1 = toX(Math.min(drawStart[0], snap.point[0]));
      const ry1 = toY(Math.min(drawStart[1], snap.point[1]));
      const rw = Math.abs(toX(snap.point[0]) - toX(drawStart[0]));
      const rh = Math.abs(toY(snap.point[1]) - toY(drawStart[1]));
      const thickPx = Math.max(4, draftOverlay.drawThickness * scale);
      ctx.save();
      ctx.strokeStyle = '#0284C7';
      ctx.lineWidth = thickPx;
      ctx.globalAlpha = 0.35;
      ctx.strokeRect(rx1, ry1, rw, rh);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#0369A1';
      ctx.lineWidth = 2;
      ctx.strokeRect(rx1, ry1, rw, rh);
      ctx.restore();
    } else if (drawStart && (tool === 'wall' || tool === 'beam')) {
      const sx1 = toX(drawStart[0]);
      const sy1 = toY(drawStart[1]);
      const sx2 = toX(snap.point[0]);
      const sy2 = toY(snap.point[1]);
      const dx = sx2 - sx1;
      const dy = sy2 - sy1;
      const pxLen = Math.hypot(dx, dy);
      if (pxLen > 3) {
        const thickPx = Math.max(4, draftOverlay.drawThickness * scale);
        const angle = Math.atan2(dy, dx);
        const shiftPx =
          draftOverlay.referenceLine === 'outer'
            ? thickPx / 2
            : draftOverlay.referenceLine === 'inner'
              ? -thickPx / 2
              : draftOverlay.referenceLine === 'core_outer'
                ? thickPx * 0.34
                : draftOverlay.referenceLine === 'core_inner'
                  ? -thickPx * 0.34
                  : 0;
        ctx.save();
        ctx.translate(sx1, sy1);
        ctx.rotate(angle);
        ctx.fillStyle = 'rgba(14, 165, 233, 0.25)';
        ctx.strokeStyle = '#0284C7';
        ctx.lineWidth = 1.4;
        ctx.fillRect(0, shiftPx - thickPx / 2, pxLen, thickPx);
        ctx.strokeRect(0, shiftPx - thickPx / 2, pxLen, thickPx);
        ctx.strokeStyle = '#0369A1';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(pxLen, 0);
        ctx.stroke();
        ctx.restore();
      }
    } else if (drawStart && (tool === 'slab' || tool === 'roof')) {
      const rx1 = toX(Math.min(drawStart[0], snap.point[0]));
      const ry1 = toY(Math.min(drawStart[1], snap.point[1]));
      const rw = Math.abs(toX(snap.point[0]) - toX(drawStart[0]));
      const rh = Math.abs(toY(snap.point[1]) - toY(drawStart[1]));
      ctx.save();
      ctx.fillStyle = 'rgba(14, 165, 233, 0.2)';
      ctx.strokeStyle = '#0284C7';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([6, 3]);
      ctx.fillRect(rx1, ry1, rw, rh);
      ctx.strokeRect(rx1, ry1, rw, rh);
      ctx.restore();
    }

    // 4. ArchiCAD Smart Cursor Glyph
    const spx = toX(snap.point[0]);
    const spy = toY(snap.point[1]);
    ctx.save();
    ctx.lineWidth = 2;
    if (snap.kind === 'endpoint') {
      ctx.strokeStyle = '#059669';
      ctx.fillStyle = '#10B981';
      ctx.fillRect(spx - 5, spy - 5, 10, 10);
      ctx.strokeRect(spx - 5, spy - 5, 10, 10);
    } else if (snap.kind === 'midpoint' || snap.kind === 'division') {
      ctx.strokeStyle = '#0891B2';
      ctx.fillStyle = '#ECFEFF';
      ctx.beginPath();
      ctx.moveTo(spx, spy - 7);
      ctx.lineTo(spx + 6, spy + 5);
      ctx.lineTo(spx - 6, spy + 5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (snap.kind === 'intersection') {
      ctx.strokeStyle = '#D97706';
      ctx.beginPath();
      ctx.moveTo(spx - 6, spy - 6);
      ctx.lineTo(spx + 6, spy + 6);
      ctx.moveTo(spx + 6, spy - 6);
      ctx.lineTo(spx - 6, spy + 6);
      ctx.stroke();
    } else if (snap.kind === 'perpendicular') {
      ctx.strokeStyle = '#7C3AED';
      ctx.beginPath();
      ctx.moveTo(spx - 6, spy + 5);
      ctx.lineTo(spx + 6, spy + 5);
      ctx.moveTo(spx, spy + 5);
      ctx.lineTo(spx, spy - 6);
      ctx.stroke();
    } else if (snap.kind === 'parallel') {
      ctx.strokeStyle = '#0284C7';
      ctx.beginPath();
      ctx.moveTo(spx - 5, spy - 4);
      ctx.lineTo(spx + 3, spy + 4);
      ctx.moveTo(spx - 1, spy - 6);
      ctx.lineTo(spx + 7, spy + 2);
      ctx.stroke();
    } else {
      ctx.strokeStyle = snap.kind === 'guide' || snap.kind === 'extension' ? '#EA580C' : '#0284C7';
      ctx.beginPath();
      ctx.arc(spx, spy, 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Floating ArchiCAD Tracker Pill
    const trackerText =
      snap.distanceFromOrigin !== undefined
        ? `D: ${snap.distanceFromOrigin.toFixed(2)}m | A: ${snap.angleDeg}°`
        : `${snap.point[0].toFixed(2)}, ${snap.point[1].toFixed(2)}`;
    const boxW = Math.max(118, trackerText.length * 6.8 + 18);
    const tx = Math.min(cssW - boxW - 10, spx + 14);
    const ty = Math.max(14, spy - 32);
    ctx.fillStyle = '#0F2537';
    ctx.fillRect(tx, ty, boxW, 22);
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 1;
    ctx.strokeRect(tx, ty, boxW, 22);
    ctx.fillStyle = '#FFFFFF';
    ctx.direction = 'ltr';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(trackerText, tx + 7, ty + 11);
    ctx.restore();
  }

  // Overall bottom dimension line
  const dimY = cssH - 20;
  const leftX = toX(bounds.minX);
  const rightX = toX(bounds.maxX);
  ctx.strokeStyle = '#0F2537';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(leftX, dimY);
  ctx.lineTo(rightX, dimY);
  ctx.moveTo(leftX, dimY - 5);
  ctx.lineTo(leftX, dimY + 5);
  ctx.moveTo(rightX, dimY - 5);
  ctx.lineTo(rightX, dimY + 5);
  ctx.stroke();

  const totalSpanX = Math.round((bounds.maxX - bounds.minX) * 100) / 100;
  ctx.fillStyle = '#0F2537';
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`${toPersianDigits(totalSpanX)} متر`, (leftX + rightX) / 2, dimY - 3);

  // North arrow
  const nx = cssW - 34;
  const ny = 42;
  ctx.strokeStyle = '#0F2537';
  ctx.fillStyle = '#0F2537';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(nx, ny, 13, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(nx, ny - 10);
  ctx.lineTo(nx + 4.5, ny + 4);
  ctx.lineTo(nx, ny);
  ctx.lineTo(nx - 4.5, ny + 4);
  ctx.closePath();
  ctx.fill();
  ctx.font = 'bold 10px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('N', nx, ny - 16);

  return { hits, transform };
}

function renderSectionOrElevationCanvas(
  canvas: HTMLCanvasElement,
  elements: BimElementQuantity[],
  stories: BimStoryLevel[],
  composites: ConstructionComposite[],
  selectedGlobalId: string | null | undefined,
  kind: 'section' | 'elevation',
  axis: 'AA' | 'BB',
  cutOffset: number
): HitItem[] {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = canvas.clientWidth || 860;
  const cssH = canvas.clientHeight || 520;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  ctx.scale(dpr, dpr);

  const bounds = getBounds(elements);
  const padX = Math.min(96, Math.max(76, cssW * 0.09));
  const padY = Math.min(48, Math.max(20, cssH * 0.14));
  const horizMin = axis === 'AA' ? bounds.minX : bounds.minZ;
  const horizMax = axis === 'AA' ? bounds.maxX : bounds.maxZ;
  const worldH = Math.max(4, horizMax - horizMin + 2.0);
  const maxStoryY = stories.reduce((m, s) => Math.max(m, s.elevation + s.heightToNext), bounds.maxY);
  const worldV = Math.max(3.8, maxStoryY - Math.min(0, bounds.minY) + 1.0);
  const scale = Math.min((cssW - padX * 2) / worldH, (cssH - padY * 2) / worldV);

  const hCenter = (horizMin + horizMax) / 2;
  const toH = (wh: number) => cssW / 2 + (wh - hCenter) * scale;
  const toV = (wy: number) => cssH - padY - (wy - Math.min(0, bounds.minY)) * scale;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, cssW, cssH);

  // Ground hatch (±0.00)
  const gY = toV(0);
  drawArchitecturalHatch(ctx, 0, gY, cssW, cssH - gY, 'diagonal', '#F1F5F9');
  ctx.strokeStyle = '#0F2537';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(24, gY);
  ctx.lineTo(cssW - 24, gY);
  ctx.stroke();

  // Dynamic ArchiCAD/Revit Story Datum Lines pulled from Story Level Manager!
  for (const st of stories) {
    const ly = toV(st.elevation);
    ctx.save();
    ctx.setLineDash([8, 4, 2, 4]);
    ctx.strokeStyle = '#0E7C7B';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(86, ly);
    ctx.lineTo(cssW - 22, ly);
    ctx.stroke();
    ctx.restore();

    // Level elevation triangle marker
    ctx.fillStyle = '#0F2537';
    ctx.beginPath();
    ctx.moveTo(80, ly);
    ctx.lineTo(74, ly - 5);
    ctx.lineTo(86, ly - 5);
    ctx.closePath();
    ctx.fill();

    ctx.save();
    ctx.direction = 'ltr';
    ctx.fillStyle = '#0F2537';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const elevStr = st.elevation === 0 ? '±0.00' : `${st.elevation > 0 ? '+' : ''}${st.elevation.toFixed(2)}`;
    ctx.fillText(elevStr, 70, ly - 5);
    ctx.restore();
    ctx.fillStyle = '#475569';
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(st.name.slice(0, 12), 70, ly + 7);
  }

  const hits: HitItem[] = [];

  for (const el of elements) {
    const [x, y, z] = el.position;
    const [w, h, d] = el.dimensions;
    const rot = el.rotationY ?? 0;
    const cos = Math.abs(Math.cos(rot));
    const sin = Math.abs(Math.sin(rot));
    const effW = w * cos + d * sin;
    const effD = w * sin + d * cos;

    const hCoord = axis === 'AA' ? x : z;
    const hSize = axis === 'AA' ? effW : effD;
    const depthCoord = axis === 'AA' ? z : x;
    const depthSize = axis === 'AA' ? effD : effW;

    const isCut =
      kind === 'section' &&
      cutOffset >= depthCoord - depthSize / 2 - 0.25 &&
      cutOffset <= depthCoord + depthSize / 2 + 0.25;

    const sx = toH(hCoord - hSize / 2);
    const sy = toV(y + h / 2);
    const pw = Math.max(4, hSize * scale);
    const ph = Math.max(4, h * scale);
    const isSel = el.globalId === selectedGlobalId;
    const lower = el.ifcType.toLowerCase();
    const comp = getCompositeForElement(el, composites);

    if (kind === 'section' && (lower.includes('slab') || lower.includes('roof')) && comp.layers.length > 1 && ph >= 7) {
      // Multi-layer Slab/Roof Section Detail (stone, screed, insulation wave, structural concrete!)
      const totalMm = Math.max(1, comp.layers.reduce((s, l) => s + l.thicknessMm, 0));
      let curY = sy;
      for (const lyr of comp.layers) {
        const lh = (lyr.thicknessMm / totalMm) * ph;
        drawArchitecturalHatch(ctx, sx, curY, pw, lh, lyr.hatch, lyr.color);
        curY += lh;
      }
      ctx.strokeStyle = isSel ? '#0E7C7B' : '#0F172A';
      ctx.lineWidth = isSel ? 2.2 : 1.5;
      ctx.strokeRect(sx, sy, pw, ph);
    } else if (kind === 'section' && isCut) {
      drawArchitecturalHatch(
        ctx,
        sx,
        sy,
        pw,
        ph,
        comp.layers.find((l) => l.role === 'core')?.hatch || 'concrete',
        isSel ? '#0E7C7B' : comp.layers.find((l) => l.role === 'core')?.color || '#94A3B8'
      );
      ctx.strokeStyle = isSel ? '#0F2537' : '#0F172A';
      ctx.lineWidth = 2;
      ctx.strokeRect(sx, sy, pw, ph);
    } else if (lower.includes('window')) {
      ctx.fillStyle = isSel ? '#CCFBF1' : '#DBEAFE';
      ctx.fillRect(sx, sy, pw, ph);
      ctx.strokeStyle = isSel ? '#0E7C7B' : '#0369A1';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(sx, sy, pw, ph);
      ctx.beginPath();
      ctx.moveTo(sx + pw / 2, sy);
      ctx.lineTo(sx + pw / 2, sy + ph);
      ctx.stroke();
    } else if (lower.includes('door')) {
      ctx.fillStyle = isSel ? '#FDE68A' : '#FEF3C7';
      ctx.fillRect(sx, sy, pw, ph);
      ctx.strokeStyle = isSel ? '#0E7C7B' : '#92400E';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(sx, sy, pw, ph);
    } else {
      ctx.fillStyle = isSel ? 'rgba(14,124,123,0.22)' : comp.isExternal ? '#F3EEE8' : '#F1F5F9';
      ctx.fillRect(sx, sy, pw, ph);
      ctx.strokeStyle = isSel ? '#0E7C7B' : '#64748B';
      ctx.lineWidth = isSel ? 2 : 1;
      ctx.strokeRect(sx, sy, pw, ph);
    }

    hits.push({ el, cx: sx + pw / 2, cy: sy + ph / 2, hw: pw / 2 + 4, hh: ph / 2 + 4, rotY: 0 });
  }

  ctx.fillStyle = '#0F2537';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    kind === 'section'
      ? `SECTION ${axis} (Cut: ${cutOffset.toFixed(1)}m)`
      : `ELEVATION ${axis === 'AA' ? 'NORTH / SOUTH' : 'EAST / WEST'}`,
    92,
    22
  );

  return hits;
}

export function BimArchitecturalViews({
  mode,
  projectName,
  version,
  elements,
  stories,
  composites,
  selectedGlobalId,
  hiddenIds = [],
  hiddenLayerIds = [],
  isolatedIds = null,
  coordinatePickActive = false,
  onPickCoordinatePoint,
  activeTool,
  geometryMethod,
  activeStorey,
  storeyBaseY,
  baseOffset,
  activeComposite,
  activeLayerName,
  drawThickness,
  drawHeight,
  referenceLine,
  snapOptions,
  sectionPlane,
  traceEnabled,
  detailLevel,
  canEdit = true,
  onSelectElement,
  onAddElement,
  onAddElements,
  onCursorCoordsChange,
  canManageSheets = false,
  busySheets = false,
  onAttachSheetFile,
  onApplySheetsManifestFile,
  onDeleteSheet,
}: BimArchitecturalViewsProps) {
  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sheetPlanRef = useRef<HTMLCanvasElement | null>(null);
  const sheetSecRef = useRef<HTMLCanvasElement | null>(null);
  const sheetElevRef = useRef<HTMLCanvasElement | null>(null);
  const attachSheetInputRef = useRef<HTMLInputElement | null>(null);
  const manifestInputRef = useRef<HTMLInputElement | null>(null);
  const hitsRef = useRef<HitItem[]>([]);
  const transformRef = useRef<PlanTransform | null>(null);
  const panDragRef = useRef<{ active: boolean; sx: number; sy: number; px: number; py: number }>({
    active: false,
    sx: 0,
    sy: 0,
    px: 0,
    py: 0,
  });

  const hiddenStoreyNames = useMemo(
    () => new Set(stories.filter((s) => !s.visible).map((s) => s.name)),
    [stories]
  );

  const visibleElements = useMemo(() => {
    const hiddenLayerSet = new Set(hiddenLayerIds);
    const isolatedSet = isolatedIds && isolatedIds.length > 0 ? new Set(isolatedIds) : null;
    return elements.filter((e) => {
      if (isolatedSet && !isolatedSet.has(e.globalId)) return false;
      if (hiddenIds.includes(e.globalId) || hiddenStoreyNames.has(e.storey)) return false;
      if (e.layerId && hiddenLayerSet.has(e.layerId)) return false;
      return true;
    });
  }, [elements, hiddenIds, hiddenLayerIds, isolatedIds, hiddenStoreyNames]);

  const [storeyFilter, setStoreyFilter] = useState<string>('active');
  const [sectionAxis, setSectionAxis] = useState<'AA' | 'BB'>('AA');
  const [cutOffset, setCutOffset] = useState<number>(0);
  const [elevAxis, setElevAxis] = useState<'AA' | 'BB'>('AA');
  const [activeSheetId, setActiveSheetId] = useState<string>('');

  // True CAD Zoom & Pan state for 2D Plan View
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const [drawAnchor, setDrawAnchor] = useState<{ tool: ArchiCadToolId; point: [number, number] } | null>(null);
  const drawStart = drawAnchor && drawAnchor.tool === activeTool ? drawAnchor.point : null;
  const setDrawStart = (pt: [number, number] | null) =>
    setDrawAnchor(pt ? { tool: activeTool, point: pt } : null);
  const [liveSnap, setLiveSnap] = useState<SnapResult | null>(null);
  const [trackerLengthInput, setTrackerLengthInput] = useState('');

  const effectiveFilter = storeyFilter === 'active' ? activeStorey : storeyFilter;

  // Trace & Reference: find the story immediately below activeStorey!
  const traceElements = useMemo(() => {
    if (!traceEnabled || effectiveFilter === 'all') return [];
    const sortedStories = [...stories].sort((a, b) => a.elevation - b.elevation);
    const curIdx = sortedStories.findIndex((s) => s.name === effectiveFilter);
    if (curIdx <= 0) return [];
    const belowStoryName = sortedStories[curIdx - 1].name;
    return visibleElements.filter((e) => e.storey === belowStoryName);
  }, [traceEnabled, effectiveFilter, stories, visibleElements]);

  const isDrawingTool =
    mode === 'plan' &&
    canEdit &&
    (activeTool === 'wall' ||
      activeTool === 'column' ||
      activeTool === 'beam' ||
      activeTool === 'slab' ||
      activeTool === 'roof' ||
      activeTool === 'door' ||
      activeTool === 'window');

  // Direct ArchiCAD keyboard numeric input & Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.key === 'Escape') {
        setDrawStart(null);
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
  }, [drawStart, activeTool]);

  const sheets: BimDrawingSheet[] = useMemo(() => {
    if (version.sheets && version.sheets.length > 0) return version.sheets;
    return [
      { id: 'sht_a101', code: 'A-101', title: 'پلان اجرایی معماری', scale: '1:50', discipline: 'معماری', kind: 'plan' },
      { id: 'sht_a201', code: 'A-201', title: 'مقطع طولی A-A با دیتیل لایه‌ها', scale: '1:50', discipline: 'معماری', kind: 'section' },
      { id: 'sht_a301', code: 'A-301', title: 'نمای اصلی ساختمان', scale: '1:100', discipline: 'معماری', kind: 'elevation' },
      { id: 'sht_a001', code: 'A-001', title: 'شیت جامع اجرایی و جدول متره', scale: '1:50 / 1:100', discipline: 'معماری', kind: 'combined' },
    ];
  }, [version.sheets]);

  const selectedSheetObj =
    sheets.find((s) => s.id === activeSheetId) ||
    sheets.find((s) => s.kind === 'attached') ||
    sheets.find((s) => s.code === 'A-001') ||
    sheets[sheets.length - 1];
  const isAttachedSheetSelected = Boolean(selectedSheetObj?.kind === 'attached');

  useEffect(() => {
    if (mode === 'sheet' && !isAttachedSheetSelected) {
      if (sheetPlanRef.current) {
        renderPlanCanvas(
          sheetPlanRef.current,
          visibleElements,
          [],
          composites,
          selectedGlobalId,
          'all',
          { zoom: 1, panX: 0, panY: 0 },
          'detail'
        );
      }
      if (sheetSecRef.current) {
        renderSectionOrElevationCanvas(
          sheetSecRef.current,
          visibleElements,
          stories,
          composites,
          selectedGlobalId,
          'section',
          'AA',
          0
        );
      }
      if (sheetElevRef.current) {
        renderSectionOrElevationCanvas(
          sheetElevRef.current,
          visibleElements,
          stories,
          composites,
          selectedGlobalId,
          'elevation',
          'AA',
          0
        );
      }
      return;
    }

    const canvas = mainCanvasRef.current;
    if (!canvas) return;
    if (mode === 'plan') {
      const { hits, transform } = renderPlanCanvas(
        canvas,
        visibleElements,
        traceElements,
        composites,
        selectedGlobalId,
        effectiveFilter,
        { zoom, panX: pan.x, panY: pan.y },
        detailLevel,
        {
          activeTool,
          geometryMethod,
          drawStart,
          liveSnap,
          drawThickness,
          referenceLine,
          sectionPlane,
        }
      );
      hitsRef.current = hits;
      transformRef.current = transform;
    } else if (mode === 'section') {
      hitsRef.current = renderSectionOrElevationCanvas(
        canvas,
        visibleElements,
        stories,
        composites,
        selectedGlobalId,
        'section',
        sectionAxis,
        cutOffset
      );
    } else if (mode === 'elevation') {
      hitsRef.current = renderSectionOrElevationCanvas(
        canvas,
        visibleElements,
        stories,
        composites,
        selectedGlobalId,
        'elevation',
        elevAxis,
        0
      );
    }
  }, [
    mode,
    isAttachedSheetSelected,
    visibleElements,
    traceElements,
    stories,
    composites,
    selectedGlobalId,
    effectiveFilter,
    zoom,
    pan.x,
    pan.y,
    detailLevel,
    sectionAxis,
    cutOffset,
    elevAxis,
    activeTool,
    geometryMethod,
    drawStart,
    liveSnap,
    drawThickness,
    referenceLine,
    sectionPlane,
  ]);

  // CAD Wheel Zoom-to-Cursor in 2D Plan
  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (mode !== 'plan') return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    setZoom((prev) => Math.max(0.35, Math.min(6, Math.round(prev * factor * 100) / 100)));
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (mode === 'plan' && (e.button === 1 || e.button === 2)) {
      e.preventDefault();
      panDragRef.current = { active: true, sx: e.clientX, sy: e.clientY, px: pan.x, py: pan.y };
      return;
    }
    // Left-button press starts a 2-point drag smoothly (still works with Click-Click too!)
    const isTwoPoint =
      activeTool === 'wall' || activeTool === 'beam' || activeTool === 'slab' || activeTool === 'roof';
    if (mode === 'plan' && e.button === 0 && isDrawingTool && isTwoPoint && !drawStart && transformRef.current) {
      const rect = e.currentTarget.getBoundingClientRect();
      const tr = transformRef.current;
      const rawWorld = tr.fromScreen(e.clientX - rect.left, e.clientY - rect.top);
      const adaptiveTol = Math.max(0.08, Math.min(0.85, 14 / Math.max(12, tr.scale)));
      const activeFloorEls =
        effectiveFilter === 'all'
          ? visibleElements
          : visibleElements.filter((el) => el.storey === effectiveFilter);
      const snap = findArchiCadSnap(
        rawWorld,
        activeFloorEls,
        { ...snapOptions, toleranceMeters: adaptiveTol, shiftLock: e.shiftKey },
        null,
        traceElements
      );
      setDrawStart(snap.point);
      setLiveSnap(snap);
    }
  };

  const handleMouseUp = () => {
    panDragRef.current.active = false;
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (panDragRef.current.active) {
      setPan({
        x: panDragRef.current.px + (e.clientX - panDragRef.current.sx),
        y: panDragRef.current.py + (e.clientY - panDragRef.current.sy),
      });
      return;
    }
    if (mode !== 'plan' || !transformRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const tr = transformRef.current;
    const rawWorld = tr.fromScreen(sx, sy);
    // Zoom-adaptive ArchiCAD 14-pixel snap radius!
    const adaptiveTol = Math.max(0.08, Math.min(0.85, 14 / Math.max(12, tr.scale)));
    const activeFloorEls =
      effectiveFilter === 'all'
        ? visibleElements
        : visibleElements.filter((el) => el.storey === effectiveFilter);
    const snap = findArchiCadSnap(
      rawWorld,
      activeFloorEls,
      { ...snapOptions, toleranceMeters: adaptiveTol, shiftLock: e.shiftKey },
      drawStart,
      traceElements
    );
    setLiveSnap(snap);
    onCursorCoordsChange?.({
      x: snap.point[0],
      y: storeyBaseY + baseOffset,
      z: snap.point[1],
      snapLabel: snap.label,
    });
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (coordinatePickActive && mode === 'plan' && transformRef.current && onPickCoordinatePoint) {
      const tr = transformRef.current;
      const rawWorld = tr.fromScreen(mx, my);
      const adaptiveTol = Math.max(0.08, Math.min(0.85, 14 / Math.max(12, tr.scale)));
      const snap = findArchiCadSnap(
        rawWorld,
        visibleElements,
        { ...snapOptions, toleranceMeters: adaptiveTol, shiftLock: e.shiftKey },
        null,
        traceElements
      );
      onPickCoordinatePoint(threeToCanonical([snap.point[0], storeyBaseY + baseOffset, snap.point[1]]), snap.label);
      return;
    }

    if (isDrawingTool && transformRef.current && onAddElement) {
      const tr = transformRef.current;
      const rawWorld = tr.fromScreen(mx, my);
      const adaptiveTol = Math.max(0.08, Math.min(0.85, 14 / Math.max(12, tr.scale)));
      const activeFloorEls =
        effectiveFilter === 'all'
          ? visibleElements
          : visibleElements.filter((el) => el.storey === effectiveFilter);
      const snap = findArchiCadSnap(
        rawWorld,
        activeFloorEls,
        { ...snapOptions, toleranceMeters: adaptiveTol, shiftLock: e.shiftKey },
        drawStart,
        traceElements
      );
      setLiveSnap(snap);

      const targetStorey = effectiveFilter === 'all' ? activeStorey : effectiveFilter;
      const comp = activeComposite;
      const basePsets = {
        isExternal: comp.isExternal,
        loadBearing: comp.loadBearing,
        fireRating: comp.fireRating,
        acousticRating: comp.acousticRating,
        reference: comp.code,
      };

      if (activeTool === 'column') {
        const dims: [number, number, number] = [0.4, drawHeight, 0.4];
        const calc = computeElementTakeoffValue('IfcColumn', dims);
        onAddElement({
          globalId: `AC_COL_${Date.now().toString(36).toUpperCase()}`,
          expressId: Math.floor(2000 + Math.random() * 7500),
          name: `ستون ${comp.code} #${elements.length + 1}`,
          ifcType: 'IfcColumn',
          storey: targetStorey,
          quantityType: calc.quantityType,
          originalUnit: calc.originalUnit,
          normalizedUnit: calc.normalizedUnit,
          value: calc.value,
          source: 'geometry_derived',
          position: [snap.point[0], Math.round((storeyBaseY + baseOffset + drawHeight / 2) * 100) / 100, snap.point[1]],
          dimensions: dims,
          rotationY: 0,
          compositeId: comp.id,
          layerName: activeLayerName,
          baseOffset,
          typeCode: comp.code,
          material: comp.layers.find((l) => l.role === 'core')?.name || comp.name,
          psets: basePsets,
        });
        return;
      }

      if (activeTool === 'door' || activeTool === 'window') {
        const isDoor = activeTool === 'door';
        const host = snap.hostElement;
        const dims: [number, number, number] = isDoor ? [1.1, 2.1, 0.24] : [1.8, 1.4, 0.22];
        const calc = computeElementTakeoffValue(isDoor ? 'IfcDoor' : 'IfcWindow', dims);
        const rotY = host
          ? host.rotationY ?? (host.dimensions[2] > host.dimensions[0] ? Math.PI / 2 : 0)
          : 0;
        onAddElement({
          globalId: `AC_${isDoor ? 'DOR' : 'WIN'}_${Date.now().toString(36).toUpperCase()}`,
          expressId: Math.floor(2000 + Math.random() * 7500),
          name: isDoor ? `درب ${comp.code} #${elements.length + 1}` : `پنجره ${comp.code} #${elements.length + 1}`,
          ifcType: isDoor ? 'IfcDoor' : 'IfcWindow',
          storey: targetStorey,
          quantityType: calc.quantityType,
          originalUnit: calc.originalUnit,
          normalizedUnit: calc.normalizedUnit,
          value: calc.value,
          source: 'geometry_derived',
          position: [
            snap.point[0],
            Math.round((storeyBaseY + baseOffset + (isDoor ? 1.05 : 1.65)) * 100) / 100,
            snap.point[1],
          ],
          dimensions: dims,
          rotationY: rotY,
          compositeId: comp.id,
          layerName: activeLayerName,
          baseOffset,
          typeCode: comp.code,
          material: comp.layers[0]?.name || comp.name,
          psets: basePsets,
        });
        return;
      }

      if (!drawStart) {
        setDrawStart(snap.point);
        return;
      }
      if (Math.hypot(snap.point[0] - drawStart[0], snap.point[1] - drawStart[1]) < 0.25) {
        return;
      }
      if (activeTool === 'slab' || activeTool === 'roof') {
        const isRoof = activeTool === 'roof';
        const created = createSlabFromCorners(drawStart, snap.point, {
          name: isRoof ? `دال بام ${comp.code} #${elements.length + 1}` : `دال کف ${comp.code} #${elements.length + 1}`,
          storey: targetStorey,
          storeyBaseY: isRoof ? storeyBaseY + drawHeight : storeyBaseY,
          baseOffset,
          thickness: drawThickness,
          compositeId: comp.id,
          layerName: activeLayerName,
          typeCode: comp.code,
          material: comp.layers.find((l) => l.role === 'core')?.name || comp.name,
          psets: basePsets,
        });
        if (created) onAddElement(created);
        setDrawStart(null);
      } else if (activeTool === 'wall' && geometryMethod === 'rectangle' && onAddElements) {
        const walls = createRectangularWallsFromCorners(drawStart, snap.point, {
          namePrefix: comp.isExternal ? 'دیوار خارجی' : 'تیغه داخلی',
          storey: targetStorey,
          storeyBaseY,
          baseOffset,
          height: drawHeight,
          thickness: drawThickness,
          referenceLine,
          compositeId: comp.id,
          layerName: activeLayerName,
          typeCode: comp.code,
          material: comp.layers.find((l) => l.role === 'core')?.name || comp.name,
          psets: basePsets,
        });
        if (walls.length > 0) onAddElements(walls);
        setDrawStart(null);
      } else {
        const isBeam = activeTool === 'beam';
        const created = createWallOrBeamFromPoints(drawStart, snap.point, {
          ifcType: isBeam ? 'IfcBeam' : 'IfcWall',
          name: isBeam
            ? `تیر ${comp.code} #${elements.length + 1}`
            : `${comp.isExternal ? 'دیوار خارجی' : 'تیغه داخلی'} ${comp.code} #${elements.length + 1}`,
          storey: targetStorey,
          storeyBaseY,
          baseOffset,
          height: drawHeight,
          thickness: drawThickness,
          referenceLine,
          compositeId: comp.id,
          layerName: activeLayerName,
          typeCode: comp.code,
          material: comp.layers.find((l) => l.role === 'core')?.name || comp.name,
          psets: basePsets,
        });
        if (created) {
          onAddElement(created);
          setDrawStart(geometryMethod === 'chained' ? snap.point : null);
        }
      }
      return;
    }

    if (!onSelectElement) return;
    for (let i = hitsRef.current.length - 1; i >= 0; i--) {
      const h = hitsRef.current[i];
      const dx = mx - h.cx;
      const dy = my - h.cy;
      const cos = Math.cos(h.rotY);
      const sin = Math.sin(h.rotY);
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      if (Math.abs(lx) <= h.hw && Math.abs(ly) <= h.hh) {
        onSelectElement(h.el, e.shiftKey || e.ctrlKey || e.metaKey);
        return;
      }
    }
  };

  const handleTrackerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const len = Number(normalizeEngineeringDigits(trackerLengthInput));
    if (!drawStart || !Number.isFinite(len) || len < 0.2 || !onAddElement) return;
    const dx = liveSnap ? liveSnap.point[0] - drawStart[0] : 1;
    const dz = liveSnap ? liveSnap.point[1] - drawStart[1] : 0;
    const curLen = Math.hypot(dx, dz);
    const ux = curLen > 0.05 ? dx / curLen : 1;
    const uz = curLen > 0.05 ? dz / curLen : 0;
    const endPt: [number, number] = [
      Math.round((drawStart[0] + ux * len) * 100) / 100,
      Math.round((drawStart[1] + uz * len) * 100) / 100,
    ];
    const targetStorey = effectiveFilter === 'all' ? activeStorey : effectiveFilter;
    const isBeam = activeTool === 'beam';
    const created = createWallOrBeamFromPoints(drawStart, endPt, {
      ifcType: isBeam ? 'IfcBeam' : 'IfcWall',
      name: isBeam
        ? `تیر ${activeComposite.code} #${elements.length + 1}`
        : `دیوار ${activeComposite.code} #${elements.length + 1}`,
      storey: targetStorey,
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
      onAddElement(created);
      setDrawStart(geometryMethod === 'chained' ? endPt : null);
      setTrackerLengthInput('');
    }
  };

  if (mode === 'sheet') {
    const selectedSheet = selectedSheetObj;
    const attachedSheets = sheets.filter((s) => s.kind === 'attached');
    const generatedSheets = sheets.filter((s) => s.kind !== 'attached');
    const sheetDownloadUrl =
      selectedSheet.fileId && selectedSheet.fileVersion
        ? `/api/files/${encodeURIComponent(selectedSheet.fileId)}?version=${selectedSheet.fileVersion}`
        : selectedSheet.fileId
          ? `/api/files/${encodeURIComponent(selectedSheet.fileId)}`
          : null;
    const sheetInlineUrl = sheetDownloadUrl ? `${sheetDownloadUrl}&inline=1` : null;
    const extLower = (selectedSheet.fileName || '').split('.').pop()?.toLowerCase() || '';
    const isPdf = selectedSheet.source === 'attached_pdf' || extLower === 'pdf';
    const isSafeInlineImage =
      selectedSheet.source === 'attached_image' &&
      ['png', 'jpg', 'jpeg', 'webp'].includes(extLower);

    return (
      <div
        data-testid="bim-sheets-panel"
        className="bg-white border-2 border-[#0F2537] rounded-xl overflow-hidden shadow-sm h-full flex flex-col"
      >
        {attachedSheets.length === 0 && (
          <div
            data-testid="no-attached-sheets-banner"
            className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-950 flex flex-wrap items-center justify-between gap-2 print:hidden"
          >
            <span className="flex items-center gap-1.5 font-medium">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              {REVIT_NO_SHEETS_INFO}
            </span>
          </div>
        )}

        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-1.5 flex-wrap">
            <FileText className="w-4 h-4 text-[#0E7C7B]" />
            <span className="text-xs font-bold text-[#0F2537]">شیت‌های اجرایی (Layout Book):</span>
            {attachedSheets.map((s) => (
              <button
                key={s.id}
                type="button"
                data-testid={`sheet-tab-${s.code}`}
                onClick={() => setActiveSheetId(s.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold border flex items-center gap-1 ${
                  selectedSheet.id === s.id
                    ? 'bg-[#0F2537] text-white border-[#0F2537]'
                    : 'bg-[#E6F6F3] text-[#0B5D56] border-[#0E7C7B]/40 hover:bg-[#d4f0ea]'
                }`}
              >
                <span className="font-mono text-[10px] uppercase opacity-80" dir="ltr">
                  {(s.fileName?.split('.').pop() || 'PDF')}
                </span>
                <span>{s.code} · {s.title.split('—')[0].trim()}</span>
              </button>
            ))}
            {generatedSheets.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveSheetId(s.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold border ${
                  selectedSheet.id === s.id
                    ? 'bg-[#0E7C7B] text-white border-[#0E7C7B]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {s.code} · {s.title.split('—')[0].trim()}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {canManageSheets && onAttachSheetFile && (
              <>
                <input
                  ref={attachSheetInputRef}
                  data-testid="attach-sheet-file-input"
                  type="file"
                  accept=".pdf,.dwg,.dxf,.png,.jpg,.jpeg,.webp,.svg"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onAttachSheetFile(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={busySheets}
                  data-testid="attach-sheet-btn"
                  onClick={() => attachSheetInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#0E7C7B] bg-white text-[#0E7C7B] text-xs font-bold hover:bg-[#E6F6F3] disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>پیوست PDF / DWG</span>
                </button>
              </>
            )}
            {canManageSheets && onApplySheetsManifestFile && (
              <>
                <input
                  ref={manifestInputRef}
                  data-testid="attach-sheets-manifest-input"
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onApplySheetsManifestFile(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={busySheets}
                  onClick={() => manifestInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100 disabled:opacity-50"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-amber-600" />
                  <span>sheets.json</span>
                </button>
              </>
            )}
            {!isAttachedSheetSelected && (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F2537] text-white text-xs font-semibold hover:bg-slate-800"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>چاپ / خروجی PDF شیت</span>
              </button>
            )}
          </div>
        </div>

        {isAttachedSheetSelected ? (
          <div className="flex-1 min-h-0 flex flex-col p-4 gap-3 overflow-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono font-bold text-[#0F2537]" dir="ltr">{selectedSheet.code}</span>
                <span className="font-bold text-[#0F2537]">{selectedSheet.title}</span>
                <span className="rounded bg-white border border-slate-200 px-2 py-0.5 text-[11px] text-slate-600">
                  {selectedSheet.discipline}
                </span>
                {selectedSheet.scale && selectedSheet.scale !== '—' && (
                  <span className="font-mono text-[11px] text-slate-500" dir="ltr">SCALE {selectedSheet.scale}</span>
                )}
                {selectedSheet.fileName && (
                  <span className="font-mono text-[11px] text-slate-500" dir="ltr">{selectedSheet.fileName}</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {sheetInlineUrl && isPdf && (
                  <a
                    href={sheetInlineUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-100"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>باز کردن در تب جدید</span>
                  </a>
                )}
                {sheetDownloadUrl && (
                  <a
                    href={sheetDownloadUrl}
                    download={selectedSheet.fileName || `${selectedSheet.code}.pdf`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0E7C7B] text-white font-bold hover:bg-[#0A6261]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>دانلود فایل</span>
                  </a>
                )}
                {canManageSheets && onDeleteSheet && (
                  <button
                    type="button"
                    onClick={() => onDeleteSheet(selectedSheet.id)}
                    className="p-1.5 rounded-md border border-rose-200 text-rose-600 hover:bg-rose-50"
                    title="حذف شیت پیوست"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {sheetInlineUrl && isPdf ? (
              <iframe
                title={selectedSheet.title}
                src={sheetInlineUrl}
                className="w-full flex-1 min-h-[420px] rounded-lg border border-slate-300 bg-slate-100"
              />
            ) : sheetInlineUrl && isSafeInlineImage ? (
              <div className="flex-1 min-h-[360px] rounded-lg border border-slate-300 bg-slate-50 flex items-center justify-center p-4 overflow-auto">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={sheetInlineUrl}
                  alt={selectedSheet.title}
                  className="max-w-full max-h-[600px] object-contain shadow-sm"
                />
              </div>
            ) : (
              <div className="flex-1 min-h-[260px] rounded-lg border border-dashed border-slate-300 bg-slate-50 flex flex-col items-center justify-center p-8 text-center gap-2">
                <FileText className="w-9 h-9 text-[#0E7C7B]" />
                <div className="font-bold text-sm text-[#0F2537]">
                  {sheetDownloadUrl
                    ? `فایل ${selectedSheet.fileName || selectedSheet.code} آماده دریافت است`
                    : `شیت «${selectedSheet.title}» از sheets.json ثبت شده اما فایل آن هنوز آپلود نشده است`}
                </div>
                <p className="text-xs text-slate-500 max-w-md">
                  {selectedSheet.notes ||
                    (extLower === 'dwg' || extLower === 'dxf'
                      ? 'فایل‌های CAD (DWG/DXF) برای مشاهده در AutoCAD یا نرم‌افزارهای نقشه دانلود می‌شوند.'
                      : 'با دکمه «پیوست PDF / DWG» فایل نقشه متناظر را آپلود کنید تا به این شیت لینک شود.')}
                </p>
                {!sheetDownloadUrl && canManageSheets && onAttachSheetFile && (
                  <button
                    type="button"
                    onClick={() => attachSheetInputRef.current?.click()}
                    className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E7C7B] text-white text-xs font-bold hover:bg-[#0A6261]"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>آپلود فایل {selectedSheet.fileName || ''}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
        <div className="p-4 space-y-4 overflow-auto flex-1">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 border border-slate-300 rounded-lg overflow-hidden">
              <div className="px-3 py-1.5 bg-slate-100 border-b border-slate-300 flex items-center justify-between text-[11px] font-bold text-[#0F2537]">
                <span>۱. پلان اجرایی با دیتیل چندلایه دیوارها</span>
                <span className="font-mono" dir="ltr">SCALE 1:50</span>
              </div>
              <canvas ref={sheetPlanRef} className="w-full h-[320px] block" />
            </div>

            <div className="lg:col-span-5 space-y-4">
              <div className="border border-slate-300 rounded-lg overflow-hidden">
                <div className="px-3 py-1.5 bg-slate-100 border-b border-slate-300 flex items-center justify-between text-[11px] font-bold text-[#0F2537]">
                  <span>۲. مقطع طولی A-A (تراز طبقات و لایه‌های دال)</span>
                  <span className="font-mono" dir="ltr">SCALE 1:50</span>
                </div>
                <canvas ref={sheetSecRef} className="w-full h-[142px] block" />
              </div>
              <div className="border border-slate-300 rounded-lg overflow-hidden">
                <div className="px-3 py-1.5 bg-slate-100 border-b border-slate-300 flex items-center justify-between text-[11px] font-bold text-[#0F2537]">
                  <span>۳. نمای اصلی (Elevation View)</span>
                  <span className="font-mono" dir="ltr">SCALE 1:100</span>
                </div>
                <canvas ref={sheetElevRef} className="w-full h-[142px] block" />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <div className="lg:col-span-8 border border-slate-300 rounded-lg overflow-hidden">
              <div className="px-3 py-1.5 bg-slate-100 border-b border-slate-300 text-[11px] font-bold text-[#0F2537]">
                جدول متره و تیپ ساخت (Composite Schedule — {toPersianDigits(visibleElements.length)} عنصر)
              </div>
              <div className="max-h-44 overflow-y-auto">
                <table className="w-full text-right text-[11px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-1.5 px-2.5">عنصر</th>
                      <th className="py-1.5 px-2">ساختار (Composite)</th>
                      <th className="py-1.5 px-2">طبقه</th>
                      <th className="py-1.5 px-2">متره</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleElements.slice(0, 14).map((el) => {
                      const comp = getCompositeForElement(el, composites);
                      return (
                        <tr key={el.globalId}>
                          <td className="py-1.5 px-2.5 font-semibold text-[#0F2537]">{el.name}</td>
                          <td className="py-1.5 px-2 font-mono text-slate-600" dir="ltr">{comp.code}</td>
                          <td className="py-1.5 px-2 text-slate-600">{el.storey}</td>
                          <td className="py-1.5 px-2 font-bold text-[#0D7A72] tabular-nums">
                            {toPersianDigits(el.value)} {el.normalizedUnit}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-4 border-2 border-[#0F2537] rounded-lg p-3 bg-slate-50/70 flex flex-col justify-between text-xs">
              <div className="border-b border-slate-300 pb-2 mb-2">
                <div className="text-[10px] text-slate-500">کارتوش رسمی نقشه اجرایی — Jointwork</div>
                <div className="font-bold text-[#0F2537] text-sm mt-0.5">{projectName}</div>
                <div className="text-[11px] text-[#0E7C7B] font-semibold">{selectedSheet.title}</div>
              </div>
              <div className="grid grid-cols-2 gap-y-1.5 gap-x-2 text-[11px]">
                <div>
                  <span className="text-slate-500 block">کد شیت</span>
                  <span className="font-mono font-bold text-[#0F2537]" dir="ltr">{selectedSheet.code}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">مقیاس</span>
                  <span className="font-mono font-bold text-[#0F2537]" dir="ltr">{selectedSheet.scale}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">تعداد طبقات</span>
                  <span className="font-semibold text-slate-700">{toPersianDigits(stories.length)} تراز</span>
                </div>
                <div>
                  <span className="text-slate-500 block">نسخه و تاریخ</span>
                  <span className="font-semibold text-slate-700 tabular-nums">
                    نسخه {toPersianDigits(version.versionNumber)} · {formatJalaliShort(version.uploadedAt)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
        )}
      </div>
    );
  }

  return (
    <div className="bg-white h-full flex flex-col overflow-hidden">
      <div className="px-3 py-1 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2 text-slate-600 flex-wrap">
          <span className="font-semibold text-[#0F2537]">
            {mode === 'plan'
              ? effectiveFilter === 'all'
                ? 'پلان همه طبقات'
                : `پلان ${effectiveFilter}`
              : mode === 'section'
                ? 'مقطع اجرایی'
                : 'نمای ساختمان'}
          </span>
          {traceEnabled && traceElements.length > 0 && mode === 'plan' && (
            <span className="text-sky-700 font-medium">· تطبیق طبقه زیرین (Trace)</span>
          )}
          {isDrawingTool && (
            <span className="text-[#0E7C7B] font-semibold">
              · {drawStart
                ? 'نقطه دوم را کلیک کنید (یا طول را تایپ و Enter بزنید)'
                : `کلیک و کشیدن یا دو کلیک (${geometryMethod === 'rectangle' ? 'مستطیل ۴ دیواره' : geometryMethod === 'chained' ? 'زنجیره‌ای' : 'تکی'})`}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {mode === 'plan' && (
            <>
              <div className="flex items-center gap-1 border border-slate-200 bg-white rounded-lg p-0.5">
                <button
                  type="button"
                  title="بزرگنمایی"
                  onClick={() => setZoom((z) => Math.min(6, Math.round(z * 1.25 * 100) / 100))}
                  className="p-1 rounded hover:bg-slate-100 text-slate-700"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <span className="px-1.5 text-[11px] font-mono text-slate-600" dir="ltr">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  title="کوچک‌نمایی"
                  onClick={() => setZoom((z) => Math.max(0.35, Math.round((z / 1.25) * 100) / 100))}
                  className="p-1 rounded hover:bg-slate-100 text-slate-700"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="جاگذاری نقشه"
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                  className="p-1 rounded hover:bg-slate-100 text-slate-700"
                >
                  <Maximize className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-slate-500" />
                <select
                  value={storeyFilter}
                  onChange={(e) => setStoreyFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                >
                  <option value="active">طبقه فعال ({activeStorey})</option>
                  <option value="all">همه طبقات</option>
                  {stories.map((st) => (
                    <option key={st.id} value={st.name}>
                      {st.name} ({st.elevation >= 0 ? `+${st.elevation}` : st.elevation}م)
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {mode === 'section' && (
            <>
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setSectionAxis('AA')}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                    sectionAxis === 'AA' ? 'bg-[#0E7C7B] text-white' : 'text-slate-600'
                  }`}
                >
                  مقطع طولی A-A
                </button>
                <button
                  type="button"
                  onClick={() => setSectionAxis('BB')}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                    sectionAxis === 'BB' ? 'bg-[#0E7C7B] text-white' : 'text-slate-600'
                  }`}
                >
                  مقطع عرضی B-B
                </button>
              </div>
              <label className="flex items-center gap-2 text-[11px] text-slate-600">
                <span>محل برش ({toPersianDigits(cutOffset)}م):</span>
                <input
                  type="range"
                  min={-6}
                  max={6}
                  step={0.5}
                  value={cutOffset}
                  onChange={(e) => setCutOffset(Number(e.target.value))}
                  className="w-28 accent-[#0E7C7B]"
                />
              </label>
            </>
          )}

          {mode === 'elevation' && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setElevAxis('AA')}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                  elevAxis === 'AA' ? 'bg-[#0E7C7B] text-white' : 'text-slate-600'
                }`}
              >
                نمای شمالی / جنوبی
              </button>
              <button
                type="button"
                onClick={() => setElevAxis('BB')}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                  elevAxis === 'BB' ? 'bg-[#0E7C7B] text-white' : 'text-slate-600'
                }`}
              >
                نمای شرقی / غربی
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="relative bg-white flex-1 min-h-[380px]">
        <canvas
          ref={mainCanvasRef}
          data-testid="bim-2d-plan-canvas"
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onContextMenu={(e) => {
            if (mode === 'plan') e.preventDefault();
          }}
          onMouseMove={handleMouseMove}
          onClick={handleCanvasClick}
          className={`w-full h-full min-h-[380px] block ${isDrawingTool ? 'cursor-crosshair' : 'cursor-pointer'}`}
        />
      </div>

      {mode === 'plan' && (
        <div className="px-3.5 py-2 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 flex-wrap">
            {liveSnap ? (
              <>
                <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-semibold">
                  اسنپ: {liveSnap.label}
                </span>
                <span className="font-mono text-slate-600" dir="ltr">
                  X: {liveSnap.point[0].toFixed(2)}m · Z: {liveSnap.point[1].toFixed(2)}m
                </span>
                {liveSnap.distanceFromOrigin !== undefined && (
                  <span className="px-2 py-0.5 rounded bg-sky-50 text-sky-800 font-mono font-bold" dir="ltr">
                    D: {liveSnap.distanceFromOrigin.toFixed(2)}m · A: {liveSnap.angleDeg}°
                  </span>
                )}
              </>
            ) : (
              <span className="text-slate-500">
                اسکرول: زوم روی نشانگر · کلیک راست و کشیدن: جابجایی نقشه (Pan) · اسنپ هوشمند خودکار
              </span>
            )}
          </div>

          {drawStart && (activeTool === 'wall' || activeTool === 'beam') && (
            <form onSubmit={handleTrackerSubmit} className="flex items-center gap-1.5">
              <span className="font-semibold text-sky-800">ترکر دقیق (متر):</span>
              <input
                type="number"
                step="0.05"
                min="0.2"
                value={trackerLengthInput}
                onChange={(e) => setTrackerLengthInput(e.target.value)}
                placeholder="مثلاً 4.0"
                className="w-20 rounded border border-sky-400 px-2 py-0.5 text-xs font-mono"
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
}
