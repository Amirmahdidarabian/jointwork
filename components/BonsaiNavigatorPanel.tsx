'use client';

import React, { useMemo, useState } from 'react';
import {
  FolderTree,
  Compass,
  Cuboid,
  Scissors,
  Building2,
  FileText,
  Layers,
  Eye,
  EyeOff,
  ChevronDown,
  ChevronLeft,
  Sparkles,
  Download,
  Copy,
  Trash2,
  Sliders,
  Search,
  Settings2,
  RotateCw,
  FlipHorizontal2,
} from 'lucide-react';
import type {
  BimElementQuantity,
  BimModelVersion,
  BimStoryLevel,
  ConstructionComposite,
} from '@/lib/types';
import {
  BIM_LAYERS,
  buildBonsaiSpatialTree,
  computeCompositeUValue,
  exportElementsToIfcStep,
  generateParametricBuilding,
  getCompositeForElement,
  getCompositeTotalThicknessM,
} from '@/lib/bimCad';
import { computeElementTakeoffValue } from '@/lib/bim';
import { toPersianDigits } from '@/lib/jalali';

interface BonsaiNavigatorPanelProps {
  projectName: string;
  version: BimModelVersion;
  elements: BimElementQuantity[];
  stories: BimStoryLevel[];
  composites: ConstructionComposite[];
  selectedGlobalId: string | null;
  hiddenIds: string[];
  activeStorey: string;
  viewMode: '3d' | 'plan' | 'section' | 'elevation' | 'sheet';
  canEdit: boolean;
  onSelectElement: (el: BimElementQuantity) => void;
  onToggleHidden: (globalId: string) => void;
  onToggleStoryVisible: (storyId: string) => void;
  onSelectStorey: (story: BimStoryLevel) => void;
  onOpenStorySettings: () => void;
  onOpenCompositeManager: (compositeId?: string) => void;
  onChangeViewMode: (mode: '3d' | 'plan' | 'section' | 'elevation' | 'sheet') => void;
  onUpdateElement: (globalId: string, updater: (el: BimElementQuantity) => BimElementQuantity) => void;
  onDuplicateElement: (globalId: string) => void;
  onDeleteElement: (globalId: string) => void;
  onReplaceAllElements: (
    nextElements: BimElementQuantity[],
    nextStories: BimStoryLevel[],
    notice: string
  ) => void;
}

const IFC_CLASS_LABELS: Record<string, string> = {
  IfcWall: 'دیوارها (IfcWall)',
  IfcColumn: 'ستون‌ها (IfcColumn)',
  IfcBeam: 'تیرها (IfcBeam)',
  IfcSlab: 'دال‌ها (IfcSlab)',
  IfcDoor: 'درب‌ها (IfcDoor)',
  IfcWindow: 'پنجره‌ها (IfcWindow)',
};

export function BonsaiNavigatorPanel({
  projectName,
  version,
  elements,
  stories,
  composites,
  selectedGlobalId,
  hiddenIds,
  activeStorey,
  viewMode,
  canEdit,
  onSelectElement,
  onToggleHidden,
  onToggleStoryVisible,
  onSelectStorey,
  onOpenStorySettings,
  onOpenCompositeManager,
  onChangeViewMode,
  onUpdateElement,
  onDuplicateElement,
  onDeleteElement,
  onReplaceAllElements,
}: BonsaiNavigatorPanelProps) {
  const [panelTab, setPanelTab] = useState<'navigator' | 'bonsai'>('navigator');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedStoreys, setExpandedStoreys] = useState<Record<string, boolean>>({});
  const [showGenerator, setShowGenerator] = useState(false);

  const [genBaysX, setGenBaysX] = useState(2);
  const [genBaysZ, setGenBaysZ] = useState(2);
  const [genSpanX, setGenSpanX] = useState(4.5);
  const [genSpanZ, setGenSpanZ] = useState(4.0);
  const [genStoreys, setGenStoreys] = useState(2);
  const [genStoreyH, setGenStoreyH] = useState(3.0);
  const [genExtCompId, setGenExtCompId] = useState('EXT_W30');
  const [genIntCompId, setGenIntCompId] = useState('INT_W15');

  const filteredElements = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return elements;
    return elements.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.ifcType.toLowerCase().includes(q) ||
        e.storey.toLowerCase().includes(q) ||
        (e.compositeId || '').toLowerCase().includes(q)
    );
  }, [elements, searchQuery]);

  const spatialTree = useMemo(() => buildBonsaiSpatialTree(filteredElements), [filteredElements]);
  const selectedElement = useMemo(
    () => elements.find((e) => e.globalId === selectedGlobalId) || null,
    [elements, selectedGlobalId]
  );
  const selectedComposite = useMemo(
    () => (selectedElement ? getCompositeForElement(selectedElement, composites) : null),
    [selectedElement, composites]
  );

  const sortedStoriesDesc = useMemo(
    () => [...stories].sort((a, b) => b.elevation - a.elevation),
    [stories]
  );

  const toggleStoreyExpand = (name: string) => {
    setExpandedStoreys((prev) => ({ ...prev, [name]: prev[name] === false ? true : false }));
  };

  const handleExportIfc = () => {
    const step = exportElementsToIfcStep({
      projectName,
      modelName: version.modelName,
      elements,
      composites,
    });
    const blob = new Blob([step], { type: 'application/x-step;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${version.modelName.replace(/\s+/g, '_')}_v${version.versionNumber}_IFC4.ifc`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleRunParametricGenerator = () => {
    const extComp = composites.find((c) => c.id === genExtCompId) || composites[0];
    const result = generateParametricBuilding({
      baysX: genBaysX,
      baysZ: genBaysZ,
      spanX: genSpanX,
      spanZ: genSpanZ,
      storeys: genStoreys,
      storeyHeight: genStoreyH,
      wallThickness: getCompositeTotalThicknessM(extComp),
      extCompositeId: genExtCompId,
      intCompositeId: genIntCompId,
    });
    onReplaceAllElements(
      result.elements,
      result.stories,
      `مدل اجرایی ${toPersianDigits(genStoreys)} طبقه (${toPersianDigits(result.elements.length)} عنصر با دیتیل چندلایه خارجی و داخلی) تولید شد.`
    );
    setShowGenerator(false);
  };

  const applyCompositeToSelected = (compId: string) => {
    if (!selectedElement) return;
    const comp = composites.find((c) => c.id === compId);
    if (!comp) return;
    const thk = getCompositeTotalThicknessM(comp);
    onUpdateElement(selectedElement.globalId, (el) => {
      const dims: [number, number, number] = [...el.dimensions];
      if (/wall/i.test(el.ifcType)) {
        if (dims[0] >= dims[2]) dims[2] = thk;
        else dims[0] = thk;
      } else if (/slab|roof/i.test(el.ifcType)) {
        dims[1] = thk;
      }
      const calc = computeElementTakeoffValue(el.ifcType, dims);
      return {
        ...el,
        compositeId: comp.id,
        typeCode: comp.code,
        layerName: comp.defaultLayerName,
        material: comp.layers.find((l) => l.role === 'core')?.name || comp.name,
        dimensions: dims,
        value: calc.value,
        psets: {
          ...el.psets,
          isExternal: comp.isExternal,
          loadBearing: comp.loadBearing,
          fireRating: comp.fireRating,
          acousticRating: comp.acousticRating,
          reference: comp.code,
        },
      };
    });
  };

  return (
    <aside className="bg-white overflow-hidden flex flex-col h-full">
      {/* ArchiCAD Project Map / BonsaiBIM Tabs */}
      <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50 text-[11px] font-bold">
        <button
          type="button"
          onClick={() => setPanelTab('navigator')}
          className={`py-2.5 px-2 flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
            panelTab === 'navigator'
              ? 'bg-white border-[#0E7C7B] text-[#0E7C7B]'
              : 'border-transparent text-slate-600 hover:text-[#0F2537]'
          }`}
        >
          <Compass className="w-3.5 h-3.5" />
          <span>ناویگیتور ArchiCAD</span>
        </button>
        <button
          type="button"
          onClick={() => setPanelTab('bonsai')}
          className={`py-2.5 px-2 flex items-center justify-center gap-1.5 border-b-2 transition-colors ${
            panelTab === 'bonsai'
              ? 'bg-white border-[#0E7C7B] text-[#0E7C7B]'
              : 'border-transparent text-slate-600 hover:text-[#0F2537]'
          }`}
        >
          <FolderTree className="w-3.5 h-3.5" />
          <span>ساختار BonsaiBIM</span>
        </button>
      </div>

      {/* ArchiCAD Search Project Map Input */}
      <div className="px-2.5 py-2 border-b border-slate-100 bg-slate-50/50">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="جستجو در نقشه پروژه و عناصر..."
            className="w-full rounded-lg border border-slate-200 bg-white pr-8 pl-2 py-1 text-[11px]"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
        {panelTab === 'navigator' ? (
          <>
            {/* Stories / Level Map matching ArchiCAD screenshot */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                <span className="flex items-center gap-1">
                  <Layers className="w-3.5 h-3.5 text-[#0E7C7B]" />
                  طبقات و ترازها (Stories)
                </span>
                <button
                  type="button"
                  data-testid="open-story-settings-btn"
                  onClick={onOpenStorySettings}
                  className="inline-flex items-center gap-1 text-[#0E7C7B] hover:underline font-bold"
                >
                  <Settings2 className="w-3 h-3" />
                  <span>تنظیم ترازها</span>
                </button>
              </div>
              <div className="space-y-1">
                {sortedStoriesDesc.map((st) => {
                  const isActive = activeStorey === st.name;
                  const count = elements.filter((e) => e.storey === st.name).length;
                  return (
                    <div
                      key={st.id}
                      className={`rounded-lg border flex items-center justify-between gap-1 px-2 py-1.5 transition-colors ${
                        isActive
                          ? 'bg-[#E6F6F3] border-[#99DDD6] text-[#0B5D56] font-bold'
                          : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectStorey(st)}
                        className="flex-1 text-right flex items-center justify-between gap-1 min-w-0"
                      >
                        <span className="truncate">
                          {toPersianDigits(st.index)}. {st.name}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500 shrink-0" dir="ltr">
                          {st.elevation === 0 ? '±0.00' : `${st.elevation > 0 ? '+' : ''}${st.elevation.toFixed(2)}m`} · {count}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleStoryVisible(st.id)}
                        title={st.visible ? 'مخفی‌کردن طبقه' : 'نمایش طبقه'}
                        className="p-0.5 text-slate-400 hover:text-slate-700 shrink-0"
                      >
                        {st.visible ? (
                          <Eye className="w-3.5 h-3.5 text-[#0E7C7B]" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5 text-rose-500" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ArchiCAD View Map */}
            <div className="space-y-1 pt-2 border-t border-slate-100">
              <div className="text-[11px] font-bold text-slate-500">نقشه نماها (View Map)</div>
              {(
                [
                  { id: '3d', label: 'پرسپکتیو سه‌بعدی (Generic 3D)', icon: Cuboid },
                  { id: 'plan', label: 'پلان اجرایی فعال (Floor Plan)', icon: Compass },
                  { id: 'section', label: 'مقطع با تراز و لایه‌ها (Section)', icon: Scissors },
                  { id: 'elevation', label: 'نماهای چهارگانه (Elevations)', icon: Building2 },
                  { id: 'sheet', label: 'شیت نقشه اجرایی (Layout Book)', icon: FileText },
                ] as const
              ).map((v) => {
                const Icon = v.icon;
                const active = viewMode === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => onChangeViewMode(v.id)}
                    className={`w-full text-right px-2.5 py-1.5 rounded-lg flex items-center gap-2 transition-colors ${
                      active
                        ? 'bg-[#0F2537] text-white font-semibold'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{v.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Executive Construction Assemblies Shortcut */}
            <div className="pt-2 border-t border-slate-100 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                <span>دیتیل ساختمانی (Composites)</span>
                <button
                  type="button"
                  onClick={() => onOpenCompositeManager()}
                  className="text-[#0E7C7B] hover:underline font-bold"
                >
                  مدیریت کامل
                </button>
              </div>
              <div className="space-y-1">
                {composites.slice(0, 6).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onOpenCompositeManager(c.id)}
                    className="w-full text-right px-2 py-1.5 rounded-lg border border-slate-200 hover:border-[#0E7C7B]/50 bg-slate-50/50 space-y-1"
                  >
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="font-bold text-[#0F2537] truncate">{c.name}</span>
                      <span className="font-mono text-slate-500 shrink-0" dir="ltr">
                        {Math.round(getCompositeTotalThicknessM(c) * 100)}cm
                      </span>
                    </div>
                    <div className="flex h-1.5 rounded overflow-hidden border border-slate-200">
                      {c.layers.map((l) => (
                        <div
                          key={l.id}
                          style={{ flex: Math.max(8, l.thicknessMm), backgroundColor: l.color }}
                        />
                      ))}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <>
            {/* BonsaiBIM Parametric Building Generator + IFC4 Export */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => setShowGenerator((v) => !v)}
                className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-[#0E7C7B] text-white text-[11px] font-bold hover:bg-[#0A6261] disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>تولید مدل BIM</span>
              </button>
              <button
                type="button"
                onClick={handleExportIfc}
                className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-[#0F2537] text-[11px] font-bold hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>خروجی .ifc</span>
              </button>
            </div>

            {showGenerator && (
              <div className="p-2.5 rounded-xl border border-[#0E7C7B]/40 bg-[#E6F6F3]/40 space-y-2">
                <div className="text-[11px] font-bold text-[#0F2537]">
                  تولیدکننده پارامتریک ساختمان با دیتیل اجرایی
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                  <label className="space-y-0.5">
                    <span className="text-slate-600 block">دهانه X</span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={genBaysX}
                      onChange={(e) => setGenBaysX(Number(e.target.value))}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                      dir="ltr"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-slate-600 block">دهانه Z</span>
                    <input
                      type="number"
                      min={1}
                      max={4}
                      value={genBaysZ}
                      onChange={(e) => setGenBaysZ(Number(e.target.value))}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                      dir="ltr"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-slate-600 block">طول دهانه X</span>
                    <input
                      type="number"
                      step={0.5}
                      min={2.5}
                      max={8}
                      value={genSpanX}
                      onChange={(e) => setGenSpanX(Number(e.target.value))}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                      dir="ltr"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-slate-600 block">طول دهانه Z</span>
                    <input
                      type="number"
                      step={0.5}
                      min={2.5}
                      max={8}
                      value={genSpanZ}
                      onChange={(e) => setGenSpanZ(Number(e.target.value))}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                      dir="ltr"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-slate-600 block">تعداد طبقات</span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={genStoreys}
                      onChange={(e) => setGenStoreys(Number(e.target.value))}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                      dir="ltr"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-slate-600 block">ارتفاع طبقه</span>
                    <input
                      type="number"
                      step={0.1}
                      min={2.6}
                      max={4.8}
                      value={genStoreyH}
                      onChange={(e) => setGenStoreyH(Number(e.target.value))}
                      className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                      dir="ltr"
                    />
                  </label>
                  <label className="col-span-2 space-y-0.5">
                    <span className="text-slate-600 block">دیتیل دیوار خارجی</span>
                    <select
                      value={genExtCompId}
                      onChange={(e) => setGenExtCompId(e.target.value)}
                      className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                    >
                      {composites
                        .filter((c) => c.category === 'wall_ext')
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} — {c.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="col-span-2 space-y-0.5">
                    <span className="text-slate-600 block">دیتیل دیوار داخلی</span>
                    <select
                      value={genIntCompId}
                      onChange={(e) => setGenIntCompId(e.target.value)}
                      className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px]"
                    >
                      {composites
                        .filter((c) => c.category === 'wall_int')
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} — {c.name}
                          </option>
                        ))}
                    </select>
                  </label>
                </div>
                <button
                  type="button"
                  onClick={handleRunParametricGenerator}
                  className="w-full py-1.5 rounded-lg bg-[#0F2537] text-white text-[11px] font-bold hover:bg-slate-800"
                >
                  ساخت مدل پارامتریک چندطبقه (جایگزین صحنه)
                </button>
              </div>
            )}

            {/* Selected Element Executive Composite & Pset Inspector */}
            {selectedElement && selectedComposite && (
              <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-bold text-[#0F2537] flex items-center gap-1">
                    <Sliders className="w-3.5 h-3.5 text-[#0E7C7B]" />
                    بازرس اجرایی عنصر
                  </span>
                  {canEdit && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        title="چرخش ۹۰ درجه"
                        onClick={() =>
                          onUpdateElement(selectedElement.globalId, (el) => ({
                            ...el,
                            rotationY: Math.round((((el.rotationY ?? 0) + Math.PI / 2) % (Math.PI * 2)) * 10000) / 10000,
                          }))
                        }
                        className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-600"
                      >
                        <RotateCw className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title="قرینه افقی (Mirror)"
                        onClick={() =>
                          onUpdateElement(selectedElement.globalId, (el) => ({
                            ...el,
                            position: [-el.position[0], el.position[1], el.position[2]],
                          }))
                        }
                        className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-600"
                      >
                        <FlipHorizontal2 className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title="کپی عنصر"
                        onClick={() => onDuplicateElement(selectedElement.globalId)}
                        className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-600"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title="حذف عنصر"
                        onClick={() => onDeleteElement(selectedElement.globalId)}
                        className="p-1 rounded border border-rose-200 bg-white hover:bg-rose-50 text-rose-600"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>

                <input
                  value={selectedElement.name}
                  disabled={!canEdit}
                  onChange={(e) =>
                    onUpdateElement(selectedElement.globalId, (el) => ({ ...el, name: e.target.value }))
                  }
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold"
                />

                {/* Composite Construction Selector + Live Skin Preview */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-slate-500 font-semibold">ساختار چندلایه (Composite):</span>
                    <button
                      type="button"
                      onClick={() => onOpenCompositeManager(selectedComposite.id)}
                      className="text-[#0E7C7B] font-bold hover:underline"
                    >
                      ویرایش لایه‌ها ←
                    </button>
                  </div>
                  <select
                    disabled={!canEdit}
                    value={selectedComposite.id}
                    onChange={(e) => applyCompositeToSelected(e.target.value)}
                    className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-[11px] font-semibold"
                  >
                    {composites
                      .filter((c) => c.ifcClass === selectedElement.ifcType || c.id === selectedComposite.id)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} — {c.name}
                        </option>
                      ))}
                  </select>
                  <div className="flex h-2.5 rounded overflow-hidden border border-slate-300">
                    {selectedComposite.layers.map((l) => (
                      <div
                        key={l.id}
                        style={{ flex: Math.max(8, l.thicknessMm), backgroundColor: l.color }}
                        title={`${l.name} (${l.thicknessMm}mm)`}
                      />
                    ))}
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-500">
                    <span>{toPersianDigits(selectedComposite.layers.length)} لایه اجرایی</span>
                    <span className="font-mono" dir="ltr">
                      U = {computeCompositeUValue(selectedComposite)} W/m²K
                    </span>
                  </div>
                </div>

                {/* ArchiCAD Layer & Home Story */}
                <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                  <label className="space-y-0.5">
                    <span className="text-slate-500 block">لایه (Layer)</span>
                    <select
                      disabled={!canEdit}
                      value={selectedElement.layerName || selectedComposite.defaultLayerName}
                      onChange={(e) =>
                        onUpdateElement(selectedElement.globalId, (el) => ({ ...el, layerName: e.target.value }))
                      }
                      className="w-full rounded border border-slate-300 bg-white px-1 py-0.5 text-[10px]"
                    >
                      {BIM_LAYERS.map((ly) => (
                        <option key={ly} value={ly}>
                          {ly}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-slate-500 block">طبقه مبنا (Story)</span>
                    <select
                      disabled={!canEdit}
                      value={selectedElement.storey}
                      onChange={(e) => {
                        const targetSt = stories.find((s) => s.name === e.target.value);
                        if (!targetSt) return;
                        onUpdateElement(selectedElement.globalId, (el) => ({
                          ...el,
                          storey: targetSt.name,
                          position: [
                            el.position[0],
                            Math.round((targetSt.elevation + (el.baseOffset ?? 0) + el.dimensions[1] / 2) * 100) / 100,
                            el.position[2],
                          ],
                        }));
                      }}
                      className="w-full rounded border border-slate-300 bg-white px-1 py-0.5 text-[10px]"
                    >
                      {stories.map((st) => (
                        <option key={st.id} value={st.name}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {/* Transform Position X/Y/Z */}
                <div className="grid grid-cols-3 gap-1 text-[10px]" dir="ltr">
                  {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                    <label key={axis} className="space-y-0.5">
                      <span className="text-slate-500 font-mono block">Pos {axis}</span>
                      <input
                        type="number"
                        step={0.25}
                        disabled={!canEdit}
                        value={selectedElement.position[idx]}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (!Number.isFinite(v)) return;
                          onUpdateElement(selectedElement.globalId, (el) => {
                            const pos: [number, number, number] = [...el.position];
                            pos[idx] = Math.round(v * 100) / 100;
                            return { ...el, position: pos };
                          });
                        }}
                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono"
                      />
                    </label>
                  ))}
                </div>

                {/* Dimensions W/H/D + RotationY */}
                <div className="grid grid-cols-4 gap-1 text-[10px]" dir="ltr">
                  {(['W', 'H', 'D'] as const).map((dim, idx) => (
                    <label key={dim} className="space-y-0.5">
                      <span className="text-slate-500 font-mono block">{dim} (m)</span>
                      <input
                        type="number"
                        step={0.1}
                        min={0.1}
                        disabled={!canEdit}
                        value={selectedElement.dimensions[idx]}
                        onChange={(e) => {
                          const v = Math.max(0.1, Number(e.target.value));
                          if (!Number.isFinite(v)) return;
                          onUpdateElement(selectedElement.globalId, (el) => {
                            const dims: [number, number, number] = [...el.dimensions];
                            dims[idx] = Math.round(v * 100) / 100;
                            const calc = computeElementTakeoffValue(el.ifcType, dims);
                            return { ...el, dimensions: dims, value: calc.value, source: 'geometry_derived' };
                          });
                        }}
                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono"
                      />
                    </label>
                  ))}
                  <label className="space-y-0.5">
                    <span className="text-slate-500 font-mono block">Rot°</span>
                    <input
                      type="number"
                      step={15}
                      disabled={!canEdit}
                      value={Math.round(((selectedElement.rotationY ?? 0) * 180) / Math.PI)}
                      onChange={(e) => {
                        const deg = Number(e.target.value);
                        if (!Number.isFinite(deg)) return;
                        onUpdateElement(selectedElement.globalId, (el) => ({
                          ...el,
                          rotationY: Math.round(((deg * Math.PI) / 180) * 10000) / 10000,
                        }));
                      }}
                      className="w-full rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono"
                    />
                  </label>
                </div>

                {/* Native IFC Property Sets */}
                <div className="pt-1.5 border-t border-slate-200 flex items-center gap-3 flex-wrap text-[11px]">
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={Boolean(selectedElement.psets?.isExternal)}
                      onChange={(e) =>
                        onUpdateElement(selectedElement.globalId, (el) => ({
                          ...el,
                          psets: { ...el.psets, isExternal: e.target.checked },
                        }))
                      }
                      className="accent-[#0E7C7B]"
                    />
                    <span>خارجی</span>
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={Boolean(selectedElement.psets?.loadBearing)}
                      onChange={(e) =>
                        onUpdateElement(selectedElement.globalId, (el) => ({
                          ...el,
                          psets: { ...el.psets, loadBearing: e.target.checked },
                        }))
                      }
                      className="accent-[#0E7C7B]"
                    />
                    <span>باربر سازه‌ای</span>
                  </label>
                </div>
              </div>
            )}

            {/* Spatial Decomposition Tree */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-slate-500">
                درخت فضایی IFC (Spatial Tree)
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-2 space-y-1.5 text-[11px]">
                <div className="font-mono text-[10px] text-slate-500 truncate" dir="ltr">
                  IfcProject / IfcSite / IfcBuilding
                </div>
                {spatialTree.map((st) => {
                  const isOpen = expandedStoreys[st.name] !== false;
                  return (
                    <div key={st.name} className="space-y-1">
                      <button
                        type="button"
                        onClick={() => toggleStoreyExpand(st.name)}
                        className="w-full flex items-center justify-between px-1.5 py-1 rounded hover:bg-slate-50 font-bold text-[#0F2537]"
                      >
                        <span className="flex items-center gap-1">
                          {isOpen ? (
                            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                          ) : (
                            <ChevronLeft className="w-3.5 h-3.5 text-slate-400" />
                          )}
                          <span>{st.name}</span>
                        </span>
                        <span className="text-[10px] text-slate-400 tabular-nums">
                          {toPersianDigits(st.elements.length)}
                        </span>
                      </button>
                      {isOpen && (
                        <div className="pr-3 space-y-1 border-r border-slate-200 mr-1.5">
                          {Object.entries(st.byClass).map(([cls, list]) => (
                            <div key={cls} className="space-y-0.5">
                              <div className="text-[10px] font-semibold text-slate-500 px-1">
                                {IFC_CLASS_LABELS[cls] || cls} ({toPersianDigits(list.length)})
                              </div>
                              {list.map((el) => {
                                const isSel = el.globalId === selectedGlobalId;
                                const isHidden = hiddenIds.includes(el.globalId);
                                return (
                                  <div
                                    key={el.globalId}
                                    className={`flex items-center justify-between gap-1 px-1.5 py-1 rounded ${
                                      isSel
                                        ? 'bg-[#E6F6F3] text-[#0B5D56] font-bold'
                                        : 'hover:bg-slate-50 text-slate-700'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => onSelectElement(el)}
                                      className="flex-1 text-right truncate"
                                    >
                                      {el.name}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onToggleHidden(el.globalId)}
                                      className="p-0.5 text-slate-400 hover:text-slate-700 shrink-0"
                                    >
                                      {isHidden ? (
                                        <EyeOff className="w-3 h-3 text-rose-500" />
                                      ) : (
                                        <Eye className="w-3 h-3" />
                                      )}
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
