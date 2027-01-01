'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookOpen,
  Building2,
  Columns2,
  Compass,
  Copy,
  Crosshair,
  Cuboid,
  DoorOpen,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Focus,
  GitCompare,
  Grid2x2,
  Grid3x3,
  Keyboard,
  Layers,
  Link2,
  Lock,
  Magnet,
  Maximize,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer2,
  RectangleHorizontal,
  Redo2,
  RotateCcw,
  Ruler,
  Save,
  Scissors,
  SlidersHorizontal,
  Square,
  Table2,
  Trash2,
  Undo2,
  Unlock,
  X,
} from 'lucide-react';
import {
  BIM_MENU_CATEGORIES,
  getCommandsByCategory,
  type BimCommandCategory,
  type BimCommandContext,
  type BimCommandId,
} from '@/lib/bimCommands';
import {
  internalToFrame,
  metersToDisplayUnit,
  threeToCanonical,
  type CoordinateFrameId,
  type DisplayLengthUnit,
  type ProjectCoordinateSystem,
  type UserTemporaryOrigin,
  type Vec3,
} from '@/lib/bimCoordinates';
import {
  isLayerLockedForElement,
  type BimSavedView,
  type ProjectBimLibrary,
} from '@/lib/bimLibrary';
import {
  getCompositeTotalThicknessM,
  type ArchiCadToolId,
  type GeometryMethod,
  type ReferenceLineMode,
  type SnapOptions,
} from '@/lib/bimCad';
import { toPersianDigits } from '@/lib/jalali';
import { getQuantityUnitInfo } from '@/lib/ifcSemantics';
import type {
  BimElementQuantity,
  BimModelVersion,
  BimStoryLevel,
  ConstructionComposite,
} from '@/lib/types';

const FRAME_LABELS_FA: Record<CoordinateFrameId, string> = {
  internal: 'داخلی',
  project: 'پروژه',
  user_temp: 'موقت کاربر',
  survey: 'نقشه‌برداری',
};

function formatCoordScalar(meters: number, unit: DisplayLengthUnit): string {
  const val = metersToDisplayUnit(meters, unit);
  const digits = unit === 'mm' ? 0 : 3;
  return Number.isFinite(val) ? val.toFixed(digits) : '0.000';
}

const TOOL_LABELS_FA: Record<ArchiCadToolId, string> = {
  select: 'انتخاب',
  wall: 'دیوار',
  beam: 'تیر',
  column: 'ستون',
  slab: 'دال',
  roof: 'بام',
  door: 'در',
  window: 'پنجره',
  measure: 'اندازه‌گیری',
  section: 'برش سه‌بعدی',
};

const TOOL_PROMPTS_FA: Record<ArchiCadToolId, string> = {
  select: 'برای انتخاب کلیک کنید · Shift برای انتخاب چندتایی · راست‌کلیک برای Pet Palette',
  wall: 'نقطه شروع دیوار را کلیک کنید؛ عدد تایپ کنید یا Esc برای لغو',
  beam: 'نقطه شروع و پایان تیر سازه‌ای را مشخص کنید',
  column: 'محل قراردادن ستون را روی پلان یا نمای سه‌بعدی کلیک کنید',
  slab: 'دو گوشه مقابل دال کف/سقف را کلیک کنید',
  roof: 'محدوده بام را مشخص کنید',
  door: 'روی دیوار میزبان کلیک کنید تا بازشوی در درج شود',
  window: 'روی دیوار میزبان کلیک کنید تا پنجره درج شود',
  measure: 'دو نقطه برای اندازه‌گیری فاصله دقیق انتخاب کنید',
  section: 'برش سه‌بعدی فعال است؛ محور و عمق برش را در نما تنظیم کنید',
};

// ---------------------------------------------------------------------------
// 1. TOP MENU BAR (8 Archicad-style menus + Fullscreen + Collapse)
// ---------------------------------------------------------------------------

interface BimTopMenuBarProps {
  projectTitle: string;
  version: BimModelVersion;
  isDirty: boolean;
  canManageBim: boolean;
  isBrowserFullscreen: boolean;
  commandCtx: BimCommandContext;
  onExecuteCommand: (cmdId: BimCommandId) => void;
}

export function BimTopMenuBar({
  projectTitle,
  version,
  isDirty,
  canManageBim,
  isBrowserFullscreen,
  commandCtx,
  onExecuteCommand,
}: BimTopMenuBarProps) {
  const [openMenu, setOpenMenu] = useState<BimCommandCategory | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [openMenu]);

  return (
    <div
      ref={menuRef}
      dir="rtl"
      data-testid="bim-top-menubar"
      className="h-9 bg-[#0F2537] text-slate-100 px-2.5 flex items-center justify-between gap-2 text-xs shrink-0 select-none border-b border-slate-800 z-30"
    >
      <div className="flex items-center gap-0.5 min-w-0">
        <span className="font-extrabold text-[#5EEAD4] text-[12px] pl-2.5 ml-1.5 border-l border-slate-700 whitespace-nowrap">
          میزکار BIM
        </span>
        {BIM_MENU_CATEGORIES.map((cat) => {
          const isOpen = openMenu === cat.id;
          const commands = getCommandsByCategory(cat.id).filter((c) => c.isVisible(commandCtx));
          return (
            <div key={cat.id} className="relative">
              <button
                type="button"
                data-testid={`bim-menu-${cat.id}`}
                onClick={() => setOpenMenu((cur) => (cur === cat.id ? null : cat.id))}
                onMouseEnter={() => {
                  if (openMenu) setOpenMenu(cat.id);
                }}
                className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  isOpen ? 'bg-slate-700 text-white' : 'text-slate-200 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {cat.labelFa}
              </button>
              {isOpen && (
                <div
                  dir="rtl"
                  className="absolute top-full right-0 mt-0.5 w-64 rounded-lg border border-slate-200 bg-white text-slate-800 shadow-xl py-1 z-50"
                >
                  {commands.map((cmd) => {
                    const enabled = cmd.isEnabled(commandCtx);
                    const reason = cmd.disabledReason(commandCtx);
                    return (
                      <button
                        key={cmd.id}
                        type="button"
                        disabled={!enabled}
                        title={reason || cmd.titleEn}
                        onClick={() => {
                          if (!enabled) return;
                          setOpenMenu(null);
                          onExecuteCommand(cmd.id);
                        }}
                        className={`w-full px-3 py-1.5 text-right flex items-center justify-between gap-2 text-[11px] transition-colors ${
                          enabled
                            ? 'hover:bg-[#E6F6F3] hover:text-[#0F2537] text-slate-700'
                            : 'text-slate-400 cursor-not-allowed'
                        }`}
                      >
                        <span className="truncate font-medium">
                          {cmd.titleFa}
                          {!enabled && reason ? (
                            <span className="block text-[9px] text-slate-400 font-normal">{reason}</span>
                          ) : null}
                        </span>
                        {cmd.shortcut && (
                          <span
                            dir="ltr"
                            className="font-mono text-[10px] text-slate-400 shrink-0 bg-slate-100 px-1.5 py-0.5 rounded"
                          >
                            {cmd.shortcut}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <div className="hidden xl:flex items-center gap-1.5 text-[11px] text-slate-300 max-w-[260px] truncate">
          <span className="truncate">{projectTitle}</span>
          <span className="text-slate-600">·</span>
          <span className="text-slate-200 font-semibold whitespace-nowrap">
            نسخه {toPersianDigits(version.versionNumber)}
          </span>
          {isDirty && (
            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 text-[10px] font-bold">
              ذخیره‌نشده
            </span>
          )}
          {!canManageBim && (
            <span className="px-1.5 py-0.5 rounded bg-slate-700 text-slate-200 text-[10px] font-bold">
              فقط‌خواندنی
            </span>
          )}
        </div>

        <button
          type="button"
          data-testid="browser-fullscreen-btn"
          onClick={() => onExecuteCommand('view.toggle_browser_fullscreen')}
          title="تمام‌صفحهٔ مرورگر (F11)"
          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold whitespace-nowrap"
        >
          {isBrowserFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          <span className="hidden md:inline">تمام‌صفحهٔ مرورگر</span>
        </button>

        <button
          type="button"
          data-testid="collapse-bim-workbench-btn"
          onClick={() => onExecuteCommand('file.collapse_workbench')}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#0E7C7B] hover:bg-[#0A6261] text-white text-[11px] font-bold whitespace-nowrap"
        >
          <Minimize2 className="w-3.5 h-3.5" />
          <span>بازگشت به نمایش کوچک</span>
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. QUICK COMMAND STRIP
// ---------------------------------------------------------------------------

interface BimQuickCommandStripProps {
  commandCtx: BimCommandContext;
  isDirty: boolean;
  savingEdit: boolean;
  sectionActive: boolean;
  wireframeMode: boolean;
  hasIsolated: boolean;
  onExecuteCommand: (cmdId: BimCommandId) => void;
}

export function BimQuickCommandStrip({
  commandCtx,
  isDirty,
  savingEdit,
  sectionActive,
  wireframeMode,
  hasIsolated,
  onExecuteCommand,
}: BimQuickCommandStripProps) {
  return (
    <div
      dir="rtl"
      data-testid="bim-quick-strip"
      className="min-h-[34px] px-2.5 py-1 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-[11px] overflow-x-auto whitespace-nowrap shrink-0"
    >
      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={!commandCtx.canUndo || !commandCtx.canManageBim}
          onClick={() => onExecuteCommand('edit.undo')}
          title="بازگردانی (Ctrl+Z)"
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-slate-700 hover:bg-slate-200/70 disabled:opacity-35 font-semibold"
        >
          <Undo2 className="w-3.5 h-3.5" />
          <span>بازگردانی</span>
        </button>
        <button
          type="button"
          disabled={!commandCtx.canRedo || !commandCtx.canManageBim}
          onClick={() => onExecuteCommand('edit.redo')}
          title="انجام مجدد (Ctrl+Y)"
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-slate-700 hover:bg-slate-200/70 disabled:opacity-35 font-semibold"
        >
          <Redo2 className="w-3.5 h-3.5" />
          <span>تکرار</span>
        </button>

        <span className="h-4 w-px bg-slate-300 mx-0.5" />

        <button
          type="button"
          onClick={() => onExecuteCommand('view.fit_all')}
          title="نمایش کل مدل (F)"
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-slate-700 hover:bg-slate-200/70 font-semibold"
        >
          <Maximize className="w-3.5 h-3.5 text-slate-500" />
          <span>نمایش کل</span>
        </button>
        <button
          type="button"
          disabled={!commandCtx.hasSelection}
          onClick={() => onExecuteCommand('view.fit_selection')}
          title="برازش انتخاب (Shift+F)"
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-slate-700 hover:bg-slate-200/70 disabled:opacity-35 font-semibold"
        >
          <Focus className="w-3.5 h-3.5 text-slate-500" />
          <span>برازش انتخاب</span>
        </button>
        <button
          type="button"
          disabled={!commandCtx.hasSelection}
          onClick={() => onExecuteCommand('view.isolate_selection')}
          title="جداسازی انتخاب (I)"
          className={`inline-flex items-center gap-1 px-2 py-1 rounded font-semibold disabled:opacity-35 ${
            hasIsolated ? 'bg-[#0F2537] text-white' : 'text-slate-700 hover:bg-slate-200/70'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          <span>جداسازی</span>
        </button>
        {commandCtx.hasHiddenOrIsolated && (
          <button
            type="button"
            onClick={() => onExecuteCommand('view.reset_visibility')}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-100 text-amber-900 hover:bg-amber-200 font-semibold"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>نمایش همه</span>
          </button>
        )}

        <span className="h-4 w-px bg-slate-300 mx-0.5" />

        <button
          type="button"
          onClick={() => onExecuteCommand('doc.tool_measure')}
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-slate-700 hover:bg-slate-200/70 font-semibold"
        >
          <Ruler className="w-3.5 h-3.5 text-slate-500" />
          <span>اندازه‌گیری</span>
        </button>
        <button
          type="button"
          data-testid="sketchup-section-btn"
          onClick={() => onExecuteCommand('view.toggle_section')}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded font-semibold ${
            sectionActive ? 'bg-[#0F2537] text-white' : 'text-slate-700 hover:bg-slate-200/70'
          }`}
        >
          <Scissors className="w-3.5 h-3.5" />
          <span>برش سه‌بعدی</span>
        </button>
        <button
          type="button"
          onClick={() => onExecuteCommand('view.toggle_wireframe')}
          disabled={commandCtx.viewMode !== '3d'}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded font-semibold disabled:opacity-35 ${
            wireframeMode ? 'bg-slate-800 text-white' : 'text-slate-700 hover:bg-slate-200/70'
          }`}
        >
          <Grid3x3 className="w-3.5 h-3.5" />
          <span>سیمی</span>
        </button>

        <span className="h-4 w-px bg-slate-300 mx-0.5" />

        <button
          type="button"
          data-testid="open-library-btn"
          onClick={() => onExecuteCommand('design.open_library')}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#0E7C7B]/30 bg-[#E6F6F3] text-[#0A6261] hover:bg-[#d2f0ea] font-bold"
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>کتابخانه المان‌ها</span>
        </button>

        <button
          type="button"
          data-testid="open-coordinates-btn"
          onClick={() => onExecuteCommand('options.open_coordinates')}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-300 bg-white text-[#0F2537] hover:bg-slate-100 font-bold"
        >
          <Crosshair className="w-3.5 h-3.5 text-[#0E7C7B]" />
          <span>مبدأ و مختصات</span>
        </button>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onExecuteCommand('doc.open_compare')}
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-slate-600 hover:bg-slate-200/70 font-semibold"
        >
          <GitCompare className="w-3.5 h-3.5" />
          <span>مقایسه</span>
        </button>
        <button
          type="button"
          onClick={() => onExecuteCommand('doc.open_boq')}
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-slate-600 hover:bg-slate-200/70 font-semibold"
        >
          <FileSpreadsheet className="w-3.5 h-3.5" />
          <span>متره و برآورد</span>
        </button>

        {commandCtx.canManageBim && (
          <button
            type="button"
            data-testid="save-bim-version-btn"
            disabled={!isDirty || savingEdit}
            onClick={() => onExecuteCommand('file.save_version')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded font-bold transition-colors ${
              isDirty
                ? 'bg-[#0E7C7B] text-white hover:bg-[#0A6261]'
                : 'bg-slate-200 text-slate-400 cursor-not-allowed'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingEdit ? 'در حال ذخیره...' : 'ذخیره نسخه'}</span>
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. CONTEXT-SENSITIVE INFO BOX (Tool Defaults vs Single/Multi Selection)
// ---------------------------------------------------------------------------

interface BimInfoBoxProps {
  activeTool: ArchiCadToolId;
  selectedElements: BimElementQuantity[];
  library: ProjectBimLibrary;
  composites: ConstructionComposite[];
  stories: BimStoryLevel[];
  activeStorey: string;
  activeComposite: ConstructionComposite;
  activeLayerId: string;
  activeTypeId: string;
  geometryMethod: GeometryMethod;
  referenceLine: ReferenceLineMode;
  drawThickness: number;
  drawHeight: number;
  baseOffset: number;
  canManageBim: boolean;
  onSelectStorey: (storeyName: string) => void;
  onSelectGeometryMethod: (m: GeometryMethod) => void;
  onSelectComposite: (compId: string) => void;
  onSelectType: (typeId: string) => void;
  onSelectLayer: (layerId: string) => void;
  onSelectReferenceLine: (r: ReferenceLineMode) => void;
  onChangeThickness: (v: number) => void;
  onChangeHeight: (v: number) => void;
  onChangeBaseOffset: (v: number) => void;
  onOpenToolSettings: () => void;
  onOpenCompositeEditor: () => void;
}

export function BimInfoBox({
  activeTool,
  selectedElements,
  library,
  composites,
  stories,
  activeStorey,
  activeComposite,
  activeLayerId,
  activeTypeId,
  geometryMethod,
  referenceLine,
  drawThickness,
  drawHeight,
  baseOffset,
  canManageBim,
  onSelectStorey,
  onSelectGeometryMethod,
  onSelectComposite,
  onSelectType,
  onSelectLayer,
  onSelectReferenceLine,
  onChangeThickness,
  onChangeHeight,
  onChangeBaseOffset,
  onOpenToolSettings,
  onOpenCompositeEditor,
}: BimInfoBoxProps) {
  const isSingleSelect = selectedElements.length === 1;
  const isMultiSelect = selectedElements.length > 1;
  const firstSel = selectedElements[0];

  const multiMeta = useMemo(() => {
    if (!isMultiSelect) return null;
    const storeys = new Set(selectedElements.map((e) => e.storey));
    const layers = new Set(selectedElements.map((e) => e.layerName || 'پیش‌فرض'));
    const types = new Set(selectedElements.map((e) => e.typeId || e.compositeId || e.ifcType));
    const heights = new Set(selectedElements.map((e) => Number(e.dimensions[1].toFixed(2))));
    return {
      storey: storeys.size === 1 ? Array.from(storeys)[0] : 'چند مقدار',
      layer: layers.size === 1 ? Array.from(layers)[0] : 'چند مقدار',
      typeLabel: types.size === 1 ? Array.from(types)[0] : 'چند مقدار',
      height: heights.size === 1 ? `${Array.from(heights)[0]} m` : 'چند مقدار',
    };
  }, [isMultiSelect, selectedElements]);

  const singleLockInfo = firstSel ? isLayerLockedForElement(firstSel, library.layers) : { locked: false };

  return (
    <div
      dir="rtl"
      data-testid="archicad-info-box"
      className="min-h-[38px] px-2.5 py-1 bg-white border-b border-slate-200 flex items-center gap-2 overflow-x-auto text-[11px] whitespace-nowrap shrink-0"
    >
      {/* Context Pill */}
      <div className="flex items-center gap-1.5 text-[#0F2537] font-bold shrink-0">
        <SlidersHorizontal className="w-3.5 h-3.5 text-[#0E7C7B]" />
        {isMultiSelect ? (
          <span>انتخاب گروهی ({toPersianDigits(selectedElements.length)} المان)</span>
        ) : isSingleSelect && firstSel ? (
          <span className="max-w-[165px] truncate">{firstSel.name}</span>
        ) : (
          <span>پیش‌فرض ابزار: {TOOL_LABELS_FA[activeTool]}</span>
        )}
      </div>

      <span className="h-4 w-px bg-slate-200 shrink-0" />

      {isMultiSelect && multiMeta ? (
        <>
          <div className="flex items-center gap-1 text-slate-600">
            <span>طبقه:</span>
            <span
              className={`px-1.5 py-0.5 rounded font-semibold ${
                multiMeta.storey === 'چند مقدار' ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-[#0F2537]'
              }`}
            >
              {multiMeta.storey}
            </span>
          </div>
          <div className="flex items-center gap-1 text-slate-600">
            <span>لایه:</span>
            <span
              className={`px-1.5 py-0.5 rounded font-semibold ${
                multiMeta.layer === 'چند مقدار' ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-[#0F2537]'
              }`}
            >
              {multiMeta.layer}
            </span>
          </div>
          <div className="flex items-center gap-1 text-slate-600">
            <span>ارتفاع:</span>
            <span
              dir="ltr"
              className={`px-1.5 py-0.5 rounded font-mono font-semibold ${
                multiMeta.height === 'چند مقدار' ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-[#0F2537]'
              }`}
            >
              {multiMeta.height}
            </span>
          </div>
        </>
      ) : isSingleSelect && firstSel ? (
        <>
          <span dir="ltr" className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
            {firstSel.ifcType}
          </span>
          {(firstSel.originKind === 'ifc_reference' || singleLockInfo.locked) && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold text-[10px]">
              <Lock className="w-3 h-3" />
              <span>
                {firstSel.originKind === 'ifc_reference'
                  ? 'مرجع IFC / فقط‌خواندنی'
                  : singleLockInfo.reason || 'فقط‌خواندنی'}
              </span>
            </span>
          )}
          <span className="text-slate-500">طبقه:</span>
          <span className="font-semibold text-[#0F2537]">{firstSel.storey}</span>
          <span className="h-3.5 w-px bg-slate-200" />
          <span className="text-slate-500">لایه:</span>
          <span className="font-semibold text-[#0F2537]">{firstSel.layerName || 'پیش‌فرض'}</span>
          <span className="h-3.5 w-px bg-slate-200" />
          <span className="text-slate-500">ابعاد:</span>
          <span dir="ltr" className="font-mono text-[#0F2537] font-semibold">
            {firstSel.dimensions[0].toFixed(2)} × {firstSel.dimensions[1].toFixed(2)} ×{' '}
            {firstSel.dimensions[2].toFixed(2)} m
          </span>
        </>
      ) : (
        <>
          {/* Active Story */}
          <label className="flex items-center gap-1 shrink-0">
            <span className="text-slate-500">تراز:</span>
            <select
              value={activeStorey}
              onChange={(e) => onSelectStorey(e.target.value)}
              className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-[#0F2537] max-w-[115px]"
            >
              {stories.map((st) => (
                <option key={st.id} value={st.name}>
                  {st.name} ({st.elevation >= 0 ? '+' : ''}
                  {st.elevation}م)
                </option>
              ))}
            </select>
          </label>

          {activeTool === 'wall' && (
            <div className="inline-flex items-center rounded border border-slate-200 bg-slate-50 p-0.5 shrink-0">
              {(
                [
                  { id: 'single', label: 'تکی', icon: Minus },
                  { id: 'chained', label: 'زنجیره‌ای', icon: Link2 },
                  { id: 'rectangle', label: 'چهاردیواری', icon: RectangleHorizontal },
                ] as const
              ).map((gm) => {
                const Icon = gm.icon;
                return (
                  <button
                    key={gm.id}
                    type="button"
                    data-testid={`geom-method-${gm.id}`}
                    onClick={() => onSelectGeometryMethod(gm.id)}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-semibold ${
                      geometryMethod === gm.id ? 'bg-[#0F2537] text-white' : 'text-slate-600 hover:bg-white'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span>{gm.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Type from Element Library */}
          {library.types.filter((t) => t.status === 'published').length > 0 && (
            <label className="flex items-center gap-1 shrink-0">
              <span className="text-slate-500">تیپ:</span>
              <select
                value={activeTypeId}
                onChange={(e) => onSelectType(e.target.value)}
                className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-[#0F2537] max-w-[140px]"
              >
                <option value="">بدون تیپ</option>
                {library.types
                  .filter((t) => t.status === 'published')
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} (v{t.revision})
                    </option>
                  ))}
              </select>
            </label>
          )}

          {/* Composite */}
          <div className="flex items-center gap-1 shrink-0">
            <span className="text-slate-500">ساختار:</span>
            <select
              data-testid="infobox-composite-select"
              value={activeComposite.id}
              onChange={(e) => onSelectComposite(e.target.value)}
              className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-[#0F2537] max-w-[165px]"
            >
              {composites.map((comp) => (
                <option key={comp.id} value={comp.id}>
                  {comp.code} ({toPersianDigits(Math.round(getCompositeTotalThicknessM(comp) * 100))} سم)
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onOpenCompositeEditor}
              title="ویرایش ساختار چندلایه"
              className="h-5 w-7 rounded border border-slate-300 overflow-hidden flex shrink-0 hover:border-[#0E7C7B]"
            >
              {activeComposite.layers.map((l) => (
                <div
                  key={l.id}
                  style={{ backgroundColor: l.color, flexGrow: Math.max(1, l.thicknessMm) }}
                />
              ))}
            </button>
          </div>

          <label className="flex items-center gap-1 shrink-0">
            <span className="text-slate-500">لایه:</span>
            <select
              value={activeLayerId}
              onChange={(e) => onSelectLayer(e.target.value)}
              className="rounded border border-slate-300 bg-white px-1 py-0.5 text-[11px] max-w-[115px]"
            >
              {library.layers.map((layer) => (
                <option key={layer.id} value={layer.id}>
                  {layer.locked ? '🔒 ' : ''}
                  {layer.name}
                </option>
              ))}
            </select>
          </label>

          {activeTool === 'wall' && (
            <label className="flex items-center gap-1 shrink-0">
              <span className="text-slate-500">مبنا:</span>
              <select
                value={referenceLine}
                onChange={(e) => onSelectReferenceLine(e.target.value as ReferenceLineMode)}
                className="rounded border border-slate-300 bg-white px-1 py-0.5 text-[11px]"
              >
                <option value="center">مرکز</option>
                <option value="outer">وجه بیرونی</option>
                <option value="inner">وجه داخلی</option>
                <option value="core_outer">هسته بیرونی</option>
                <option value="core_inner">هسته داخلی</option>
              </select>
            </label>
          )}

          <label className="flex items-center gap-1 shrink-0">
            <span className="text-slate-500">ارتفاع:</span>
            <input
              type="number"
              step="0.05"
              min="0.2"
              max="12"
              disabled={!canManageBim}
              value={drawHeight}
              onChange={(e) => onChangeHeight(Math.max(0.2, Number(e.target.value) || 2.95))}
              className="w-12 rounded border border-slate-300 px-1 py-0.5 text-center font-mono"
              dir="ltr"
            />
          </label>

          <label className="flex items-center gap-1 shrink-0">
            <span className="text-slate-500">ضخامت:</span>
            <input
              type="number"
              step="0.02"
              min="0.05"
              max="2"
              disabled={!canManageBim}
              value={drawThickness}
              onChange={(e) => onChangeThickness(Math.max(0.05, Number(e.target.value) || 0.3))}
              className="w-12 rounded border border-slate-300 px-1 py-0.5 text-center font-mono"
              dir="ltr"
            />
          </label>

          <label className="flex items-center gap-1 shrink-0">
            <span className="text-slate-500">آفست:</span>
            <input
              type="number"
              step="0.1"
              min="-5"
              max="10"
              disabled={!canManageBim}
              value={baseOffset}
              onChange={(e) => onChangeBaseOffset(Number(e.target.value) || 0)}
              className="w-11 rounded border border-slate-300 px-1 py-0.5 text-center font-mono"
              dir="ltr"
            />
          </label>
        </>
      )}

      <button
        type="button"
        data-testid="open-tool-settings-btn"
        onClick={onOpenToolSettings}
        className="mr-auto inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[#0F2537] font-semibold shrink-0"
      >
        <SlidersHorizontal className="w-3 h-3 text-[#0E7C7B]" />
        <span>تنظیمات کامل…</span>
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. PHYSICAL LEFT TOOLBOX RAIL (inside dir="ltr" CAD body)
// ---------------------------------------------------------------------------

interface BimLeftToolboxRailProps {
  activeTool: ArchiCadToolId;
  sectionActive: boolean;
  canManageBim: boolean;
  onSelectTool: (tool: ArchiCadToolId) => void;
  onOpenLibrary: () => void;
}

export function BimLeftToolboxRail({
  activeTool,
  sectionActive,
  canManageBim,
  onSelectTool,
  onOpenLibrary,
}: BimLeftToolboxRailProps) {
  const designTools: Array<{ id: ArchiCadToolId; label: string; shortcut: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'wall', label: 'دیوار', shortcut: 'W', icon: Square },
    { id: 'beam', label: 'تیر', shortcut: 'B', icon: Minus },
    { id: 'column', label: 'ستون', shortcut: 'C', icon: Columns2 },
    { id: 'slab', label: 'دال', shortcut: 'S', icon: Layers },
    { id: 'door', label: 'در', shortcut: 'D', icon: DoorOpen },
    { id: 'window', label: 'پنجره', shortcut: 'N', icon: Grid2x2 },
  ];

  return (
    <aside
      dir="rtl"
      data-testid="bim-left-toolbox"
      aria-label="نوار ابزار طراحی چپ"
      className="w-16 shrink-0 border-r border-slate-200 bg-slate-50 py-2 px-1 flex flex-col items-center gap-1 overflow-y-auto select-none"
    >
      <div className="text-[9px] font-bold text-slate-400">انتخاب</div>
      <button
        type="button"
        data-testid="archicad-tool-select"
        onClick={() => onSelectTool('select')}
        title="انتخاب المان (V)"
        className={`w-12 py-1.5 rounded flex flex-col items-center justify-center gap-0.5 transition-colors ${
          activeTool === 'select' ? 'bg-[#0F2537] text-white shadow-xs' : 'text-slate-700 hover:bg-slate-200/70'
        }`}
      >
        <MousePointer2 className="w-4 h-4" />
        <span className="text-[9px] font-semibold">انتخاب</span>
      </button>

      <div className="w-9 h-px bg-slate-200 my-0.5" />
      <div className="text-[9px] font-bold text-slate-400">طراحی</div>

      {designTools.map((tool) => {
        const Icon = tool.icon;
        const active = activeTool === tool.id;
        return (
          <button
            key={tool.id}
            type="button"
            disabled={!canManageBim}
            data-testid={`archicad-tool-${tool.id}`}
            onClick={() => onSelectTool(tool.id)}
            title={
              canManageBim
                ? `${tool.label} (${tool.shortcut})`
                : `${tool.label} — نقش شما فقط‌خواندنی است`
            }
            className={`w-12 py-1.5 rounded flex flex-col items-center justify-center gap-0.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              active ? 'bg-[#0E7C7B] text-white shadow-xs' : 'text-slate-700 hover:bg-slate-200/70'
            }`}
          >
            <Icon className="w-4 h-4" />
            <span className="text-[9px] font-semibold">{tool.label}</span>
          </button>
        );
      })}

      <div className="w-9 h-px bg-slate-200 my-0.5" />
      <div className="text-[9px] font-bold text-slate-400">بررسی</div>

      <button
        type="button"
        data-testid="archicad-tool-measure"
        onClick={() => onSelectTool('measure')}
        title="اندازه‌گیری (M)"
        className={`w-12 py-1.5 rounded flex flex-col items-center justify-center gap-0.5 transition-colors ${
          activeTool === 'measure' ? 'bg-[#0F2537] text-white' : 'text-slate-700 hover:bg-slate-200/70'
        }`}
      >
        <Ruler className="w-4 h-4" />
        <span className="text-[9px] font-semibold">خط‌کش</span>
      </button>

      <button
        type="button"
        data-testid="archicad-tool-section"
        onClick={() => onSelectTool('section')}
        title="برش سه‌بعدی (X)"
        className={`w-12 py-1.5 rounded flex flex-col items-center justify-center gap-0.5 transition-colors ${
          sectionActive ? 'bg-[#0F2537] text-white' : 'text-slate-700 hover:bg-slate-200/70'
        }`}
      >
        <Scissors className="w-4 h-4" />
        <span className="text-[9px] font-semibold">برش</span>
      </button>

      <div className="w-9 h-px bg-slate-200 my-0.5" />
      <button
        type="button"
        onClick={onOpenLibrary}
        title="کتابخانه المان‌ها (L)"
        className="w-12 py-1.5 rounded flex flex-col items-center justify-center gap-0.5 text-[#0A6261] bg-[#E6F6F3] hover:bg-[#d2f0ea] transition-colors"
      >
        <BookOpen className="w-4 h-4" />
        <span className="text-[9px] font-bold">کتابخانه</span>
      </button>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// 5. PHYSICAL RIGHT RESIZABLE NAVIGATOR + LAYERS + INSPECTOR DOCK
// ---------------------------------------------------------------------------

interface BimRightNavigatorDockProps {
  widthPx: number;
  onResizeWidth: (next: number) => void;
  onClose: () => void;
  elements: BimElementQuantity[];
  stories: BimStoryLevel[];
  library: ProjectBimLibrary;
  coordinateSystem: ProjectCoordinateSystem;
  activeFrame: CoordinateFrameId;
  displayUnit: DisplayLengthUnit;
  userTempOrigin: UserTemporaryOrigin;
  activeStorey: string;
  viewMode: '3d' | 'plan' | 'section' | 'elevation' | 'sheet' | 'schedule';
  selectedElements: BimElementQuantity[];
  hiddenLayerIds: string[];
  canManageBim: boolean;
  onSelectStorey: (st: BimStoryLevel) => void;
  onToggleStoryVisible: (storyId: string) => void;
  onChangeViewMode: (vm: '3d' | 'plan' | 'section' | 'elevation' | 'sheet' | 'schedule') => void;
  onToggleLayerVisibility: (layerId: string) => void;
  onToggleLayerLock: (layerId: string, locked: boolean) => void;
  onApplySavedView: (view: BimSavedView) => void;
  onSaveCurrentView: (name: string) => void;
  onDeleteSavedView: (viewId: string) => void;
  onSelectElementById: (globalId: string) => void;
  onToggleElementPinPolicy: (globalId: string, nextPolicy: 'follow_type' | 'pinned') => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onIsolateSelected: () => void;
  onOpenToolSettings: () => void;
  onOpenStorySettings: () => void;
}

export function BimRightNavigatorDock({
  widthPx,
  onResizeWidth,
  onClose,
  elements,
  stories,
  library,
  coordinateSystem,
  activeFrame,
  displayUnit,
  userTempOrigin,
  activeStorey,
  viewMode,
  selectedElements,
  hiddenLayerIds,
  canManageBim,
  onSelectStorey,
  onToggleStoryVisible,
  onChangeViewMode,
  onToggleLayerVisibility,
  onToggleLayerLock,
  onApplySavedView,
  onSaveCurrentView,
  onDeleteSavedView,
  onSelectElementById,
  onToggleElementPinPolicy,
  onDuplicateSelected,
  onDeleteSelected,
  onIsolateSelected,
  onOpenToolSettings,
  onOpenStorySettings,
}: BimRightNavigatorDockProps) {
  const [dockTab, setDockTab] = useState<'navigator' | 'layers' | 'inspector'>('navigator');
  const [newViewName, setNewViewName] = useState('');
  const resizingRef = useRef<{ startX: number; startW: number } | null>(null);

  // Switch automatically to Inspector when user selects an element if currently on Navigator?
  // Keep user-driven tab choice, with a badge showing selection count on the Inspector tab!
  const firstSel = selectedElements[0] ?? null;

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!resizingRef.current) return;
      // Right dock sits on physical right edge: dragging left increases width
      const delta = resizingRef.current.startX - e.clientX;
      const next = Math.max(248, Math.min(430, resizingRef.current.startW + delta));
      onResizeWidth(next);
    };
    const onUp = () => {
      resizingRef.current = null;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [onResizeWidth]);

  const layerElementCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const el of elements) {
      const key = el.layerId || el.layerName || '';
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [elements]);

  const activeCoordsForSelected = useMemo(() => {
    if (!firstSel) return null;
    const canonical: Vec3 = threeToCanonical([
      firstSel.position[0],
      firstSel.position[1],
      firstSel.position[2],
    ]);
    const transformed = internalToFrame(canonical, activeFrame, coordinateSystem, userTempOrigin);
    return {
      x: formatCoordScalar(transformed[0], displayUnit),
      y: formatCoordScalar(transformed[1], displayUnit),
      z: formatCoordScalar(transformed[2], displayUnit),
    };
  }, [firstSel, activeFrame, coordinateSystem, userTempOrigin, displayUnit]);

  const firstLockInfo = firstSel ? isLayerLockedForElement(firstSel, library.layers) : { locked: false };
  const firstTypeDef = firstSel?.typeId ? library.types.find((t) => t.id === firstSel.typeId) : null;

  return (
    <div
      data-testid="bim-right-navigator"
      style={{ width: widthPx }}
      className="shrink-0 h-full bg-white border-l border-slate-200 flex relative select-none"
    >
      {/* Left-edge Resize Handle (physical left of the right dock) */}
      <div
        role="separator"
        aria-orientation="vertical"
        title="تغییر عرض پنل ناوبر"
        onMouseDown={(e) => {
          resizingRef.current = { startX: e.clientX, startW: widthPx };
        }}
        className="w-1.5 cursor-col-resize hover:bg-[#0E7C7B]/40 transition-colors shrink-0"
      />

      <div dir="rtl" className="flex-1 min-w-0 flex flex-col h-full overflow-hidden text-xs">
        {/* Dock Tab Header */}
        <div className="h-9 px-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-1 shrink-0">
          <div className="flex items-center gap-0.5">
            {(
              [
                { id: 'navigator', label: 'ناوبر' },
                { id: 'layers', label: `لایه‌ها (${toPersianDigits(library.layers.length)})` },
                {
                  id: 'inspector',
                  label:
                    selectedElements.length > 0
                      ? `بازرس (${toPersianDigits(selectedElements.length)})`
                      : 'بازرس',
                },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                data-testid={`right-dock-tab-${t.id}`}
                onClick={() => setDockTab(t.id)}
                className={`px-2 py-1 rounded text-[11px] font-bold transition-colors whitespace-nowrap ${
                  dockTab === t.id
                    ? 'bg-[#0F2537] text-white'
                    : 'text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onClose}
            title="بستن پنل راست"
            className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/70"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Dock Body */}
        <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
          {dockTab === 'navigator' && (
            <>
              {/* Project Map: Views */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-bold text-slate-400 uppercase">
                  <span>نقشه پروژه (Project Map)</span>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {(
                    [
                      { id: '3d', label: 'پرسپکتیو 3D', icon: Cuboid },
                      { id: 'plan', label: 'پلان معماری', icon: Compass },
                      { id: 'section', label: 'مقطع', icon: Scissors },
                      { id: 'elevation', label: 'نما', icon: Building2 },
                      { id: 'sheet', label: 'شیت A3', icon: FileText },
                      { id: 'schedule', label: 'جدول متره', icon: Table2 },
                    ] as const
                  ).map((vw) => {
                    const Icon = vw.icon;
                    return (
                      <button
                        key={vw.id}
                        type="button"
                        onClick={() => onChangeViewMode(vw.id)}
                        className={`flex items-center gap-1.5 px-2 py-1.5 rounded border text-[11px] font-semibold transition-colors ${
                          viewMode === vw.id
                            ? 'border-[#0E7C7B] bg-[#E6F6F3] text-[#0A6261]'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{vw.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Stories */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-400">طبقات (Stories)</span>
                  <button
                    type="button"
                    onClick={onOpenStorySettings}
                    className="text-[10px] font-bold text-[#0E7C7B] hover:underline"
                  >
                    تنظیمات طبقات
                  </button>
                </div>
                <div className="space-y-1">
                  {stories.map((st) => {
                    const active = st.name === activeStorey;
                    return (
                      <div
                        key={st.id}
                        className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded border text-[11px] ${
                          active
                            ? 'border-[#0E7C7B] bg-[#E6F6F3]/70 text-[#0F2537] font-bold'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectStorey(st)}
                          className="flex-1 text-right truncate"
                        >
                          {st.name}
                          <span dir="ltr" className="mr-1.5 font-mono text-[10px] text-slate-500">
                            ({st.elevation >= 0 ? '+' : ''}
                            {st.elevation}m)
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleStoryVisible(st.id)}
                          title={st.visible ? 'پنهان‌کردن طبقه در نما' : 'نمایش طبقه'}
                          className="p-0.5 rounded text-slate-500 hover:text-[#0F2537]"
                        >
                          {st.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 text-slate-300" />}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* View Map (Saved Views) */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <div className="text-[10px] font-bold text-slate-400">نقشه نماها (View Map)</div>
                {canManageBim && (
                  <div className="flex items-center gap-1">
                    <input
                      value={newViewName}
                      onChange={(e) => setNewViewName(e.target.value)}
                      placeholder="نام نمای جدید…"
                      className="flex-1 min-w-0 rounded border border-slate-300 px-2 py-1 text-[11px]"
                    />
                    <button
                      type="button"
                      disabled={!newViewName.trim()}
                      onClick={() => {
                        if (!newViewName.trim()) return;
                        onSaveCurrentView(newViewName.trim());
                        setNewViewName('');
                      }}
                      className="px-2 py-1 rounded bg-[#0E7C7B] text-white text-[10px] font-bold disabled:opacity-40 shrink-0"
                    >
                      ذخیره
                    </button>
                  </div>
                )}
                <div className="space-y-1">
                  {library.savedViews.map((sv) => (
                    <div
                      key={sv.id}
                      className="flex items-center justify-between gap-1 px-2 py-1.5 rounded border border-slate-200 bg-white hover:bg-slate-50"
                    >
                      <button
                        type="button"
                        onClick={() => onApplySavedView(sv)}
                        className="flex-1 text-right flex items-center gap-1.5 min-w-0"
                      >
                        <Bookmark className="w-3 h-3 text-[#0E7C7B] shrink-0" />
                        <span className="truncate font-semibold text-[#0F2537]">{sv.name}</span>
                      </button>
                      <span dir="ltr" className="text-[9px] font-mono text-slate-400 shrink-0">
                        {sv.viewMode}
                      </span>
                      {canManageBim && (
                        <button
                          type="button"
                          onClick={() => onDeleteSavedView(sv.id)}
                          className="p-0.5 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Quick Element List */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <div className="text-[10px] font-bold text-slate-400">
                  المان‌های مدل ({toPersianDigits(elements.length)})
                </div>
                <div className="max-h-48 overflow-y-auto space-y-1">
                  {elements.slice(0, 60).map((el) => {
                    const isSel = selectedElements.some((s) => s.globalId === el.globalId);
                    return (
                      <button
                        key={el.globalId}
                        type="button"
                        onClick={() => {
                          onSelectElementById(el.globalId);
                          setDockTab('inspector');
                        }}
                        className={`w-full text-right px-2 py-1 rounded text-[11px] flex items-center justify-between gap-1 transition-colors ${
                          isSel
                            ? 'bg-[#0F2537] text-white font-semibold'
                            : 'hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        <span className="truncate">{el.name}</span>
                        <span dir="ltr" className="font-mono text-[9px] opacity-70 shrink-0">
                          {el.ifcType.replace('Ifc', '')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {dockTab === 'layers' && (
            <div className="space-y-2">
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2 text-[10px] text-slate-600 leading-4">
                چشمک لایه فقط نمایش نمای فعلی را کنترل می‌کند و <strong>متره/برآورد کل پروژه را تغییر نمی‌دهد</strong>. قفل لایه در سرور ذخیره شده و مانع ویرایش می‌شود.
              </div>
              <div className="space-y-1">
                {library.layers.map((layer) => {
                  const isHidden = hiddenLayerIds.includes(layer.id);
                  const count =
                    (layerElementCounts.get(layer.id) ?? 0) +
                    (layerElementCounts.get(layer.name) ?? 0);
                  return (
                    <div
                      key={layer.id}
                      data-testid={`layer-row-${layer.id}`}
                      className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded border text-[11px] ${
                        layer.locked
                          ? 'border-amber-200 bg-amber-50/50'
                          : isHidden
                            ? 'border-slate-200 bg-slate-50 text-slate-400'
                            : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0 border border-slate-300"
                          style={{ backgroundColor: layer.colorHex }}
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-[#0F2537] truncate">{layer.name}</div>
                          <div className="text-[9px] text-slate-400">
                            {toPersianDigits(count)} المان
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          data-testid={`layer-eye-${layer.id}`}
                          onClick={() => onToggleLayerVisibility(layer.id)}
                          title={isHidden ? 'نمایش لایه در این نما' : 'پنهان‌کردن لایه در این نما'}
                          className={`p-1 rounded ${
                            isHidden ? 'text-slate-400 bg-slate-200/70' : 'text-[#0E7C7B] hover:bg-[#E6F6F3]'
                          }`}
                        >
                          {isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          data-testid={`layer-lock-${layer.id}`}
                          disabled={!canManageBim}
                          onClick={() => onToggleLayerLock(layer.id, !layer.locked)}
                          title={
                            !canManageBim
                              ? 'تغییر قفل نیازمند نقش ویرایشگر است'
                              : layer.locked
                                ? 'بازکردن قفل لایه'
                                : 'قفل‌کردن لایه (سرور)'
                          }
                          className={`p-1 rounded disabled:opacity-40 ${
                            layer.locked
                              ? 'text-amber-700 bg-amber-100 hover:bg-amber-200'
                              : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                          }`}
                        >
                          {layer.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {dockTab === 'inspector' && (
            <div className="space-y-2.5">
              {selectedElements.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-slate-500 text-[11px]">
                  هیچ المانی انتخاب نشده است. روی یک دیوار، تیر، ستون یا دال کلیک کنید تا مشخصات ۸گانه نمایش داده شود.
                </div>
              ) : selectedElements.length > 1 ? (
                <div className="space-y-2">
                  <div className="rounded-lg bg-[#0F2537] text-white p-2.5">
                    <div className="font-bold">انتخاب گروهی ({toPersianDigits(selectedElements.length)} المان)</div>
                    <div className="text-[10px] text-slate-300 mt-0.5">
                      مقادیر متفاوت با برچسب «چند مقدار» نمایش داده می‌شوند.
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={onOpenToolSettings}
                      className="flex-1 px-2.5 py-1.5 rounded bg-[#0E7C7B] text-white font-bold text-[11px]"
                    >
                      ویرایش گروهی…
                    </button>
                    <button
                      type="button"
                      onClick={onIsolateSelected}
                      className="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-slate-700 font-semibold text-[11px]"
                    >
                      جداسازی
                    </button>
                    {canManageBim && (
                      <button
                        type="button"
                        onClick={onDeleteSelected}
                        className="px-2.5 py-1.5 rounded border border-rose-200 bg-rose-50 text-rose-700 font-semibold text-[11px]"
                      >
                        حذف
                      </button>
                    )}
                  </div>
                </div>
              ) : firstSel ? (
                <>
                  {/* 1. Identity */}
                  <div className="rounded-lg border border-slate-200 p-2.5 space-y-1">
                    <div className="text-[10px] font-bold text-slate-400">۱. هویت</div>
                    <div className="font-bold text-[#0F2537] text-xs">{firstSel.name}</div>
                    <div dir="ltr" className="font-mono text-[10px] text-slate-500 break-all">
                      {firstSel.ifcType} · {firstSel.globalId}
                    </div>
                    {(firstSel.originKind === 'ifc_reference' || firstLockInfo.locked) && (
                      <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                        <Lock className="w-3 h-3" />
                        <span>
                          {firstSel.originKind === 'ifc_reference'
                            ? 'مرجع IFC / فقط‌خواندنی'
                            : firstLockInfo.reason || 'فقط‌خواندنی'}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* 2. Type & Material */}
                  <div className="rounded-lg border border-slate-200 p-2.5 space-y-1.5">
                    <div className="text-[10px] font-bold text-slate-400">۲. تیپ و مصالح</div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">تیپ متصل:</span>
                      <span className="font-semibold text-[#0F2537]">
                        {firstTypeDef ? `${firstTypeDef.name} (v${firstTypeDef.revision})` : firstSel.typeCode || 'بدون تیپ'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">مصالح:</span>
                      <span className="font-semibold text-[#0F2537]">{firstSel.material}</span>
                    </div>
                    {firstSel.typeId && canManageBim && (
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                        <span className="text-[10px] text-slate-500">سیاست انتشار تیپ:</span>
                        <button
                          type="button"
                          onClick={() =>
                            onToggleElementPinPolicy(
                              firstSel.globalId,
                              firstSel.typeRevisionPolicy === 'pinned' ? 'follow_type' : 'pinned'
                            )
                          }
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            firstSel.typeRevisionPolicy === 'pinned'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-[#E6F6F3] text-[#0A6261]'
                          }`}
                        >
                          {firstSel.typeRevisionPolicy === 'pinned' ? 'قفل‌شده (Pinned)' : 'پیرو تیپ (Follow)'}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* 3. Position in Active Coordinate Frame */}
                  {activeCoordsForSelected && (
                    <div className="rounded-lg border border-slate-200 p-2.5 space-y-1">
                      <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
                        <span>۳. موقعیت در دستگاه فعال</span>
                        <span className="text-[#0E7C7B]">{FRAME_LABELS_FA[activeFrame]}</span>
                      </div>
                      <div dir="ltr" className="grid grid-cols-3 gap-1 font-mono text-[10px] text-[#0F2537] bg-slate-50 rounded p-1.5">
                        <div>X: {activeCoordsForSelected.x}</div>
                        <div>Y: {activeCoordsForSelected.y}</div>
                        <div>Z: {activeCoordsForSelected.z}</div>
                      </div>
                      <div dir="ltr" className="text-[9px] text-slate-400 text-left">
                        Unit: {displayUnit}
                      </div>
                    </div>
                  )}

                  {/* 4. Dimensions */}
                  <div className="rounded-lg border border-slate-200 p-2.5 space-y-1">
                    <div className="text-[10px] font-bold text-slate-400">۴. ابعاد</div>
                    <div dir="ltr" className="font-mono text-[11px] font-semibold text-[#0F2537]">
                      L/W/H: {firstSel.dimensions[0].toFixed(2)} × {firstSel.dimensions[2].toFixed(2)} ×{' '}
                      {firstSel.dimensions[1].toFixed(2)} m
                    </div>
                  </div>

                  {/* 5. IFC Qto vs Geometry Quantities & Property Sets */}
                  <div className="rounded-lg border border-slate-200 p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
                      <span>۵. مقادیر IFC در برابر هندسی</span>
                      {firstSel.ifcQuantitySet && (
                        <span className="font-mono text-[#0E7C7B] truncate max-w-[120px]" dir="ltr" title={firstSel.ifcQuantitySet}>
                          {firstSel.ifcQuantitySet}
                        </span>
                      )}
                    </div>
                    {firstSel.ifcTypeName && (
                      <div className="flex items-center justify-between text-[10px] text-slate-600">
                        <span>نوع IFC:</span>
                        <span className="font-mono truncate max-w-[140px]" dir="ltr">{firstSel.ifcTypeName}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">مقدار متره فعال:</span>
                      <span className="font-bold text-[#0E7C7B] tabular-nums">
                        {toPersianDigits(firstSel.value)} {firstSel.normalizedUnit}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-slate-500">
                      <span>منبع مقدار:</span>
                      <span className="font-semibold">
                        {firstSel.source === 'ifc_model'
                          ? `مقدار IFC Qto${firstSel.ifcQuantityName ? ` (${firstSel.ifcQuantityName})` : ''}`
                          : firstSel.source === 'manual_correction'
                            ? 'اصلاح دستی'
                            : 'محاسبه‌شده از هندسه'}
                      </span>
                    </div>
                    {firstSel.ifcQuantities && Object.keys(firstSel.ifcQuantities).length > 0 && (
                      <div className="mt-1 rounded border border-[#0E7C7B]/20 bg-[#E6F6F3]/40 p-1.5 space-y-0.5">
                        <div className="text-[9px] font-bold text-[#0B5D56]">BaseQuantities / IfcElementQuantity</div>
                        {Object.entries(firstSel.ifcQuantities).map(([qKey, qVal]) => {
                          const unitInfo = getQuantityUnitInfo(qKey);
                          return (
                            <div key={qKey} className="flex items-center justify-between text-[10px]">
                              <span className="font-mono text-slate-600 truncate max-w-[115px]" dir="ltr">{qKey}</span>
                              <span className="font-mono font-bold text-[#0F2537] tabular-nums whitespace-nowrap" dir="ltr">
                                {qVal}{unitInfo.symbol ? ` ${unitInfo.symbol}` : ''}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {firstSel.ifcExportedValue !== undefined &&
                      firstSel.geometryDerivedValue !== undefined &&
                      Math.abs(firstSel.ifcExportedValue - firstSel.geometryDerivedValue) > 0.05 && (
                        <div className="mt-1 rounded bg-amber-50 border border-amber-200 px-2 py-1 text-[10px] text-amber-900 flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>
                            اختلاف Qto ({firstSel.ifcExportedValue}) و هندسی ({firstSel.geometryDerivedValue})
                          </span>
                        </div>
                      )}
                    {firstSel.ifcPropertySets && Object.keys(firstSel.ifcPropertySets).length > 0 && (
                      <details className="mt-1 rounded border border-slate-200 bg-slate-50/70">
                        <summary className="cursor-pointer px-2 py-1 text-[10px] font-bold text-slate-600 select-none">
                          Property Sets ({toPersianDigits(Object.keys(firstSel.ifcPropertySets).length)})
                        </summary>
                        <div className="px-2 pb-1.5 space-y-1.5 max-h-40 overflow-y-auto">
                          {Object.entries(firstSel.ifcPropertySets).map(([psetName, props]) => (
                            <div key={psetName} className="border-t border-slate-200 pt-1">
                              <div className="font-mono text-[9px] font-bold text-[#0E7C7B] truncate" dir="ltr" title={psetName}>
                                {psetName}
                              </div>
                              {Object.entries(props).slice(0, 12).map(([pk, pv]) => (
                                <div key={pk} className="flex items-center justify-between gap-2 text-[9px] text-slate-600">
                                  <span className="font-mono truncate max-w-[100px]" dir="ltr">{pk}</span>
                                  <span className="truncate max-w-[110px] font-semibold text-[#0F2537]" dir="auto">
                                    {typeof pv === 'boolean' ? (pv ? 'بله' : 'خیر') : String(pv)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </div>

                  {/* 6. Layer & Lock + 7. Classification */}
                  <div className="rounded-lg border border-slate-200 p-2.5 space-y-1">
                    <div className="text-[10px] font-bold text-slate-400">۶ و ۷. لایه، طبقه و رده‌بندی</div>
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-500">طبقه:</span>
                      <span className="font-semibold">{firstSel.storey}</span>
                    </div>
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-500">لایه:</span>
                      <span className="font-semibold">{firstSel.layerName || 'پیش‌فرض'}</span>
                    </div>
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-500">حریق / باربری:</span>
                      <span className="font-semibold">
                        {firstSel.psets?.fireRating || '—'} · {firstSel.psets?.loadBearing ? 'باربر' : 'غیرباربر'}
                      </span>
                    </div>
                  </div>

                  {/* 8. Quick Actions */}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={onOpenToolSettings}
                      className="flex-1 px-2.5 py-1.5 rounded bg-[#0F2537] text-white font-bold text-[11px]"
                    >
                      تنظیمات کامل…
                    </button>
                    <button
                      type="button"
                      onClick={onIsolateSelected}
                      className="px-2 py-1.5 rounded border border-slate-300 bg-white text-slate-700 font-semibold text-[11px]"
                    >
                      جداسازی
                    </button>
                    {canManageBim && !firstLockInfo.locked && firstSel.originKind !== 'ifc_reference' && (
                      <>
                        <button
                          type="button"
                          onClick={onDuplicateSelected}
                          title="تکثیر (Ctrl+D)"
                          className="p-1.5 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={onDeleteSelected}
                          title="حذف (Delete)"
                          className="p-1.5 rounded border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 6. BOTTOM QUICK OPTIONS & STATUS BAR
// ---------------------------------------------------------------------------

interface BimBottomStatusBarProps {
  activeTool: ArchiCadToolId;
  coordinatePickActive: boolean;
  detailLevel: 'detail' | 'schematic';
  snapOptions: SnapOptions;
  traceEnabled: boolean;
  activeFrame: CoordinateFrameId;
  displayUnit: DisplayLengthUnit;
  coordinateSystem: ProjectCoordinateSystem;
  userTempOrigin: UserTemporaryOrigin;
  cursorCoords: { x: number; y: number; z: number; snapLabel: string };
  onChangeDetailLevel: (next: 'detail' | 'schematic') => void;
  onToggleSnap: () => void;
  onToggleOrtho: () => void;
  onToggleGrid: () => void;
  onToggleTrace: () => void;
  onChangeFrame: (frame: CoordinateFrameId) => void;
  onChangeUnit: (unit: DisplayLengthUnit) => void;
  onOpenCoordinatesModal: () => void;
}

export function BimBottomStatusBar({
  activeTool,
  coordinatePickActive,
  detailLevel,
  snapOptions,
  traceEnabled,
  activeFrame,
  displayUnit,
  coordinateSystem,
  userTempOrigin,
  cursorCoords,
  onChangeDetailLevel,
  onToggleSnap,
  onToggleOrtho,
  onToggleGrid,
  onToggleTrace,
  onChangeFrame,
  onChangeUnit,
  onOpenCoordinatesModal,
}: BimBottomStatusBarProps) {
  const transformedCursor = useMemo(() => {
    const canonical = threeToCanonical([cursorCoords.x, cursorCoords.y, cursorCoords.z]);
    return internalToFrame(canonical, activeFrame, coordinateSystem, userTempOrigin);
  }, [cursorCoords.x, cursorCoords.y, cursorCoords.z, activeFrame, coordinateSystem, userTempOrigin]);

  return (
    <div
      dir="rtl"
      data-testid="bim-bottom-status-bar"
      className="min-h-[34px] px-2.5 py-1 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 text-[11px] text-slate-600 shrink-0 overflow-x-auto whitespace-nowrap"
    >
      {/* Right side (RTL start): Scale, Snaps, Tool prompt */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="inline-flex rounded border border-slate-200 bg-white p-0.5 text-[10px]">
          <button
            type="button"
            onClick={() => onChangeDetailLevel('detail')}
            className={`px-1.5 py-0.5 rounded font-semibold ${
              detailLevel === 'detail' ? 'bg-[#0F2537] text-white' : 'text-slate-600'
            }`}
          >
            ۱:۵۰
          </button>
          <button
            type="button"
            onClick={() => onChangeDetailLevel('schematic')}
            className={`px-1.5 py-0.5 rounded font-semibold ${
              detailLevel === 'schematic' ? 'bg-[#0F2537] text-white' : 'text-slate-600'
            }`}
          >
            ۱:۱۰۰
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleSnap}
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-semibold ${
            snapOptions.snapElements ? 'text-[#0E7C7B] bg-[#E6F6F3]' : 'text-slate-400'
          }`}
        >
          <Magnet className="w-3 h-3" />
          <span>اسنپ</span>
        </button>

        <button
          type="button"
          onClick={onToggleOrtho}
          className={`px-1.5 py-0.5 rounded font-semibold ${
            snapOptions.snapAngles ? 'text-[#0E7C7B] bg-[#E6F6F3]' : 'text-slate-400'
          }`}
        >
          Ortho
        </button>

        <button
          type="button"
          onClick={onToggleGrid}
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-semibold ${
            snapOptions.snapGrid ? 'text-[#0F2537] bg-slate-200/70' : 'text-slate-400'
          }`}
        >
          <Grid3x3 className="w-3 h-3" />
          <span>شبکه</span>
        </button>

        <button
          type="button"
          onClick={onToggleTrace}
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-semibold ${
            traceEnabled ? 'text-[#0E7C7B] bg-[#E6F6F3]' : 'text-slate-400'
          }`}
        >
          <Eye className="w-3 h-3" />
          <span>Trace</span>
        </button>

        <span className="h-3.5 w-px bg-slate-300 hidden 2xl:inline-block" />
        <span className="hidden 2xl:inline text-[10px] text-slate-500 max-w-[240px] truncate">
          {coordinatePickActive
            ? 'حالت برداشت نقطه فعال است: روی نقطه دلخواه در نما کلیک کنید (Esc برای لغو)'
            : TOOL_PROMPTS_FA[activeTool]}
        </span>
      </div>

      {/* Left side (RTL end): 4-Frame Coordinate Switcher + Unit + Live X/Y/Z */}
      <div className="flex items-center gap-2 shrink-0">
        <div
          data-testid="coord-frame-switcher"
          className="inline-flex items-center rounded border border-slate-300 bg-white p-0.5 text-[10px]"
        >
          {(
            [
              { id: 'internal', label: 'داخلی' },
              { id: 'project', label: 'پروژه' },
              { id: 'user_temp', label: 'موقت' },
              { id: 'survey', label: 'نقشه‌برداری' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              data-testid={`status-frame-${f.id}`}
              onClick={() => onChangeFrame(f.id)}
              className={`px-1.5 py-0.5 rounded font-semibold transition-colors ${
                activeFrame === f.id ? 'bg-[#0E7C7B] text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onOpenCoordinatesModal}
          title="بازکردن تنظیمات مبدأ و مختصات"
          className="p-1 rounded border border-slate-200 bg-white text-[#0E7C7B] hover:bg-slate-100"
        >
          <Crosshair className="w-3 h-3" />
        </button>

        <div className="inline-flex rounded border border-slate-300 bg-white p-0.5 text-[10px]" dir="ltr">
          {(['m', 'mm', 'ft'] as const).map((u) => (
            <button
              key={u}
              type="button"
              data-testid={`status-unit-${u}`}
              onClick={() => onChangeUnit(u)}
              className={`px-1.5 py-0.5 rounded font-mono font-bold ${
                displayUnit === u ? 'bg-[#0F2537] text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {u}
            </button>
          ))}
        </div>

        <div
          dir="ltr"
          data-testid="status-live-coords"
          className="shrink-0 flex items-center gap-2 font-mono tabular-nums text-[#0F2537] bg-white border border-slate-200 rounded px-2.5 py-0.5 text-[10px]"
        >
          <span>X: {formatCoordScalar(transformedCursor[0], displayUnit)}</span>
          <span>Y: {formatCoordScalar(transformedCursor[1], displayUnit)}</span>
          <span>Z: {formatCoordScalar(transformedCursor[2], displayUnit)}</span>
          <span className="text-slate-400">{displayUnit}</span>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 7. SHORTCUTS & ESCAPE CHAIN HELP MODAL
// ---------------------------------------------------------------------------

export function BimShortcutsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  const shortcuts = [
    { key: 'V', desc: 'ابزار انتخاب (Arrow)' },
    { key: 'W / B / C / S', desc: 'ابزارهای دیوار / تیر / ستون / دال' },
    { key: 'D / N', desc: 'درج در / پنجره در دیوار' },
    { key: 'M / X', desc: 'اندازه‌گیری فاصله / برش سه‌بعدی' },
    { key: 'L / G', desc: 'کتابخانه المان‌ها / مبدأ و مختصات' },
    { key: 'F / Shift+F', desc: 'نمایش کل مدل / برازش انتخاب' },
    { key: 'I / H', desc: 'جداسازی انتخاب / بازنشانی پنهان‌سازی' },
    { key: 'Ctrl+Z / Ctrl+Y', desc: 'بازگردانی (Undo) / تکرار (Redo)' },
    { key: 'Ctrl+D / Delete', desc: 'تکثیر / حذف المان انتخاب‌شده' },
    { key: 'Ctrl+T', desc: 'تنظیمات کامل ابزار یا المان انتخاب‌شده' },
    { key: 'Esc', desc: 'بستن پنجره ← لغو برداشت نقطه ← لغو ترسیم ← لغو انتخاب ← ابزار انتخاب' },
  ];
  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
    >
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
        <div className="px-4 py-3 bg-[#0F2537] text-white flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Keyboard className="w-4 h-4 text-[#5EEAD4]" />
            <span>راهنمای میانبرها و کلید Escape</span>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 space-y-2 text-xs">
          {shortcuts.map((s) => (
            <div key={s.key} className="flex items-center justify-between gap-3 py-1 border-b border-slate-100 last:border-b-0">
              <span className="text-slate-700">{s.desc}</span>
              <span dir="ltr" className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-[#0F2537] shrink-0">
                {s.key}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 8. EXPANDED WORKBENCH KEYBOARD SHORTCUTS & ESCAPE PRIORITY CHAIN
// ---------------------------------------------------------------------------

interface BimKeyboardControllerProps {
  hasOpenModal: boolean;
  onCloseTopModal: () => void;
  coordinatePickActive: boolean;
  onCancelCoordinatePick: () => void;
  hasSelection: boolean;
  activeTool: ArchiCadToolId;
  onExecuteCommand: (cmdId: BimCommandId) => void;
}

export function BimKeyboardController({
  hasOpenModal,
  onCloseTopModal,
  coordinatePickActive,
  onCancelCoordinatePick,
  hasSelection,
  activeTool,
  onExecuteCommand,
}: BimKeyboardControllerProps) {
  const latestRef = useRef({
    hasOpenModal,
    onCloseTopModal,
    coordinatePickActive,
    onCancelCoordinatePick,
    hasSelection,
    activeTool,
    onExecuteCommand,
  });

  useEffect(() => {
    latestRef.current = {
      hasOpenModal,
      onCloseTopModal,
      coordinatePickActive,
      onCancelCoordinatePick,
      hasSelection,
      activeTool,
      onExecuteCommand,
    };
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const cur = latestRef.current;

      // Exact Escape Priority Chain:
      // 1. Close open modal -> 2. Cancel coordinate pick -> 3. Clear selection -> 4. Return to Select tool
      // NEVER collapses workbench or navigates away!
      if (e.key === 'Escape') {
        if (cur.hasOpenModal) {
          e.preventDefault();
          cur.onCloseTopModal();
          return;
        }
        if (cur.coordinatePickActive) {
          e.preventDefault();
          cur.onCancelCoordinatePick();
          return;
        }
        if (cur.hasSelection) {
          e.preventDefault();
          cur.onExecuteCommand('edit.clear_selection');
          return;
        }
        if (cur.activeTool !== 'select') {
          e.preventDefault();
          cur.onExecuteCommand('design.tool_select');
        }
        return;
      }

      if (isTyping || cur.hasOpenModal) return;

      const mod = e.ctrlKey || e.metaKey;
      const lower = e.key.toLowerCase();

      if (mod && lower === 'z' && !e.shiftKey) {
        e.preventDefault();
        cur.onExecuteCommand('edit.undo');
        return;
      }
      if ((mod && lower === 'y') || (mod && e.shiftKey && lower === 'z')) {
        e.preventDefault();
        cur.onExecuteCommand('edit.redo');
        return;
      }
      if (mod && lower === 's') {
        e.preventDefault();
        cur.onExecuteCommand('file.save_version');
        return;
      }
      if (mod && lower === 'd') {
        e.preventDefault();
        cur.onExecuteCommand('edit.duplicate');
        return;
      }
      if (mod && lower === 't') {
        e.preventDefault();
        cur.onExecuteCommand('edit.tool_settings');
        return;
      }
      if (mod && lower === 'i') {
        e.preventDefault();
        cur.onExecuteCommand('file.import_ifc');
        return;
      }
      if (mod) return;

      if (e.key === 'Delete') {
        e.preventDefault();
        cur.onExecuteCommand('edit.delete');
      } else if (lower === 'v') {
        cur.onExecuteCommand('design.tool_select');
      } else if (lower === 'w') {
        cur.onExecuteCommand('design.tool_wall');
      } else if (lower === 'b') {
        cur.onExecuteCommand('design.tool_beam');
      } else if (lower === 'c') {
        cur.onExecuteCommand('design.tool_column');
      } else if (lower === 's') {
        cur.onExecuteCommand('design.tool_slab');
      } else if (lower === 'd') {
        cur.onExecuteCommand('design.tool_door');
      } else if (lower === 'n') {
        cur.onExecuteCommand('design.tool_window');
      } else if (lower === 'm') {
        cur.onExecuteCommand('doc.tool_measure');
      } else if (lower === 'x') {
        cur.onExecuteCommand('view.toggle_section');
      } else if (lower === 'l') {
        cur.onExecuteCommand('design.open_library');
      } else if (lower === 'g') {
        cur.onExecuteCommand('options.open_coordinates');
      } else if (lower === 'f' && e.shiftKey) {
        cur.onExecuteCommand('view.fit_selection');
      } else if (lower === 'f') {
        cur.onExecuteCommand('view.fit_all');
      } else if (lower === 'i') {
        cur.onExecuteCommand('view.isolate_selection');
      } else if (lower === 'h') {
        cur.onExecuteCommand('view.reset_visibility');
      } else if (lower === 'o') {
        cur.onExecuteCommand('options.toggle_ortho');
      } else if (e.key === '?') {
        cur.onExecuteCommand('help.shortcuts');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return null;
}

