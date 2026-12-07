'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Printer, Compass, Layers, Scissors, Building2, FileText } from 'lucide-react';
import type { BimDrawingSheet, BimElementQuantity, BimModelVersion } from '@/lib/types';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';

export type ArchitecturalViewMode = 'plan' | 'section' | 'elevation' | 'sheet';

interface BimArchitecturalViewsProps {
  mode: ArchitecturalViewMode;
  projectName: string;
  version: BimModelVersion;
  elements: BimElementQuantity[];
  selectedGlobalId?: string | null;
  onSelectElement?: (el: BimElementQuantity) => void;
}

interface HitBox {
  el: BimElementQuantity;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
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
    minX = Math.min(minX, x - w / 2);
    maxX = Math.max(maxX, x + w / 2);
    minY = Math.min(minY, y - h / 2);
    maxY = Math.max(maxY, y + h / 2);
    minZ = Math.min(minZ, z - d / 2);
    maxZ = Math.max(maxZ, z + d / 2);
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

function drawHatchPattern(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  strokeStyle: string,
  step = 6
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = 0.8;
  for (let d = -h; d < w + h; d += step) {
    ctx.beginPath();
    ctx.moveTo(x + d, y);
    ctx.lineTo(x + d - h, y + h);
    ctx.stroke();
  }
  ctx.restore();
}

function renderPlanCanvas(
  canvas: HTMLCanvasElement,
  elements: BimElementQuantity[],
  selectedGlobalId: string | null | undefined,
  storeyFilter: string
): HitBox[] {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = canvas.clientWidth || 840;
  const cssH = canvas.clientHeight || 500;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  ctx.scale(dpr, dpr);

  const filtered =
    storeyFilter === 'all' ? elements : elements.filter((e) => e.storey === storeyFilter);
  const bounds = getBounds(filtered.length > 0 ? filtered : elements);
  const pad = 64;
  const worldW = Math.max(4, bounds.maxX - bounds.minX + 2);
  const worldD = Math.max(4, bounds.maxZ - bounds.minZ + 2);
  const scale = Math.min((cssW - pad * 2) / worldW, (cssH - pad * 2) / worldD);

  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const toX = (wx: number) => cssW / 2 + (wx - cx) * scale;
  const toY = (wz: number) => cssH / 2 + (wz - cz) * scale;

  // Drafting paper background
  ctx.fillStyle = '#FAFCFD';
  ctx.fillRect(0, 0, cssW, cssH);

  // Fine architectural grid
  ctx.strokeStyle = '#E6EEF2';
  ctx.lineWidth = 1;
  const gridStartX = Math.floor(bounds.minX - 2);
  const gridEndX = Math.ceil(bounds.maxX + 2);
  const gridStartZ = Math.floor(bounds.minZ - 2);
  const gridEndZ = Math.ceil(bounds.maxZ + 2);

  for (let gx = gridStartX; gx <= gridEndX; gx++) {
    const sx = toX(gx);
    ctx.beginPath();
    ctx.moveTo(sx, pad - 18);
    ctx.lineTo(sx, cssH - pad + 18);
    ctx.stroke();
  }
  for (let gz = gridStartZ; gz <= gridEndZ; gz++) {
    const sy = toY(gz);
    ctx.beginPath();
    ctx.moveTo(pad - 18, sy);
    ctx.lineTo(cssW - pad + 18, sy);
    ctx.stroke();
  }

  // Structural Axis bubbles (A, B, C & 1, 2, 3)
  const axisX = [bounds.minX, (bounds.minX + bounds.maxX) / 2, bounds.maxX];
  const axisLabelsX = ['A', 'B', 'C'];
  axisX.forEach((ax, i) => {
    const sx = toX(ax);
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(sx, 36);
    ctx.lineTo(sx, cssH - 28);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#0F2537';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(sx, 24, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0F2537';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(axisLabelsX[i], sx, 24);
  });

  const axisZ = [bounds.minZ, (bounds.minZ + bounds.maxZ) / 2, bounds.maxZ];
  axisZ.forEach((az, i) => {
    const sy = toY(az);
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(36, sy);
    ctx.lineTo(cssW - 28, sy);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#0F2537';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(24, sy, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0F2537';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), 24, sy);
  });

  // Sort draw order: slabs first, then beams, walls, columns, openings last
  const orderWeight = (t: string) => {
    const l = t.toLowerCase();
    if (l.includes('slab') || l.includes('roof')) return 0;
    if (l.includes('beam')) return 1;
    if (l.includes('wall')) return 2;
    if (l.includes('column')) return 3;
    return 4;
  };
  const sorted = [...filtered].sort((a, b) => orderWeight(a.ifcType) - orderWeight(b.ifcType));

  const hitBoxes: HitBox[] = [];

  for (const el of sorted) {
    const [wx, , wz] = el.position;
    const [w, , d] = el.dimensions;
    const x1 = toX(wx - w / 2);
    const y1 = toY(wz - d / 2);
    const pw = Math.max(5, w * scale);
    const ph = Math.max(5, d * scale);
    const isSel = el.globalId === selectedGlobalId;
    const lower = el.ifcType.toLowerCase();

    if (lower.includes('slab') || lower.includes('roof')) {
      ctx.fillStyle = isSel ? 'rgba(14,124,123,0.16)' : '#F1F5F9';
      ctx.fillRect(x1, y1, pw, ph);
      ctx.strokeStyle = isSel ? '#0E7C7B' : '#94A3B8';
      ctx.lineWidth = isSel ? 2 : 1.1;
      ctx.strokeRect(x1, y1, pw, ph);
    } else if (lower.includes('wall')) {
      ctx.fillStyle = isSel ? '#0E7C7B' : '#1E293B';
      ctx.fillRect(x1, y1, pw, ph);
      ctx.strokeStyle = isSel ? '#0F2537' : '#0F172A';
      ctx.lineWidth = isSel ? 2 : 1;
      ctx.strokeRect(x1, y1, pw, ph);
    } else if (lower.includes('column')) {
      ctx.fillStyle = isSel ? '#0E7C7B' : '#0F2537';
      ctx.fillRect(x1, y1, pw, ph);
      drawHatchPattern(ctx, x1, y1, pw, ph, '#FFFFFF', 4);
      ctx.strokeStyle = isSel ? '#F59E0B' : '#0F172A';
      ctx.lineWidth = 1.5;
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
      // 90-degree architectural door swing arc
      ctx.beginPath();
      ctx.arc(x1, y1, span, 0, Math.PI / 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1, y1 + span);
      ctx.stroke();
    } else {
      // Window / opening: double glazing lines
      ctx.fillStyle = isSel ? '#CCFBF1' : '#E0F2FE';
      ctx.fillRect(x1, y1, pw, ph);
      ctx.strokeStyle = isSel ? '#0E7C7B' : '#0284C7';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(x1, y1, pw, ph);
      ctx.beginPath();
      if (pw >= ph) {
        ctx.moveTo(x1, y1 + ph / 2);
        ctx.lineTo(x1 + pw, y1 + ph / 2);
      } else {
        ctx.moveTo(x1 + pw / 2, y1);
        ctx.lineTo(x1 + pw / 2, y1 + ph);
      }
      ctx.stroke();
    }

    // Crisp label only for selected element so CAD plan stays clean without text overlap
    if (isSel) {
      ctx.fillStyle = '#0E7C7B';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(el.name.slice(0, 26), x1 + pw / 2, Math.max(46, y1 - 5));
    }

    hitBoxes.push({ el, x1: x1 - 4, y1: y1 - 4, x2: x1 + pw + 4, y2: y1 + ph + 4 });
  }

  // Overall dimension line along bottom
  const dimY = cssH - 22;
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

  // North arrow (top-right corner)
  const nx = cssW - 34;
  const ny = 42;
  ctx.strokeStyle = '#0F2537';
  ctx.fillStyle = '#0F2537';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(nx, ny, 14, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(nx, ny - 11);
  ctx.lineTo(nx + 5, ny + 4);
  ctx.lineTo(nx, ny);
  ctx.lineTo(nx - 5, ny + 4);
  ctx.closePath();
  ctx.fill();
  ctx.font = 'bold 10px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('N', nx, ny - 18);

  return hitBoxes;
}

function renderSectionOrElevationCanvas(
  canvas: HTMLCanvasElement,
  elements: BimElementQuantity[],
  selectedGlobalId: string | null | undefined,
  kind: 'section' | 'elevation',
  axis: 'AA' | 'BB',
  cutOffset: number
): HitBox[] {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = canvas.clientWidth || 840;
  const cssH = canvas.clientHeight || 460;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  ctx.scale(dpr, dpr);

  const bounds = getBounds(elements);
  const padX = Math.min(72, Math.max(54, cssW * 0.08));
  const padY = Math.min(48, Math.max(18, cssH * 0.16));
  const horizMin = axis === 'AA' ? bounds.minX : bounds.minZ;
  const horizMax = axis === 'AA' ? bounds.maxX : bounds.maxZ;
  const worldH = Math.max(4, horizMax - horizMin + 1.5);
  const worldV = Math.max(3.5, bounds.maxY - bounds.minY + 1.0);
  const scale = Math.min((cssW - padX * 2) / worldH, (cssH - padY * 2) / worldV);

  const hCenter = (horizMin + horizMax) / 2;
  const toH = (wh: number) => cssW / 2 + (wh - hCenter) * scale;
  const toV = (wy: number) => cssH - padY - (wy - bounds.minY) * scale;

  ctx.fillStyle = kind === 'section' ? '#FAFCFD' : '#F8FBFE';
  ctx.fillRect(0, 0, cssW, cssH);

  // Ground line (±0.00)
  const gY = toV(0);
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(0, gY, cssW, cssH - gY);
  drawHatchPattern(ctx, 0, gY, cssW, cssH - gY, '#CBD5E1', 9);
  ctx.strokeStyle = '#0F2537';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(28, gY);
  ctx.lineTo(cssW - 28, gY);
  ctx.stroke();

  // Datum level markers
  const levels = [0, 3.2, 6.4].filter((lv) => lv <= bounds.maxY + 0.6);
  for (const lv of levels) {
    const ly = toV(lv);
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(64, ly);
    ctx.lineTo(cssW - 24, ly);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#0F2537';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const label = lv === 0 ? '±0.00' : `+${lv.toFixed(2)}`;
    ctx.fillText(label, 58, ly);
  }

  const hitBoxes: HitBox[] = [];

  for (const el of elements) {
    const [x, y, z] = el.position;
    const [w, h, d] = el.dimensions;
    const hCoord = axis === 'AA' ? x : z;
    const hSize = axis === 'AA' ? w : d;
    const depthCoord = axis === 'AA' ? z : x;
    const depthSize = axis === 'AA' ? d : w;

    const isCut =
      kind === 'section' &&
      cutOffset >= depthCoord - depthSize / 2 - 0.15 &&
      cutOffset <= depthCoord + depthSize / 2 + 0.15;

    const sx = toH(hCoord - hSize / 2);
    const sy = toV(y + h / 2);
    const pw = Math.max(4, hSize * scale);
    const ph = Math.max(4, h * scale);
    const isSel = el.globalId === selectedGlobalId;
    const lower = el.ifcType.toLowerCase();

    if (kind === 'section' && isCut) {
      ctx.fillStyle = isSel ? '#0E7C7B' : '#334155';
      ctx.fillRect(sx, sy, pw, ph);
      drawHatchPattern(ctx, sx, sy, pw, ph, '#E2E8F0', 5);
      ctx.strokeStyle = isSel ? '#0F2537' : '#0F172A';
      ctx.lineWidth = 2;
      ctx.strokeRect(sx, sy, pw, ph);
    } else {
      if (lower.includes('window')) {
        ctx.fillStyle = isSel ? '#CCFBF1' : '#DBEAFE';
        ctx.fillRect(sx, sy, pw, ph);
        ctx.strokeStyle = isSel ? '#0E7C7B' : '#0369A1';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(sx, sy, pw, ph);
        // Window mullion cross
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
      } else if (lower.includes('slab') || lower.includes('beam')) {
        ctx.fillStyle = isSel ? 'rgba(14,124,123,0.28)' : '#CBD5E1';
        ctx.fillRect(sx, sy, pw, ph);
        ctx.strokeStyle = isSel ? '#0E7C7B' : '#475569';
        ctx.lineWidth = 1.3;
        ctx.strokeRect(sx, sy, pw, ph);
      } else {
        ctx.fillStyle = isSel ? 'rgba(14,124,123,0.22)' : 'rgba(226,232,240,0.68)';
        ctx.fillRect(sx, sy, pw, ph);
        ctx.strokeStyle = isSel ? '#0E7C7B' : '#64748B';
        ctx.lineWidth = isSel ? 2 : 1;
        ctx.strokeRect(sx, sy, pw, ph);
      }
    }

    hitBoxes.push({ el, x1: sx - 3, y1: sy - 3, x2: sx + pw + 3, y2: sy + ph + 3 });
  }

  // Title caption inside drawing
  ctx.fillStyle = '#0F2537';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    kind === 'section'
      ? `SECTION ${axis} (Cut: ${cutOffset.toFixed(1)}m)`
      : `ELEVATION ${axis === 'AA' ? 'NORTH / SOUTH' : 'EAST / WEST'}`,
    72,
    24
  );

  return hitBoxes;
}

export function BimArchitecturalViews({
  mode,
  projectName,
  version,
  elements,
  selectedGlobalId,
  onSelectElement,
}: BimArchitecturalViewsProps) {
  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sheetPlanRef = useRef<HTMLCanvasElement | null>(null);
  const sheetSecRef = useRef<HTMLCanvasElement | null>(null);
  const sheetElevRef = useRef<HTMLCanvasElement | null>(null);
  const hitBoxesRef = useRef<HitBox[]>([]);

  const storeys = useMemo(() => {
    const set = new Set(elements.map((e) => e.storey).filter(Boolean));
    return ['all', ...Array.from(set)];
  }, [elements]);

  const [storeyFilter, setStoreyFilter] = useState<string>('all');
  const [sectionAxis, setSectionAxis] = useState<'AA' | 'BB'>('AA');
  const [cutOffset, setCutOffset] = useState<number>(0);
  const [elevAxis, setElevAxis] = useState<'AA' | 'BB'>('AA');
  const [activeSheetCode, setActiveSheetCode] = useState<string>('A-001');

  const sheets: BimDrawingSheet[] = useMemo(() => {
    if (version.sheets && version.sheets.length > 0) return version.sheets;
    return [
      { id: 'sht_a101', code: 'A-101', title: 'پلان معماری طبقه همکف', scale: '1:100', discipline: 'معماری', kind: 'plan' },
      { id: 'sht_a201', code: 'A-201', title: 'مقطع طولی A-A', scale: '1:50', discipline: 'معماری', kind: 'section' },
      { id: 'sht_a301', code: 'A-301', title: 'نمای اصلی', scale: '1:100', discipline: 'معماری', kind: 'elevation' },
      { id: 'sht_a001', code: 'A-001', title: 'شیت جامع نقشه و جدول متره', scale: '1:100 / 1:50', discipline: 'معماری', kind: 'combined' },
    ];
  }, [version.sheets]);

  useEffect(() => {
    if (mode === 'sheet') {
      if (sheetPlanRef.current) {
        renderPlanCanvas(sheetPlanRef.current, elements, selectedGlobalId, 'all');
      }
      if (sheetSecRef.current) {
        renderSectionOrElevationCanvas(sheetSecRef.current, elements, selectedGlobalId, 'section', 'AA', 0);
      }
      if (sheetElevRef.current) {
        renderSectionOrElevationCanvas(sheetElevRef.current, elements, selectedGlobalId, 'elevation', 'AA', 0);
      }
      return;
    }

    const canvas = mainCanvasRef.current;
    if (!canvas) return;
    if (mode === 'plan') {
      hitBoxesRef.current = renderPlanCanvas(canvas, elements, selectedGlobalId, storeyFilter);
    } else if (mode === 'section') {
      hitBoxesRef.current = renderSectionOrElevationCanvas(
        canvas,
        elements,
        selectedGlobalId,
        'section',
        sectionAxis,
        cutOffset
      );
    } else if (mode === 'elevation') {
      hitBoxesRef.current = renderSectionOrElevationCanvas(
        canvas,
        elements,
        selectedGlobalId,
        'elevation',
        elevAxis,
        0
      );
    }
  }, [mode, elements, selectedGlobalId, storeyFilter, sectionAxis, cutOffset, elevAxis]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!onSelectElement) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    // Search top-most first
    for (let i = hitBoxesRef.current.length - 1; i >= 0; i--) {
      const box = hitBoxesRef.current[i];
      if (mx >= box.x1 && mx <= box.x2 && my >= box.y1 && my <= box.y2) {
        onSelectElement(box.el);
        return;
      }
    }
  };

  if (mode === 'sheet') {
    const selectedSheet = sheets.find((s) => s.code === activeSheetCode) || sheets[sheets.length - 1];
    return (
      <div className="bg-white border-2 border-[#0F2537] rounded-xl overflow-hidden shadow-sm">
        {/* Sheet toolbar */}
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2 flex-wrap">
            <FileText className="w-4 h-4 text-[#0E7C7B]" />
            <span className="text-xs font-bold text-[#0F2537]">شیت‌های نقشه استخراج‌شده:</span>
            {sheets.map((s) => (
              <button
                key={s.code}
                type="button"
                onClick={() => setActiveSheetCode(s.code)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold border ${
                  selectedSheet.code === s.code
                    ? 'bg-[#0E7C7B] text-white border-[#0E7C7B]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {s.code} · {s.title.split('—')[0].trim()}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F2537] text-white text-xs font-semibold hover:bg-slate-800"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>چاپ / خروجی PDF شیت</span>
          </button>
        </div>

        {/* Drawing Sheet Canvas Body */}
        <div className="p-4 space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Plan Panel */}
            <div className="lg:col-span-7 border border-slate-300 rounded-lg overflow-hidden">
              <div className="px-3 py-1.5 bg-slate-100 border-b border-slate-300 flex items-center justify-between text-[11px] font-bold text-[#0F2537]">
                <span>۱. پلان معماری (Plan View)</span>
                <span className="font-mono" dir="ltr">SCALE 1:100</span>
              </div>
              <canvas ref={sheetPlanRef} className="w-full h-[320px] block" />
            </div>

            {/* Section + Elevation stacked */}
            <div className="lg:col-span-5 space-y-4">
              <div className="border border-slate-300 rounded-lg overflow-hidden">
                <div className="px-3 py-1.5 bg-slate-100 border-b border-slate-300 flex items-center justify-between text-[11px] font-bold text-[#0F2537]">
                  <span>۲. مقطع طولی A-A (Section View)</span>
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

          {/* Takeoff Schedule + Engineering Title Block */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <div className="lg:col-span-8 border border-slate-300 rounded-lg overflow-hidden">
              <div className="px-3 py-1.5 bg-slate-100 border-b border-slate-300 text-[11px] font-bold text-[#0F2537]">
                جدول خلاصه متره عناصر نقشه ({toPersianDigits(elements.length)} عنصر)
              </div>
              <div className="max-h-44 overflow-y-auto">
                <table className="w-full text-right text-[11px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-1.5 px-2.5">عنصر</th>
                      <th className="py-1.5 px-2">نوع BIM</th>
                      <th className="py-1.5 px-2">طبقه</th>
                      <th className="py-1.5 px-2">مقدار متره</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {elements.slice(0, 12).map((el) => (
                      <tr key={el.globalId}>
                        <td className="py-1.5 px-2.5 font-semibold text-[#0F2537]">{el.name}</td>
                        <td className="py-1.5 px-2 font-mono text-slate-500" dir="ltr">{el.ifcType}</td>
                        <td className="py-1.5 px-2 text-slate-600">{el.storey}</td>
                        <td className="py-1.5 px-2 font-bold text-[#0D7A72] tabular-nums">
                          {toPersianDigits(el.value)} {el.normalizedUnit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Formal Engineering Title Block (کارتوش نقشه) */}
            <div className="lg:col-span-4 border-2 border-[#0F2537] rounded-lg p-3 bg-slate-50/70 flex flex-col justify-between text-xs">
              <div className="border-b border-slate-300 pb-2 mb-2">
                <div className="text-[10px] text-slate-500">کارتوش رسمی نقشه BIM — Jointwork</div>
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
                  <span className="text-slate-500 block">منبع / نرم‌افزار</span>
                  <span className="font-semibold text-slate-700">{version.sourceSoftware || version.schemaVersion}</span>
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
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 font-bold text-[#0F2537]">
          {mode === 'plan' && <Compass className="w-4 h-4 text-[#0E7C7B]" />}
          {mode === 'section' && <Scissors className="w-4 h-4 text-[#0E7C7B]" />}
          {mode === 'elevation' && <Building2 className="w-4 h-4 text-[#0E7C7B]" />}
          <span>
            {mode === 'plan'
              ? 'پلان معماری (Plan View) — برش افقی با محورهای سازه‌ای'
              : mode === 'section'
                ? 'مقطع معماری (Section View) — هاشور برش و تراز طبقات'
                : 'نمای معماری (Elevation View) — جبهه و ارتفاعات'}
          </span>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          {mode === 'plan' && (
            <div className="flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-slate-500" />
              <select
                value={storeyFilter}
                onChange={(e) => setStoreyFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
              >
                <option value="all">همه طبقات</option>
                {storeys
                  .filter((s) => s !== 'all')
                  .map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
              </select>
            </div>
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
                <span>محل صفحه برش ({toPersianDigits(cutOffset)}متر):</span>
                <input
                  type="range"
                  min={-5}
                  max={5}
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

      <div className="relative bg-[#FAFCFD]">
        <canvas
          ref={mainCanvasRef}
          onClick={handleCanvasClick}
          className="w-full h-[540px] block cursor-pointer"
        />
      </div>
    </div>
  );
}
