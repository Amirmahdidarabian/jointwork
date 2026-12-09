'use client';

import React, { useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Copy,
  Layers,
  Lock,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  canDeleteElementType,
  countAffectedTrackingInstances,
  type BimElementType,
  type BimLibraryCategory,
  type BimToolFavorite,
  type ProjectBimLibrary,
} from '@/lib/bimLibrary';
import { DEFAULT_CONSTRUCTION_COMPOSITES } from '@/lib/bimCad';
import type { BimElementQuantity } from '@/lib/types';

interface BimElementLibraryModalProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  library: ProjectBimLibrary;
  elements: BimElementQuantity[];
  canManage: boolean;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onLibrarySynced: (nextLibrary: ProjectBimLibrary, updatedVersionElements?: BimElementQuantity[]) => void;
  onApplyTypeToTool: (typeDef: BimElementType, favorite?: BimToolFavorite) => void;
  showToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const CATEGORY_LABELS: Record<BimLibraryCategory | 'all', string> = {
  all: 'همه دسته‌ها',
  wall: 'دیوار',
  beam: 'تیر',
  column: 'ستون',
  slab: 'دال',
};

export function BimElementLibraryModal({
  open,
  onClose,
  projectId,
  library,
  elements,
  canManage,
  apiFetch,
  onLibrarySynced,
  onApplyTypeToTool,
  showToast,
}: BimElementLibraryModalProps) {
  const [activeTab, setActiveTab] = useState<'types' | 'templates' | 'materials' | 'favorites'>('types');
  const [categoryFilter, setCategoryFilter] = useState<BimLibraryCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTypeId, setSelectedTypeId] = useState<string>(library.types[0]?.id || '');
  const [busy, setBusy] = useState(false);

  // Create new type form
  const [creatingNew, setCreatingNew] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newCategory, setNewCategory] = useState<BimLibraryCategory>('wall');
  const [newThickness, setNewThickness] = useState('0.25');
  const [newHeight, setNewHeight] = useState('3.0');
  const [newMaterialId, setNewMaterialId] = useState(library.materials[0]?.id || 'mat_concrete_c30');
  const [newLayerId, setNewLayerId] = useState('lyr_wall_ext');

  // Draft editing state for selected type
  const [editingDraft, setEditingDraft] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftThickness, setDraftThickness] = useState('');
  const [draftHeight, setDraftHeight] = useState('');
  const [draftMaterialId, setDraftMaterialId] = useState('');
  const [draftFireRating, setDraftFireRating] = useState('');

  const filteredTypes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return library.types.filter((t) => {
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.code.toLowerCase().includes(q) ||
        CATEGORY_LABELS[t.category].includes(q)
      );
    });
  }, [library.types, categoryFilter, searchQuery]);

  const selectedType = useMemo(
    () => library.types.find((t) => t.id === selectedTypeId) || filteredTypes[0] || null,
    [library.types, selectedTypeId, filteredTypes]
  );

  const affectedStats = useMemo(() => {
    if (!selectedType) return { totalLinked: 0, trackingCount: 0, pinnedCount: 0 };
    return countAffectedTrackingInstances(elements, selectedType.id);
  }, [elements, selectedType]);

  const deleteCheck = useMemo(() => {
    if (!selectedType) return { allowed: false, referencingCount: 0 };
    return canDeleteElementType(selectedType.id, elements);
  }, [elements, selectedType]);

  if (!open) return null;

  const startEditDraft = (t: BimElementType) => {
    setDraftName(t.draftPatch?.name ?? t.name);
    setDraftThickness(String(t.draftPatch?.thicknessM ?? t.defaultParams.thicknessM));
    setDraftHeight(String(t.draftPatch?.heightM ?? t.defaultParams.heightM));
    setDraftMaterialId(t.draftPatch?.materialId ?? t.materialId);
    setDraftFireRating(t.draftPatch?.fireRating ?? t.defaultParams.fireRating ?? 'REI 90');
    setEditingDraft(true);
  };

  const runAction = async (payload: Record<string, unknown>, successMsg: string) => {
    setBusy(true);
    try {
      const res = await apiFetch('/api/bim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, ...payload }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        library?: ProjectBimLibrary;
        elementType?: BimElementType;
        bimVersion?: { elements?: BimElementQuantity[] } | null;
        updatedCount?: number;
        pinnedSkippedCount?: number;
      };
      if (!res.ok) {
        showToast(json.error || 'عملیات کتابخانه با خطا مواجه شد.', 'error');
        return null;
      }
      if (json.library) {
        onLibrarySynced(json.library, json.bimVersion?.elements);
      }
      if (json.elementType) {
        setSelectedTypeId(json.elementType.id);
      }
      showToast(successMsg, 'success');
      return json;
    } finally {
      setBusy(false);
    }
  };

  const handleCreateType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      showToast('نام تیپ جدید الزامی است.', 'error');
      return;
    }
    const res = await runAction(
      {
        action: 'library_create_type',
        name: newName.trim(),
        code: newCode.trim() || undefined,
        category: newCategory,
        thicknessM: Number(newThickness) || 0.2,
        heightM: Number(newHeight) || 3.0,
        materialId: newMaterialId,
        defaultLayerId: newLayerId,
      },
      'تیپ جدید در وضعیت پیش‌نویس ایجاد شد.'
    );
    if (res) {
      setCreatingNew(false);
      setNewName('');
      setNewCode('');
    }
  };

  const handleSaveDraft = async () => {
    if (!selectedType) return;
    const res = await runAction(
      {
        action: 'library_save_type_draft',
        typeId: selectedType.id,
        name: draftName.trim(),
        thicknessM: Number(draftThickness),
        heightM: Number(draftHeight),
        materialId: draftMaterialId,
        fireRating: draftFireRating,
      },
      'تغییرات در پیش‌نویس تیپ ذخیره شد (۰ نمونه فعلی تغییر نکرد).'
    );
    if (res) setEditingDraft(false);
  };

  const handlePublishType = async () => {
    if (!selectedType) return;
    const res = await runAction(
      { action: 'library_publish_type', typeId: selectedType.id },
      `تیپ «${selectedType.code}» منتشر شد و نمونه‌های پیرو همگام‌سازی شدند.`
    );
    if (res) {
      setEditingDraft(false);
      showToast(
        `انتشار انجام شد: ${res.updatedCount ?? 0} نمونه پیرو به‌روزرسانی شد، ${res.pinnedSkippedCount ?? 0} نمونه قفل‌شده بدون تغییر ماند.`,
        'info'
      );
    }
  };

  const handleDuplicate = async () => {
    if (!selectedType) return;
    await runAction(
      { action: 'library_duplicate_type', typeId: selectedType.id },
      `نسخه مستقل از «${selectedType.name}» تکثیر شد.`
    );
  };

  const handleArchive = async () => {
    if (!selectedType) return;
    await runAction(
      { action: 'library_archive_type', typeId: selectedType.id },
      selectedType.status === 'archived' ? 'تیپ از بایگانی خارج شد.' : 'تیپ با حفظ نمونه‌های موجود بایگانی شد.'
    );
  };

  const handleDelete = async () => {
    if (!selectedType) return;
    await runAction(
      { action: 'library_delete_type', typeId: selectedType.id },
      'تیپ بدون ارجاع از کتابخانه حذف شد.'
    );
  };

  const handleAddFavorite = async () => {
    if (!selectedType) return;
    await runAction(
      {
        action: 'library_save_favorite',
        typeId: selectedType.id,
        name: `پیش‌فرض ${selectedType.name}`,
      },
      'پیش‌فرض پاک‌سازی‌شده (بدون شناسه یا مختصات نمونه) به موارد دلخواه افزوده شد.'
    );
  };

  const activeMaterial = selectedType
    ? library.materials.find((m) => m.id === (selectedType.draftPatch?.materialId || selectedType.materialId))
    : null;
  const activeComposite = selectedType?.compositeId
    ? DEFAULT_CONSTRUCTION_COMPOSITES.find((c) => c.id === selectedType.compositeId)
    : null;

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="کتابخانه المان‌های BIM"
      data-testid="bim-element-library-modal"
    >
      <div className="flex h-[min(86vh,760px)] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0E7C7B] text-white">
              <Layers className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">کتابخانه المان‌ها (Jointwork BIM Library)</h2>
              <p className="text-[11px] text-slate-500">
                مدیریت تیپ‌ها، قالب‌های پارامتریک بومی، مصالح/مقاطع و موارد دلخواه — جداسازی کامل تیپ از نمونه
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            aria-label="بستن کتابخانه المان‌ها"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 4 Tabs + Search + Category Filter */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2">
          <div className="flex flex-wrap items-center gap-1" role="tablist">
            {(
              [
                ['types', `تیپ‌ها (${library.types.length})`],
                ['templates', `قالب‌های پارامتریک (${library.templates.length})`],
                ['materials', `مصالح و مقاطع (${library.materials.length + library.profiles.length})`],
                ['favorites', `موارد دلخواه (${library.favorites.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                onClick={() => setActiveTab(id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {activeTab === 'types' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-1">
                <Search className="ml-1.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجوی نام یا کد تیپ…"
                  className="w-36 bg-transparent text-xs text-slate-800 outline-none placeholder:text-slate-400"
                />
              </div>
              <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 p-0.5">
                {(['all', 'wall', 'beam', 'column', 'slab'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`rounded px-2 py-1 text-[11px] font-medium ${
                      categoryFilter === cat
                        ? 'bg-[#0E7C7B] text-white'
                        : 'text-slate-600 hover:bg-slate-200/70'
                    }`}
                  >
                    {CATEGORY_LABELS[cat]}
                  </button>
                ))}
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={() => setCreatingNew((v) => !v)}
                  className="flex items-center gap-1 rounded-md bg-[#0E7C7B] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B6362]"
                  data-testid="library-new-type-btn"
                >
                  <Plus className="h-3.5 w-3.5" />
                  تیپ جدید
                </button>
              )}
            </div>
          )}
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50/70 p-4">
          {activeTab === 'types' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* List of types */}
              <div className="space-y-2 lg:col-span-5">
                {creatingNew && canManage && (
                  <form
                    onSubmit={handleCreateType}
                    className="space-y-2.5 rounded-lg border border-[#0E7C7B]/40 bg-teal-50/50 p-3"
                  >
                    <div className="text-xs font-bold text-slate-900">تعریف تیپ جدید (پیش‌نویس)</div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder="نام تیپ (مثلاً دیوار سفال ۲۰)"
                        className="col-span-2 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        required
                      />
                      <input
                        value={newCode}
                        onChange={(e) => setNewCode(e.target.value)}
                        placeholder="کد (مثلاً WT-20)"
                        dir="ltr"
                        className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <select
                        value={newCategory}
                        onChange={(e) => setNewCategory(e.target.value as BimLibraryCategory)}
                        className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      >
                        <option value="wall">دیوار</option>
                        <option value="beam">تیر</option>
                        <option value="column">ستون</option>
                        <option value="slab">دال</option>
                      </select>
                      <label className="text-[11px] text-slate-600">
                        ضخامت/عرض (m)
                        <input
                          type="number"
                          step="0.01"
                          value={newThickness}
                          onChange={(e) => setNewThickness(e.target.value)}
                          dir="ltr"
                          className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                      </label>
                      <label className="text-[11px] text-slate-600">
                        ارتفاع/عمق (m)
                        <input
                          type="number"
                          step="0.05"
                          value={newHeight}
                          onChange={(e) => setNewHeight(e.target.value)}
                          dir="ltr"
                          className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                      </label>
                      <select
                        value={newMaterialId}
                        onChange={(e) => setNewMaterialId(e.target.value)}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        {library.materials.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                      <select
                        value={newLayerId}
                        onChange={(e) => setNewLayerId(e.target.value)}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        {library.layers
                          .filter((l) => !l.locked)
                          .map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setCreatingNew(false)}
                        className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-600"
                      >
                        انصراف
                      </button>
                      <button
                        type="submit"
                        disabled={busy}
                        className="rounded bg-[#0E7C7B] px-3 py-1 text-xs font-semibold text-white"
                      >
                        ثبت تیپ جدید
                      </button>
                    </div>
                  </form>
                )}

                {filteredTypes.map((t) => {
                  const counts = countAffectedTrackingInstances(elements, t.id);
                  const active = selectedType?.id === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSelectedTypeId(t.id);
                        setEditingDraft(false);
                      }}
                      className={`w-full rounded-lg border p-3 text-right transition ${
                        active
                          ? 'border-[#0E7C7B] bg-white shadow-sm ring-1 ring-[#0E7C7B]/30'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">{t.name}</span>
                        <span
                          dir="ltr"
                          className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700"
                        >
                          {t.code} · v{t.revision}
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span>{CATEGORY_LABELS[t.category]}</span>
                        <span>·</span>
                        <span dir="ltr">
                          {Math.round(t.defaultParams.thicknessM * 100)}cm × {t.defaultParams.heightM}m
                        </span>
                        <span>·</span>
                        <span
                          className={
                            t.status === 'published'
                              ? 'font-semibold text-emerald-700'
                              : t.status === 'archived'
                                ? 'text-slate-400'
                                : 'font-semibold text-amber-700'
                          }
                        >
                          {t.status === 'published' ? 'منتشرشده' : t.status === 'archived' ? 'بایگانی‌شده' : 'پیش‌نویس'}
                        </span>
                        {t.draftPatch && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                            پیش‌نویس منتشرنشده
                          </span>
                        )}
                        <span className="mr-auto text-[10px] text-slate-400">
                          {counts.totalLinked} نمونه
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Detail & Lifecycle Inspector */}
              <div className="lg:col-span-7">
                {selectedType ? (
                  <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-bold text-slate-900">{selectedType.name}</h3>
                          <span dir="ltr" className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-white">
                            {selectedType.code} · rev {selectedType.revision}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-500">
                          دسته: {CATEGORY_LABELS[selectedType.category]} · مصالح: {activeMaterial?.name || '—'} ·{' '}
                          {affectedStats.trackingCount} نمونه پیرو تیپ، {affectedStats.pinnedCount} نمونه قفل‌شده به نسخه
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onApplyTypeToTool(selectedType);
                          onClose();
                        }}
                        className="flex items-center gap-1.5 rounded-lg bg-[#0E7C7B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B6362]"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        اعمال به‌عنوان پیش‌فرض ابزار
                      </button>
                    </div>

                    {/* Visual Structural Section Preview */}
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-slate-700">
                        <span>پیش‌نمایش ساختار مقطعی / پارامتریک</span>
                        <span dir="ltr" className="font-mono text-slate-500">
                          t={(selectedType.draftPatch?.thicknessM ?? selectedType.defaultParams.thicknessM).toFixed(2)}m · h=
                          {(selectedType.draftPatch?.heightM ?? selectedType.defaultParams.heightM).toFixed(2)}m
                        </span>
                      </div>
                      {activeComposite ? (
                        <div className="flex h-12 w-full overflow-hidden rounded border border-slate-300">
                          {activeComposite.layers.map((lyr, idx) => (
                            <div
                              key={idx}
                              style={{
                                flexGrow: Math.max(1, lyr.thicknessMm),
                                backgroundColor: lyr.color,
                              }}
                              className="flex items-center justify-center border-l border-white/40 px-1 text-[10px] font-semibold text-slate-900/80"
                              title={`${lyr.name} (${lyr.thicknessMm} mm)`}
                            >
                              <span className="truncate rounded bg-white/75 px-1">{lyr.thicknessMm}mm</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="flex h-12 items-center justify-center rounded border border-slate-300 bg-slate-200 text-xs text-slate-700">
                          <span
                            className="ml-2 inline-block h-4 w-4 rounded border border-slate-400"
                            style={{ backgroundColor: activeMaterial?.colorHex || '#64748B' }}
                          />
                          {activeMaterial?.name || 'مصالح استاندارد'} — مقطع یکپارچه
                        </div>
                      )}
                    </div>

                    {/* Draft Editor */}
                    {editingDraft && canManage ? (
                      <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50/50 p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-amber-900">
                            ویرایش پیش‌نویس تیپ (ذخیره پیش‌نویس ۰ نمونه فعلی را تغییر می‌دهد)
                          </span>
                          <span className="text-[11px] text-amber-700">
                            در صورت انتشار: {affectedStats.trackingCount} نمونه پیرو به‌روزرسانی می‌شود
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2.5">
                          <label className="col-span-2 text-[11px] text-slate-700">
                            نام تیپ
                            <input
                              value={draftName}
                              onChange={(e) => setDraftName(e.target.value)}
                              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                            />
                          </label>
                          <label className="text-[11px] text-slate-700">
                            ضخامت / عرض (m)
                            <input
                              type="number"
                              step="0.01"
                              value={draftThickness}
                              onChange={(e) => setDraftThickness(e.target.value)}
                              dir="ltr"
                              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                            />
                          </label>
                          <label className="text-[11px] text-slate-700">
                            ارتفاع / عمق (m)
                            <input
                              type="number"
                              step="0.05"
                              value={draftHeight}
                              onChange={(e) => setDraftHeight(e.target.value)}
                              dir="ltr"
                              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                            />
                          </label>
                          <label className="text-[11px] text-slate-700">
                            مصالح اصلی
                            <select
                              value={draftMaterialId}
                              onChange={(e) => setDraftMaterialId(e.target.value)}
                              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                            >
                              {library.materials.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="text-[11px] text-slate-700">
                            مقاومت حریق
                            <input
                              value={draftFireRating}
                              onChange={(e) => setDraftFireRating(e.target.value)}
                              dir="ltr"
                              className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                            />
                          </label>
                        </div>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingDraft(false)}
                            className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-600"
                          >
                            انصراف
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handleSaveDraft}
                            className="rounded bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                            data-testid="library-save-draft-btn"
                          >
                            ذخیره پیش‌نویس (بدون تغییر نمونه‌ها)
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2.5 text-xs">
                        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                          <div className="text-[10px] text-slate-500">ضخامت / عرض منتشرشده</div>
                          <div dir="ltr" className="mt-0.5 font-mono font-bold text-slate-800">
                            {selectedType.defaultParams.thicknessM} m
                            {selectedType.draftPatch?.thicknessM !== undefined &&
                              selectedType.draftPatch.thicknessM !== selectedType.defaultParams.thicknessM && (
                                <span className="ml-1.5 text-amber-700">→ {selectedType.draftPatch.thicknessM} m (پیش‌نویس)</span>
                              )}
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                          <div className="text-[10px] text-slate-500">ارتفاع / عمق منتشرشده</div>
                          <div dir="ltr" className="mt-0.5 font-mono font-bold text-slate-800">
                            {selectedType.defaultParams.heightM} m
                            {selectedType.draftPatch?.heightM !== undefined &&
                              selectedType.draftPatch.heightM !== selectedType.defaultParams.heightM && (
                                <span className="ml-1.5 text-amber-700">→ {selectedType.draftPatch.heightM} m (پیش‌نویس)</span>
                              )}
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                          <div className="text-[10px] text-slate-500">مقاومت حریق / باربری</div>
                          <div className="mt-0.5 font-semibold text-slate-800">
                            <span dir="ltr">{selectedType.defaultParams.fireRating || '—'}</span> ·{' '}
                            {selectedType.defaultParams.loadBearing ? 'باربر' : 'غیرباربر'}
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                          <div className="text-[10px] text-slate-500">لایه پیش‌فرض</div>
                          <div className="mt-0.5 font-semibold text-slate-800">
                            {library.layers.find((l) => l.id === selectedType.defaultLayerId)?.name || selectedType.defaultLayerId}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Action Bar */}
                    <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                      {canManage ? (
                        <>
                          <button
                            type="button"
                            onClick={() => startEditDraft(selectedType)}
                            className="flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            data-testid="library-edit-type-btn"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            ویرایش تیپ
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handlePublishType}
                            className="flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                            data-testid="library-publish-type-btn"
                          >
                            <UploadCloud className="h-3.5 w-3.5" />
                            انتشار ({affectedStats.trackingCount} نمونه پیرو)
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handleDuplicate}
                            className="flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            تکثیر تیپ
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handleAddFavorite}
                            className="flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
                          >
                            <Star className="h-3.5 w-3.5" />
                            افزودن به موارد دلخواه
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handleArchive}
                            className="flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Archive className="h-3.5 w-3.5" />
                            {selectedType.status === 'archived' ? 'خروج از بایگانی' : 'بایگانی'}
                          </button>
                          <button
                            type="button"
                            disabled={busy || !deleteCheck.allowed}
                            title={deleteCheck.reason || 'حذف تیپ بدون ارجاع'}
                            onClick={handleDelete}
                            className="mr-auto flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            حذف
                          </button>
                        </>
                      ) : (
                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          <Lock className="h-3.5 w-3.5" />
                          نقش شما در این پروژه فقط‌خواندنی است و امکان ایجاد یا انتشار تیپ وجود ندارد.
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
                    یک تیپ از فهرست سمت راست انتخاب کنید.
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'templates' && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {library.templates.map((tpl) => (
                <div key={tpl.id} className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">{tpl.name}</span>
                    <span dir="ltr" className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-700">
                      {tpl.code} · v{tpl.revision}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-5 text-slate-600">{tpl.description}</p>
                  <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-slate-500">
                    <span className="rounded bg-slate-50 px-2 py-0.5 border border-slate-200">
                      دسته: {CATEGORY_LABELS[tpl.category]}
                    </span>
                    <span dir="ltr" className="rounded bg-slate-50 px-2 py-0.5 border border-slate-200 font-mono">
                      t: {tpl.constraints.minThicknessM}..{tpl.constraints.maxThicknessM}m
                    </span>
                    <span dir="ltr" className="rounded bg-slate-50 px-2 py-0.5 border border-slate-200 font-mono">
                      h: {tpl.constraints.minHeightM}..{tpl.constraints.maxHeightM}m
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'materials' && (
            <div className="space-y-4">
              <div>
                <h3 className="mb-2 text-xs font-bold text-slate-700">مصالح ساختمانی پایه</h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {library.materials.map((m) => (
                    <div key={m.id} className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-3">
                      <span
                        className="h-8 w-8 shrink-0 rounded-md border border-slate-300"
                        style={{ backgroundColor: m.colorHex }}
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-slate-900">{m.name}</div>
                        <div dir="ltr" className="text-[11px] font-mono text-slate-500">
                          {m.code} · {m.densityKgM3} kg/m³ · λ={m.thermalLambda}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <h3 className="mb-2 text-xs font-bold text-slate-700">مقاطع استاندارد (Profiles)</h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {library.profiles.map((p) => (
                    <div key={p.id} className="rounded-lg border border-slate-200 bg-white p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">{p.name}</span>
                        <span dir="ltr" className="font-mono text-[10px] text-slate-500">
                          {p.code}
                        </span>
                      </div>
                      <div dir="ltr" className="mt-1 font-mono text-[11px] text-slate-600">
                        {p.shape} · {Math.round(p.widthM * 100)}×{Math.round(p.depthM * 100)} cm
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'favorites' && (
            <div className="space-y-2.5">
              {library.favorites.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
                  هنوز مورد دلخواهی ذخیره نشده است. از تب «تیپ‌ها» دکمه «افزودن به موارد دلخواه» را بزنید.
                </div>
              ) : (
                library.favorites.map((fav) => {
                  const typeDef = library.types.find((t) => t.id === fav.typeId);
                  return (
                    <div
                      key={fav.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3"
                    >
                      <div>
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                          <Star className="h-3.5 w-3.5 text-amber-500" />
                          {fav.name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          دسته: {CATEGORY_LABELS[fav.category]} · روش ترسیم: {fav.defaults.geometryMethod} ·{' '}
                          <span dir="ltr" className="font-mono">
                            t={fav.defaults.thicknessM}m, h={fav.defaults.heightM}m, offset={fav.defaults.baseOffsetM}m
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {typeDef && (
                          <button
                            type="button"
                            onClick={() => {
                              onApplyTypeToTool(typeDef, fav);
                              onClose();
                            }}
                            className="flex items-center gap-1 rounded-md bg-[#0E7C7B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B6362]"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            اعمال پیش‌فرض
                          </button>
                        )}
                        {canManage && (
                          <button
                            type="button"
                            onClick={() =>
                              runAction(
                                { action: 'library_delete_favorite', favoriteId: fav.id },
                                'مورد دلخواه حذف شد.'
                              )
                            }
                            className="rounded-md border border-slate-200 p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                            aria-label="حذف مورد دلخواه"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
