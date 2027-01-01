'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  FilePlus2,
  Upload,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Building2,
  Layers,
  Table2,
  Calculator,
  Trash2,
  FolderOpen,
  Sparkles,
  Download,
  Search,
  FileText,
  FileSpreadsheet,
} from 'lucide-react';
import type {
  BimElementQuantity,
  BimExtractedSchedule,
  BimImportValidationReport,
  BimModelVersion,
  BimQuantityMapping,
  BimStoryLevel,
  ConstructionComposite,
  DisciplineKey,
  ScheduleOfRatesCatalog,
} from '@/lib/types';
import {
  createSlabFromCorners,
  generateParametricBuilding,
  getCompositeForElement,
  getCompositeTotalThicknessM,
} from '@/lib/bimCad';
import { calculateFullModelBoq } from '@/lib/bim';
import {
  buildCategoryTakeoffSummary,
  formatScheduleHeaderWithUnit,
  REVIT_NO_QUANTITIES_WARNING,
  REVIT_NO_SHEETS_INFO,
} from '@/lib/ifcSemantics';
import { formatMoney } from '@/lib/procurement';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';

/* ================= 1. ARCHICAD NEW BLANK PROJECT / VIEWPORT MODAL ================= */

interface NewBimProjectModalProps {
  open: boolean;
  composites: ConstructionComposite[];
  busy?: boolean;
  onClose: () => void;
  onCreateModel: (payload: {
    modelName: string;
    elements: BimElementQuantity[];
    stories: BimStoryLevel[];
    openInView: 'plan' | '3d';
    extCompositeId: string;
  }) => void;
}

export function NewBimProjectModal({
  open,
  composites,
  busy = false,
  onClose,
  onCreateModel,
}: NewBimProjectModalProps) {
  const [modelName, setModelName] = useState('پروژه معماری جدید');
  const [template, setTemplate] = useState<'blank' | 'blank_with_slab' | 'parametric'>('blank');
  const [storeyCount, setStoreyCount] = useState(2);
  const [storeyHeight, setStoreyHeight] = useState(3.2);
  const [openInView, setOpenInView] = useState<'plan' | '3d'>('plan');
  const [extCompId, setExtCompId] = useState('EXT_W30');
  const [intCompId, setIntCompId] = useState('INT_W15');

  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const container = dialogRef.current;
    const focusables = container?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );
    focusables?.[0]?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab' && container) {
        const items = Array.from(
          container.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      prevFocused?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  const wallComposites = composites.filter((c) => c.ifcClass === 'IfcWall');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const safeName = modelName.trim() || 'پروژه معماری جدید';
    const count = Math.max(1, Math.min(6, storeyCount));
    const h = Math.max(2.6, Math.min(5.0, storeyHeight));
    const storeyNames = ['طبقه همکف', 'طبقه اول', 'طبقه دوم', 'طبقه سوم', 'طبقه چهارم', 'طبقه پنجم'];

    if (template === 'parametric') {
      const extComp = composites.find((c) => c.id === extCompId) || composites[0];
      const gen = generateParametricBuilding({
        baysX: 2,
        baysZ: 2,
        spanX: 4.5,
        spanZ: 4.0,
        storeys: count,
        storeyHeight: h,
        wallThickness: getCompositeTotalThicknessM(extComp),
        extCompositeId: extCompId,
        intCompositeId: intCompId,
      });
      onCreateModel({
        modelName: safeName,
        elements: gen.elements,
        stories: gen.stories,
        openInView,
        extCompositeId: extCompId,
      });
      return;
    }

    const stories: BimStoryLevel[] = Array.from({ length: count }, (_, idx) => ({
      id: `st_${idx}`,
      index: idx,
      name: storeyNames[idx] || `طبقه ${toPersianDigits(idx)}`,
      elevation: Math.round(idx * h * 100) / 100,
      heightToNext: h,
      visible: true,
    }));

    const elements: BimElementQuantity[] = [];
    if (template === 'blank_with_slab') {
      const slabComp = composites.find((c) => c.id === 'SLB_F32') || composites[0];
      const baseSlab = createSlabFromCorners([-6, -4.5], [6, 4.5], {
        name: 'دال کف پایه طبقه همکف',
        storey: stories[0].name,
        storeyBaseY: 0,
        thickness: getCompositeTotalThicknessM(slabComp),
        compositeId: slabComp.id,
        layerName: slabComp.defaultLayerName,
        typeCode: slabComp.code,
        material: slabComp.layers.find((l) => l.role === 'core')?.name || 'بتن مسلح C25',
        psets: { isExternal: false, loadBearing: true, fireRating: slabComp.fireRating, reference: slabComp.code },
      });
      if (baseSlab) elements.push(baseSlab);
    }

    onCreateModel({
      modelName: safeName,
      elements,
      stories,
      openInView,
      extCompositeId: extCompId,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[100000] bg-slate-900/50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-bim-project-modal-title"
        data-testid="new-bim-project-modal"
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-slate-300 rounded-xl shadow-2xl w-full max-w-xl overflow-hidden"
      >
        <div className="px-5 py-3.5 bg-[#0F2537] text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FilePlus2 className="w-4 h-4 text-[#14B8A6]" />
            <div>
              <h3 id="new-bim-project-modal-title" className="text-sm font-bold">
                ایجاد پروژه و صفحه کار جدید (New BIM Model)
              </h3>
              <p className="text-[11px] text-slate-300">
                ساخت یک Viewport خالی از صفر با تراز طبقات دلخواه یا شروع از الگوی سازه‌ای آماده
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="بستن پنجره ساخت مدل جدید"
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-white/10 text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div>
            <label className="block font-bold text-slate-700 mb-1">نام مدل / پروژه BIM</label>
            <input
              data-testid="new-model-name-input"
              value={modelName}
              onChange={(e) => setModelName(e.target.value)}
              placeholder="مثلاً: طراحی پلان تیپ بلوک B"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-[#0F2537] focus:border-[#0E7C7B] focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1.5">الگوی شروع (Template)</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  {
                    id: 'blank',
                    title: 'صفحه خالی (از صفر)',
                    desc: 'بدون عنصر قبلی؛ آماده ترسیم آزاد دیوار، ستون و تیر',
                  },
                  {
                    id: 'blank_with_slab',
                    title: 'خالی + دال کف پایه',
                    desc: 'یک صفحه زمین ۱۲×۹ متری آماده ترسیم دیوارها',
                  },
                  {
                    id: 'parametric',
                    title: 'ساختمان پارامتریک',
                    desc: 'اسکلت کامل چندطبقه با دیوارهای چندلایه آماده ویرایش',
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`new-model-tpl-${opt.id}`}
                  onClick={() => setTemplate(opt.id)}
                  className={`text-right p-2.5 rounded-lg border transition-colors ${
                    template === opt.id
                      ? 'border-[#0E7C7B] bg-[#E6F6F3] text-[#0B5D56]'
                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="font-bold text-xs">{opt.title}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5 leading-4">{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="font-semibold text-slate-600 block mb-1">تعداد طبقات</span>
              <input
                type="number"
                min={1}
                max={6}
                value={storeyCount}
                onChange={(e) => setStoreyCount(Math.max(1, Math.min(6, Number(e.target.value) || 1)))}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                dir="ltr"
              />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-600 block mb-1">ارتفاع طبقه (متر)</span>
              <input
                type="number"
                step={0.1}
                min={2.6}
                max={5}
                value={storeyHeight}
                onChange={(e) => setStoreyHeight(Math.max(2.6, Math.min(5, Number(e.target.value) || 3.2)))}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                dir="ltr"
              />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-600 block mb-1">نمای شروع</span>
              <select
                value={openInView}
                onChange={(e) => setOpenInView(e.target.value as 'plan' | '3d')}
                className="w-full rounded-lg border border-slate-300 px-2 py-1.5 bg-white text-xs font-semibold"
              >
                <option value="plan">پلان معماری (2D)</option>
                <option value="3d">پرسپکتیو سه‌بعدی (3D)</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="font-semibold text-slate-600 block mb-1">ساختار دیوار خارجی پیش‌فرض</span>
              <select
                value={extCompId}
                onChange={(e) => setExtCompId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2 py-1.5 bg-white text-xs"
              >
                {wallComposites.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-slate-600 block mb-1">ساختار تیغه داخلی پیش‌فرض</span>
              <select
                value={intCompId}
                onChange={(e) => setIntCompId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2 py-1.5 bg-white text-xs"
              >
                {wallComposites.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-50"
            >
              انصراف
            </button>
            <button
              type="submit"
              disabled={busy}
              data-testid="confirm-new-model-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white font-bold hover:bg-[#0A6261] disabled:opacity-50"
            >
              {template === 'parametric' ? <Sparkles className="w-3.5 h-3.5" /> : <FilePlus2 className="w-3.5 h-3.5" />}
              <span>{busy ? 'در حال ایجاد...' : 'ساخت و بازکردن Viewport جدید'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ================= 2. IMPORT BIM FILE & MODEL VERSIONS MODAL ================= */

interface ImportBimModalProps {
  open: boolean;
  initialTab?: 'versions' | 'upload';
  versions: BimModelVersion[];
  activeVersionId: string;
  nextVersionNumber: number;
  canManageBim: boolean;
  busy: boolean;
  ifcWorkerConfigured: boolean;
  lastValidationError?: { error: string; report?: BimImportValidationReport } | null;
  onClose: () => void;
  onSelectVersion: (id: string) => void;
  onUploadFile: (payload: {
    file: File;
    modelName: string;
    discipline: DisciplineKey;
    versionNote: string;
    sheetFiles?: File[];
    scheduleFiles?: File[];
    sheetsManifestFile?: File | null;
  }) => Promise<boolean>;
}

const VALIDATION_STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  processing: { label: 'در حال پردازش', cls: 'bg-sky-100 text-sky-800' },
  ready: { label: 'آماده', cls: 'bg-emerald-100 text-emerald-800' },
  partially_readable: { label: 'بخشی قابل‌خواندن', cls: 'bg-amber-100 text-amber-800' },
  invalid_or_unsupported: { label: 'نامعتبر یا پشتیبانی‌نشده', cls: 'bg-rose-100 text-rose-800' },
};

export function ImportBimModal({
  open,
  initialTab,
  versions,
  activeVersionId,
  nextVersionNumber,
  canManageBim,
  busy,
  ifcWorkerConfigured,
  lastValidationError,
  onClose,
  onSelectVersion,
  onUploadFile,
}: ImportBimModalProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const sheetsRef = useRef<HTMLInputElement | null>(null);
  const manifestRef = useRef<HTMLInputElement | null>(null);
  const schedulesRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<'versions' | 'upload'>(
    initialTab ?? (versions.length === 0 ? 'upload' : 'versions')
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sheetFiles, setSheetFiles] = useState<File[]>([]);
  const [manifestFile, setManifestFile] = useState<File | null>(null);
  const [scheduleFiles, setScheduleFiles] = useState<File[]>([]);
  const [modelName, setModelName] = useState('مدل معماری');
  const [discipline, setDiscipline] = useState<DisciplineKey>('architecture');
  const [versionNote, setVersionNote] = useState('بارگذاری نسخه IFC');

  const importDialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const container = importDialogRef.current;
    const focusables = container?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );
    focusables?.[0]?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab' && container) {
        const items = Array.from(
          container.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      prevFocused?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  const lowerSel = selectedFile?.name.toLowerCase() || '';
  const isNativeRejectedExt =
    lowerSel.endsWith('.rvt') ||
    lowerSel.endsWith('.rfa') ||
    lowerSel.endsWith('.pln') ||
    lowerSel.endsWith('.pla') ||
    lowerSel.endsWith('.bpn') ||
    lowerSel.endsWith('.bimx');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;
    const ok = await onUploadFile({
      file: selectedFile,
      modelName,
      discipline,
      versionNote,
      sheetFiles,
      scheduleFiles,
      sheetsManifestFile: manifestFile,
    });
    if (ok) {
      setSelectedFile(null);
      setSheetFiles([]);
      setScheduleFiles([]);
      setManifestFile(null);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100000] bg-slate-900/55 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        ref={importDialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-bim-modal-title"
        dir="rtl"
        data-testid="import-bim-modal"
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-slate-300 rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[85vh]"
      >
        <div className="px-5 py-3.5 bg-[#0F2537] text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-4 h-4 text-[#14B8A6]" />
            <h3 id="import-bim-modal-title" className="text-sm font-bold">
              مدیریت نسخه‌ها و اعتبارسنجی فایل IFC
            </h3>
          </div>
          <button
            type="button"
            aria-label="بستن پنجره نسخه‌ها و بارگذاری"
            onClick={onClose}
            className="p-1.5 rounded-md hover:bg-white/10 text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-3 border-b border-slate-200 flex items-center gap-4 text-xs">
          <button
            type="button"
            onClick={() => setTab('versions')}
            className={`pb-2.5 font-bold border-b-2 transition-colors ${
              tab === 'versions' ? 'border-[#0E7C7B] text-[#0E7C7B]' : 'border-transparent text-slate-500'
            }`}
          >
            نسخه‌های موجود مدل ({toPersianDigits(versions.length)})
          </button>
          <button
            type="button"
            onClick={() => setTab('upload')}
            data-testid="import-bim-upload-tab"
            className={`pb-2.5 font-bold border-b-2 transition-colors ${
              tab === 'upload' ? 'border-[#0E7C7B] text-[#0E7C7B]' : 'border-transparent text-slate-500'
            }`}
          >
            ورود و اعتبارسنجی فایل استاندارد IFC (.ifc)
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 text-xs">
          {tab === 'versions' ? (
            <div className="space-y-2.5">
              {versions.map((v) => {
                const isActive = v.id === activeVersionId;
                const badge = v.validationReport
                  ? VALIDATION_STATUS_LABELS[v.validationReport.status]
                  : { label: 'آماده', cls: 'bg-emerald-100 text-emerald-800' };
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      onSelectVersion(v.id);
                      onClose();
                    }}
                    className={`w-full text-right p-3 rounded-lg border transition-colors ${
                      isActive
                        ? 'border-[#0E7C7B] bg-[#E6F6F3]/60'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-[#0F2537] text-sm">
                        {v.modelName} — نسخه {toPersianDigits(v.versionNumber)}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                          {badge.label}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500" dir="ltr">
                          {v.schemaVersion || 'IFC4'}
                        </span>
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      {v.versionNote} · {toPersianDigits(v.elements.length)} عنصر · {formatJalaliShort(v.uploadedAt)}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[10px]">
                      {v.validationReport?.parsedFlags.quantities ? (
                        <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 font-semibold text-emerald-800">
                          BaseQuantities استخراج‌شده
                        </span>
                      ) : (
                        <span className="rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 font-semibold text-amber-800">
                          بدون IfcElementQuantity (تخمینی/هندسی)
                        </span>
                      )}
                      {(v.schedules?.length ?? 0) > 0 && (
                        <span className="rounded bg-sky-50 border border-sky-200 px-1.5 py-0.5 font-semibold text-sky-800">
                          {toPersianDigits(v.schedules!.length)} جدول (Schedule)
                        </span>
                      )}
                      {(() => {
                        const attCount = (v.sheets ?? []).filter((s) => s.kind === 'attached').length;
                        return attCount > 0 ? (
                          <span className="rounded bg-[#E6F6F3] border border-[#0E7C7B]/30 px-1.5 py-0.5 font-semibold text-[#0B5D56]">
                            {toPersianDigits(attCount)} شیت پیوست PDF/DWG
                          </span>
                        ) : null;
                      })()}
                    </div>
                    {v.checksumSha256 && (
                      <div dir="ltr" className="mt-1 font-mono text-[10px] text-slate-400">
                        SHA-256: {v.checksumSha256.slice(0, 16)}… · Unit: {v.validationReport?.unitDetected || 'm'} · Geo:{' '}
                        {v.validationReport?.georeferenceStatus === 'georeferenced'
                          ? v.validationReport.georeferenceSummary || 'Georeferenced'
                          : 'Unspecified'}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 text-[11px] text-sky-950 leading-5 space-y-1.5">
                <div className="flex items-center gap-1.5 font-bold">
                  <ShieldCheck className="w-4 h-4 text-sky-700" />
                  راهنمای خروجی کامل از Autodesk Revit (IFC4 + متره + جداول + شیت‌ها)
                </div>
                <p>
                  در Revit مسیر <strong dir="ltr" className="font-mono">File → Export → IFC → Modify Export Setup → Property Sets</strong> را باز کرده و این گزینه‌ها را فعال کنید:
                  <br />
                  ✅ <strong dir="ltr" className="font-mono">Schema: IFC4</strong> · ✅ <strong dir="ltr" className="font-mono">Export IFC common property sets</strong> · ✅ <strong dir="ltr" className="font-mono">Export quantities</strong> · ✅ <strong dir="ltr" className="font-mono">Export schedules as property sets</strong>
                </p>
                <p className="text-[10px] text-sky-900">
                  {REVIT_NO_SHEETS_INFO}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="font-semibold text-slate-700 block mb-1">نام مدل</span>
                  <input
                    value={modelName}
                    onChange={(e) => setModelName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700 block mb-1">رشته</span>
                  <select
                    value={discipline}
                    onChange={(e) => setDiscipline(e.target.value as DisciplineKey)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white text-xs"
                  >
                    <option value="architecture">معماری</option>
                    <option value="civil">سازه و عمران</option>
                    <option value="mep">تأسیسات مکانیکی</option>
                    <option value="electrical">تأسیسات برقی</option>
                  </select>
                </label>
                <label className="block sm:col-span-2">
                  <span className="font-semibold text-slate-700 block mb-1">
                    توضیح نسخه (نسخه {toPersianDigits(nextVersionNumber)})
                  </span>
                  <input
                    value={versionNote}
                    onChange={(e) => setVersionNote(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </label>
              </div>

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) setSelectedFile(f);
                }}
                className="rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 p-5 text-center space-y-2"
              >
                <Upload className="w-6 h-6 text-[#0E7C7B] mx-auto" />
                <div className="font-bold text-[#0F2537]">
                  انتخاب یا رها کردن فایل استاندارد IFC (.ifc)
                </div>
                <p className="text-[11px] text-slate-500">
                  موتور پردازش: {ifcWorkerConfigured ? 'IfcOpenShell + web-ifc WASM' : 'web-ifc WASM + اعتبارسنج STEP'}
                </p>
                <input
                  ref={fileRef}
                  data-testid="import-bim-file-input"
                  type="file"
                  accept=".ifc"
                  className="hidden"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="px-3.5 py-1.5 rounded-lg border border-[#0E7C7B] bg-white text-[#0E7C7B] font-semibold hover:bg-[#E6F6F3]"
                >
                  انتخاب فایل از سیستم
                </button>
              </div>

              {selectedFile && isNativeRejectedExt && (
                <div
                  data-testid="native-format-rejection-warning"
                  className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-rose-900 space-y-1"
                >
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                    فرمت بومی پشتیبانی نمی‌شود — از نرم‌افزار مبدا خروجی IFC بگیرید
                  </div>
                  <p className="text-[11px] leading-5">
                    فایل <span dir="ltr" className="font-mono font-bold">{selectedFile.name}</span> دارای ساختار اختصاصی Revit/Archicad است. Jointwork هرگز مدل جعلی یا جایگزین نمی‌سازد؛ لطفاً در Revit یا Archicad خروجی <strong>IFC4 / IFC2x3</strong> تهیه و بارگذاری کنید.
                  </p>
                </div>
              )}

              {selectedFile && !isNativeRejectedExt && (
                <div className="flex items-center justify-between rounded-lg border border-[#0E7C7B]/30 bg-[#E6F6F3]/40 px-3 py-2">
                  <span className="font-mono text-slate-700" dir="ltr">
                    {selectedFile.name} ({Math.max(1, Math.round(selectedFile.size / 1024))} KB)
                  </span>
                  <span className="inline-flex items-center gap-1 text-[#0D7A72] font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    آماده اعتبارسنجی IFC
                  </span>
                </div>
              )}

              {/* Optional Revit companion files: Sheets (PDF/DWG/DXF/Image), sheets.json manifest, Schedules (CSV/XLSX) */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
                <div className="font-bold text-[#0F2537] text-[11px]">
                  فایل‌های همراه رویت (اختیاری — پیوست خودکار به همین نسخه مدل)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <input
                      ref={sheetsRef}
                      data-testid="import-companion-sheets-input"
                      type="file"
                      multiple
                      accept=".pdf,.dwg,.dxf,.png,.jpg,.jpeg,.webp,.svg"
                      className="hidden"
                      onChange={(e) => setSheetFiles(Array.from(e.target.files || []))}
                    />
                    <button
                      type="button"
                      onClick={() => sheetsRef.current?.click()}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold flex items-center justify-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#0E7C7B]" />
                      <span>شیت‌ها (PDF/DWG){sheetFiles.length ? ` (${toPersianDigits(sheetFiles.length)})` : ''}</span>
                    </button>
                  </div>
                  <div>
                    <input
                      ref={manifestRef}
                      data-testid="import-companion-manifest-input"
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      onChange={(e) => setManifestFile(e.target.files?.[0] || null)}
                    />
                    <button
                      type="button"
                      onClick={() => manifestRef.current?.click()}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold flex items-center justify-center gap-1.5"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-amber-600" />
                      <span>{manifestFile ? 'sheets.json ✓' : 'فایل sheets.json'}</span>
                    </button>
                  </div>
                  <div>
                    <input
                      ref={schedulesRef}
                      data-testid="import-companion-schedules-input"
                      type="file"
                      multiple
                      accept=".csv,.xlsx"
                      className="hidden"
                      onChange={(e) => setScheduleFiles(Array.from(e.target.files || []))}
                    />
                    <button
                      type="button"
                      onClick={() => schedulesRef.current?.click()}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold flex items-center justify-center gap-1.5"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-sky-700" />
                      <span>جداول (CSV/XLSX){scheduleFiles.length ? ` (${toPersianDigits(scheduleFiles.length)})` : ''}</span>
                    </button>
                  </div>
                </div>
                {(sheetFiles.length > 0 || manifestFile || scheduleFiles.length > 0) && (
                  <div className="text-[10px] text-slate-600 flex flex-wrap gap-2">
                    {sheetFiles.map((f) => (
                      <span key={f.name} dir="ltr" className="rounded bg-white border border-slate-200 px-1.5 py-0.5 font-mono">
                        📄 {f.name}
                      </span>
                    ))}
                    {manifestFile && (
                      <span dir="ltr" className="rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 font-mono text-amber-900">
                        🗂 {manifestFile.name}
                      </span>
                    )}
                    {scheduleFiles.map((f) => (
                      <span key={f.name} dir="ltr" className="rounded bg-sky-50 border border-sky-200 px-1.5 py-0.5 font-mono text-sky-900">
                        📊 {f.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {lastValidationError && (
                <div
                  data-testid="ifc-validation-error-box"
                  className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-rose-900 space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-rose-600" />
                      نتیجه اعتبارسنجی سرور: نامعتبر یا پشتیبانی‌نشده
                    </span>
                    {lastValidationError.report?.checksumSha256 && (
                      <span dir="ltr" className="font-mono text-[10px] text-rose-700">
                        SHA-256: {lastValidationError.report.checksumSha256.slice(0, 12)}…
                      </span>
                    )}
                  </div>
                  <p className="text-xs">{lastValidationError.error}</p>
                </div>
              )}

              {!canManageBim && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950 text-[11px] font-semibold">
                  نقش کاربری شما در این پروژه اجازه بارگذاری مدل BIM ندارد (فقط‌خواندنی).
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 font-semibold"
                >
                  بستن
                </button>
                <button
                  type="submit"
                  disabled={!canManageBim || !selectedFile || busy}
                  data-testid="import-bim-submit-btn"
                  className="px-4 py-1.5 rounded-lg bg-[#0E7C7B] text-white font-bold hover:bg-[#0A6261] disabled:opacity-45"
                >
                  {busy ? 'در حال پردازش و اعتبارسنجی...' : 'اعتبارسنجی و بارگذاری فایل'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

/* ================= 3. ARCHICAD INTERACTIVE SCHEDULE (LIVE 2-WAY ELEMENT & COST TABLE) ================= */

interface InteractiveScheduleViewProps {
  elements: BimElementQuantity[];
  composites: ConstructionComposite[];
  mappings: BimQuantityMapping[];
  catalog: ScheduleOfRatesCatalog | null;
  currency: 'IRT' | 'IRR';
  selectedGlobalId: string | null;
  schedules?: BimExtractedSchedule[];
  hasExplicitQuantities?: boolean;
  isIfcSource?: boolean;
  canManage?: boolean;
  busy?: boolean;
  onSelectElement: (el: BimElementQuantity) => void;
  onSelectGlobalId?: (globalId: string) => void;
  onUpdateElement: (globalId: string, updater: (el: BimElementQuantity) => BimElementQuantity) => void;
  onDeleteElement: (globalId: string) => void;
  onImportScheduleFile?: (file: File) => void;
  onDeleteSchedule?: (scheduleId: string) => void;
  onJumpToEstimate: () => void;
}

export function InteractiveScheduleView({
  elements,
  composites,
  mappings,
  catalog,
  currency,
  selectedGlobalId,
  schedules = [],
  hasExplicitQuantities,
  isIfcSource = false,
  canManage = false,
  busy = false,
  onSelectElement,
  onSelectGlobalId,
  onUpdateElement,
  onDeleteElement,
  onImportScheduleFile,
  onDeleteSchedule,
  onJumpToEstimate,
}: InteractiveScheduleViewProps) {
  const [subTab, setSubTab] = useState<'boq' | 'categories' | 'revit_schedules'>('boq');
  const [classFilter, setClassFilter] = useState<'all' | 'wall' | 'structure' | 'slab' | 'opening'>('all');
  const [activeScheduleId, setActiveScheduleId] = useState<string>('');
  const [scheduleSearch, setScheduleSearch] = useState<string>('');
  const schedInputRef = useRef<HTMLInputElement | null>(null);

  const boq = useMemo(
    () => calculateFullModelBoq(elements, mappings, catalog),
    [elements, mappings, catalog]
  );

  const categorySummary = useMemo(
    () => buildCategoryTakeoffSummary(elements),
    [elements]
  );

  const anyQtoPresent = useMemo(() => {
    if (hasExplicitQuantities) return true;
    return elements.some(
      (el) =>
        el.ifcExportedValue !== undefined ||
        (el.ifcQuantities && Object.keys(el.ifcQuantities).length > 0) ||
        el.source === 'ifc_model'
    );
  }, [hasExplicitQuantities, elements]);

  const activeSchedule =
    schedules.find((s) => s.id === activeScheduleId) || schedules[0] || null;

  const filteredScheduleRows = useMemo(() => {
    if (!activeSchedule) return [];
    const q = scheduleSearch.trim().toLowerCase();
    if (!q) return activeSchedule.rows;
    return activeSchedule.rows.filter(
      (r) =>
        (r.elementName || '').toLowerCase().includes(q) ||
        (r.globalId || '').toLowerCase().includes(q) ||
        Object.values(r.values).some((v) => String(v).toLowerCase().includes(q))
    );
  }, [activeSchedule, scheduleSearch]);

  const downloadCsvRows = (fileBaseName: string, headers: string[], dataRows: Array<Array<unknown>>) => {
    const esc = (v: unknown) => {
      const s = String(v ?? '');
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      headers.map(esc).join(','),
      ...dataRows.map((row) => row.map(esc).join(',')),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileBaseName.replace(/[^a-zA-Z0-9_\u0600-\u06FF-]+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadScheduleCsv = (sched: BimExtractedSchedule) => {
    downloadCsvRows(
      sched.name,
      sched.columns.map(formatScheduleHeaderWithUnit),
      sched.rows.map((r) => sched.columns.map((c) => r.values[c]))
    );
  };

  const downloadCategorySummaryCsv = () => {
    downloadCsvRows(
      'takeoff_summary_by_category',
      [
        'دسته (فارسی)',
        'کلاس IFC',
        'تعداد المان (EA)',
        'پوشش Qto (EA)',
        'مساحت کل (m²)',
        'حجم کل (m³)',
        'طول کل (m)',
        'وزن کل (kg)',
        'تعداد شمارشی (EA)',
        'تفکیک نوع',
      ],
      categorySummary.map((cat) => [
        cat.labelFa,
        cat.category,
        cat.elementCount,
        cat.qtoElementCount,
        cat.totalAreaM2,
        cat.totalVolumeM3,
        cat.totalLengthM,
        cat.totalWeightKg,
        cat.totalCount,
        cat.types.map((t) => `${t.name} (${t.count})`).join(' | '),
      ])
    );
  };

  const filtered = useMemo(() => {
    return boq.rows.filter((r) => {
      const l = r.ifcType.toLowerCase();
      if (classFilter === 'wall') return l.includes('wall');
      if (classFilter === 'structure') return l.includes('column') || l.includes('beam');
      if (classFilter === 'slab') return l.includes('slab') || l.includes('roof');
      if (classFilter === 'opening') return l.includes('door') || l.includes('window');
      return true;
    });
  }, [boq.rows, classFilter]);

  const filteredTotalRial = useMemo(
    () => filtered.reduce((sum, r) => sum + r.amountRial, 0),
    [filtered]
  );

  const downloadBoqCsv = () => {
    const currencyLabel = currency === 'IRT' ? 'تومان' : 'ریال';
    const scaleMoney = (rial: number) => (currency === 'IRT' ? Math.round(rial / 10) : Math.round(rial));
    downloadCsvRows(
      'live_boq_takeoff',
      [
        'GlobalId',
        'نام عنصر',
        'کلاس IFC',
        'طبقه',
        'منبع مقدار',
        'مقدار متره',
        'واحد متره',
        'کد ردیف فهرست‌بها',
        'شرح ردیف',
        `نرخ واحد (${currencyLabel})`,
        `مبلغ کل (${currencyLabel})`,
      ],
      filtered.map((row) => {
        const el = elements.find((e) => e.globalId === row.globalId);
        const src =
          el?.source === 'ifc_model'
            ? `IFC Qto (${el.ifcQuantityName || 'BaseQuantities'})`
            : el?.source === 'manual_correction'
              ? 'اصلاح دستی'
              : 'محاسبه‌شده از هندسه';
        return [
          row.globalId,
          row.name,
          row.ifcType,
          row.storey,
          src,
          row.quantity,
          row.unit,
          row.rateCode,
          row.rateDescription,
          scaleMoney(row.unitRateRial),
          scaleMoney(row.amountRial),
        ];
      })
    );
  };

  return (
    <div
      data-testid="archicad-interactive-schedule"
      className="h-full flex flex-col bg-white overflow-hidden"
    >
      {/* Revit No-Quantities Warning Banner */}
      {isIfcSource && !anyQtoPresent && elements.length > 0 && (
        <div
          data-testid="missing-ifc-quantities-warning"
          className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-950 flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span className="font-semibold">{REVIT_NO_QUANTITIES_WARNING}</span>
        </div>
      )}

      {/* Schedule Sub-Tabs & Live Summary Header */}
      <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Table2 className="w-4 h-4 text-[#0E7C7B]" />
          <div className="inline-flex rounded-md bg-slate-200/80 p-0.5 text-[11px]">
            <button
              type="button"
              data-testid="schedule-subtab-boq"
              onClick={() => setSubTab('boq')}
              className={`px-2.5 py-1 rounded font-bold transition-colors ${
                subTab === 'boq' ? 'bg-white text-[#0F2537] shadow-xs' : 'text-slate-600 hover:text-[#0F2537]'
              }`}
            >
              متره و برآورد زنده ({toPersianDigits(elements.length)})
            </button>
            <button
              type="button"
              data-testid="schedule-subtab-categories"
              onClick={() => setSubTab('categories')}
              className={`px-2.5 py-1 rounded font-bold transition-colors ${
                subTab === 'categories' ? 'bg-white text-[#0F2537] shadow-xs' : 'text-slate-600 hover:text-[#0F2537]'
              }`}
            >
              خلاصه دسته‌ها ({toPersianDigits(categorySummary.length)})
            </button>
            <button
              type="button"
              data-testid="schedule-subtab-revit"
              onClick={() => setSubTab('revit_schedules')}
              className={`px-2.5 py-1 rounded font-bold transition-colors ${
                subTab === 'revit_schedules' ? 'bg-white text-[#0F2537] shadow-xs' : 'text-slate-600 hover:text-[#0F2537]'
              }`}
            >
              جداول رویت / PSets ({toPersianDigits(schedules.length)})
            </button>
          </div>
          {subTab === 'boq' && (
            <div className="inline-flex rounded-md bg-slate-200/70 p-0.5 text-[11px]">
              {(
                [
                  { id: 'all', label: 'همه' },
                  { id: 'wall', label: 'دیوارها' },
                  { id: 'structure', label: 'ستون و تیر' },
                  { id: 'slab', label: 'دال و بام' },
                  { id: 'opening', label: 'در و پنجره' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setClassFilter(f.id)}
                  className={`px-2 py-0.5 rounded font-semibold transition-colors ${
                    classFilter === f.id ? 'bg-white text-[#0F2537] shadow-xs' : 'text-slate-600 hover:text-[#0F2537]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          <span className="text-slate-600">
            برآورد کل زنده:{' '}
            <strong className="text-[#0E7C7B] tabular-nums">
              {formatMoney(filteredTotalRial, currency)}
            </strong>
          </span>
          {subTab === 'boq' && filtered.length > 0 && (
            <button
              type="button"
              onClick={downloadBoqCsv}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-100"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV متره (با واحد)</span>
            </button>
          )}
          {subTab === 'categories' && categorySummary.length > 0 && (
            <button
              type="button"
              onClick={downloadCategorySummaryCsv}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-100"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV خلاصه دسته‌ها</span>
            </button>
          )}
          {canManage && onImportScheduleFile && (
            <>
              <input
                ref={schedInputRef}
                type="file"
                accept=".csv,.xlsx"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onImportScheduleFile(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => schedInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white text-[#0F2537] font-semibold hover:bg-slate-100 disabled:opacity-50"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-sky-700" />
                <span>ورود جدول CSV/XLSX</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onJumpToEstimate}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0E7C7B] text-white font-bold hover:bg-[#0A6261]"
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>تب برآورد هزینه</span>
          </button>
        </div>
      </div>

      {/* Sub-tab Content */}
      {subTab === 'categories' ? (
        <div className="flex-1 overflow-auto p-4" data-testid="category-takeoff-summary">
          {categorySummary.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-500 p-8 text-center">
              <Building2 className="w-8 h-8 text-slate-300 mb-2" />
              <div className="font-bold text-sm text-[#0F2537]">عنصری برای خلاصه دسته‌بندی وجود ندارد</div>
            </div>
          ) : (
            <table className="w-full text-right text-xs border border-slate-200 rounded-lg overflow-hidden">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
                <tr>
                  <th className="py-2.5 px-3 font-semibold">دسته المان (IFC)</th>
                  <th className="py-2.5 px-2 font-semibold">تعداد کل</th>
                  <th className="py-2.5 px-2 font-semibold">پوشش Qto</th>
                  <th className="py-2.5 px-2 font-semibold">مساحت کل (مترمربع)</th>
                  <th className="py-2.5 px-2 font-semibold">حجم کل (مترمکعب)</th>
                  <th className="py-2.5 px-2 font-semibold">طول کل (متر)</th>
                  <th className="py-2.5 px-2 font-semibold">وزن کل (کیلوگرم)</th>
                  <th className="py-2.5 px-3 font-semibold">تفکیک نوع (Type)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {categorySummary.map((cat) => (
                  <tr key={cat.category} className="hover:bg-slate-50">
                    <td className="py-2 px-3">
                      <div className="font-bold text-[#0F2537]">{cat.labelFa}</div>
                      <div className="font-mono text-[10px] text-slate-400" dir="ltr">{cat.category}</div>
                    </td>
                    <td className="py-2 px-2 font-bold tabular-nums">{toPersianDigits(cat.elementCount)}</td>
                    <td className="py-2 px-2 tabular-nums">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          cat.qtoElementCount === cat.elementCount
                            ? 'bg-emerald-100 text-emerald-800'
                            : cat.qtoElementCount > 0
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {toPersianDigits(cat.qtoElementCount)} / {toPersianDigits(cat.elementCount)}
                      </span>
                    </td>
                    <td className="py-2 px-2 tabular-nums font-semibold text-[#0E7C7B] whitespace-nowrap">
                      {cat.totalAreaM2 > 0 ? (
                        <>
                          {toPersianDigits(cat.totalAreaM2)} <span className="font-mono text-[10px] opacity-80" dir="ltr">m²</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2 px-2 tabular-nums font-semibold text-sky-700 whitespace-nowrap">
                      {cat.totalVolumeM3 > 0 ? (
                        <>
                          {toPersianDigits(cat.totalVolumeM3)} <span className="font-mono text-[10px] opacity-80" dir="ltr">m³</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2 px-2 tabular-nums whitespace-nowrap">
                      {cat.totalLengthM > 0 ? (
                        <>
                          {toPersianDigits(cat.totalLengthM)} <span className="font-mono text-[10px] opacity-80" dir="ltr">m</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2 px-2 tabular-nums whitespace-nowrap">
                      {cat.totalWeightKg > 0 ? (
                        <>
                          {toPersianDigits(cat.totalWeightKg)} <span className="font-mono text-[10px] opacity-80" dir="ltr">kg</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2 px-3">
                      <div className="flex flex-wrap gap-1">
                        {cat.types.slice(0, 4).map((t) => (
                          <span
                            key={t.name}
                            className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-700 max-w-[160px] truncate"
                            title={`${t.name} (${t.count})`}
                          >
                            {t.name} ({toPersianDigits(t.count)})
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : subTab === 'revit_schedules' ? (
        <div className="flex-1 flex flex-col overflow-hidden" data-testid="revit-extracted-schedules">
          {schedules.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-slate-500 p-8 text-center">
              <FileSpreadsheet className="w-8 h-8 text-slate-300 mb-2" />
              <div className="font-bold text-sm text-[#0F2537]">هنوز جدولی (Schedule) برای این مدل ثبت نشده است</div>
              <p className="text-xs text-slate-500 mt-1 max-w-md leading-5">
                هنگام Export از Revit گزینه <strong>Export schedules as property sets</strong> را فعال کنید، یا فایل جدول خروجی‌شده به‌صورت <strong>CSV / XLSX</strong> را با دکمه «ورود جدول CSV/XLSX» در بالا اضافه کنید.
              </p>
            </div>
          ) : (
            <>
              <div className="px-4 py-2 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  {schedules.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setActiveScheduleId(s.id)}
                      className={`px-2.5 py-1 rounded-md font-semibold border transition-colors ${
                        activeSchedule?.id === s.id
                          ? 'bg-[#0F2537] text-white border-[#0F2537]'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span>{s.name}</span>
                      <span className="opacity-70 mr-1">({toPersianDigits(s.rows.length)})</span>
                    </button>
                  ))}
                </div>
                {activeSchedule && (
                  <div className="flex items-center gap-2">
                    <div className="relative">
                      <Search className="w-3 h-3 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2" />
                      <input
                        value={scheduleSearch}
                        onChange={(e) => setScheduleSearch(e.target.value)}
                        placeholder="جستجو در جدول..."
                        className="rounded-md border border-slate-300 pr-6 pl-2 py-1 text-[11px] w-40"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadScheduleCsv(activeSchedule)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-100"
                    >
                      <Download className="w-3 h-3" />
                      <span>CSV</span>
                    </button>
                    {canManage && onDeleteSchedule && (
                      <button
                        type="button"
                        onClick={() => onDeleteSchedule(activeSchedule.id)}
                        className="p-1 rounded border border-rose-200 text-rose-600 hover:bg-rose-50"
                        title="حذف جدول"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
              {activeSchedule && (
                <div className="flex-1 overflow-auto">
                  <table className="w-full text-right text-xs border-collapse">
                    <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-[11px] text-slate-600">
                      <tr>
                        {activeSchedule.columns.map((col) => (
                          <th key={col} className="py-2 px-3 font-semibold whitespace-nowrap">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredScheduleRows.map((row, idx) => {
                        const matchedEl = row.globalId
                          ? elements.find((e) => e.globalId === row.globalId)
                          : undefined;
                        return (
                          <tr
                            key={`${activeSchedule.id}_${idx}`}
                            onClick={() => {
                              if (matchedEl) onSelectElement(matchedEl);
                              else if (row.globalId && onSelectGlobalId) onSelectGlobalId(row.globalId);
                            }}
                            className={matchedEl ? 'cursor-pointer hover:bg-[#E6F6F3]/40' : 'hover:bg-slate-50'}
                          >
                            {activeSchedule.columns.map((col) => {
                              const val = row.values[col];
                              return (
                                <td key={col} className="py-1.5 px-3 text-slate-700 whitespace-nowrap" dir="auto">
                                  {val === undefined || val === null || val === ''
                                    ? '—'
                                    : typeof val === 'boolean'
                                      ? val
                                        ? 'بله'
                                        : 'خیر'
                                      : String(val)}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        /* 2-Way Editable ArchiCAD Schedule Table */
        <div className="flex-1 overflow-auto">
          {filtered.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-500 p-8 text-center">
              <Building2 className="w-8 h-8 text-slate-300 mb-2" />
              <div className="font-bold text-sm text-[#0F2537]">هنوز عنصری در این دسته ترسیم نشده است</div>
              <p className="text-xs text-slate-500 mt-1">
                وارد تب «پلان» یا «پرسپکتیو 3D» شوید و با ابزار دیوار، ستون یا تیر شروع به ساخت مدل کنید تا متره و هزینه زنده محاسبه شود.
              </p>
            </div>
          ) : (
            <table className="w-full text-right text-xs border-collapse">
              <thead className="bg-slate-50 sticky top-0 border-b border-slate-200 text-[11px] text-slate-500">
                <tr>
                  <th className="py-2 px-3 font-semibold">نام عنصر (قابل ویرایش دوطرفه)</th>
                  <th className="py-2 px-2 font-semibold">طبقه</th>
                  <th className="py-2 px-2 font-semibold">ساختار / منبع</th>
                  <th className="py-2 px-2 font-semibold">مقدار متره</th>
                  <th className="py-2 px-2 font-semibold">ردیف فهرست‌بها</th>
                  <th className="py-2 px-2 font-semibold">نرخ واحد</th>
                  <th className="py-2 px-3 font-semibold">مبلغ کل</th>
                  <th className="py-2 px-2 font-semibold text-center">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((row) => {
                  const el = elements.find((e) => e.globalId === row.globalId);
                  if (!el) return null;
                  const comp = getCompositeForElement(el, composites);
                  const selected = el.globalId === selectedGlobalId;
                  return (
                    <tr
                      key={row.globalId}
                      onClick={() => onSelectElement(el)}
                      className={`cursor-pointer transition-colors ${
                        selected ? 'bg-[#E6F6F3]/60' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-1.5 px-3">
                        <input
                          value={el.name}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            onUpdateElement(el.globalId, (cur) => ({ ...cur, name: e.target.value }))
                          }
                          className="w-full bg-transparent border border-transparent hover:border-slate-300 focus:border-[#0E7C7B] focus:bg-white rounded px-1.5 py-0.5 font-semibold text-[#0F2537] focus:outline-none"
                        />
                      </td>
                      <td className="py-1.5 px-2 text-slate-600 whitespace-nowrap">{el.storey}</td>
                      <td className="py-1.5 px-2">
                        <div className="flex items-center gap-1.5">
                          <Layers className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="truncate max-w-[110px] text-slate-700" title={el.ifcQuantitySet || comp.name}>
                            {el.source === 'ifc_model' ? 'Qto' : el.source === 'manual_correction' ? 'دستی' : comp.code}
                          </span>
                          {el.ifcQuantityName && (
                            <span className="font-mono text-[9px] text-[#0E7C7B]" dir="ltr">
                              {el.ifcQuantityName}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-1.5 px-2 font-bold text-[#0F2537] tabular-nums whitespace-nowrap">
                        {toPersianDigits(row.quantity)} {row.unit}
                      </td>
                      <td className="py-1.5 px-2 text-slate-600">
                        <div className="truncate max-w-[160px]" title={row.rateDescription}>
                          {row.rateCode} — {row.rateDescription}
                        </div>
                      </td>
                      <td className="py-1.5 px-2 text-slate-600 tabular-nums whitespace-nowrap">
                        {formatMoney(row.unitRateRial, currency)}
                      </td>
                      <td className="py-1.5 px-3 font-bold text-[#0E7C7B] tabular-nums whitespace-nowrap">
                        {formatMoney(row.amountRial, currency)}
                      </td>
                      <td className="py-1.5 px-2 text-center">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteElement(el.globalId);
                          }}
                          className="p-1 rounded hover:bg-rose-50 text-slate-400 hover:text-rose-600"
                          title="حذف عنصر"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
