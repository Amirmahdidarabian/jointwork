'use client';

import React, { useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  Upload,
  CheckCircle2,
  FileSpreadsheet,
  AlertTriangle,
  Cuboid,
  GitCompare,
  Calculator,
  Edit3,
  Plus,
  Archive,
  Compass,
  Scissors,
  Building2,
  FileText,
  Info,
} from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { BimThreeViewer } from '@/components/BimThreeViewer';
import { BimArchitecturalViews } from '@/components/BimArchitecturalViews';
import {
  EmptyState,
  ErrorBanner,
  PageHeader,
  PermissionDenied,
  ProjectSubNav,
} from '@/components/ui/JointworkPrimitives';
import { calculateStageAwareCostEstimate, compareBimVersions } from '@/lib/bim';
import { parseIfcInBrowserWithWebIfc, type LiveIfcMeshPayload } from '@/lib/webIfcClient';
import { formatMoney } from '@/lib/procurement';
import { formatJalaliShort, toPersianDigits } from '@/lib/jalali';
import type {
  BimElementQuantity,
  ConstructionStage,
  DisciplineKey,
  QuantitySourceType,
} from '@/lib/types';

const SOURCE_LABELS: Record<QuantitySourceType, { label: string; className: string }> = {
  ifc_model: { label: 'مدل IFC', className: 'bg-[#E6F6F3] text-[#0D7A72]' },
  geometry_derived: { label: 'محاسبه‌شده از هندسه', className: 'bg-sky-50 text-sky-700' },
  manual_correction: { label: 'اصلاح دستی', className: 'bg-amber-100 text-amber-900' },
};

const CHANGE_STATUS_LABELS: Record<string, { label: string; className: string }> = {
  quantity_changed: { label: 'تغییر متراژ', className: 'bg-[#E6F6F3] text-[#0D7A72]' },
  relocated: { label: 'جابجایی مکانی (متراژ برابر)', className: 'bg-amber-100 text-amber-900' },
  modified_both: { label: 'تغییر متراژ و موقعیت', className: 'bg-orange-100 text-orange-900' },
  added: { label: 'افزوده‌شده', className: 'bg-emerald-100 text-emerald-800' },
  removed: { label: 'حذف‌شده', className: 'bg-rose-100 text-rose-800' },
  unchanged: { label: 'بدون تغییر', className: 'bg-slate-100 text-slate-600' },
};

export default function ProjectBimPage() {
  const params = useParams<{ id: string }>();
  const projectId = params?.id || 'prj_aftab';
  const { state, getProject, can, apiFetch, refresh, showToast } = useJointwork();

  const [activeTab, setActiveTab] = useState<'viewer' | 'compare' | 'rates' | 'estimate'>('viewer');
  const [viewMode, setViewMode] = useState<'3d' | 'plan' | 'section' | 'elevation' | 'sheet'>('3d');
  const [currency, setCurrency] = useState<'IRT' | 'IRR'>('IRT');
  const [selectedVersionId, setSelectedVersionId] = useState<string>('');
  const [selectedGlobalId, setSelectedGlobalId] = useState<string | null>(null);

  // Live editable BIM elements keyed by active version + browser web-ifc meshes
  const [draftState, setDraftState] = useState<{
    versionKey: string;
    elements: BimElementQuantity[];
    undoStack: BimElementQuantity[][];
  } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [liveIfcMeshesByVersion, setLiveIfcMeshesByVersion] = useState<Record<string, LiveIfcMeshPayload[]>>({});

  // Upload BIM (IFC / Revit / ArchiCAD) form state
  const ifcInputRef = useRef<HTMLInputElement | null>(null);
  const [ifcFile, setIfcFile] = useState<File | null>(null);
  const [modelName, setModelName] = useState('مدل معماری');
  const [discipline, setDiscipline] = useState<DisciplineKey>('architecture');
  const [versionNote, setVersionNote] = useState('اصلاح دیوار راهرو');
  const [uploadStep, setUploadStep] = useState<1 | 2 | 3>(1);

  // Version compare state
  const [baselineId, setBaselineId] = useState<string>('');
  const [revisedId, setRevisedId] = useState<string>('');
  const [editingGlobalId, setEditingGlobalId] = useState<string | null>(null);
  const [manualValue, setManualValue] = useState<number>(0);
  const [manualReason, setManualReason] = useState<string>('');

  // Schedule of rates state
  const catalogInputRef = useRef<HTMLInputElement | null>(null);
  const [customCode, setCustomCode] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [customUnit, setCustomUnit] = useState('مترمربع');
  const [customRateToman, setCustomRateToman] = useState(500000);
  const [customScope, setCustomScope] = useState<'installed_work' | 'demolition' | 'reinstatement' | 'material_only'>('installed_work');
  const [mapElementGid, setMapElementGid] = useState('');
  const [mapRateItemId, setMapRateItemId] = useState('');

  // Cost estimate state
  const [stage, setStage] = useState<ConstructionStage>('installed');
  const [installedRatio, setInstalledRatio] = useState(0.5);
  const [linkedDecisionId, setLinkedDecisionId] = useState('dec_3');
  const [focusCorridorOnly, setFocusCorridorOnly] = useState(true);

  const [busy, setBusy] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  const project = getProject(projectId);
  const versions = useMemo(
    () =>
      (state?.bimVersions ?? [])
        .filter((v) => v.projectId === projectId)
        .sort((a, b) => b.versionNumber - a.versionNumber),
    [state?.bimVersions, projectId]
  );
  const catalogs = useMemo(
    () => (state?.rateCatalogs ?? []).filter((c) => c.projectId === projectId),
    [state?.rateCatalogs, projectId]
  );
  const mappings = useMemo(
    () => (state?.bimMappings ?? []).filter((m) => m.projectId === projectId),
    [state?.bimMappings, projectId]
  );
  const estimates = useMemo(
    () => (state?.costEstimates ?? []).filter((e) => e.projectId === projectId),
    [state?.costEstimates, projectId]
  );
  const decisions = useMemo(
    () => (state?.decisions ?? []).filter((d) => d.projectId === projectId),
    [state?.decisions, projectId]
  );

  const activeVersion = versions.find((v) => v.id === selectedVersionId) || versions[0] || null;
  const effectiveRevised = versions.find((v) => v.id === revisedId) || versions[0] || null;
  const effectiveBaseline =
    versions.find((v) => v.id === baselineId) ||
    versions.find((v) => v.id !== effectiveRevised?.id) ||
    versions[0] ||
    null;
  const activeCatalog = catalogs[0] || null;

  const comparisonRows = useMemo(() => {
    if (!effectiveBaseline || !effectiveRevised) return [];
    return compareBimVersions(effectiveBaseline, effectiveRevised);
  }, [effectiveBaseline, effectiveRevised]);

  const focusIds = useMemo(
    () => (focusCorridorOnly ? ['2O2Fr$t4X7Zf8NOew3FNr2'] : undefined),
    [focusCorridorOnly]
  );

  const preEstimatePreview = useMemo(() => {
    if (!activeCatalog || comparisonRows.length === 0) return null;
    return calculateStageAwareCostEstimate({
      comparisonRows,
      mappings,
      catalog: activeCatalog,
      stage: 'unstarted',
      focusGlobalIds: focusIds,
    });
  }, [activeCatalog, comparisonRows, mappings, focusIds]);

  const installedEstimatePreview = useMemo(() => {
    if (!activeCatalog || comparisonRows.length === 0) return null;
    return calculateStageAwareCostEstimate({
      comparisonRows,
      mappings,
      catalog: activeCatalog,
      stage: 'installed',
      focusGlobalIds: focusIds,
    });
  }, [activeCatalog, comparisonRows, mappings, focusIds]);

  const activeStagePreview = useMemo(() => {
    if (!activeCatalog || comparisonRows.length === 0) return null;
    return calculateStageAwareCostEstimate({
      comparisonRows,
      mappings,
      catalog: activeCatalog,
      stage,
      installedRatio,
      focusGlobalIds: focusIds,
    });
  }, [activeCatalog, comparisonRows, mappings, stage, installedRatio, focusIds]);

  const activeVersionKey = activeVersion ? `${activeVersion.id}:${activeVersion.elements.length}` : '';

  if (!state) return null;
  if (!project) return <PermissionDenied message="شما به این پروژه دسترسی ندارید." />;

  const canManageBim = can(projectId, 'manage_bim');
  const nextVersionNumber = (versions[0]?.versionNumber ?? 0) + 1;
  const activeDraft = draftState && draftState.versionKey === activeVersionKey ? draftState : null;
  const displayedElements = activeDraft ? activeDraft.elements : activeVersion?.elements ?? [];
  const undoStack = activeDraft ? activeDraft.undoStack : [];
  const isDirty = Boolean(activeDraft);

  const pushEdit = (nextElements: BimElementQuantity[]) => {
    setDraftState({
      versionKey: activeVersionKey,
      elements: nextElements,
      undoStack: [...undoStack.slice(-14), displayedElements],
    });
  };

  const handleUpdateElement = (
    globalId: string,
    updater: (el: BimElementQuantity) => BimElementQuantity
  ) => {
    const next = displayedElements.map((el) => (el.globalId === globalId ? updater(el) : el));
    pushEdit(next);
  };

  const handleAddElement = (newEl: BimElementQuantity) => {
    pushEdit([...displayedElements, newEl]);
    setSelectedGlobalId(newEl.globalId);
    showToast(`عنصر «${newEl.name}» به مدل اضافه شد. برای ثبت دائمی روی «ذخیره مدل ویرایش‌شده» کلیک کنید.`, 'info');
  };

  const handleDuplicateElement = (globalId: string) => {
    const src = displayedElements.find((e) => e.globalId === globalId);
    if (!src) return;
    const copy: BimElementQuantity = {
      ...src,
      globalId: `DUP_${Date.now().toString(36).toUpperCase()}`,
      expressId: Math.floor(2000 + Math.random() * 7000),
      name: `${src.name} (کپی)`,
      position: [
        Math.round((src.position[0] + 1) * 100) / 100,
        src.position[1],
        Math.round((src.position[2] + 0.5) * 100) / 100,
      ],
      dimensions: [...src.dimensions],
    };
    pushEdit([...displayedElements, copy]);
    setSelectedGlobalId(copy.globalId);
  };

  const handleDeleteElement = (globalId: string) => {
    if (displayedElements.length <= 1) {
      setPageError('حداقل یک عنصر باید در مدل BIM باقی بماند.');
      return;
    }
    const next = displayedElements.filter((e) => e.globalId !== globalId);
    pushEdit(next);
    setSelectedGlobalId(next[0]?.globalId ?? null);
  };

  const handleUndoEdit = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    const remaining = undoStack.slice(0, -1);
    if (remaining.length === 0) {
      setDraftState(null);
    } else {
      setDraftState({
        versionKey: activeVersionKey,
        elements: previous,
        undoStack: remaining,
      });
    }
  };

  const handleSaveEditedVersion = async () => {
    if (!activeVersion || displayedElements.length === 0) return;
    setSavingEdit(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/bim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_edited_version',
          projectId,
          baseVersionId: activeVersion.id,
          modelName: activeVersion.modelName,
          versionNote: `ویرایش در محیط BIM سه‌بعدی (بر مبنای نسخه ${activeVersion.versionNumber})`,
          elements: displayedElements,
        }),
      });
      const data = (await res.json()) as { bimVersion?: { id: string }; error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ذخیره نسخه ویرایش‌شده');
      setDraftState(null);
      if (data.bimVersion?.id) {
        setSelectedVersionId(data.bimVersion.id);
        setRevisedId(data.bimVersion.id);
      }
      await refresh();
      showToast('مدل ویرایش‌شده به عنوان نسخه جدید BIM ذخیره شد و در تمام نماها و مقایسه نسخه‌ها قابل استفاده است.');
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا در ذخیره مدل ویرایش‌شده');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleUploadIfc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ifcFile) {
      setPageError('ابتدا یک فایل معتبر IFC (.ifc)، Revit (.rvt/.rfa) یا ArchiCAD (.pln/.pla/.bimx) انتخاب کنید.');
      return;
    }
    setBusy(true);
    setPageError(null);
    setUploadStep(2);
    try {
      const fd = new FormData();
      fd.append('action', 'upload_ifc');
      fd.append('projectId', projectId);
      fd.append('modelName', modelName);
      fd.append('discipline', discipline);
      fd.append('versionNote', versionNote);
      fd.append('file', ifcFile);

      let parsedMeshes: LiveIfcMeshPayload[] | null = null;
      if (ifcFile.name.toLowerCase().endsWith('.ifc')) {
        try {
          const webIfcRes = await parseIfcInBrowserWithWebIfc(ifcFile);
          if (webIfcRes.elements.length > 0) {
            fd.append('clientElements', JSON.stringify(webIfcRes.elements));
            fd.append('schemaVersion', webIfcRes.schemaVersion);
          }
          if (webIfcRes.meshes.length > 0) {
            parsedMeshes = webIfcRes.meshes;
          }
        } catch {
          // Transparently fall back to server-side STEP parser
        }
      }

      const res = await apiFetch('/api/bim', { method: 'POST', body: fd });
      const data = (await res.json()) as { bimVersion?: { id: string; fileName: string }; error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در پردازش فایل BIM');
      setUploadStep(3);
      setIfcFile(null);
      if (data.bimVersion?.id) {
        if (parsedMeshes) {
          setLiveIfcMeshesByVersion((prev) => ({
            ...prev,
            [data.bimVersion!.id]: parsedMeshes!,
          }));
        }
        setSelectedVersionId(data.bimVersion.id);
        setRevisedId(data.bimVersion.id);
      }
      await refresh();
      showToast('فایل BIM با موفقیت بارگذاری، پردازش و در نماهای سه‌بعدی، پلان، مقطع، نما و شیت آماده شد.');
    } catch (err) {
      setUploadStep(1);
      setPageError(err instanceof Error ? err.message : 'خطای بارگذاری فایل BIM');
    } finally {
      setBusy(false);
    }
  };

  const handleManualCorrection = async () => {
    if (!effectiveRevised || !editingGlobalId) return;
    setBusy(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/bim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'manual_quantity_correction',
          projectId,
          versionId: effectiveRevised.id,
          globalId: editingGlobalId,
          correctedValue: Number(manualValue),
          reason: manualReason,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ثبت اصلاح دستی');
      setEditingGlobalId(null);
      setManualReason('');
      await refresh();
      showToast('اصلاح دستی متره با برچسب «اصلاح دستی» ثبت شد.');
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا در اصلاح دستی');
    } finally {
      setBusy(false);
    }
  };

  const handleImportCatalog = async (file: File) => {
    setBusy(true);
    setPageError(null);
    try {
      const fd = new FormData();
      fd.append('action', 'import_catalog');
      fd.append('projectId', projectId);
      fd.append('title', `فهرست‌بها واردشده (${file.name})`);
      fd.append('yearVersion', '۱۴۰۵');
      fd.append('file', file);
      const res = await apiFetch('/api/bim', { method: 'POST', body: fd });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ورود فایل فهرست‌بها');
      await refresh();
      showToast('فایل فهرست‌بها با موفقیت خوانده شد؛ لطفاً پیش‌نمایش را بررسی و تأیید کنید.');
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطای ورود فهرست‌بها');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCatalog = async (catalogId: string) => {
    setBusy(true);
    try {
      const res = await apiFetch('/api/bim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'confirm_catalog', projectId, catalogId }),
      });
      if (!res.ok) throw new Error('خطا در تأیید فهرست‌بها');
      await refresh();
      showToast('نسخه فهرست‌بها رسماً تأیید شد.');
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setBusy(false);
    }
  };

  const handleAddCustomRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCatalog) return;
    setBusy(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/bim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_custom_rate',
          projectId,
          catalogId: activeCatalog.id,
          code: customCode,
          description: customDesc,
          unit: customUnit,
          rateRial: Math.round(Number(customRateToman) * 10),
          scope: customScope,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در افزودن ردیف');
      setCustomCode('');
      setCustomDesc('');
      await refresh();
      showToast('ردیف مصوب خارج از فهرست به کاتالوگ اضافه شد.');
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMapping = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCatalog || !mapElementGid || !mapRateItemId) return;
    const el = effectiveRevised?.elements.find((x) => x.globalId === mapElementGid);
    setBusy(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/bim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_mapping',
          projectId,
          elementGlobalId: mapElementGid,
          elementName: el?.name || mapElementGid,
          modelUnit: el?.normalizedUnit || 'مترمربع',
          catalogId: activeCatalog.id,
          rateItemId: mapRateItemId,
        }),
      });
      const data = (await res.json()) as { mapping?: { unitConflict: boolean }; error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ذخیره تطبیق');
      await refresh();
      showToast(
        data.mapping?.unitConflict
          ? 'تطبیق ذخیره شد اما تعارض واحد بین مدل و فهرست‌بها هشدار داده شد.'
          : 'تطبیق عنصر مدل با ردیف فهرست‌بها تأیید شد.',
        data.mapping?.unitConflict ? 'info' : 'success'
      );
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEstimate = async (submitForApproval: boolean) => {
    if (!effectiveBaseline || !effectiveRevised || !activeCatalog) return;
    setBusy(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/bim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'calculate_cost_estimate',
          projectId,
          estimateId: estimates[0]?.id,
          decisionId: linkedDecisionId || undefined,
          baselineVersionId: effectiveBaseline.id,
          revisedVersionId: effectiveRevised.id,
          catalogId: activeCatalog.id,
          constructionStage: stage,
          installedRatio,
          focusGlobalIds: focusIds,
          submitForApproval,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ذخیره برآورد');
      await refresh();
      showToast(
        submitForApproval
          ? 'برآورد هزینه تغییر در نسخه جدید ثبت و به کارتابل بررسی و تأیید متصل شد.'
          : 'پیش‌نویس برآورد هزینه تغییر ذخیره شد.'
      );
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <ProjectSubNav projectId={projectId} />

      <PageHeader
        title={`نمایشگر BIM — ${project.title}`}
        badge={
          <span className="px-2.5 py-1 rounded-md bg-[#E6F6F3] text-[#0D7A72] text-xs font-semibold">
            {project.status === 'active' ? 'فعال' : 'در حال پیگیری'}
          </span>
        }
        subtitle="مشاهده و ویرایش سه‌بعدی IFC / Revit / ArchiCAD، پلان، مقطع، نما و شیت نقشه، مقایسه نسخه‌ها و برآورد هزینه تغییر"
        actions={
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setCurrency('IRT')}
                className={`px-2.5 py-1 rounded-md font-semibold ${
                  currency === 'IRT' ? 'bg-[#0E7C7B] text-white' : 'text-slate-600'
                }`}
              >
                تومان
              </button>
              <button
                type="button"
                onClick={() => setCurrency('IRR')}
                className={`px-2.5 py-1 rounded-md font-semibold ${
                  currency === 'IRR' ? 'bg-[#0E7C7B] text-white' : 'text-slate-600'
                }`}
              >
                ریال
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveTab('viewer');
                ifcInputRef.current?.click();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs sm:text-sm font-semibold hover:bg-[#0A6261]"
            >
              <Upload className="w-4 h-4" />
              <span>بارگذاری مدل (IFC / RVT / ArchiCAD)</span>
            </button>
          </div>
        }
      />

      {/* 4 BIM Tabs matching mockup */}
      <div className="flex items-center gap-6 overflow-x-auto border-b border-slate-200 mb-5">
        {[
          { key: 'viewer', label: 'مدل و بارگذاری IFC', icon: Cuboid },
          { key: 'compare', label: 'مقایسه نسخه‌ها و متره', icon: GitCompare },
          { key: 'rates', label: 'فهرست‌بها', icon: FileSpreadsheet },
          { key: 'estimate', label: 'برآورد هزینه تغییر', icon: Calculator },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key as typeof activeTab)}
              className={`pb-3 text-sm font-semibold border-b-2 whitespace-nowrap flex items-center gap-2 transition-colors ${
                active
                  ? 'border-[#0E7C7B] text-[#0E7C7B]'
                  : 'border-transparent text-slate-600 hover:text-[#0F2537]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {pageError && (
        <div className="mb-4">
          <ErrorBanner message={pageError} />
        </div>
      )}

      {/* TAB 1: مدل و بارگذاری IFC / Revit / ArchiCAD */}
      {activeTab === 'viewer' && (
        <div className="space-y-5">
          {activeVersion ? (
            <div className="space-y-3">
              {/* Architectural View Switcher: 3D | Plan | Section | Elevation | Sheet */}
              <div className="bg-white border border-slate-200 rounded-xl p-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: '3d', label: 'نمای سه‌بعدی (3D View)', icon: Cuboid },
                      { id: 'plan', label: 'پلان معماری (Plan)', icon: Compass },
                      { id: 'section', label: 'مقطع (Section)', icon: Scissors },
                      { id: 'elevation', label: 'نما (Elevation)', icon: Building2 },
                      { id: 'sheet', label: 'شیت نقشه (Sheet View)', icon: FileText },
                    ] as const
                  ).map((vw) => {
                    const Icon = vw.icon;
                    const active = viewMode === vw.id;
                    return (
                      <button
                        key={vw.id}
                        type="button"
                        onClick={() => setViewMode(vw.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                          active
                            ? 'bg-[#0E7C7B] text-white shadow-sm'
                            : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{vw.label}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="text-[11px] text-slate-500 px-2 flex items-center gap-2">
                  <span>{toPersianDigits(displayedElements.length)} عنصر فعال</span>
                  {isDirty && (
                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">
                      دارای تغییرات ذخیره‌نشده
                    </span>
                  )}
                </div>
              </div>

              {activeVersion.importNotice && (
                <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs text-sky-900 flex items-start gap-2">
                  <Info className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                  <span>{activeVersion.importNotice}</span>
                </div>
              )}

              {viewMode === '3d' ? (
                <BimThreeViewer
                  version={activeVersion}
                  elements={displayedElements}
                  baselineVersion={
                    effectiveBaseline && effectiveBaseline.id !== activeVersion.id
                      ? effectiveBaseline
                      : undefined
                  }
                  liveIfcMeshes={liveIfcMeshesByVersion[activeVersion.id] ?? null}
                  selectedGlobalId={selectedGlobalId}
                  canEdit={canManageBim}
                  isDirty={isDirty}
                  canUndo={undoStack.length > 0}
                  savingEdit={savingEdit}
                  onSelectElement={(el) => setSelectedGlobalId(el.globalId)}
                  onUpdateElement={handleUpdateElement}
                  onAddElement={handleAddElement}
                  onDuplicateElement={handleDuplicateElement}
                  onDeleteElement={handleDeleteElement}
                  onUndo={handleUndoEdit}
                  onSaveEditedVersion={() => void handleSaveEditedVersion()}
                />
              ) : (
                <BimArchitecturalViews
                  mode={viewMode}
                  projectName={project.title}
                  version={activeVersion}
                  elements={displayedElements}
                  selectedGlobalId={selectedGlobalId}
                  onSelectElement={(el) => setSelectedGlobalId(el.globalId)}
                />
              )}
            </div>
          ) : (
            <EmptyState title="هنوز مدل BIM برای این پروژه بارگذاری نشده است" />
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Right: Multi-Format BIM Upload Form */}
            <form
              onSubmit={handleUploadIfc}
              className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#0F2537]">
                  بارگذاری فایل مدل BIM (IFC / Revit / ArchiCAD)
                </h2>
                <span className="text-[11px] text-slate-500">
                  موتور پردازش: {state.integrations.ifcWorkerConfigured ? 'IfcOpenShell Worker + web-ifc WASM' : 'web-ifc WASM محلی + مبدل Revit/ArchiCAD'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">نام مدل</label>
                  <input
                    value={modelName}
                    onChange={(e) => setModelName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">رشته</label>
                  <select
                    value={discipline}
                    onChange={(e) => setDiscipline(e.target.value as DisciplineKey)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="architecture">معماری</option>
                    <option value="civil">سازه و عمران</option>
                    <option value="mep">تأسیسات مکانیکی</option>
                    <option value="electrical">تأسیسات برقی</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">شماره نسخه بعدی</label>
                  <input
                    readOnly
                    value={toPersianDigits(nextVersionNumber)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">توضیح نسخه</label>
                  <input
                    value={versionNote}
                    onChange={(e) => setVersionNote(e.target.value)}
                    placeholder="مثلاً: خروجی Revit معماری طبقه همکف"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) {
                    setIfcFile(f);
                    setUploadStep(1);
                  }
                }}
                className="rounded-xl border-2 border-dashed border-[#0E7C7B]/50 bg-[#E6F6F3]/40 p-5 text-center space-y-2"
              >
                <Upload className="w-7 h-7 text-[#0E7C7B] mx-auto" />
                <div className="text-sm font-bold text-[#0F2537]">
                  انتخاب فایل IFC، Revit (.rvt / .rfa) یا ArchiCAD (.pln / .pla / .bimx)
                </div>
                <p className="text-xs text-slate-500">
                  پس از بارگذاری، مدل در نمای سه‌بعدی، پلان معماری، مقطع، نما و شیت نقشه آماده نمایش و ویرایش می‌شود
                </p>
                <div className="flex items-center justify-center gap-2 text-[11px] font-mono text-slate-600" dir="ltr">
                  <span className="px-2 py-0.5 rounded bg-white border border-slate-200">.ifc</span>
                  <span className="px-2 py-0.5 rounded bg-white border border-slate-200">.rvt / .rfa</span>
                  <span className="px-2 py-0.5 rounded bg-white border border-slate-200">.pln / .pla / .bpn / .bimx</span>
                </div>
                <input
                  ref={ifcInputRef}
                  type="file"
                  accept=".ifc,.rvt,.rfa,.pln,.pla,.bpn,.bimx"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setIfcFile(f);
                    setUploadStep(1);
                  }}
                />
                <button
                  type="button"
                  disabled={!canManageBim}
                  onClick={() => ifcInputRef.current?.click()}
                  className="px-4 py-1.5 rounded-lg border border-[#0E7C7B] bg-white text-[#0E7C7B] text-xs font-semibold hover:bg-[#E6F6F3]"
                >
                  انتخاب فایل مدل
                </button>
              </div>

              {ifcFile && (
                <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                  <span className="font-mono text-slate-700" dir="ltr">{ifcFile.name}</span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E6F6F3] text-[#0D7A72] font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    آماده بارگذاری
                  </span>
                </div>
              )}

              <button
                type="submit"
                disabled={busy || !canManageBim || !ifcFile}
                className="w-full py-2.5 rounded-xl bg-[#0E7C7B] text-white text-sm font-bold hover:bg-[#0A6261] disabled:opacity-50"
              >
                {busy ? 'در حال پردازش و استخراج نماهای BIM...' : 'بارگذاری، پردازش و تولید نماها'}
              </button>
            </form>

            {/* Left: آخرین نسخه‌ها + مراحل پردازش */}
            <div className="lg:col-span-4 space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-[#0F2537]">آخرین نسخه‌ها</h3>
                <div className="space-y-2">
                  {versions.map((v) => {
                    const isSelected = activeVersion?.id === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => setSelectedVersionId(v.id)}
                        className={`w-full text-right rounded-xl px-3.5 py-2.5 border transition-colors flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'bg-[#E6F6F3] border-[#99DDD6] text-[#0B5D56]'
                            : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold flex items-center gap-1.5">
                            {v.status === 'archived' ? (
                              <Archive className="w-3.5 h-3.5 text-slate-400" />
                            ) : (
                              <Cuboid className="w-3.5 h-3.5 text-[#0E7C7B]" />
                            )}
                            <span>
                              نسخه {toPersianDigits(v.versionNumber)} ·{' '}
                              {v.status === 'ready' ? 'آماده نمایش' : 'بایگانی‌شده'}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            {v.versionNote} ({toPersianDigits(v.elements.length)} عنصر)
                          </div>
                        </div>
                        <span className="text-[10px] text-slate-500 tabular-nums shrink-0">
                          {formatJalaliShort(v.uploadedAt)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-[#0F2537]">مراحل پردازش</h3>
                <div className="flex items-center justify-between text-center text-xs">
                  {[
                    { step: 1, label: 'بارگذاری' },
                    { step: 2, label: 'پردازش مدل' },
                    { step: 3, label: 'آماده نمایش' },
                  ].map((s, idx) => (
                    <React.Fragment key={s.step}>
                      <div className="flex flex-col items-center gap-1.5">
                        <div
                          className={`w-8 h-8 rounded-full flex items-center justify-center font-bold border-2 ${
                            uploadStep >= s.step
                              ? 'border-[#0E7C7B] bg-[#E6F6F3] text-[#0E7C7B]'
                              : 'border-slate-300 text-slate-400'
                          }`}
                        >
                          {toPersianDigits(s.step)}
                        </div>
                        <span className={uploadStep >= s.step ? 'font-semibold text-[#0F2537]' : 'text-slate-400'}>
                          {s.label}
                        </span>
                      </div>
                      {idx < 2 && <div className="flex-1 h-0.5 bg-slate-200 mx-1 -mt-5" />}
                    </React.Fragment>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: مقایسه نسخه‌ها و متره */}
      {activeTab === 'compare' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-700">نسخه مبنا:</span>
              <select
                value={effectiveBaseline?.id || ''}
                onChange={(e) => setBaselineId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    نسخه {toPersianDigits(v.versionNumber)} — {v.versionNote}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-700">نسخه جدید (مقایسه):</span>
              <select
                value={effectiveRevised?.id || ''}
                onChange={(e) => setRevisedId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                {versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    نسخه {toPersianDigits(v.versionNumber)} — {v.versionNote}
                  </option>
                ))}
              </select>
            </div>
            <div className="text-[11px] text-slate-500 mr-auto">
              تطبیق بر اساس شناسه پایدار <span className="font-mono" dir="ltr">GlobalId</span> و بررسی هم‌زمان تغییر موقعیت مکانی (حتی با اختلاف متراژ صفر)
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-4 font-semibold">عنصر / GlobalId</th>
                    <th className="py-3 px-3 font-semibold">وضعیت تغییر</th>
                    <th className="py-3 px-3 font-semibold">قبل (نسخه مبنا)</th>
                    <th className="py-3 px-3 font-semibold">بعد (نسخه جدید)</th>
                    <th className="py-3 px-3 font-semibold">اختلاف متره / جابجایی</th>
                    <th className="py-3 px-3 font-semibold">منبع متره</th>
                    <th className="py-3 px-3 font-semibold">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {comparisonRows.map((row) => {
                    const stMeta = CHANGE_STATUS_LABELS[row.status] || CHANGE_STATUS_LABELS.unchanged;
                    const srcMeta = SOURCE_LABELS[row.source];
                    return (
                      <tr key={row.key} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-bold text-[#0F2537] flex items-center gap-1.5">
                            <span>{row.name}</span>
                            {row.uncertainMatch && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px]">
                                تطبیق نامطمئن
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono" dir="ltr">
                            {row.ifcType} · {row.globalId}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${stMeta.className}`}>
                            {stMeta.label}
                          </span>
                        </td>
                        <td className="py-3 px-3 tabular-nums">
                          {row.beforeValue !== null ? `${toPersianDigits(row.beforeValue)} ${row.unit}` : '—'}
                        </td>
                        <td className="py-3 px-3 tabular-nums font-bold text-[#0F2537]">
                          {row.afterValue !== null ? `${toPersianDigits(row.afterValue)} ${row.unit}` : '—'}
                        </td>
                        <td className="py-3 px-3 tabular-nums">
                          <div className={row.deltaValue !== 0 ? 'font-bold text-[#0D7A72]' : 'text-slate-500'}>
                            {row.deltaValue > 0 ? `+${toPersianDigits(row.deltaValue)}` : toPersianDigits(row.deltaValue)}{' '}
                            {row.unit}
                          </div>
                          {row.displacementMeters > 0 && (
                            <div className="text-[11px] font-semibold text-amber-800">
                              جابجایی مکانی: {toPersianDigits(row.displacementMeters)} متر
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${srcMeta.className}`}>
                            {srcMeta.label}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          {canManageBim && row.afterValue !== null && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingGlobalId(row.globalId);
                                setManualValue(row.afterValue ?? 0);
                                setManualReason('');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-[11px] font-medium"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>اصلاح دستی</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {editingGlobalId && (
            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 space-y-3">
              <div className="text-xs font-bold text-amber-950">
                ثبت اصلاح دستی متره (با حفظ سابقه و برچسب «اصلاح دستی»)
              </div>
              <div className="flex flex-wrap gap-3 items-end">
                <div>
                  <label className="block text-[11px] text-slate-700 mb-1">مقدار اصلاح‌شده</label>
                  <input
                    type="number"
                    step="0.1"
                    value={manualValue}
                    onChange={(e) => setManualValue(Number(e.target.value))}
                    className="w-32 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="flex-1 min-w-[220px]">
                  <label className="block text-[11px] text-slate-700 mb-1">دلیل اصلاح دستی (الزامی)</label>
                  <input
                    value={manualReason}
                    onChange={(e) => setManualReason(e.target.value)}
                    placeholder="مثلاً: برداشت مستقیم متراژ خالص پس از کسر بازشو در کارگاه"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  />
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleManualCorrection()}
                  className="px-4 py-1.5 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261]"
                >
                  ثبت اصلاح
                </button>
                <button
                  type="button"
                  onClick={() => setEditingGlobalId(null)}
                  className="px-3 py-1.5 rounded-lg text-xs text-slate-600 hover:bg-slate-200"
                >
                  انصراف
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: فهرست‌بها */}
      {activeTab === 'rates' && (
        <div className="space-y-5">
          {/* Upload Official XLSX/CSV Schedule of Rates */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-[#0F2537]">
                  {activeCatalog ? activeCatalog.title : 'فهرست‌بها پروژه'}
                </h2>
                {activeCatalog?.isSampleData && (
                  <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-bold">
                    داده نمونه (قابل جایگزینی با فایل رسمی XLSX/CSV)
                  </span>
                )}
                {activeCatalog && (
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                      activeCatalog.status === 'confirmed'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    {activeCatalog.status === 'confirmed' ? 'نسخه تأییدشده' : 'در انتظار تأیید پیش‌نمایش'}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                فایل رسمی اکسل (XLSX) یا CSV فهرست‌بها را با ستون‌های «کد، شرح، واحد، نرخ به ریال، نوع عملیات، رشته» بارگذاری کنید.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={catalogInputRef}
                type="file"
                accept=".xlsx,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleImportCatalog(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={!canManageBim || busy}
                onClick={() => catalogInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261]"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>بارگذاری فایل XLSX / CSV</span>
              </button>
              {activeCatalog && activeCatalog.status === 'pending_confirmation' && canManageBim && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmCatalog(activeCatalog.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>تأیید رسمی فهرست‌بها</span>
                </button>
              )}
            </div>
          </div>

          {activeCatalog && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Rate Rows Table */}
              <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between text-xs">
                  <span className="font-bold text-[#0F2537]">
                    ردیف‌های فهرست‌بها ({toPersianDigits(activeCatalog.items.length)} ردیف)
                  </span>
                  <span className="text-slate-500">
                    ارقام پایه در سرور به ریال دقیق ذخیره می‌شوند
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">کد ردیف</th>
                        <th className="py-2.5 px-3 font-semibold">شرح عملیات</th>
                        <th className="py-2.5 px-3 font-semibold">واحد</th>
                        <th className="py-2.5 px-3 font-semibold">نرخ ({currency === 'IRT' ? 'تومان' : 'ریال'})</th>
                        <th className="py-2.5 px-3 font-semibold">نوع</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeCatalog.items.map((item) => (
                        <tr key={item.id}>
                          <td className="py-2.5 px-3 font-mono font-bold text-[#0F2537]">{item.code}</td>
                          <td className="py-2.5 px-3 text-slate-700">
                            <span>{item.description}</span>
                            {item.isCustomApproved && (
                              <span className="mr-1.5 px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px]">
                                ردیف مصوب خارج از فهرست
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">{item.unit}</td>
                          <td className="py-2.5 px-3 font-bold tabular-nums text-[#0D7A72]">
                            {formatMoney(item.rateRial, currency)}
                          </td>
                          <td className="py-2.5 px-3 text-[11px] text-slate-500">
                            {item.scope === 'demolition'
                              ? 'تخریب'
                              : item.scope === 'reinstatement'
                                ? 'ترمیم و نازک‌کاری'
                                : item.scope === 'material_only'
                                  ? 'خرید مصالح'
                                  : 'اجرای کار'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Right Column: Element-to-Rate Mapping + Custom Approved Rate */}
              <div className="lg:col-span-4 space-y-4">
                <form
                  onSubmit={handleSaveMapping}
                  className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
                >
                  <h3 className="text-xs font-bold text-[#0F2537]">تطبیق عنصر مدل با ردیف فهرست‌بها</h3>
                  <select
                    required
                    value={mapElementGid}
                    onChange={(e) => setMapElementGid(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="">انتخاب عنصر BIM...</option>
                    {(effectiveRevised?.elements ?? []).map((el) => (
                      <option key={el.globalId} value={el.globalId}>
                        {el.name} ({el.normalizedUnit})
                      </option>
                    ))}
                  </select>
                  <select
                    required
                    value={mapRateItemId}
                    onChange={(e) => setMapRateItemId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="">انتخاب ردیف فهرست‌بها...</option>
                    {activeCatalog.items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.code} — {it.description} ({it.unit})
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={busy || !canManageBim}
                    className="w-full py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261]"
                  >
                    تأیید و ذخیره تطبیق
                  </button>
                  <div className="space-y-1.5 pt-2 border-t border-slate-100">
                    {mappings.map((mp) => {
                      const rate = activeCatalog.items.find((i) => i.id === mp.rateItemId);
                      return (
                        <div
                          key={mp.id}
                          className={`text-[11px] rounded-lg px-2.5 py-2 border ${
                            mp.unitConflict
                              ? 'bg-rose-50 border-rose-200 text-rose-800'
                              : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                        >
                          <div className="font-semibold">{mp.elementName} ← {rate?.code || '—'}</div>
                          <div className="text-[10px]">
                            واحد مدل: {mp.modelUnit} · {mp.unitConflict ? 'تعارض واحد!' : 'تأییدشده'}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </form>

                <form
                  onSubmit={handleAddCustomRate}
                  className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5"
                >
                  <h3 className="text-xs font-bold text-[#0F2537] flex items-center gap-1.5">
                    <Plus className="w-4 h-4 text-[#0E7C7B]" />
                    <span>افزودن ردیف مصوب خارج از فهرست</span>
                  </h3>
                  <input
                    required
                    value={customCode}
                    onChange={(e) => setCustomCode(e.target.value)}
                    placeholder="کد ردیف (مثلاً ۹۹۰۱۰۱)"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <input
                    required
                    value={customDesc}
                    onChange={(e) => setCustomDesc(e.target.value)}
                    placeholder="شرح عملیات مصوب"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      value={customUnit}
                      onChange={(e) => setCustomUnit(e.target.value)}
                      placeholder="واحد"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="number"
                      min={1}
                      value={customRateToman}
                      onChange={(e) => setCustomRateToman(Number(e.target.value))}
                      placeholder="نرخ (تومان)"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <select
                    value={customScope}
                    onChange={(e) => setCustomScope(e.target.value as typeof customScope)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="installed_work">اجرای کار</option>
                    <option value="demolition">تخریب</option>
                    <option value="reinstatement">ترمیم سطح</option>
                    <option value="material_only">خرید مصالح</option>
                  </select>
                  <button
                    type="submit"
                    disabled={busy || !canManageBim}
                    className="w-full py-2 rounded-lg bg-slate-800 text-white text-xs font-semibold hover:bg-slate-900"
                  >
                    ثبت ردیف مصوب
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: برآورد هزینه تغییر */}
      {activeTab === 'estimate' && (
        <div className="space-y-5">
          {/* Controls & Stage Selector */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#0F2537] flex items-center gap-2">
                  <span>برآورد هزینه تغییر متناسب با وضعیت اجرا</span>
                  {activeCatalog?.isSampleData && (
                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-bold">
                      مبالغ نمونه
                    </span>
                  )}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  متصل به درخواست تغییر، نسخه مبنا و جدید IFC و فهرست‌بها — با تفکیک دقیق وضعیت «پیش از اجرا»، «در حال اجرا» و «اجرا شده»
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <label className="text-slate-600 font-medium">درخواست تغییر مرتبط:</label>
                <select
                  value={linkedDecisionId}
                  onChange={(e) => setLinkedDecisionId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  {decisions.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Stage Selector Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                {
                  key: 'unstarted' as ConstructionStage,
                  title: 'پیش از اجرا',
                  desc: 'فقط اختلاف متراژ افزوده یا حذف‌شده (بدون هزینه تخریب)',
                },
                {
                  key: 'in_progress' as ConstructionStage,
                  title: 'در حال اجرا',
                  desc: 'تفکیک بخش اجراشده (نیازمند اصلاح) از بخش باقی‌مانده',
                },
                {
                  key: 'installed' as ConstructionStage,
                  title: 'اجرا شده (پس از اجرا)',
                  desc: 'تخریب کامل، اجرای مجدد و ترمیم سطوح پیرامون در ردیف‌های مجزا',
                },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setStage(opt.key)}
                  className={`text-right rounded-xl p-3.5 border transition-colors ${
                    stage === opt.key
                      ? 'border-[#0E7C7B] bg-[#E6F6F3] text-[#0B5D56]'
                      : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100 text-slate-700'
                  }`}
                >
                  <div className="text-xs font-bold">{opt.title}</div>
                  <div className="text-[11px] opacity-80 mt-0.5">{opt.desc}</div>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={focusCorridorOnly}
                  onChange={(e) => setFocusCorridorOnly(e.target.checked)}
                />
                <span>تمرکز روی تغییر دیوار راهرو (۱۲ ← ۱۵ مترمربع) مطابق پرونده تغییر ۰۱۳</span>
              </label>

              {stage === 'in_progress' && (
                <div className="flex items-center gap-2 text-xs">
                  <span>درصد اجرای فعلی پیش از تغییر:</span>
                  <input
                    type="range"
                    min={10}
                    max={90}
                    step={10}
                    value={Math.round(installedRatio * 100)}
                    onChange={(e) => setInstalledRatio(Number(e.target.value) / 100)}
                  />
                  <span className="font-bold tabular-nums">{toPersianDigits(Math.round(installedRatio * 100))}٪</span>
                </div>
              )}
            </div>
          </div>

          {/* Side-by-Side Comparison: پیش از اجرا vs پس از اجرا */}
          {preEstimatePreview && installedEstimatePreview && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-slate-500">برآورد در حالت «پیش از اجرا»</div>
                  <div className="text-xl font-extrabold text-[#0D7A72] tabular-nums mt-1">
                    {formatMoney(preEstimatePreview.netCostRial, currency)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {toPersianDigits(preEstimatePreview.lines.length)} ردیف (فقط اختلاف متراژ جدید)
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-[#E6F6F3] text-[#0D7A72] text-xs font-semibold">
                  کم‌هزینه‌ترین حالت
                </span>
              </div>

              <div className="bg-white border border-amber-300 rounded-xl p-5 flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-amber-900">برآورد در حالت «پس از اجرا (اجرا شده)»</div>
                  <div className="text-xl font-extrabold text-amber-900 tabular-nums mt-1">
                    {formatMoney(installedEstimatePreview.netCostRial, currency)}
                  </div>
                  <div className="text-[11px] text-amber-800 mt-1">
                    {toPersianDigits(installedEstimatePreview.lines.length)} ردیف (تخریب + اجرای مجدد + ترمیم سطح)
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-xs font-semibold">
                  تفاوت: +{formatMoney(installedEstimatePreview.netCostRial - preEstimatePreview.netCostRial, currency)}
                </span>
              </div>
            </div>
          )}

          {/* Detailed Breakdown Table for Active Stage */}
          {activeStagePreview && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#0F2537]">
                    ریز برآورد هزینه — وضعیت انتخابی:{' '}
                    <span className="text-[#0E7C7B]">
                      {stage === 'unstarted' ? 'پیش از اجرا' : stage === 'in_progress' ? 'در حال اجرا' : 'اجرا شده'}
                    </span>
                  </h3>
                </div>
                <div className="text-sm font-extrabold text-[#0F2537] tabular-nums">
                  جمع خالص تغییر: {formatMoney(activeStagePreview.netCostRial, currency)}
                </div>
              </div>

              {activeStagePreview.unresolvedItems.length > 0 && (
                <div className="px-5 py-3 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700" />
                    <span>موارد ناقص نیازمند تطبیق (عددسازی انجام نشده است):</span>
                  </div>
                  {activeStagePreview.unresolvedItems.map((u, idx) => (
                    <div key={idx}>• {u}</div>
                  ))}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">شرح عملیات و فرض محاسبه</th>
                      <th className="py-2.5 px-3 font-semibold">کد فهرست‌بها</th>
                      <th className="py-2.5 px-3 font-semibold">مقدار و واحد</th>
                      <th className="py-2.5 px-3 font-semibold">بهای واحد</th>
                      <th className="py-2.5 px-4 font-semibold">مبلغ کل</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeStagePreview.lines.map((line) => (
                      <tr key={line.id}>
                        <td className="py-3 px-4">
                          <div className="font-bold text-[#0F2537]">{line.operation}</div>
                          <div className="text-[11px] text-slate-500 mt-0.5">{line.assumption}</div>
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-700">{line.rateCode}</td>
                        <td className="py-3 px-3 tabular-nums font-semibold">
                          {toPersianDigits(line.quantity)} {line.unit}
                        </td>
                        <td className="py-3 px-3 tabular-nums">
                          {formatMoney(line.unitRateRial, currency)}
                        </td>
                        <td className="py-3 px-4 tabular-nums font-bold text-[#0D7A72]">
                          {formatMoney(line.amountRial, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-500">
                  نسخه‌های قبلی برآورد برای بررسی و مقایسه تاریخی حفظ می‌شوند.
                </div>
                {canManageBim && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSaveEstimate(false)}
                      className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-100"
                    >
                      ذخیره پیش‌نویس
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSaveEstimate(true)}
                      className="px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-bold hover:bg-[#0A6261]"
                    >
                      ارسال برای بررسی و تأیید
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
