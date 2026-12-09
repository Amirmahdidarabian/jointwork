'use client';

import React, { useState } from 'react';
import { Lock, SlidersHorizontal, X } from 'lucide-react';
import { DEFAULT_CONSTRUCTION_COMPOSITES } from '@/lib/bimCad';
import type { ProjectBimLibrary } from '@/lib/bimLibrary';
import type { BimElementQuantity } from '@/lib/types';

export interface BimToolDefaultValues {
  thicknessM: number;
  heightM: number;
  baseOffsetM: number;
  referenceLine: 'center' | 'outer' | 'inner' | 'core_outer' | 'core_inner';
  geometryMethod: 'single' | 'chained' | 'rectangle';
  compositeId: string;
  layerId: string;
  typeId: string;
  fireRating: string;
  isExternal: boolean;
  loadBearing: boolean;
}

interface BimToolSettingsModalProps {
  open: boolean;
  onClose: () => void;
  activeToolLabel: string;
  selectedElements: BimElementQuantity[];
  toolDefaults: BimToolDefaultValues;
  library: ProjectBimLibrary;
  stories: string[];
  canManage: boolean;
  onApplyToolDefaults: (next: BimToolDefaultValues) => void;
  onApplyToSelectedElements: (patch: {
    name?: string;
    storey?: string;
    thicknessM?: number;
    heightM?: number;
    baseOffset?: number;
    compositeId?: string;
    layerId?: string;
    layerName?: string;
    typeRevisionPolicy?: 'follow_type' | 'pinned';
    fireRating?: string;
  }) => void;
}

export function BimToolSettingsModal({
  open,
  onClose,
  activeToolLabel,
  selectedElements,
  toolDefaults,
  library,
  stories,
  canManage,
  onApplyToolDefaults,
  onApplyToSelectedElements,
}: BimToolSettingsModalProps) {
  const isSelectionMode = selectedElements.length > 0;
  const isMultiSelect = selectedElements.length > 1;
  const firstSel = selectedElements[0];

  const [name, setName] = useState(isMultiSelect ? '' : firstSel?.name || '');
  const [storey, setStorey] = useState(firstSel?.storey || stories[0] || 'طبقه همکف');
  const [thicknessM, setThicknessM] = useState(
    String(isSelectionMode ? (firstSel ? Math.min(firstSel.dimensions[0], firstSel.dimensions[2]) : toolDefaults.thicknessM) : toolDefaults.thicknessM)
  );
  const [heightM, setHeightM] = useState(
    String(isSelectionMode ? firstSel?.dimensions[1] ?? toolDefaults.heightM : toolDefaults.heightM)
  );
  const [baseOffsetM, setBaseOffsetM] = useState(
    String(isSelectionMode ? firstSel?.baseOffset ?? 0 : toolDefaults.baseOffsetM)
  );
  const [referenceLine, setReferenceLine] = useState(toolDefaults.referenceLine);
  const [geometryMethod, setGeometryMethod] = useState(toolDefaults.geometryMethod);
  const [compositeId, setCompositeId] = useState(
    isSelectionMode ? firstSel?.compositeId || toolDefaults.compositeId : toolDefaults.compositeId
  );
  const [layerId, setLayerId] = useState(
    isSelectionMode ? firstSel?.layerId || toolDefaults.layerId : toolDefaults.layerId
  );
  const [typeId, setTypeId] = useState(
    isSelectionMode ? firstSel?.typeId || toolDefaults.typeId : toolDefaults.typeId
  );
  const [policy, setPolicy] = useState<'follow_type' | 'pinned'>(
    firstSel?.typeRevisionPolicy || 'follow_type'
  );
  const [fireRating, setFireRating] = useState(
    isSelectionMode ? firstSel?.psets?.fireRating || '' : toolDefaults.fireRating
  );

  if (!open) return null;

  const isSelectedReadOnly = selectedElements.some(
    (e) => e.originKind === 'ifc_reference' || library.layers.find((l) => l.id === e.layerId)?.locked
  );

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSelectionMode) {
      onApplyToolDefaults({
        ...toolDefaults,
        thicknessM: Math.max(0.05, Number(thicknessM) || toolDefaults.thicknessM),
        heightM: Math.max(0.1, Number(heightM) || toolDefaults.heightM),
        baseOffsetM: Number(baseOffsetM) || 0,
        referenceLine,
        geometryMethod,
        compositeId,
        layerId,
        typeId,
        fireRating,
      });
      onClose();
      return;
    }

    if (!canManage || isSelectedReadOnly) return;
    const chosenLayer = library.layers.find((l) => l.id === layerId);
    onApplyToSelectedElements({
      name: !isMultiSelect && name.trim() ? name.trim() : undefined,
      storey: storey || undefined,
      thicknessM: Number.isFinite(Number(thicknessM)) && Number(thicknessM) >= 0.05 ? Number(thicknessM) : undefined,
      heightM: Number.isFinite(Number(heightM)) && Number(heightM) >= 0.1 ? Number(heightM) : undefined,
      baseOffset: Number.isFinite(Number(baseOffsetM)) ? Number(baseOffsetM) : undefined,
      compositeId: compositeId || undefined,
      layerId: chosenLayer && !chosenLayer.locked ? chosenLayer.id : undefined,
      layerName: chosenLayer && !chosenLayer.locked ? chosenLayer.name : undefined,
      typeRevisionPolicy: policy,
      fireRating: fireRating.trim() || undefined,
    });
    onClose();
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="تنظیمات ابزار و المان"
    >
      <form
        onSubmit={handleApply}
        className="w-full max-w-xl overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-[#0E7C7B]" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {isSelectionMode
                  ? isMultiSelect
                    ? `تنظیمات انتخاب گروهی (${selectedElements.length} المان — چند مقدار)`
                    : `تنظیمات المان انتخاب‌شده (${firstSel?.name})`
                  : `تنظیمات پیش‌فرض ابزار (${activeToolLabel})`}
              </h2>
              <p className="text-[11px] text-slate-500">
                {isSelectionMode
                  ? 'تغییرات فقط روی نمونه(های) انتخاب‌شده اعمال می‌شود و پیش‌فرض ابزار را تغییر نمی‌دهد.'
                  : 'تغییرات روی المان‌های بعدی که با این ابزار ترسیم می‌شوند اعمال می‌گردد.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-500 hover:bg-slate-200"
            aria-label="بستن"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[70vh] space-y-4 overflow-y-auto p-4 text-xs">
          {isSelectionMode && isSelectedReadOnly && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-amber-900">
              <Lock className="h-4 w-4 shrink-0" />
              حداقل یکی از المان‌های انتخاب‌شده روی لایه قفل‌شده یا «مرجع IFC / فقط‌خواندنی» است و قابل ویرایش نیست.
            </div>
          )}

          {/* Section 1: Geometry & Placement */}
          <div className="space-y-2 rounded-lg border border-slate-200 p-3">
            <div className="font-bold text-slate-800">۱. هندسه و موقعیت</div>
            <div className="grid grid-cols-3 gap-2.5">
              <label className="text-[11px] text-slate-600">
                ضخامت / عرض (m)
                <input
                  type="number"
                  step="0.01"
                  value={thicknessM}
                  onChange={(e) => setThicknessM(e.target.value)}
                  dir="ltr"
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-xs"
                />
              </label>
              <label className="text-[11px] text-slate-600">
                ارتفاع / عمق (m)
                <input
                  type="number"
                  step="0.05"
                  value={heightM}
                  onChange={(e) => setHeightM(e.target.value)}
                  dir="ltr"
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-xs"
                />
              </label>
              <label className="text-[11px] text-slate-600">
                تراز مبنا Offset (m)
                <input
                  type="number"
                  step="0.05"
                  value={baseOffsetM}
                  onChange={(e) => setBaseOffsetM(e.target.value)}
                  dir="ltr"
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-xs"
                />
              </label>
            </div>
            {!isSelectionMode && (
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <label className="text-[11px] text-slate-600">
                  خط مرجع (Reference Line)
                  <select
                    value={referenceLine}
                    onChange={(e) => setReferenceLine(e.target.value as BimToolDefaultValues['referenceLine'])}
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
                  >
                    <option value="center">مرکز (Center)</option>
                    <option value="outer">وجه بیرونی (Outer)</option>
                    <option value="inner">وجه داخلی (Inner)</option>
                    <option value="core_outer">هسته بیرونی (Core Outer)</option>
                  </select>
                </label>
                <label className="text-[11px] text-slate-600">
                  روش ترسیم (Geometry Method)
                  <select
                    value={geometryMethod}
                    onChange={(e) => setGeometryMethod(e.target.value as BimToolDefaultValues['geometryMethod'])}
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
                  >
                    <option value="single">تکی (Single)</option>
                    <option value="chained">زنجیره‌ای (Chained)</option>
                    <option value="rectangle">مستطیلی (Rectangle)</option>
                  </select>
                </label>
              </div>
            )}
          </div>

          {/* Section 2: Type, Composite & Layer */}
          <div className="space-y-2 rounded-lg border border-slate-200 p-3">
            <div className="font-bold text-slate-800">۲. تیپ، ساختار مرکب و لایه</div>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="text-[11px] text-slate-600">
                تیپ المان
                <select
                  value={typeId}
                  onChange={(e) => setTypeId(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
                >
                  {library.types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.code} — {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-[11px] text-slate-600">
                ساختار مرکب (Composite)
                <select
                  value={compositeId}
                  onChange={(e) => setCompositeId(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
                >
                  {DEFAULT_CONSTRUCTION_COMPOSITES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-[11px] text-slate-600">
                لایه پروژه (Layer)
                <select
                  value={layerId}
                  onChange={(e) => setLayerId(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
                >
                  {library.layers.map((l) => (
                    <option key={l.id} value={l.id} disabled={l.locked}>
                      {l.name} {l.locked ? '(قفل)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-[11px] text-slate-600">
                طبقه مبنا
                <select
                  value={storey}
                  onChange={(e) => setStorey(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
                >
                  {stories.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {/* Section 3: Classification & Policy */}
          <div className="space-y-2 rounded-lg border border-slate-200 p-3">
            <div className="font-bold text-slate-800">۳. رده‌بندی و سیاست پیروی از تیپ</div>
            <div className="grid grid-cols-2 gap-2.5">
              {isSelectionMode && !isMultiSelect && (
                <label className="text-[11px] text-slate-600">
                  نام المان
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
                  />
                </label>
              )}
              <label className="text-[11px] text-slate-600">
                مقاومت حریق (Fire Rating)
                <input
                  value={fireRating}
                  onChange={(e) => setFireRating(e.target.value)}
                  dir="ltr"
                  placeholder="REI 120"
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-xs"
                />
              </label>
              {isSelectionMode && (
                <label className="text-[11px] text-slate-600">
                  سیاست همگام‌سازی با نسخه تیپ
                  <select
                    value={policy}
                    onChange={(e) => setPolicy(e.target.value as 'follow_type' | 'pinned')}
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
                  >
                    <option value="follow_type">پیرو آخرین انتشار تیپ (Follow Type)</option>
                    <option value="pinned">قفل به نسخه فعلی تیپ (Pinned)</option>
                  </select>
                </label>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            انصراف
          </button>
          <button
            type="submit"
            disabled={isSelectionMode && (!canManage || isSelectedReadOnly)}
            className="rounded-lg bg-[#0E7C7B] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0B6362] disabled:opacity-45"
          >
            اعمال تغییرات
          </button>
        </div>
      </form>
    </div>
  );
}
