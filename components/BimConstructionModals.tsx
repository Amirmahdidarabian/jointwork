'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  Layers,
  ArrowUp,
  ArrowDown,
  Check,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  BimStoryLevel,
  ConstructionComposite,
  ConstructionHatchType,
  ConstructionLayer,
  ConstructionLayerRole,
} from '@/lib/types';
import {
  computeCompositeUValue,
  getCompositeTotalThicknessM,
} from '@/lib/bimCad';
import { drawArchitecturalHatch } from './BimArchitecturalViews';
import { toPersianDigits } from '@/lib/jalali';

/* ================= ARCHICAD STORY SETTINGS / REVIT LEVEL MANAGER MODAL ================= */

interface StorySettingsModalProps {
  open: boolean;
  stories: BimStoryLevel[];
  activeStorey: string;
  onClose: () => void;
  onUpdateStory: (
    storyId: string,
    patch: Partial<Pick<BimStoryLevel, 'name' | 'elevation' | 'heightToNext' | 'visible'>>
  ) => void;
  onInsertStory: (position: 'above' | 'below') => void;
  onDeleteStory: (storyId: string) => void;
  onSelectActiveStory: (story: BimStoryLevel) => void;
}

export function StorySettingsModal({
  open,
  stories,
  activeStorey,
  onClose,
  onUpdateStory,
  onInsertStory,
  onDeleteStory,
  onSelectActiveStory,
}: StorySettingsModalProps) {
  if (!open) return null;

  const sortedDesc = [...stories].sort((a, b) => b.elevation - a.elevation);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        data-testid="story-settings-modal"
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-slate-300 rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[85vh]"
      >
        <div className="px-5 py-3.5 bg-[#0F2537] text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-[#14B8A6]" />
            <div>
              <h3 className="text-sm font-bold">
                تنظیمات تراز طبقات (ArchiCAD Story Settings / Revit Levels)
              </h3>
              <p className="text-[11px] text-slate-300">
                با تغییر ارتفاع یا تراز هر طبقه، تراز طبقات بالاتر و ارتفاع دیوارهای متصل به‌صورت خودکار به‌روزرسانی می‌شود
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="insert-story-above-btn"
              onClick={() => onInsertStory('above')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E7C7B] text-white font-bold hover:bg-[#0A6261]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>افزودن طبقه در بالا (Insert Above)</span>
            </button>
            <button
              type="button"
              onClick={() => onInsertStory('below')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-100"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>افزودن زیرزمین در پایین (Insert Below)</span>
            </button>
          </div>
          <span className="text-[11px] text-slate-500">
            مجموع: {toPersianDigits(stories.length)} طبقه تعریف‌شده
          </span>
        </div>

        <div className="p-4 overflow-y-auto flex-1">
          <table className="w-full text-right text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-600 border-b border-slate-200">
                <th className="py-2 px-3">شماره</th>
                <th className="py-2 px-3">نام طبقه (Story Name)</th>
                <th className="py-2 px-3">تراز ارتفاعی (Elevation m)</th>
                <th className="py-2 px-3">ارتفاع تا طبقه بعد (Height m)</th>
                <th className="py-2 px-3 text-center">نمایش</th>
                <th className="py-2 px-3 text-center">عملیات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedDesc.map((st) => {
                const isActive = st.name === activeStorey;
                return (
                  <tr
                    key={st.id}
                    className={isActive ? 'bg-[#E6F6F3]/60' : 'hover:bg-slate-50'}
                  >
                    <td className="py-2 px-3 font-mono font-bold text-[#0F2537]" dir="ltr">
                      {st.index}.
                    </td>
                    <td className="py-2 px-3">
                      <input
                        value={st.name}
                        onChange={(e) => onUpdateStory(st.id, { name: e.target.value })}
                        className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        step={0.1}
                        value={st.elevation}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) onUpdateStory(st.id, { elevation: v });
                        }}
                        className="w-24 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                        dir="ltr"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        step={0.1}
                        min={2.0}
                        max={8.0}
                        value={st.heightToNext}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) onUpdateStory(st.id, { heightToNext: v });
                        }}
                        className="w-24 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                        dir="ltr"
                      />
                    </td>
                    <td className="py-2 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => onUpdateStory(st.id, { visible: !st.visible })}
                        className="p-1.5 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-600"
                        title={st.visible ? 'مخفی‌کردن طبقه' : 'نمایش طبقه'}
                      >
                        {st.visible ? (
                          <Eye className="w-3.5 h-3.5 text-[#0E7C7B]" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5 text-rose-500" />
                        )}
                      </button>
                    </td>
                    <td className="py-2 px-3">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectActiveStory(st)}
                          className={`px-2 py-1 rounded text-[11px] font-bold ${
                            isActive
                              ? 'bg-[#0E7C7B] text-white'
                              : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {isActive ? 'طبقه فعال' : 'انتخاب'}
                        </button>
                        {stories.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onDeleteStory(st.id)}
                            className="p-1.5 rounded border border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
                            title="حذف طبقه"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#0F2537] text-white text-xs font-bold hover:bg-slate-800"
          >
            <Check className="w-4 h-4" />
            <span>تأیید و بازگشت به مدل</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/* ================= ARCHICAD COMPOSITES / REVIT LAYERED ASSEMBLY EDITOR MODAL ================= */

const ROLE_LABELS: Record<ConstructionLayerRole, string> = {
  finish: 'نازک‌کاری / نما',
  insulation: 'عایق حرارتی / صوتی',
  core: 'هسته سازه‌ای / اصلی',
  plaster: 'اندود / ملات / شیب‌بندی',
  air_gap: 'لایه هوا',
  membrane: 'عایق رطوبتی / غشا',
};

const HATCH_LABELS: Record<ConstructionHatchType, string> = {
  solid: 'توپر',
  brick: 'آجر / سفال',
  concrete: 'بتن مسلح',
  insulation: 'عایق موج‌دار',
  diagonal: 'هاشور مورب / هبلکس',
  plaster: 'نقطه‌چین اندود',
  steel: 'فولاد',
  glass: 'شیشه',
  wood: 'چوب',
};

interface CompositeConstructionModalProps {
  open: boolean;
  composites: ConstructionComposite[];
  selectedCompositeId: string;
  onClose: () => void;
  onSaveComposite: (updated: ConstructionComposite) => void;
  onUseCompositeForDrawing: (compositeId: string) => void;
}

export function CompositeConstructionModal({
  open,
  composites,
  selectedCompositeId,
  onClose,
  onSaveComposite,
  onUseCompositeForDrawing,
}: CompositeConstructionModalProps) {
  const [editingId, setEditingId] = useState<string>(selectedCompositeId || composites[0]?.id || 'EXT_W30');
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const activeComp =
    composites.find((c) => c.id === editingId) ||
    composites.find((c) => c.id === selectedCompositeId) ||
    composites[0];

  // Draw real executive architectural cross-section detail preview on HTML5 Canvas
  useEffect(() => {
    if (!open || !activeComp || !previewCanvasRef.current) return;
    const canvas = previewCanvasRef.current;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 540;
    const h = canvas.clientHeight || 190;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    const totalMm = Math.max(10, activeComp.layers.reduce((s, l) => s + l.thicknessMm, 0));
    const isHorizontalAssembly = activeComp.category === 'slab' || activeComp.category === 'roof';

    if (isHorizontalAssembly) {
      // Draw vertical stacked slab/roof cross-section
      const padX = 56;
      const padY = 24;
      const drawW = w - padX * 2;
      const drawH = h - padY * 2;
      let curY = padY;
      for (const lyr of activeComp.layers) {
        const lh = Math.max(10, (lyr.thicknessMm / totalMm) * drawH);
        drawArchitecturalHatch(ctx, padX, curY, drawW, lh, lyr.hatch, lyr.color);
        ctx.strokeStyle = '#0F172A';
        ctx.lineWidth = 1;
        ctx.strokeRect(padX, curY, drawW, lh);
        if (lh >= 13) {
          ctx.fillStyle = '#0F172A';
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${lyr.name} (${lyr.thicknessMm} mm)`, padX + drawW / 2, curY + lh / 2);
        }
        curY += lh;
      }
      ctx.strokeStyle = '#0F2537';
      ctx.lineWidth = 2;
      ctx.strokeRect(padX, padY, drawW, curY - padY);
    } else {
      // Draw horizontal wall section (Outside -> Inside)
      const padX = 48;
      const padY = 34;
      const drawW = w - padX * 2;
      const drawH = h - padY - 34;
      let curX = padX;

      ctx.fillStyle = '#0E7C7B';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('سمت بیرون / نما (Outside)', padX, 18);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#475569';
      ctx.fillText('سمت داخل (Inside)', w - padX, 18);

      for (const lyr of activeComp.layers) {
        const lw = Math.max(14, (lyr.thicknessMm / totalMm) * drawW);
        drawArchitecturalHatch(ctx, curX, padY, lw, drawH, lyr.hatch, lyr.color);
        ctx.strokeStyle = '#0F172A';
        ctx.lineWidth = 1;
        ctx.strokeRect(curX, padY, lw, drawH);

        // Dimension tick below each layer
        ctx.fillStyle = '#0F2537';
        ctx.font = 'bold 10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${lyr.thicknessMm}`, curX + lw / 2, padY + drawH + 15);
        curX += lw;
      }
      ctx.strokeStyle = '#0F2537';
      ctx.lineWidth = 2;
      ctx.strokeRect(padX, padY, curX - padX, drawH);
    }
  }, [open, activeComp]);

  if (!open || !activeComp) return null;

  const totalMm = activeComp.layers.reduce((s, l) => s + l.thicknessMm, 0);
  const uValue = computeCompositeUValue(activeComp);

  const updateLayer = (layerId: string, patch: Partial<ConstructionLayer>) => {
    const nextLayers = activeComp.layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l));
    onSaveComposite({ ...activeComp, layers: nextLayers });
  };

  const moveLayer = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= activeComp.layers.length) return;
    const next = [...activeComp.layers];
    [next[idx], next[target]] = [next[target], next[idx]];
    onSaveComposite({ ...activeComp, layers: next });
  };

  const addLayer = () => {
    const newLyr: ConstructionLayer = {
      id: `lyr_${Date.now().toString(36)}`,
      name: 'لایه عایق حرارتی جدید',
      thicknessMm: 40,
      role: 'insulation',
      hatch: 'insulation',
      color: '#FDE047',
      thermalLambda: 0.038,
    };
    onSaveComposite({ ...activeComp, layers: [...activeComp.layers, newLyr] });
  };

  const removeLayer = (layerId: string) => {
    if (activeComp.layers.length <= 1) return;
    onSaveComposite({
      ...activeComp,
      layers: activeComp.layers.filter((l) => l.id !== layerId),
    });
  };

  const handleCreateCustomComposite = () => {
    const id = `CUST_W_${Date.now().toString(36).toUpperCase()}`;
    const custom: ConstructionComposite = {
      id,
      code: `CW-${composites.length + 1}`,
      name: `ساختار دیوار سفارشی #${composites.length + 1}`,
      category: 'wall_ext',
      ifcClass: 'IfcWall',
      description: 'ساختار چندلایه سفارشی ایجادشده توسط مهندس معمار',
      fireRating: 'REI 120',
      acousticRating: '50 dB',
      defaultLayerName: 'معماری - دیوار خارجی',
      isExternal: true,
      loadBearing: false,
      layers: [
        { id: 'c1', name: 'نمای آجر قزاقی', thicknessMm: 30, role: 'finish', hatch: 'brick', color: '#B45309', thermalLambda: 0.72 },
        { id: 'c2', name: 'عایق پشم سنگ', thicknessMm: 50, role: 'insulation', hatch: 'insulation', color: '#FACC15', thermalLambda: 0.038 },
        { id: 'c3', name: 'بلوک هبلکس ۱۵ سانتی', thicknessMm: 150, role: 'core', hatch: 'diagonal', color: '#CBD5E1', thermalLambda: 0.16 },
        { id: 'c4', name: 'گچ و خاک داخلی', thicknessMm: 20, role: 'plaster', hatch: 'plaster', color: '#F8FAFC', thermalLambda: 0.51 },
      ],
    };
    onSaveComposite(custom);
    setEditingId(id);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        data-testid="composite-construction-modal"
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-slate-300 rounded-2xl shadow-2xl w-full max-w-5xl overflow-hidden flex flex-col max-h-[88vh]"
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#0F2537] text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-5 h-5 text-[#14B8A6]" />
            <div>
              <h3 className="text-sm font-bold">
                مدیریت ساختارهای چندلایه و دیتیل اجرایی (ArchiCAD Composites / Revit Assemblies)
              </h3>
              <p className="text-[11px] text-slate-300">
                دیتیل لایه‌به‌لایه دیوار خارجی، دیوار داخلی، دیوار برشی، دال کف و بام با محاسبه ضخامت کل و ضریب انتقال حرارت (U-Value)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body Grid: Left Assembly Catalog + Right Section Detail & Layer Editor */}
        <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 overflow-hidden">
          {/* Catalog List */}
          <div className="lg:col-span-4 border-l border-slate-200 bg-slate-50 p-3 overflow-y-auto space-y-2">
            <button
              type="button"
              onClick={handleCreateCustomComposite}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-bold hover:bg-[#0A6261]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>ساخت دیتیل چندلایه جدید</span>
            </button>

            <div className="space-y-1.5">
              {composites.map((comp) => {
                const isSel = comp.id === activeComp.id;
                const thkCm = Math.round(getCompositeTotalThicknessM(comp) * 1000) / 10;
                return (
                  <button
                    key={comp.id}
                    type="button"
                    onClick={() => setEditingId(comp.id)}
                    className={`w-full text-right p-2.5 rounded-xl border transition-colors ${
                      isSel
                        ? 'bg-white border-[#0E7C7B] shadow-sm'
                        : 'bg-white/70 border-slate-200 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-[11px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-[#0F2537]" dir="ltr">
                        {comp.code}
                      </span>
                      <span className="text-[10px] font-bold text-[#0D7A72] tabular-nums">
                        {toPersianDigits(thkCm)} سانتی‌متر · {toPersianDigits(comp.layers.length)} لایه
                      </span>
                    </div>
                    <div className="text-xs font-bold text-[#0F2537] mt-1">{comp.name}</div>
                    {/* Mini color bar preview of skins */}
                    <div className="flex h-2 rounded overflow-hidden mt-1.5 border border-slate-200">
                      {comp.layers.map((l) => (
                        <div
                          key={l.id}
                          style={{
                            flex: Math.max(8, l.thicknessMm),
                            backgroundColor: l.color,
                          }}
                          title={`${l.name} (${l.thicknessMm}mm)`}
                        />
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Live Cross-Section Detail + Layer Editor */}
          <div className="lg:col-span-8 p-4 overflow-y-auto space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1 flex-1 min-w-[220px]">
                <input
                  value={activeComp.name}
                  onChange={(e) => onSaveComposite({ ...activeComp, name: e.target.value })}
                  className="w-full text-sm font-bold text-[#0F2537] border-b border-slate-300 focus:border-[#0E7C7B] outline-none pb-0.5"
                />
                <p className="text-[11px] text-slate-500">{activeComp.description}</p>
              </div>
              <div className="flex items-center gap-2 text-[11px]">
                <span className="px-2.5 py-1 rounded-lg bg-[#E6F6F3] text-[#0B5D56] font-bold tabular-nums">
                  ضخامت کل: {toPersianDigits(totalMm)} mm ({toPersianDigits((totalMm / 10).toFixed(1))} cm)
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-sky-50 text-sky-900 font-mono font-bold" dir="ltr">
                  U = {uValue} W/m²K
                </span>
              </div>
            </div>

            {/* Live Executive Architectural Cross-Section Detail Canvas */}
            <div className="rounded-xl border border-slate-300 overflow-hidden bg-white">
              <div className="px-3 py-1.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between text-[11px] font-bold text-slate-700">
                <span>پیش‌نمایش مقطع دیتیل اجرایی (Executive Cross-Section)</span>
                <span className="font-mono text-slate-500" dir="ltr">
                  {activeComp.fireRating} {activeComp.acousticRating ? `· ${activeComp.acousticRating}` : ''}
                </span>
              </div>
              <canvas ref={previewCanvasRef} className="w-full h-[185px] block" />
            </div>

            {/* Interactive Skins / Layers Table */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-[#0F2537]">
                  لایه‌های ساختمانی (Skins — از بیرون به داخل / بالا به پایین)
                </h4>
                <button
                  type="button"
                  onClick={addLayer}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#0E7C7B] text-[#0E7C7B] text-[11px] font-bold hover:bg-[#E6F6F3]"
                >
                  <Plus className="w-3 h-3" />
                  <span>افزودن لایه</span>
                </button>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-right text-[11px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2 px-2">نام لایه / مصالح</th>
                      <th className="py-2 px-2">نقش لایه</th>
                      <th className="py-2 px-2">هاشور</th>
                      <th className="py-2 px-2">ضخامت (mm)</th>
                      <th className="py-2 px-2">رنگ</th>
                      <th className="py-2 px-2 text-center">ترتیب / حذف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeComp.layers.map((lyr, idx) => (
                      <tr key={lyr.id}>
                        <td className="py-1.5 px-2">
                          <input
                            value={lyr.name}
                            onChange={(e) => updateLayer(lyr.id, { name: e.target.value })}
                            className="w-40 rounded border border-slate-300 px-1.5 py-0.5 text-[11px]"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <select
                            value={lyr.role}
                            onChange={(e) =>
                              updateLayer(lyr.id, { role: e.target.value as ConstructionLayerRole })
                            }
                            className="rounded border border-slate-300 bg-white px-1 py-0.5 text-[11px]"
                          >
                            {Object.entries(ROLE_LABELS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-1.5 px-2">
                          <select
                            value={lyr.hatch}
                            onChange={(e) =>
                              updateLayer(lyr.id, { hatch: e.target.value as ConstructionHatchType })
                            }
                            className="rounded border border-slate-300 bg-white px-1 py-0.5 text-[11px]"
                          >
                            {Object.entries(HATCH_LABELS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="number"
                            min={2}
                            max={600}
                            step={5}
                            value={lyr.thicknessMm}
                            onChange={(e) =>
                              updateLayer(lyr.id, { thicknessMm: Math.max(2, Number(e.target.value)) })
                            }
                            className="w-16 rounded border border-slate-300 px-1.5 py-0.5 font-mono text-[11px]"
                            dir="ltr"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <input
                            type="color"
                            value={lyr.color}
                            onChange={(e) => updateLayer(lyr.id, { color: e.target.value })}
                            className="w-7 h-6 rounded border border-slate-300 cursor-pointer"
                          />
                        </td>
                        <td className="py-1.5 px-2">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveLayer(idx, -1)}
                              className="p-1 rounded border border-slate-200 hover:bg-slate-100 disabled:opacity-30"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === activeComp.layers.length - 1}
                              onClick={() => moveLayer(idx, 1)}
                              className="p-1 rounded border border-slate-200 hover:bg-slate-100 disabled:opacity-30"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={activeComp.layers.length <= 1}
                              onClick={() => removeLayer(lyr.id)}
                              className="p-1 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 disabled:opacity-30"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <span className="text-[11px] text-slate-500">
            تغییرات لایه‌ها بلافاصله در پلان اجرایی، مقطع و نمای سه‌بعدی اعمال می‌شود
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onUseCompositeForDrawing(activeComp.id);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#0E7C7B] text-white text-xs font-bold hover:bg-[#0A6261]"
            >
              <Check className="w-4 h-4" />
              <span>انتخاب این دیتیل برای ترسیم</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100"
            >
              بستن
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
