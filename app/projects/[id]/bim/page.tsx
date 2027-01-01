'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import BuildingDesign from '@/components/BuildingDesign';
import { useParams } from 'next/navigation';
import {
  CheckCircle2,
  FileSpreadsheet,
  AlertTriangle,
  Cuboid,
  GitCompare,
  Calculator,
  Edit3,
  Plus,
  Compass,
  Scissors,
  Building2,
  FileText,
  FilePlus2,
  FolderOpen,
  Save,
  Table2,
} from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import {
  BimThreeViewer,
  type PetPaletteAction,
  type SketchUpSectionState,
} from '@/components/BimThreeViewer';
import { BimArchitecturalViews } from '@/components/BimArchitecturalViews';
import {
  BimBottomStatusBar,
  BimInfoBox,
  BimKeyboardController,
  BimLeftToolboxRail,
  BimQuickCommandStrip,
  BimRightNavigatorDock,
  BimShortcutsModal,
  BimTopMenuBar,
} from '@/components/BimWorkbenchChrome';
import { BimElementLibraryModal } from '@/components/BimElementLibraryModal';
import { BimCoordinatesModal } from '@/components/BimCoordinatesModal';
import {
  BimToolSettingsModal,
  type BimToolDefaultValues,
} from '@/components/BimToolSettingsModal';
import {
  CompositeConstructionModal,
  StorySettingsModal,
} from '@/components/BimConstructionModals';
import {
  ImportBimModal,
  InteractiveScheduleView,
  NewBimProjectModal,
} from '@/components/BimWorkstationModals';
import {
  EmptyState,
  ErrorBanner,
  PermissionDenied,
  ProjectSubNav,
} from '@/components/ui/JointworkPrimitives';
import {
  calculateFullModelBoq,
  calculateStageAwareCostEstimate,
  compareBimVersions,
} from '@/lib/bim';
import { areUnitsEquivalent } from '@/lib/units';
import {
  DEFAULT_CONSTRUCTION_COMPOSITES,
  createSlabFromCorners,
  getCompositeTotalThicknessM,
  reconcileStories,
  updateStoryAndShiftElements,
  type ArchiCadToolId,
  type GeometryMethod,
  type ReferenceLineMode,
  type SnapOptions,
} from '@/lib/bimCad';
import type { BimCommandContext, BimCommandId } from '@/lib/bimCommands';
import {
  createDefaultCoordinateSystem,
  type CoordinateFrameId,
  type DisplayLengthUnit,
  type UserTemporaryOrigin,
  type Vec3,
} from '@/lib/bimCoordinates';
import {
  createDefaultBimLibrary,
  isLayerLockedForElement,
  type BimElementType,
  type BimSavedView,
  type BimToolFavorite,
} from '@/lib/bimLibrary';
import { parseIfcInBrowserWithWebIfc, type LiveIfcMeshPayload } from '@/lib/webIfcClient';
import { formatMoney } from '@/lib/procurement';
import { toPersianDigits } from '@/lib/jalali';
import type {
  BimElementQuantity,
  BimImportValidationReport,
  BimModelVersion,
  BimStoryLevel,
  ConstructionComposite,
  ConstructionStage,
  DisciplineKey,
  QuantitySourceType,
} from '@/lib/types';

const SOURCE_LABELS: Record<QuantitySourceType, { label: string; className: string }> = {
  ifc_model: { label: 'مدل IFC', className: 'bg-[#E6F6F3] text-[#0D7A72]' },
  geometry_derived: { label: 'محاسبه‌شده از هندسه', className: 'bg-sky-50 text-sky-700' },
  manual_correction: { label: 'اصلاح دستی', className: 'bg-amber-100 text-amber-900' },
  missing_or_invalid: { label: 'مقدار نامعتبر / ناموجود', className: 'bg-rose-100 text-rose-800' },
};

const CHANGE_STATUS_LABELS: Record<string, { label: string; className: string }> = {
  quantity_changed: { label: 'تغییر متراژ', className: 'bg-[#E6F6F3] text-[#0D7A72]' },
  relocated: { label: 'جابجایی مکانی (متراژ برابر)', className: 'bg-amber-100 text-amber-900' },
  modified_both: { label: 'تغییر متراژ و موقعیت', className: 'bg-orange-100 text-orange-900' },
  added: { label: 'افزوده‌شده', className: 'bg-emerald-100 text-emerald-800' },
  removed: { label: 'حذف‌شده', className: 'bg-rose-100 text-rose-800' },
  unchanged: { label: 'بدون تغییر', className: 'bg-slate-100 text-slate-600' },
};

let savedCompactScrollY = 0;
let duplicateElementSeq = 1;

export default function ProjectBimPage() {
  const params = useParams<{ id: string }>();
  const projectId = params?.id || '';
  const { state, getProject, can, apiFetch, refresh, showToast } = useJointwork();

  type Tab = 'design' | 'viewer' | 'compare' | 'rates' | 'estimate';
  const [chosenTab, setActiveTab] = useState<Tab | null>(() => {
    if (typeof window === 'undefined') return null;
    const sp = new URLSearchParams(window.location.search);
    return sp.get('tab') === 'design' && !sp.has('versionId') ? 'design' : null;
  });
  const [editorImportId, setEditorImportId] = useState('');
  const [designLoaded, setDesignLoaded] = useState(false);
  const [expandedWorkbench, setExpandedWorkbench] = useState<boolean>(false);
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState<boolean>(false);

  const [viewMode, setViewMode] = useState<'3d' | 'plan' | 'section' | 'elevation' | 'sheet' | 'schedule'>('3d');
  const [currency, setCurrency] = useState<'IRT' | 'IRR'>('IRT');
  const [selectedVersionId, setSelectedVersionId] = useState<string>('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selectedGlobalId = selectedIds[0] ?? null;

  // Live editable BIM elements + stories keyed by active version (with Undo + Redo)
  const [draftState, setDraftState] = useState<{
    versionKey: string;
    elements: BimElementQuantity[];
    stories: BimStoryLevel[];
    undoStack: Array<{ elements: BimElementQuantity[]; stories: BimStoryLevel[] }>;
    redoStack: Array<{ elements: BimElementQuantity[]; stories: BimStoryLevel[] }>;
  } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [liveIfcMeshesByVersion, setLiveIfcMeshesByVersion] = useState<Record<string, LiveIfcMeshPayload[]>>({});
  const [lastUploadError, setLastUploadError] = useState<{
    error: string;
    report?: BimImportValidationReport;
  } | null>(null);

  // ArchiCAD Composites, Element Library, Coordinates & Drafting Workspace State
  const [composites, setComposites] = useState<ConstructionComposite[]>(
    () => DEFAULT_CONSTRUCTION_COMPOSITES.map((c) => ({ ...c, layers: c.layers.map((l) => ({ ...l })) }))
  );
  const [activeTool, setActiveTool] = useState<ArchiCadToolId>('select');
  const [geometryMethod, setGeometryMethod] = useState<GeometryMethod>('chained');
  const [activeCompositeId, setActiveCompositeId] = useState<string>('EXT_W30');
  const [activeLayerId, setActiveLayerId] = useState<string>('lyr_wall_ext');
  const [activeLayerName, setActiveLayerName] = useState<string>('معماری - دیوار خارجی');
  const [activeTypeId, setActiveTypeId] = useState<string>('type_wall_ext30');
  const [drawThickness, setDrawThickness] = useState<number>(0.3);
  const [drawHeight, setDrawHeight] = useState<number>(2.95);
  const [baseOffset, setBaseOffset] = useState<number>(0);
  const [referenceLine, setReferenceLine] = useState<ReferenceLineMode>('center');
  const [snapOptions, setSnapOptions] = useState<SnapOptions>({
    snapGrid: true,
    gridStep: 0.25,
    snapElements: true,
    snapAngles: true,
    snapDivisions: true,
    toleranceMeters: 0.35,
  });
  const [traceEnabled, setTraceEnabled] = useState<boolean>(true);
  const [detailLevel, setDetailLevel] = useState<'detail' | 'schematic'>('detail');
  const [wireframeMode, setWireframeMode] = useState<boolean>(false);
  const [sectionPlane, setSectionPlane] = useState<SketchUpSectionState>({
    active: false,
    visible: true,
    axis: 'y',
    offset: 2.2,
    reversed: false,
  });
  const [activeStorey, setActiveStorey] = useState<string>('');
  const [storeyBaseY, setStoreyBaseY] = useState<number>(0);
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const [hiddenLayerIdsByView, setHiddenLayerIdsByView] = useState<Record<string, string[]>>({});
  const [isolatedIds, setIsolatedIds] = useState<string[] | null>(null);
  const [showToolbox, setShowToolbox] = useState<boolean>(true);
  const [showNavigator, setShowNavigator] = useState<boolean>(true);
  const [navWidthPx, setNavWidthPx] = useState<number>(296);
  const [fitNonce, setFitNonce] = useState<number>(0);
  const [fitSelectionNonce, setFitSelectionNonce] = useState<number>(0);

  // Coordinate Frames & Viewport Pick State
  const [activeFrame, setActiveFrame] = useState<CoordinateFrameId>('project');
  const [displayUnit, setDisplayUnit] = useState<DisplayLengthUnit>('m');
  const [userTempOrigin, setUserTempOrigin] = useState<UserTemporaryOrigin>({
    active: false,
    internalAnchor: [0, 0, 0],
    rotationDeg: 0,
  });
  const [coordinatePickSlot, setCoordinatePickSlot] = useState<
    'project_zero' | 'survey_anchor' | 'survey_second' | 'user_temp' | null
  >(null);
  const [pickedInternalPoint, setPickedInternalPoint] = useState<Vec3 | null>(null);
  const [pickedPointLabel, setPickedPointLabel] = useState<string>('');

  // Modals
  const [storyModalOpen, setStoryModalOpen] = useState<boolean>(false);
  const [compositeModalOpen, setCompositeModalOpen] = useState<boolean>(false);
  const [compositeModalId, setCompositeModalId] = useState<string>('EXT_W30');
  const [newModelModalOpen, setNewModelModalOpen] = useState<boolean>(false);
  const [importModalOpen, setImportModalOpen] = useState<boolean>(false);
  const [importModalInitialTab, setImportModalInitialTab] = useState<'versions' | 'upload'>('versions');
  const [libraryModalOpen, setLibraryModalOpen] = useState<boolean>(false);
  const [coordsModalOpen, setCoordsModalOpen] = useState<boolean>(false);
  const [toolSettingsOpen, setToolSettingsOpen] = useState<boolean>(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState<boolean>(false);

  const [cursorCoords, setCursorCoords] = useState<{
    x: number;
    y: number;
    z: number;
    snapLabel: string;
  }>({ x: 0, y: 0, z: 0, snapLabel: 'آماده' });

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

  // Cost estimate state — default to ALL elements so newly constructed walls always appear
  const [stage, setStage] = useState<ConstructionStage>('installed');
  const [installedRatio, setInstalledRatio] = useState(0.5);
  const [linkedDecisionId, setLinkedDecisionId] = useState('dec_3');
  const [focusCorridorOnly, setFocusCorridorOnly] = useState(false);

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

  const activeTab = chosenTab ?? 'design';

  const openedLink = useRef('');
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const version = versions.find(v => v.id === params.get('versionId'));
    const element = params.get('elementId');
    if (!element || !version || !version.elements.some(e => e.globalId === element) || openedLink.current === window.location.href) return;
    openedLink.current = window.location.href;
    setActiveTab('viewer');
    setSelectedVersionId(version.id);
    setSelectedIds([element]);
    setIsolatedIds([element]);
  }, [versions]);
  const activeVersion = versions.find((v) => v.id === selectedVersionId) || versions[0] || null;
  // A BIM revision number is per discipline. Match the actual file revision instead.
  const sourceRevision = state?.files.find(file =>
    file.projectId === projectId && file.id === activeVersion?.fileId
  )?.versions.find(v => v.fileName === activeVersion?.fileName && v.uploadedAt === activeVersion.uploadedAt);
  const restoreUrl =
    activeVersion?.fileId &&
    sourceRevision &&
    sourceRevision.fileName.toLowerCase().endsWith('.ifc')
      ? '/api/files/' + encodeURIComponent(activeVersion.fileId) + '?version=' + sourceRevision.version
      : null;
  const restoreId = activeVersion?.id;
  const [restoreFailure, setRestoreFailure] = useState('');
  useEffect(() => {
    if (activeTab !== 'viewer' || !restoreId || !restoreUrl || liveIfcMeshesByVersion[restoreId]) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      const response = await apiFetch(restoreUrl, { signal });
      if (!response.ok) throw new Error('IFC unavailable');
      const blob = await response.blob();
      if (signal.aborted) return;
      const { meshes } = await parseIfcInBrowserWithWebIfc(new File([blob], 'building-design.ifc'));
      if (!meshes.length) throw new Error('Missing IFC meshes');
      if (!signal.aborted) {
        setRestoreFailure(prev => (prev === restoreId ? '' : prev));
        setLiveIfcMeshesByVersion(prev => ({ ...prev, [restoreId]: meshes }));
      }
    })().catch(() => { if (!signal.aborted) setRestoreFailure(restoreId); });
    return () => controller.abort();
  }, [activeTab, restoreId, restoreUrl, apiFetch, liveIfcMeshesByVersion]);

  const activeVersionKey = activeVersion ? `${activeVersion.id}:${activeVersion.elements.length}` : '';
  const activeDraft = draftState && draftState.versionKey === activeVersionKey ? draftState : null;
  const displayedElements = useMemo(
    () => (activeDraft ? activeDraft.elements : activeVersion?.elements ?? []),
    [activeDraft, activeVersion]
  );
  const displayedStories = useMemo(
    () =>
      activeDraft
        ? activeDraft.stories
        : reconcileStories(activeVersion?.elements ?? [], activeVersion?.stories),
    [activeDraft, activeVersion]
  );
  const undoStack = useMemo(() => (activeDraft ? activeDraft.undoStack : []), [activeDraft]);
  const redoStack = useMemo(() => (activeDraft ? activeDraft.redoStack : []), [activeDraft]);
  const isDirty = Boolean(activeDraft);

  const projectLibrary = useMemo(
    () => state?.bimLibraries?.[projectId] || createDefaultBimLibrary(projectId),
    [state?.bimLibraries, projectId]
  );
  const projectCoords = useMemo(
    () => state?.bimCoordinateSystems?.[projectId] || createDefaultCoordinateSystem(projectId),
    [state?.bimCoordinateSystems, projectId]
  );

  const selectedElements = useMemo(() => {
    const idSet = new Set(selectedIds);
    return displayedElements.filter((el) => idSet.has(el.globalId));
  }, [displayedElements, selectedIds]);

  const currentViewHiddenLayerIds = useMemo(
    () => hiddenLayerIdsByView[viewMode] ?? [],
    [hiddenLayerIdsByView, viewMode]
  );

  const handleExpandWorkbench = useCallback(() => {
    savedCompactScrollY = typeof window !== 'undefined' ? window.scrollY : 0;
    setExpandedWorkbench(true);
  }, []);

  const handleCollapseWorkbench = useCallback(() => {
    setExpandedWorkbench(false);
    setCoordinatePickSlot(null);
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    if (typeof window !== 'undefined') {
      requestAnimationFrame(() => {
        window.scrollTo({ top: savedCompactScrollY });
      });
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsBrowserFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const effectiveRevised =
    versions.find((v) => v.id === revisedId) || activeVersion || versions[0] || null;
  const effectiveBaseline =
    versions.find((v) => v.id === baselineId) ||
    versions.find((v) => v.id !== effectiveRevised?.id) ||
    versions[0] ||
    null;
  const activeCatalog = catalogs[0] || null;

  // Merge live unsaved edits into the revised snapshot so newly drawn walls show immediately in Compare & Cost Estimate
  const effectiveRevisedLive = useMemo<BimModelVersion | null>(() => {
    if (!effectiveRevised) return null;
    if (isDirty && activeVersion && effectiveRevised.id === activeVersion.id) {
      return {
        ...effectiveRevised,
        elements: displayedElements,
        stories: displayedStories,
      };
    }
    return effectiveRevised;
  }, [effectiveRevised, isDirty, activeVersion, displayedElements, displayedStories]);

  const effectiveBaselineForDiff = useMemo<BimModelVersion | null>(() => {
    if (!effectiveRevisedLive) return null;
    if (
      isDirty &&
      activeVersion &&
      effectiveRevisedLive.id === activeVersion.id &&
      (!baselineId || baselineId === activeVersion.id)
    ) {
      return activeVersion;
    }
    return effectiveBaseline;
  }, [effectiveRevisedLive, isDirty, activeVersion, baselineId, effectiveBaseline]);

  const comparisonRows = useMemo(() => {
    if (!effectiveBaselineForDiff || !effectiveRevisedLive) return [];
    return compareBimVersions(effectiveBaselineForDiff, effectiveRevisedLive);
  }, [effectiveBaselineForDiff, effectiveRevisedLive]);

  const fullModelBoq = useMemo(
    () => calculateFullModelBoq(displayedElements, mappings, activeCatalog),
    [displayedElements, mappings, activeCatalog]
  );

  const savedElementIdSet = useMemo(
    () => new Set((activeVersion?.elements ?? []).map((e) => e.globalId)),
    [activeVersion]
  );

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

  if (!state) return null;
  if (!project) return <PermissionDenied message="شما به این پروژه دسترسی ندارید." />;

  const canManageBim = can(projectId, 'manage_bim');
  const nextVersionNumber = (versions[0]?.versionNumber ?? 0) + 1;

  const activeComposite =
    composites.find((c) => c.id === activeCompositeId) || composites[0] || DEFAULT_CONSTRUCTION_COMPOSITES[0];

  const effectiveActiveStoryObj =
    displayedStories.find((s) => s.name === activeStorey) || displayedStories[0];
  const effectiveActiveStorey = effectiveActiveStoryObj?.name || 'طبقه همکف';
  const effectiveStoreyBaseY = effectiveActiveStoryObj?.elevation ?? storeyBaseY;

  const setSelectedGlobalId = (gid: string | null) => {
    setSelectedIds(gid ? [gid] : []);
  };

  const handleSelectElementFromViewport = (el: BimElementQuantity, additive?: boolean) => {
    if (additive) {
      setSelectedIds((prev) =>
        prev.includes(el.globalId)
          ? prev.filter((id) => id !== el.globalId)
          : [...prev, el.globalId]
      );
    } else {
      setSelectedIds([el.globalId]);
    }
  };

  const pushEdit = (nextElements: BimElementQuantity[], nextStories?: BimStoryLevel[]) => {
    setDraftState({
      versionKey: activeVersionKey,
      elements: nextElements,
      stories: nextStories ?? displayedStories,
      undoStack: [
        ...undoStack.slice(-24),
        { elements: displayedElements, stories: displayedStories },
      ],
      redoStack: [],
    });
  };

  const guardElementMutation = (el: BimElementQuantity): boolean => {
    if (!canManageBim) {
      showToast('نقش شما فقط‌خواندنی است و اجازه ویرایش مدل را ندارید.', 'error');
      return false;
    }
    if (el.originKind === 'ifc_reference') {
      showToast('این المان مرجع IFC (فقط‌خواندنی) است و قابل ویرایش نیست.', 'error');
      return false;
    }
    const lock = isLayerLockedForElement(el, projectLibrary.layers);
    if (lock.locked) {
      showToast(lock.reason || 'لایه این المان قفل است و قابل ویرایش نیست.', 'error');
      return false;
    }
    return true;
  };

  const handleUpdateElement = (
    globalId: string,
    updater: (el: BimElementQuantity) => BimElementQuantity
  ) => {
    const target = displayedElements.find((e) => e.globalId === globalId);
    if (!target || !guardElementMutation(target)) return;
    const next = displayedElements.map((el) => (el.globalId === globalId ? updater(el) : el));
    pushEdit(next);
  };

  const handleAddElement = (newEl: BimElementQuantity) => {
    if (!canManageBim) {
      showToast('نقش شما فقط‌خواندنی است.', 'error');
      return;
    }
    const enriched: BimElementQuantity = {
      ...newEl,
      layerId: newEl.layerId || activeLayerId,
      layerName: newEl.layerName || activeLayerName,
      typeId: newEl.typeId || activeTypeId || undefined,
      typeRevisionPolicy: newEl.typeRevisionPolicy || 'follow_type',
      originKind: 'native',
    };
    const lock = isLayerLockedForElement(enriched, projectLibrary.layers);
    if (lock.locked) {
      showToast(lock.reason || 'لایه انتخاب‌شده قفل است؛ ابتدا لایه را باز کنید یا لایه دیگری برگزینید.', 'error');
      return;
    }
    pushEdit([...displayedElements, enriched]);
    setSelectedIds([enriched.globalId]);
    showToast(`المان «${enriched.name}» اضافه و در متره زنده لحاظ شد.`, 'info');
  };

  const handleAddElements = (newEls: BimElementQuantity[]) => {
    if (newEls.length === 0) return;
    if (!canManageBim) {
      showToast('نقش شما فقط‌خواندنی است.', 'error');
      return;
    }
    const enriched = newEls.map((el) => ({
      ...el,
      layerId: el.layerId || activeLayerId,
      layerName: el.layerName || activeLayerName,
      typeId: el.typeId || activeTypeId || undefined,
      typeRevisionPolicy: el.typeRevisionPolicy || ('follow_type' as const),
      originKind: 'native' as const,
    }));
    const lock = isLayerLockedForElement(enriched[0], projectLibrary.layers);
    if (lock.locked) {
      showToast(lock.reason || 'لایه انتخاب‌شده قفل است.', 'error');
      return;
    }
    pushEdit([...displayedElements, ...enriched]);
    setSelectedIds([enriched[enriched.length - 1].globalId]);
    showToast(
      `${toPersianDigits(enriched.length)} المان با ساختار «${activeComposite.code}» ترسیم و در متره زنده ثبت شد.`,
      'info'
    );
  };

  const handleDuplicateElement = (globalId: string) => {
    const src = displayedElements.find((e) => e.globalId === globalId);
    if (!src || !guardElementMutation(src)) return;
    const seq = duplicateElementSeq++;
    const copy: BimElementQuantity = {
      ...src,
      globalId: `DUP_${src.globalId.slice(0, 12)}_${seq}`,
      expressId: 2000 + seq,
      name: `${src.name} (کپی)`,
      position: [
        Math.round((src.position[0] + 1) * 100) / 100,
        src.position[1],
        Math.round((src.position[2] + 0.5) * 100) / 100,
      ],
      dimensions: [...src.dimensions],
      originKind: 'native',
    };
    pushEdit([...displayedElements, copy]);
    setSelectedIds([copy.globalId]);
  };

  const handleDeleteElement = (globalId: string) => {
    const target = displayedElements.find((e) => e.globalId === globalId);
    if (!target || !guardElementMutation(target)) return;
    const next = displayedElements.filter((e) => e.globalId !== globalId);
    pushEdit(next);
    setSelectedIds((prev) => prev.filter((id) => id !== globalId));
  };

  const handleDeleteSelected = () => {
    if (selectedElements.length === 0) return;
    for (const el of selectedElements) {
      if (!guardElementMutation(el)) return;
    }
    const delSet = new Set(selectedIds);
    const next = displayedElements.filter((e) => !delSet.has(e.globalId));
    pushEdit(next);
    setSelectedIds([]);
  };

  const handlePetPaletteAction = (action: PetPaletteAction, elementId: string) => {
    const target = displayedElements.find((e) => e.globalId === elementId);
    if (!target) return;
    if (action === 'duplicate') {
      handleDuplicateElement(elementId);
      return;
    }
    if (action === 'delete') {
      handleDeleteElement(elementId);
      return;
    }
    if (!guardElementMutation(target)) return;

    if (action === 'move') {
      handleUpdateElement(elementId, (el) => ({
        ...el,
        position: [
          Math.round((el.position[0] + 1.0) * 1000) / 1000,
          el.position[1],
          el.position[2],
        ],
      }));
      showToast('المان ۱.۰ متر جابه‌جا شد.', 'info');
    } else if (action === 'offset') {
      handleUpdateElement(elementId, (el) => ({
        ...el,
        position: [
          el.position[0],
          el.position[1],
          Math.round((el.position[2] + 0.5) * 1000) / 1000,
        ],
      }));
      showToast('آفست ۰.۵ متری روی المان اعمال شد.', 'info');
    } else if (action === 'rotate') {
      handleUpdateElement(elementId, (el) => ({
        ...el,
        rotationY: ((el.rotationY ?? 0) + Math.PI / 2) % (Math.PI * 2),
      }));
      showToast('المان ۹۰ درجه دوران یافت.', 'info');
    } else if (action === 'stretch') {
      handleUpdateElement(elementId, (el) => {
        const nextLen = Math.round((el.dimensions[0] + 0.5) * 1000) / 1000;
        const nextDims: [number, number, number] = [nextLen, el.dimensions[1], el.dimensions[2]];
        const area = Math.round(nextLen * el.dimensions[1] * 100) / 100;
        const vol = Math.round(nextLen * el.dimensions[1] * el.dimensions[2] * 1000) / 1000;
        const nextVal = el.normalizedUnit === 'مترمکعب' ? vol : el.normalizedUnit === 'مترطول' ? nextLen : area;
        return {
          ...el,
          dimensions: nextDims,
          value: nextVal,
          geometryDerivedValue: nextVal,
        };
      });
      showToast('طول المان ۰.۵ متر کشیده شد و متره به‌روزرسانی گردید.', 'info');
    }
  };

  const handleUndoEdit = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    const remaining = undoStack.slice(0, -1);
    setDraftState({
      versionKey: activeVersionKey,
      elements: previous.elements,
      stories: previous.stories,
      undoStack: remaining,
      redoStack: [
        ...redoStack.slice(-24),
        { elements: displayedElements, stories: displayedStories },
      ],
    });
  };

  const handleRedoEdit = () => {
    if (redoStack.length === 0) return;
    const nextSnap = redoStack[redoStack.length - 1];
    const remaining = redoStack.slice(0, -1);
    setDraftState({
      versionKey: activeVersionKey,
      elements: nextSnap.elements,
      stories: nextSnap.stories,
      undoStack: [
        ...undoStack.slice(-24),
        { elements: displayedElements, stories: displayedStories },
      ],
      redoStack: remaining,
    });
  };

  const handleSelectComposite = (compId: string) => {
    setActiveCompositeId(compId);
    const comp = composites.find((c) => c.id === compId);
    if (comp) {
      setDrawThickness(getCompositeTotalThicknessM(comp));
      setActiveLayerName(comp.defaultLayerName);
    }
  };

  const handleApplyTypeToTool = (typeDef: BimElementType, favorite?: BimToolFavorite) => {
    setActiveTypeId(typeDef.id);
    if (typeDef.category === 'wall' || typeDef.category === 'beam' || typeDef.category === 'column' || typeDef.category === 'slab') {
      setActiveTool(typeDef.category);
    }
    if (typeDef.defaultParams.thicknessM) setDrawThickness(typeDef.defaultParams.thicknessM);
    if (typeDef.defaultParams.widthM && typeDef.category !== 'wall') setDrawThickness(typeDef.defaultParams.widthM);
    if (typeDef.defaultParams.heightM) setDrawHeight(typeDef.defaultParams.heightM);
    if (favorite?.defaults.baseOffsetM !== undefined) setBaseOffset(favorite.defaults.baseOffsetM);
    if (favorite?.defaults.referenceLine) setReferenceLine(favorite.defaults.referenceLine);
    if (favorite?.defaults.geometryMethod) setGeometryMethod(favorite.defaults.geometryMethod);
    const layer = projectLibrary.layers.find((l) => l.id === typeDef.defaultLayerId);
    if (layer) {
      setActiveLayerId(layer.id);
      setActiveLayerName(layer.name);
    }
    if (typeDef.compositeId) {
      setActiveCompositeId(typeDef.compositeId);
    }
  };

  const handleSelectTool = (tool: ArchiCadToolId) => {
    setActiveTool(tool);
    if (tool === 'section') {
      setSectionPlane((prev) => ({
        ...prev,
        active: !prev.active,
        visible: true,
      }));
      setViewMode('3d');
      return;
    }
    const isDesignTool =
      tool === 'wall' ||
      tool === 'column' ||
      tool === 'beam' ||
      tool === 'slab' ||
      tool === 'roof' ||
      tool === 'door' ||
      tool === 'window';
    if (
      isDesignTool &&
      (viewMode === 'section' || viewMode === 'elevation' || viewMode === 'sheet' || viewMode === 'schedule')
    ) {
      setViewMode('plan');
    }
    const preferredComp =
      tool === 'wall'
        ? composites.find((c) => c.category === 'wall_ext' || c.category === 'wall_int')
        : tool === 'column'
          ? composites.find((c) => c.category === 'column')
          : tool === 'beam'
            ? composites.find((c) => c.category === 'beam')
            : tool === 'slab'
              ? composites.find((c) => c.category === 'slab')
              : tool === 'roof'
                ? composites.find((c) => c.category === 'roof')
                : tool === 'door'
                  ? composites.find((c) => c.category === 'door')
                  : tool === 'window'
                    ? composites.find((c) => c.category === 'window')
                    : null;

    if (preferredComp) {
      setActiveCompositeId(preferredComp.id);
      setDrawThickness(getCompositeTotalThicknessM(preferredComp));
      setActiveLayerName(preferredComp.defaultLayerName);
      if (tool === 'wall' || tool === 'column') {
        const storyH = effectiveActiveStoryObj?.heightToNext ?? 3.2;
        setDrawHeight(Math.max(2.2, Math.round((storyH - 0.25) * 100) / 100));
      } else if (tool === 'beam') {
        setDrawHeight(0.35);
      } else if (tool === 'door') {
        setDrawHeight(2.1);
      } else if (tool === 'window') {
        setDrawHeight(1.4);
      }
    }
  };

  const handleToggleLayerVisibilityForCurrentView = (layerId: string) => {
    setHiddenLayerIdsByView((prev) => {
      const cur = prev[viewMode] ?? [];
      const next = cur.includes(layerId) ? cur.filter((id) => id !== layerId) : [...cur, layerId];
      return { ...prev, [viewMode]: next };
    });
  };

  const handleToggleLayerLockServer = async (layerId: string, locked: boolean) => {
    if (!canManageBim) return;
    try {
      const res = await apiFetch('/api/bim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'library_toggle_layer_lock', projectId, layerId, locked }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در تغییر قفل لایه');
      await refresh();
      showToast(locked ? 'لایه قفل شد (تغییرات روی این لایه در سرور مسدود می‌شود).' : 'قفل لایه باز شد.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'خطا در قفل لایه', 'error');
    }
  };

  const handleSaveCurrentView = async (name: string) => {
    if (!canManageBim) return;
    try {
      const res = await apiFetch('/api/bim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'library_save_view',
          projectId,
          name,
          viewMode,
          storey: effectiveActiveStorey,
          hiddenLayerIds: currentViewHiddenLayerIds,
          coordinateFrame: activeFrame,
          displayUnit,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ذخیره نما');
      await refresh();
      showToast(`نمای «${name}» در View Map ذخیره شد.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'خطا در ذخیره نما', 'error');
    }
  };

  const handleDeleteSavedView = async (viewId: string) => {
    if (!canManageBim) return;
    try {
      const res = await apiFetch('/api/bim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'library_delete_view', projectId, viewId }),
      });
      if (res.ok) {
        await refresh();
        showToast('نما از View Map حذف شد.', 'info');
      }
    } catch {
      // ignore
    }
  };

  const handleApplySavedView = (sv: BimSavedView) => {
    setViewMode(sv.viewMode);
    if (sv.activeStorey) {
      const st = displayedStories.find((s) => s.name === sv.activeStorey);
      if (st) {
        setActiveStorey(st.name);
        setStoreyBaseY(st.elevation);
      }
    }
    setHiddenLayerIdsByView((prev) => ({ ...prev, [sv.viewMode]: [...sv.hiddenLayerIds] }));
    showToast(`نمای «${sv.name}» اعمال شد.`, 'info');
  };

  const handleToggleBrowserFullscreen = () => {
    if (typeof document === 'undefined') return;
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => {
        showToast('مرورگر اجازه حالت تمام‌صفحه را نداد.', 'info');
      });
    } else {
      void document.exitFullscreen?.().catch(() => {});
    }
  };

  const handleExportBoqCsv = () => {
    const header = ['GlobalId', 'Name', 'IfcType', 'Storey', 'Layer', 'Quantity', 'Unit', 'Source'];
    const rows = displayedElements.map((el) => [
      el.globalId,
      `"${el.name.replace(/"/g, '""')}"`,
      el.ifcType,
      `"${el.storey}"`,
      `"${el.layerName || ''}"`,
      String(el.value),
      el.normalizedUnit,
      el.source,
    ]);
    const csv = '\uFEFF' + [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jointwork-boq-${projectId}-v${activeVersion?.versionNumber ?? 1}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('خروجی CSV متره با موفقیت دانلود شد.');
  };

  const handleCreateNewModel = async (payload: {
    modelName: string;
    elements: BimElementQuantity[];
    stories: BimStoryLevel[];
    openInView: 'plan' | '3d';
    extCompositeId: string;
  }) => {
    setBusy(true);
    setPageError(null);
    const firstStory = payload.stories[0];
    const applyWorkspaceState = () => {
      setHiddenIds([]);
      setSelectedGlobalId(payload.elements[0]?.globalId ?? null);
      if (firstStory) {
        setActiveStorey(firstStory.name);
        setStoreyBaseY(firstStory.elevation);
        setDrawHeight(Math.max(2.2, Math.round((firstStory.heightToNext - 0.25) * 100) / 100));
      }
      handleSelectComposite(payload.extCompositeId);
      setViewMode(payload.openInView);
      setActiveTab('viewer');
      setActiveTool(payload.elements.length === 0 ? 'wall' : 'select');
      setGeometryMethod(payload.elements.length === 0 ? 'rectangle' : 'chained');
      setFitNonce((n) => n + 1);
      setNewModelModalOpen(false);
    };

    try {
      const res = await apiFetch('/api/bim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_blank_model',
          projectId,
          modelName: payload.modelName,
          versionNote:
            payload.elements.length === 0
              ? 'پروژه جدید خالی (شروع طراحی از صفر)'
              : `پروژه جدید (${toPersianDigits(payload.elements.length)} عنصر پایه)`,
          elements: payload.elements,
          stories: payload.stories,
        }),
      });
      const data = (await res.json()) as { bimVersion?: { id: string }; error?: string };
      if (!res.ok) {
        // Fallback to local blank draft if user lacks server write role
        pushEdit(payload.elements, payload.stories);
        applyWorkspaceState();
        showToast(`Viewport جدید «${payload.modelName}» به صورت محلی آماده ترسیم شد.`, 'info');
        return;
      }
      setDraftState(null);
      if (data.bimVersion?.id) {
        setSelectedVersionId(data.bimVersion.id);
        setBaselineId(data.bimVersion.id);
        setRevisedId(data.bimVersion.id);
      }
      applyWorkspaceState();
      await refresh();
      showToast(
        payload.elements.length === 0
          ? `Viewport خالی «${payload.modelName}» ایجاد شد — ابزار دیوار برای ترسیم آماده است.`
          : `پروژه جدید «${payload.modelName}» ایجاد و در Viewport باز شد.`
      );
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا در ساخت Viewport جدید');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateStory = (
    storyId: string,
    patch: Partial<Pick<BimStoryLevel, 'name' | 'elevation' | 'heightToNext' | 'visible'>>
  ) => {
    const res = updateStoryAndShiftElements(displayedStories, displayedElements, storyId, patch);
    pushEdit(res.elements, res.stories);
    const updatedTarget = res.stories.find((s) => s.id === storyId);
    if (updatedTarget && effectiveActiveStoryObj?.id === storyId) {
      setActiveStorey(updatedTarget.name);
      setStoreyBaseY(updatedTarget.elevation);
      if (patch.heightToNext !== undefined) {
        setDrawHeight(Math.max(2.0, Math.round((updatedTarget.heightToNext - 0.25) * 100) / 100));
      }
    }
  };

  const handleToggleStoryVisible = (storyId: string) => {
    const target = displayedStories.find((s) => s.id === storyId);
    if (!target) return;
    handleUpdateStory(storyId, { visible: !target.visible });
  };

  const handleInsertStory = (position: 'above' | 'below') => {
    const sorted = [...displayedStories].sort((a, b) => a.elevation - b.elevation);
    const floorComp = composites.find((c) => c.id === 'SLB_F32') || composites[0];
    const slabThickness = getCompositeTotalThicknessM(floorComp);

    let newStory: BimStoryLevel;
    let nextStories: BimStoryLevel[];
    if (position === 'above') {
      const top = sorted[sorted.length - 1];
      const elev = top ? Math.round((top.elevation + top.heightToNext) * 100) / 100 : 0;
      const idx = (top?.index ?? -1) + 1;
      newStory = {
        id: `st_${Date.now().toString(36)}`,
        index: idx,
        name: `طبقه ${toPersianDigits(idx)}`,
        elevation: elev,
        heightToNext: 3.2,
        visible: true,
      };
      nextStories = [...sorted, newStory];
    } else {
      const bottom = sorted[0];
      const elev = bottom ? Math.round((bottom.elevation - 3.2) * 100) / 100 : -3.2;
      const idx = (bottom?.index ?? 0) - 1;
      newStory = {
        id: `st_${Date.now().toString(36)}`,
        index: idx,
        name: idx < 0 ? `زیرزمین ${toPersianDigits(Math.abs(idx))}` : `طبقه ${toPersianDigits(idx)}`,
        elevation: elev,
        heightToNext: 3.2,
        visible: true,
      };
      nextStories = [newStory, ...sorted];
    }

    const newSlab = createSlabFromCorners([-5.5, -4.0], [5.5, 4.0], {
      name: `دال کف ${newStory.name}`,
      storey: newStory.name,
      storeyBaseY: newStory.elevation,
      thickness: slabThickness,
      compositeId: floorComp.id,
      layerName: floorComp.defaultLayerName,
      typeCode: floorComp.code,
      material: floorComp.layers.find((l) => l.role === 'core')?.name || 'بتن مسلح C25',
      psets: { isExternal: false, loadBearing: true, fireRating: floorComp.fireRating, reference: floorComp.code },
    });

    pushEdit(newSlab ? [...displayedElements, newSlab] : displayedElements, nextStories);
    setActiveStorey(newStory.name);
    setStoreyBaseY(newStory.elevation);
    if (newSlab) setSelectedGlobalId(newSlab.globalId);
    showToast(`تراز جدید «${newStory.name}» در ارتفاع ${newStory.elevation >= 0 ? '+' : ''}${toPersianDigits(newStory.elevation)} متر اضافه شد.`);
  };

  const handleDeleteStory = (storyId: string) => {
    if (displayedStories.length <= 1) return;
    const target = displayedStories.find((s) => s.id === storyId);
    if (!target) return;
    const nextStories = displayedStories.filter((s) => s.id !== storyId);
    const remainingElements = displayedElements.filter((el) => el.storey !== target.name);
    pushEdit(remainingElements, nextStories);
    if (effectiveActiveStoryObj?.id === storyId && nextStories[0]) {
      setActiveStorey(nextStories[0].name);
      setStoreyBaseY(nextStories[0].elevation);
    }
    showToast(`طبقه «${target.name}» حذف شد.`, 'info');
  };

  const handleSaveComposite = (updated: ConstructionComposite) => {
    setComposites((prev) => {
      const exists = prev.some((c) => c.id === updated.id);
      return exists ? prev.map((c) => (c.id === updated.id ? updated : c)) : [...prev, updated];
    });
    const nextThk = getCompositeTotalThicknessM(updated);
    if (updated.id === activeCompositeId) {
      setDrawThickness(nextThk);
    }
    const affected = displayedElements.some((el) => el.compositeId === updated.id);
    if (affected) {
      const nextEls = displayedElements.map((el) => {
        if (el.compositeId !== updated.id) return el;
        const isHorizontal = /slab|roof/i.test(el.ifcType);
        const dims: [number, number, number] = isHorizontal
          ? [el.dimensions[0], nextThk, el.dimensions[2]]
          : [el.dimensions[0], el.dimensions[1], nextThk];
        return { ...el, dimensions: dims, typeCode: updated.code };
      });
      pushEdit(nextEls);
    }
  };

  const handleSaveEditedVersion = async () => {
    if (!activeVersion) return;
    setSavingEdit(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/bim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: displayedElements.length === 0 ? 'create_blank_model' : 'save_edited_version',
          projectId,
          baseVersionId: activeVersion.id,
          modelName: activeVersion.modelName,
          versionNote: `ویرایش اجرایی BIM (بر مبنای نسخه ${activeVersion.versionNumber})`,
          elements: displayedElements,
          stories: displayedStories,
        }),
      });
      const data = (await res.json()) as { bimVersion?: { id: string }; error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ذخیره نسخه ویرایش‌شده');
      setDraftState(null);
      if (data.bimVersion?.id) {
        setBaselineId(activeVersion.id);
        setSelectedVersionId(data.bimVersion.id);
        setRevisedId(data.bimVersion.id);
      }
      await refresh();
      showToast('مدل ویرایش‌شده همراه با تراز طبقات و متره دیوارها به عنوان نسخه جدید BIM ذخیره شد.');
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا در ذخیره مدل ویرایش‌شده');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleAttachSheetFile = async (file: File, targetVersionId?: string) => {
    const vid = targetVersionId || activeVersion?.id;
    if (!vid) return false;
    setBusy(true);
    setPageError(null);
    try {
      const fd = new FormData();
      fd.append('action', 'attach_bim_sheet');
      fd.append('projectId', projectId);
      fd.append('versionId', vid);
      fd.append('file', file);
      const res = await apiFetch('/api/bim', { method: 'POST', body: fd });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در پیوست شیت');
      await refresh();
      showToast(`شیت «${file.name}» با موفقیت به مدل لینک شد.`);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در پیوست شیت';
      setPageError(msg);
      showToast(msg, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleApplySheetsManifestFile = async (file: File, targetVersionId?: string) => {
    const vid = targetVersionId || activeVersion?.id;
    if (!vid) return false;
    setBusy(true);
    setPageError(null);
    try {
      const manifestJson = await file.text();
      const res = await apiFetch('/api/bim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'apply_sheets_manifest',
          projectId,
          versionId: vid,
          manifestJson,
        }),
      });
      const data = (await res.json()) as { linkedCount?: number; error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در خواندن sheets.json');
      await refresh();
      showToast(`${toPersianDigits(data.linkedCount ?? 0)} شیت از فایل sheets.json ثبت شد.`);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در اعمال sheets.json';
      setPageError(msg);
      showToast(msg, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSheet = async (sheetId: string) => {
    if (!activeVersion) return;
    setBusy(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/bim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'delete_bim_sheet',
          projectId,
          versionId: activeVersion.id,
          sheetId,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در حذف شیت');
      await refresh();
      showToast('شیت پیوست حذف شد.');
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا در حذف شیت');
    } finally {
      setBusy(false);
    }
  };

  const handleImportBimScheduleFile = async (file: File, targetVersionId?: string) => {
    const vid = targetVersionId || activeVersion?.id;
    if (!vid) return false;
    setBusy(true);
    setPageError(null);
    try {
      const fd = new FormData();
      fd.append('action', 'import_bim_schedule');
      fd.append('projectId', projectId);
      fd.append('versionId', vid);
      fd.append('scheduleName', file.name.replace(/\.[^.]+$/, ''));
      fd.append('file', file);
      const res = await apiFetch('/api/bim', { method: 'POST', body: fd });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ورود جدول');
      await refresh();
      showToast(`جدول «${file.name}» با موفقیت وارد شد.`);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در ورود جدول CSV/XLSX';
      setPageError(msg);
      showToast(msg, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteBimSchedule = async (scheduleId: string) => {
    if (!activeVersion) return;
    setBusy(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/bim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'delete_bim_schedule',
          projectId,
          versionId: activeVersion.id,
          scheduleId,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در حذف جدول');
      await refresh();
      showToast('جدول حذف شد.');
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا در حذف جدول');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadModalFile = async (payload: {
    file: File;
    modelName: string;
    discipline: DisciplineKey;
    versionNote: string;
    sheetFiles?: File[];
    scheduleFiles?: File[];
    sheetsManifestFile?: File | null;
  }): Promise<boolean> => {
    setBusy(true);
    setPageError(null);
    setLastUploadError(null);
    try {
      const fd = new FormData();
      fd.append('action', 'upload_ifc');
      fd.append('projectId', projectId);
      fd.append('modelName', payload.modelName);
      fd.append('discipline', payload.discipline);
      fd.append('versionNote', payload.versionNote);
      fd.append('file', payload.file);

      let parsedMeshes: LiveIfcMeshPayload[] | null = null;
      if (payload.file.name.toLowerCase().endsWith('.ifc')) {
        try {
          const webIfcRes = await parseIfcInBrowserWithWebIfc(payload.file);
          if (webIfcRes.elements.length > 0) {
            fd.append('clientElements', JSON.stringify(webIfcRes.elements));
            fd.append('schemaVersion', webIfcRes.schemaVersion);
          }
          if (webIfcRes.schedules.length > 0) {
            fd.append('clientSchedules', JSON.stringify(webIfcRes.schedules));
          }
          if (webIfcRes.stories.length > 0) {
            fd.append('clientStories', JSON.stringify(webIfcRes.stories));
          }
          fd.append('clientHasExplicitQuantities', String(webIfcRes.hasExplicitQuantities));
          fd.append('clientHasPropertySets', String(webIfcRes.hasPropertySets));
          fd.append('clientUnitDetected', webIfcRes.unitDetected);
          if (webIfcRes.meshes.length > 0) {
            parsedMeshes = webIfcRes.meshes;
          }
        } catch {
          // Transparently fall back to server-side STEP parser
        }
      }

      const res = await apiFetch('/api/bim', { method: 'POST', body: fd });
      const data = (await res.json()) as {
        bimVersion?: { id: string; fileName: string; validationReport?: BimImportValidationReport };
        validationReport?: BimImportValidationReport;
        error?: string;
      };
      if (!res.ok) {
        const msg = data.error || 'خطا در پردازش فایل IFC';
        setLastUploadError({ error: msg, report: data.validationReport });
        showToast(msg, 'error');
        return false;
      }

      const createdId = data.bimVersion?.id;
      const failed: string[] = [];
      async function attach(body: FormData | string, name: string) {
        try {
          const response = await apiFetch('/api/bim', {
            method:'POST', body,
            ...(typeof body === 'string' ? {headers:{'Content-Type':'application/json'}} : {}),
          });
          if (!response.ok) failed.push(name);
        } catch { failed.push(name); }
      }
      if (createdId) {
        if (parsedMeshes) {
          setLiveIfcMeshesByVersion((prev) => ({
            ...prev,
            [createdId]: parsedMeshes!,
          }));
        }
        // Allow opening the imported version even when an attachment failed.
        // Upload any companion Revit sheets, schedules, and sheets.json manifest
        const sheetFiles = payload.sheetFiles ?? [];
        for (const sf of sheetFiles) {
          const sfd = new FormData();
          sfd.append('action', 'attach_bim_sheet');
          sfd.append('projectId', projectId);
          sfd.append('versionId', createdId);
          sfd.append('file', sf);
          await attach(sfd, sf.name);
        }
        if (payload.sheetsManifestFile) {
          const manifestJson = await payload.sheetsManifestFile.text().catch(() => '');
          if (manifestJson.trim()) {
            await attach(JSON.stringify({ action:'apply_sheets_manifest', projectId, versionId:createdId, manifestJson }),payload.sheetsManifestFile.name);
          } else failed.push(payload.sheetsManifestFile.name);
        }
        const schedFiles = payload.scheduleFiles ?? [];
        for (const scf of schedFiles) {
          const scfd = new FormData();
          scfd.append('action', 'import_bim_schedule');
          scfd.append('projectId', projectId);
          scfd.append('versionId', createdId);
          scfd.append('scheduleName', scf.name.replace(/\.[^.]+$/, ''));
          scfd.append('file', scf);
          await attach(scfd, scf.name);
        }

        setDraftState(null);
        setSelectedVersionId(createdId);
        setRevisedId(createdId);
        if (activeTab === 'design') {
          setActiveTab('design');
          setEditorImportId(createdId);
        } else setActiveTab('viewer');
      }
      await refresh();
      if (failed.length) {
        showToast('مدل ثبت شد. بارگذاری این پیوست‌ها ناموفق بود » ' + failed.join('، '), 'error');
        return true;
      }
      const missingQto = data.bimVersion?.validationReport?.parsedFlags.quantities === false;
      showToast(
        missingQto
          ? 'فایل IFC بارگذاری شد، اما IfcElementQuantity یافت نشد — هنگام Export از Revit گزینه Export quantities را فعال کنید.'
          : 'فایل IFC (و فایل‌های همراه) با موفقیت اعتبارسنجی و بارگذاری شد.',
        missingQto ? 'info' : 'success'
      );
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطای بارگذاری فایل BIM';
      setLastUploadError({ error: msg });
      setPageError(msg);
      return false;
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
    const el = displayedElements.find((x) => x.globalId === mapElementGid) || effectiveRevised?.elements.find((x) => x.globalId === mapElementGid);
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
    if (!effectiveBaselineForDiff || !effectiveRevised || !activeCatalog) return;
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
          baselineVersionId: effectiveBaselineForDiff.id,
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

  const selectedLockCheck = selectedElements.reduce<{ locked: boolean; reason?: string }>(
    (acc, el) => {
      if (acc.locked) return acc;
      if (el.originKind === 'ifc_reference') {
        return { locked: true, reason: 'مرجع IFC / فقط‌خواندنی' };
      }
      const l = isLayerLockedForElement(el, projectLibrary.layers);
      return l.locked ? l : acc;
    },
    { locked: false }
  );

  const commandCtx: BimCommandContext = {
    canManageBim,
    hasSelection: selectedIds.length > 0,
    selectionCount: selectedIds.length,
    selectedIsLocked: selectedLockCheck.locked,
    selectedLockReason: selectedLockCheck.reason,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    hasHiddenOrIsolated:
      Boolean(isolatedIds && isolatedIds.length > 0) ||
      hiddenIds.length > 0 ||
      currentViewHiddenLayerIds.length > 0,
    hasActiveModel: Boolean(activeVersion),
    viewMode,
  };

  const executeCommand = (cmdId: BimCommandId) => {
    switch (cmdId) {
      case 'file.import_ifc':
        setLastUploadError(null);
        setImportModalOpen(true);
        break;
      case 'file.save_version':
        void handleSaveEditedVersion();
        break;
      case 'file.new_blank':
        setNewModelModalOpen(true);
        break;
      case 'file.export_boq_csv':
        handleExportBoqCsv();
        break;
      case 'file.collapse_workbench':
        handleCollapseWorkbench();
        break;
      case 'edit.undo':
        handleUndoEdit();
        break;
      case 'edit.redo':
        handleRedoEdit();
        break;
      case 'edit.duplicate':
        if (selectedGlobalId) handleDuplicateElement(selectedGlobalId);
        break;
      case 'edit.delete':
        handleDeleteSelected();
        break;
      case 'edit.select_all':
        setSelectedIds(displayedElements.map((e) => e.globalId));
        break;
      case 'edit.clear_selection':
        setSelectedIds([]);
        break;
      case 'edit.tool_settings':
        setToolSettingsOpen(true);
        break;
      case 'view.fit_all':
        setFitNonce((n) => n + 1);
        break;
      case 'view.fit_selection':
        if (selectedIds.length > 0) setFitSelectionNonce((n) => n + 1);
        break;
      case 'view.isolate_selection':
        if (selectedIds.length > 0) {
          setIsolatedIds((cur) => (cur ? null : [...selectedIds]));
        }
        break;
      case 'view.reset_visibility':
        setIsolatedIds(null);
        setHiddenIds([]);
        setHiddenLayerIdsByView((prev) => ({ ...prev, [viewMode]: [] }));
        break;
      case 'view.toggle_section':
        handleSelectTool('section');
        break;
      case 'view.toggle_wireframe':
        setWireframeMode((w) => !w);
        break;
      case 'view.save_view':
        void handleSaveCurrentView(`نمای ${toPersianDigits(projectLibrary.savedViews.length + 1)}`);
        break;
      case 'view.toggle_browser_fullscreen':
        handleToggleBrowserFullscreen();
        break;
      case 'design.tool_select':
        handleSelectTool('select');
        break;
      case 'design.tool_wall':
        handleSelectTool('wall');
        break;
      case 'design.tool_beam':
        handleSelectTool('beam');
        break;
      case 'design.tool_column':
        handleSelectTool('column');
        break;
      case 'design.tool_slab':
        handleSelectTool('slab');
        break;
      case 'design.tool_door':
        handleSelectTool('door');
        break;
      case 'design.tool_window':
        handleSelectTool('window');
        break;
      case 'design.open_library':
        setLibraryModalOpen(true);
        break;
      case 'doc.tool_measure':
        handleSelectTool('measure');
        break;
      case 'doc.open_boq':
        setViewMode('schedule');
        break;
      case 'doc.open_compare':
        handleCollapseWorkbench();
        setActiveTab('compare');
        break;
      case 'doc.open_mapping':
        handleCollapseWorkbench();
        setActiveTab('rates');
        break;
      case 'doc.open_cost_estimate':
        handleCollapseWorkbench();
        setActiveTab('estimate');
        break;
      case 'options.open_coordinates':
        setCoordsModalOpen(true);
        break;
      case 'options.toggle_snap':
        setSnapOptions((s) => ({
          ...s,
          snapElements: !s.snapElements,
          snapDivisions: !s.snapElements,
        }));
        break;
      case 'options.toggle_ortho':
        setSnapOptions((s) => ({ ...s, snapAngles: !s.snapAngles }));
        break;
      case 'options.cycle_unit':
        setDisplayUnit((u) => (u === 'm' ? 'mm' : u === 'mm' ? 'ft' : 'm'));
        break;
      case 'options.open_stories':
        setStoryModalOpen(true);
        break;
      case 'window.toggle_toolbox':
        setShowToolbox((v) => !v);
        break;
      case 'window.toggle_navigator':
      case 'window.toggle_inspector':
        setShowNavigator((v) => !v);
        break;
      case 'window.reset_workspace':
        setShowToolbox(true);
        setShowNavigator(true);
        setNavWidthPx(296);
        break;
      case 'help.shortcuts':
        setShortcutsModalOpen(true);
        break;
    }
  };

  const hasOpenModal =
    libraryModalOpen ||
    coordsModalOpen ||
    toolSettingsOpen ||
    shortcutsModalOpen ||
    storyModalOpen ||
    compositeModalOpen ||
    importModalOpen ||
    newModelModalOpen;

  const closeTopModal = () => {
    if (shortcutsModalOpen) setShortcutsModalOpen(false);
    else if (toolSettingsOpen) setToolSettingsOpen(false);
    else if (libraryModalOpen) setLibraryModalOpen(false);
    else if (coordsModalOpen) setCoordsModalOpen(false);
    else if (compositeModalOpen) setCompositeModalOpen(false);
    else if (storyModalOpen) setStoryModalOpen(false);
    else if (importModalOpen) setImportModalOpen(false);
    else if (newModelModalOpen) setNewModelModalOpen(false);
  };

  return (
    <div className="min-w-0 max-w-full overflow-x-hidden">
      <ProjectSubNav projectId={projectId} />

      {/* Clean Single-Row Studio Header (ArchiCAD / BIM Workstation Discipline) */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-3 border-b border-slate-200 min-w-0 max-w-full">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 min-w-0 max-w-full flex-1">
          <h1 className="text-base sm:text-lg leading-relaxed font-extrabold text-[#0F2537] break-words max-w-full">
            استودیو BIM — {project.title}
          </h1>
          <nav
            className="flex items-center gap-1 overflow-x-auto max-w-full pb-0.5"
            aria-label="بخش‌های BIM"
          >
            {[
              { key: 'design', label: 'طراحی ساختمان', icon: Building2 },
              { key: 'viewer', label: 'مدل و ترسیم', icon: Cuboid },
              { key: 'compare', label: 'مقایسه نسخه‌ها', icon: GitCompare },
              { key: 'rates', label: 'فهرست‌بها', icon: FileSpreadsheet },
              { key: 'estimate', label: 'برآورد هزینه', icon: Calculator },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  data-testid={`bim-main-tab-${tab.key}`}
                  aria-pressed={active}
                  onClick={() => {
                    if (activeTab === 'design' || tab.key === 'design') setDesignLoaded(true);
                    setActiveTab(tab.key as Tab);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors ${
                    active
                      ? 'bg-[#0F2537] text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-[#0F2537]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  {tab.key === 'estimate' && fullModelBoq.totalCostRial > 0 && (
                    <span
                      className={`text-[10px] tabular-nums ${
                        active ? 'text-[#5EEAD4]' : 'text-[#0D7A72]'
                      }`}
                    >
                      · {formatMoney(fullModelBoq.totalCostRial, currency)}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {activeTab !== 'design' && <div className="flex flex-wrap items-center gap-2 max-w-full">
          <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 text-[11px] shrink-0">
            <button
              type="button"
              onClick={() => setCurrency('IRT')}
              className={`px-2 py-0.5 rounded font-semibold whitespace-nowrap ${
                currency === 'IRT' ? 'bg-[#0F2537] text-white' : 'text-slate-600 hover:text-[#0F2537]'
              }`}
            >
              تومان
            </button>
            <button
              type="button"
              onClick={() => setCurrency('IRR')}
              className={`px-2 py-0.5 rounded font-semibold whitespace-nowrap ${
                currency === 'IRR' ? 'bg-[#0F2537] text-white' : 'text-slate-600 hover:text-[#0F2537]'
              }`}
            >
              ریال
            </button>
          </div>
          <button
            type="button"
            data-testid="open-import-modal-btn"
            onClick={() => {
              setImportModalInitialTab(versions.length === 0 ? 'upload' : 'versions');
              setImportModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 whitespace-nowrap"
          >
            <FolderOpen className="w-3.5 h-3.5 text-slate-500" />
            <span>نسخه‌ها و بارگذاری</span>
          </button>
          <button
            type="button"
            data-testid="open-new-model-btn"
            onClick={() => setNewModelModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0E7C7B] text-white text-xs font-bold hover:bg-[#0A6261] whitespace-nowrap"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>پروژه جدید</span>
          </button>
        </div>}
      </div>

      {pageError && (
        <div className="mb-3">
          <ErrorBanner message={pageError} />
        </div>
      )}

      {/* Keep the same WebGL context and draft across tab switches. */}
      {(designLoaded || activeTab === 'design') && (
        <div hidden={activeTab !== 'design'}>
          <BuildingDesign
            key={JSON.stringify([state.currentUser.id, projectId])}
            projectId={projectId}
            projectTitle={project.title}
            userId={state.currentUser.id}
            canPublish={canManageBim}
            dirty={isDirty}
            busy={busy}
            publish={async payload => {
              const ok = await handleUploadModalFile(payload);

              return ok;
            }}
            versions={versions}
            requestedId={editorImportId}
            onLoaded={() => setEditorImportId('')}
            sheetFile={async (id,revision) => {
              if (!versions.some(v=>v.sheets?.some(sh=>sh.fileId===id && (sh.fileVersion ?? 1)===revision))) throw Error('شیت در دسترس نیست');
              const res=await apiFetch('/api/files/'+encodeURIComponent(id)+'?version='+revision+'&inline=1&preview=bim');
              if (!res.ok) throw Error('خطای دریافت فایل شیت');
              return res.blob();
            }}
            loadPackage={async id => {
              const version=versions.find(v=>v.id===id);
              if (!version) throw Error('نسخه در دسترس نیست');
              const revision=state.files.find(f=>f.projectId===projectId && f.id===version.fileId)?.versions
                .find(v=>v.fileName===version.fileName && v.uploadedAt===version.uploadedAt);
              let meshes=liveIfcMeshesByVersion[id];
              if (!meshes?.length && version.fileId && revision) {
                const res=await apiFetch('/api/files/'+encodeURIComponent(version.fileId)+'?version='+revision.version);
                if (!res.ok) throw Error('دریافت فایل مدل ناموفق بود');
                const file=new File([await res.blob()],version.fileName);
                try { meshes=(await parseIfcInBrowserWithWebIfc(file)).meshes; }
                catch { return {version, text:await file.text(), projectId}; }
                if (!meshes.length) return {version, text:await file.text(), projectId};
              }
              return {version, meshes, projectId};
            }}
            onOpenFullIfcImport={() => {
              setImportModalInitialTab('upload');
              setImportModalOpen(true);
            }}
          />
        </div>
      )}

      {activeTab === 'viewer' && restoreFailure === restoreId && (
        <ErrorBanner message="هندسهٔ اصلی IFC بازیابی نشد. نمایش فعلی تقریبی است." />
      )}

      {/* TAB 1: Compact Viewport (Default) + CSS-Expanded Archicad-Style Workbench (ONE Persistent Viewport) */}
      {activeTab === 'viewer' && (
        <div>
          {activeVersion ? (
                <div
                  data-testid="archicad-workstation-shell"
                  data-workbench-mode={expandedWorkbench ? 'expanded' : 'compact'}
                  className={
                    expandedWorkbench
                      ? 'fixed inset-0 z-40 flex flex-col bg-slate-100 overflow-hidden'
                      : 'rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col h-[560px]'
                  }
                >
                  {expandedWorkbench && (
                    <BimKeyboardController
                      hasOpenModal={hasOpenModal}
                      onCloseTopModal={closeTopModal}
                      coordinatePickActive={Boolean(coordinatePickSlot)}
                      onCancelCoordinatePick={() => {
                        setCoordinatePickSlot(null);
                        setCoordsModalOpen(true);
                      }}
                      hasSelection={selectedIds.length > 0}
                      activeTool={activeTool}
                      onExecuteCommand={executeCommand}
                    />
                  )}

                  {expandedWorkbench && (
                    <BimTopMenuBar
                      projectTitle={project.title}
                      version={activeVersion}
                      isDirty={isDirty}
                      canManageBim={canManageBim}
                      isBrowserFullscreen={isBrowserFullscreen}
                      commandCtx={commandCtx}
                      onExecuteCommand={executeCommand}
                    />
                  )}

                  {expandedWorkbench && (
                    <BimQuickCommandStrip
                      commandCtx={commandCtx}
                      isDirty={isDirty}
                      savingEdit={savingEdit}
                      sectionActive={sectionPlane.active}
                      wireframeMode={wireframeMode}
                      hasIsolated={Boolean(isolatedIds && isolatedIds.length > 0)}
                      onExecuteCommand={executeCommand}
                    />
                  )}

                  {expandedWorkbench && (
                    <BimInfoBox
                      activeTool={activeTool}
                      selectedElements={selectedElements}
                      library={projectLibrary}
                      composites={composites}
                      stories={displayedStories}
                      activeStorey={effectiveActiveStorey}
                      activeComposite={activeComposite}
                      activeLayerId={activeLayerId}
                      activeTypeId={activeTypeId}
                      geometryMethod={geometryMethod}
                      referenceLine={referenceLine}
                      drawThickness={drawThickness}
                      drawHeight={drawHeight}
                      baseOffset={baseOffset}
                      canManageBim={canManageBim}
                      onSelectStorey={(name) => {
                        const st = displayedStories.find((s) => s.name === name);
                        if (st) {
                          setActiveStorey(st.name);
                          setStoreyBaseY(st.elevation);
                          setDrawHeight(Math.max(2.0, Math.round((st.heightToNext - 0.25) * 100) / 100));
                        }
                      }}
                      onSelectGeometryMethod={setGeometryMethod}
                      onSelectComposite={handleSelectComposite}
                      onSelectType={(tid) => {
                        setActiveTypeId(tid);
                        const td = projectLibrary.types.find((t) => t.id === tid);
                        if (td) handleApplyTypeToTool(td);
                      }}
                      onSelectLayer={(lid) => {
                        setActiveLayerId(lid);
                        const l = projectLibrary.layers.find((x) => x.id === lid);
                        if (l) setActiveLayerName(l.name);
                      }}
                      onSelectReferenceLine={setReferenceLine}
                      onChangeThickness={setDrawThickness}
                      onChangeHeight={setDrawHeight}
                      onChangeBaseOffset={setBaseOffset}
                      onOpenToolSettings={() => setToolSettingsOpen(true)}
                      onOpenCompositeEditor={() => {
                        setCompositeModalId(activeComposite.id);
                        setCompositeModalOpen(true);
                      }}
                    />
                  )}

                  {/* Physical CAD 3-Column Body (dir="ltr" so Left=Toolbox, Center=Viewport, Right=Navigator) */}
                  <div dir="ltr" className="flex-1 flex min-h-0 overflow-hidden relative">
                    {expandedWorkbench && showToolbox && (
                      <BimLeftToolboxRail
                        activeTool={activeTool}
                        sectionActive={sectionPlane.active}
                        canManageBim={canManageBim}
                        onSelectTool={handleSelectTool}
                        onOpenLibrary={() => setLibraryModalOpen(true)}
                      />
                    )}

                    {/* STABLE CENTER VIEWPORT COLUMN — never remounts BimThreeViewer on expand/collapse */}
                    <div
                      key="bim-center-viewport-column"
                      className="flex-1 min-w-0 flex flex-col bg-white overflow-hidden"
                    >
                      {!expandedWorkbench && (
                        <div
                          dir="rtl"
                          className="h-9 px-2 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2 text-xs shrink-0 overflow-x-auto"
                        >
                          <div className="flex items-end gap-0.5 h-full pt-1 shrink-0">
                            {(
                              [
                                { id: '3d', label: 'پرسپکتیو 3D', icon: Cuboid },
                                {
                                  id: 'schedule',
                                  label: `متره و جداول${(activeVersion.schedules?.length ?? 0) > 0 ? ` (${toPersianDigits(activeVersion.schedules!.length)})` : ''}`,
                                  icon: Table2,
                                },
                                {
                                  id: 'sheet',
                                  label: `مشاهده نقشه‌ها / شیت‌ها${(activeVersion.sheets ?? []).filter((s) => s.kind === 'attached').length > 0 ? ` (${toPersianDigits((activeVersion.sheets ?? []).filter((s) => s.kind === 'attached').length)})` : ''}`,
                                  icon: FileText,
                                },
                              ] as const
                            ).map((vw) => {
                              const Icon = vw.icon;
                              const active = (viewMode === '3d' || viewMode === 'schedule' || viewMode === 'sheet' ? viewMode : '3d') === vw.id;
                              return (
                                <button
                                  key={vw.id}
                                  type="button"
                                  data-testid={`bim-compact-viewtab-${vw.id}`}
                                  onClick={() => setViewMode(vw.id)}
                                  className={`h-full px-2.5 rounded-t flex items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                                    active
                                      ? 'bg-white text-[#0F2537] border-t-2 border-t-[#0E7C7B] border-x border-slate-200 -mb-px'
                                      : 'text-slate-600 hover:text-[#0F2537] hover:bg-slate-200/50'
                                  }`}
                                >
                                  <Icon className="w-3.5 h-3.5" />
                                  <span>{vw.label}</span>
                                </button>
                              );
                            })}
                          </div>
                          <button
                            type="button"
                            onClick={handleExpandWorkbench}
                            className="px-2.5 py-1 rounded bg-[#0F2537] text-white text-[11px] font-semibold hover:bg-slate-800 whitespace-nowrap shrink-0"
                          >
                            میزکار کامل
                          </button>
                        </div>
                      )}

                      {expandedWorkbench && (
                        <div
                          dir="rtl"
                          className="h-9 px-2 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2 text-xs shrink-0 overflow-x-auto"
                        >
                          <div className="flex items-end gap-0.5 h-full pt-1 shrink-0">
                            {(
                              [
                                { id: '3d', label: 'پرسپکتیو 3D', icon: Cuboid },
                                { id: 'plan', label: `پلان ${effectiveActiveStorey}`, icon: Compass },
                                { id: 'section', label: 'مقطع', icon: Scissors },
                                { id: 'elevation', label: 'نما', icon: Building2 },
                                { id: 'sheet', label: 'شیت A3', icon: FileText },
                                { id: 'schedule', label: 'جدول متره زنده', icon: Table2 },
                              ] as const
                            ).map((vw) => {
                              const Icon = vw.icon;
                              const active = viewMode === vw.id;
                              return (
                                <button
                                  key={vw.id}
                                  type="button"
                                  data-testid={`bim-viewtab-${vw.id}`}
                                  onClick={() => setViewMode(vw.id)}
                                  className={`h-full px-2.5 rounded-t flex items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap transition-colors ${
                                    active
                                      ? 'bg-white text-[#0F2537] border-t-2 border-t-[#0E7C7B] border-x border-slate-200 -mb-px'
                                      : 'text-slate-600 hover:text-[#0F2537] hover:bg-slate-200/50'
                                  }`}
                                >
                                  <Icon className="w-3.5 h-3.5" />
                                  <span>{vw.label}</span>
                                </button>
                              );
                            })}
                            {canManageBim && (
                              <button
                                type="button"
                                data-testid="tabbar-new-viewport-btn"
                                onClick={() => setNewModelModalOpen(true)}
                                title="ساخت مدل جدید"
                                className="h-7 w-7 mb-0.5 mr-1 rounded flex items-center justify-center text-slate-600 hover:bg-white hover:text-[#0E7C7B]"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          <div className="hidden xl:flex items-center gap-1.5 text-[11px] text-slate-500 whitespace-nowrap shrink-0 pl-1">
                            <span className="font-semibold text-[#0F2537] truncate max-w-[140px]">
                              {activeVersion.modelName}
                            </span>
                            <span>·</span>
                            <span className="tabular-nums">
                              {toPersianDigits(displayedElements.length)} المان
                            </span>
                            {isolatedIds && isolatedIds.length > 0 && (
                              <>
                                <span>·</span>
                                <span className="text-amber-700 font-bold">
                                  جداسازی ({toPersianDigits(isolatedIds.length)})
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Viewport Canvas Container */}
                      <div className="flex-1 min-h-0 relative">
                        <div
                          className={
                            viewMode !== 'schedule' && viewMode !== 'sheet' && (!expandedWorkbench || viewMode === '3d')
                              ? 'w-full h-full'
                              : 'hidden'
                          }
                        >
                          <BimThreeViewer
                            version={activeVersion}
                            elements={displayedElements}
                            stories={displayedStories}
                            composites={composites}
                            baselineVersion={
                              effectiveBaselineForDiff && effectiveBaselineForDiff.id !== activeVersion.id
                                ? effectiveBaselineForDiff
                                : undefined
                            }
                            liveIfcMeshes={liveIfcMeshesByVersion[activeVersion.id] ?? null}
                            selectedGlobalId={selectedGlobalId}
                            selectedGlobalIds={selectedIds}
                            hiddenIds={hiddenIds}
                            hiddenLayerIds={expandedWorkbench ? currentViewHiddenLayerIds : []}
                            isolatedIds={expandedWorkbench ? isolatedIds : null}
                            compactMode={!expandedWorkbench}
                            onExpandWorkbench={handleExpandWorkbench}
                            wireframeMode={wireframeMode}
                            coordinatePickActive={Boolean(coordinatePickSlot)}
                            onPickCoordinatePoint={(ptCanonical, snapLabel) => {
                              setPickedInternalPoint(ptCanonical);
                              setPickedPointLabel(snapLabel);
                              setCoordinatePickSlot(null);
                              setCoordsModalOpen(true);
                              showToast('نقطه از نمای مدل برداشت شد.', 'info');
                            }}
                            activeTool={expandedWorkbench ? activeTool : 'select'}
                            geometryMethod={geometryMethod}
                            activeStorey={effectiveActiveStorey}
                            storeyBaseY={effectiveStoreyBaseY}
                            baseOffset={baseOffset}
                            activeComposite={activeComposite}
                            activeLayerName={activeLayerName}
                            activeLayerId={activeLayerId}
                            activeTypeId={activeTypeId}
                            drawThickness={drawThickness}
                            drawHeight={drawHeight}
                            referenceLine={referenceLine}
                            snapOptions={snapOptions}
                            sectionPlane={sectionPlane}
                            canEdit={canManageBim && expandedWorkbench}
                            isDirty={isDirty}
                            fitNonce={fitNonce}
                            fitSelectionNonce={fitSelectionNonce}
                            onChangeSectionPlane={setSectionPlane}
                            onSelectElement={handleSelectElementFromViewport}
                            onClearSelection={() => setSelectedIds([])}
                            onAddElement={handleAddElement}
                            onAddElements={handleAddElements}
                            onPetPaletteAction={handlePetPaletteAction}
                            onCursorCoordsChange={setCursorCoords}
                          />
                        </div>

                        {viewMode === 'schedule' && (
                          <InteractiveScheduleView
                            elements={displayedElements}
                            composites={composites}
                            mappings={mappings}
                            catalog={activeCatalog}
                            currency={currency}
                            selectedGlobalId={selectedGlobalId}
                            schedules={activeVersion.schedules}
                            hasExplicitQuantities={activeVersion.validationReport?.parsedFlags.quantities}
                            isIfcSource={activeVersion.sourceFormat === 'ifc' || activeVersion.fileName.toLowerCase().endsWith('.ifc')}
                            canManage={canManageBim}
                            busy={busy}
                            onSelectElement={(el) => setSelectedIds([el.globalId])}
                            onSelectGlobalId={(gid) => {
                              setSelectedIds([gid]);
                              setViewMode('3d');
                            }}
                            onUpdateElement={handleUpdateElement}
                            onDeleteElement={handleDeleteElement}
                            onImportScheduleFile={(f) => void handleImportBimScheduleFile(f)}
                            onDeleteSchedule={(sid) => void handleDeleteBimSchedule(sid)}
                            onJumpToEstimate={() => {
                              handleCollapseWorkbench();
                              setActiveTab('estimate');
                            }}
                          />
                        )}

                        {(viewMode === 'sheet' || (expandedWorkbench && viewMode !== '3d' && viewMode !== 'schedule')) && (
                          <BimArchitecturalViews
                            mode={viewMode === 'sheet' ? 'sheet' : viewMode}
                            projectName={project.title}
                            version={activeVersion}
                            elements={displayedElements}
                            stories={displayedStories}
                            composites={composites}
                            selectedGlobalId={selectedGlobalId}
                            hiddenIds={hiddenIds}
                            hiddenLayerIds={currentViewHiddenLayerIds}
                            isolatedIds={isolatedIds}
                            coordinatePickActive={Boolean(coordinatePickSlot)}
                            onPickCoordinatePoint={(ptCanonical, snapLabel) => {
                              setPickedInternalPoint(ptCanonical);
                              setPickedPointLabel(snapLabel);
                              setCoordinatePickSlot(null);
                              setCoordsModalOpen(true);
                              showToast('نقطه از پلان برداشت شد.', 'info');
                            }}
                            activeTool={activeTool}
                            geometryMethod={geometryMethod}
                            activeStorey={effectiveActiveStorey}
                            storeyBaseY={effectiveStoreyBaseY}
                            baseOffset={baseOffset}
                            activeComposite={activeComposite}
                            activeLayerName={activeLayerName}
                            drawThickness={drawThickness}
                            drawHeight={drawHeight}
                            referenceLine={referenceLine}
                            snapOptions={snapOptions}
                            sectionPlane={sectionPlane}
                            traceEnabled={traceEnabled}
                            detailLevel={detailLevel}
                            canEdit={canManageBim}
                            canManageSheets={canManageBim}
                            busySheets={busy}
                            onAttachSheetFile={(f) => void handleAttachSheetFile(f)}
                            onApplySheetsManifestFile={(f) => void handleApplySheetsManifestFile(f)}
                            onDeleteSheet={(sid) => void handleDeleteSheet(sid)}
                            onSelectElement={handleSelectElementFromViewport}
                            onAddElement={handleAddElement}
                            onAddElements={handleAddElements}
                            onChangeViewMode={setViewMode}
                            onCursorCoordsChange={setCursorCoords}
                          />
                        )}
                      </div>

                      {expandedWorkbench && (
                        <BimBottomStatusBar
                          activeTool={activeTool}
                          coordinatePickActive={Boolean(coordinatePickSlot)}
                          detailLevel={detailLevel}
                          snapOptions={snapOptions}
                          traceEnabled={traceEnabled}
                          activeFrame={activeFrame}
                          displayUnit={displayUnit}
                          coordinateSystem={projectCoords}
                          userTempOrigin={userTempOrigin}
                          cursorCoords={cursorCoords}
                          onChangeDetailLevel={setDetailLevel}
                          onToggleSnap={() =>
                            setSnapOptions((s) => ({
                              ...s,
                              snapElements: !s.snapElements,
                              snapDivisions: !s.snapElements,
                            }))
                          }
                          onToggleOrtho={() =>
                            setSnapOptions((s) => ({ ...s, snapAngles: !s.snapAngles }))
                          }
                          onToggleGrid={() =>
                            setSnapOptions((s) => ({ ...s, snapGrid: !s.snapGrid }))
                          }
                          onToggleTrace={() => setTraceEnabled((v) => !v)}
                          onChangeFrame={setActiveFrame}
                          onChangeUnit={setDisplayUnit}
                          onOpenCoordinatesModal={() => setCoordsModalOpen(true)}
                        />
                      )}
                    </div>

                    {/* PHYSICAL RIGHT RESIZABLE NAVIGATOR + LAYERS + INSPECTOR DOCK */}
                    {expandedWorkbench && showNavigator && (
                      <div className="hidden md:flex h-full shrink-0">
                        <BimRightNavigatorDock
                          widthPx={navWidthPx}
                          onResizeWidth={setNavWidthPx}
                          onClose={() => setShowNavigator(false)}
                          elements={displayedElements}
                          stories={displayedStories}
                          library={projectLibrary}
                          coordinateSystem={projectCoords}
                          activeFrame={activeFrame}
                          displayUnit={displayUnit}
                          userTempOrigin={userTempOrigin}
                          activeStorey={effectiveActiveStorey}
                          viewMode={viewMode}
                          selectedElements={selectedElements}
                          hiddenLayerIds={currentViewHiddenLayerIds}
                          canManageBim={canManageBim}
                          onSelectStorey={(st) => {
                            setActiveStorey(st.name);
                            setStoreyBaseY(st.elevation);
                            setDrawHeight(Math.max(2.0, Math.round((st.heightToNext - 0.25) * 100) / 100));
                          }}
                          onToggleStoryVisible={handleToggleStoryVisible}
                          onChangeViewMode={setViewMode}
                          onToggleLayerVisibility={handleToggleLayerVisibilityForCurrentView}
                          onToggleLayerLock={(lid, locked) => void handleToggleLayerLockServer(lid, locked)}
                          onApplySavedView={handleApplySavedView}
                          onSaveCurrentView={(name) => void handleSaveCurrentView(name)}
                          onDeleteSavedView={(vid) => void handleDeleteSavedView(vid)}
                          onSelectElementById={(gid) => setSelectedIds([gid])}
                          onToggleElementPinPolicy={(gid, nextPolicy) => {
                            handleUpdateElement(gid, (el) => ({
                              ...el,
                              typeRevisionPolicy: nextPolicy,
                            }));
                            showToast(
                              nextPolicy === 'pinned'
                                ? 'المان به نسخه فعلی تیپ قفل شد.'
                                : 'المان به حالت پیرو انتشار تیپ بازگشت.',
                              'info'
                            );
                          }}
                          onDuplicateSelected={() => {
                            if (selectedGlobalId) handleDuplicateElement(selectedGlobalId);
                          }}
                          onDeleteSelected={handleDeleteSelected}
                          onIsolateSelected={() => {
                            if (selectedIds.length > 0) {
                              setIsolatedIds((cur) => (cur ? null : [...selectedIds]));
                            }
                          }}
                          onOpenToolSettings={() => setToolSettingsOpen(true)}
                          onOpenStorySettings={() => setStoryModalOpen(true)}
                        />
                      </div>
                    )}
                  </div>
                </div>
          ) : (
            <EmptyState
              title="هنوز مدل BIM برای این پروژه ایجاد نشده است"
              action={
                <button
                  type="button"
                  onClick={() => setNewModelModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-bold hover:bg-[#0A6261]"
                >
                  <FilePlus2 className="w-4 h-4" />
                  <span>ساخت Viewport و پروژه جدید</span>
                </button>
              }
            />
          )}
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
                      const hasConflict = rate
                        ? !areUnitsEquivalent(mp.modelUnit, rate.unit)
                        : mp.unitConflict;
                      return (
                        <div
                          key={mp.id}
                          className={`text-[11px] rounded-lg px-2.5 py-2 border ${
                            hasConflict
                              ? 'bg-rose-50 border-rose-200 text-rose-800'
                              : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                        >
                          <div className="font-semibold">{mp.elementName} ← {rate?.code || '—'}</div>
                          <div className="text-[10px]">
                            واحد مدل: {mp.modelUnit} · {hasConflict ? 'تعارض واحد!' : 'تأییدشده'}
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

      {/* TAB 4: برآورد هزینه (برآورد زنده کل مدل + برآورد هزینه تغییرات) */}
      {activeTab === 'estimate' && (
        <div className="space-y-5">
          {/* SECTION A: Live Full-Model BOQ including all newly constructed walls */}
          <div
            data-testid="live-full-model-boq"
            className="bg-white border border-slate-300 rounded-lg overflow-hidden"
          >
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[#0F2537]">
                  برآورد زنده کل عناصر مدل فعلی (شامل دیوارها و عناصر تازه‌ساخت)
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  هر دیوار، ستون، تیر، دال یا بازشویی که در پلان یا نمای سه‌بعدی ترسیم کنید بلافاصله با نرخ فهرست‌بها در این جدول محاسبه می‌شود.
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <div className="text-left">
                  <div className="text-[11px] text-slate-500">
                    متراژ دیوارها: <strong className="text-[#0F2537] tabular-nums">{toPersianDigits(fullModelBoq.totalWallAreaM2)} مترمربع</strong> · {toPersianDigits(fullModelBoq.rows.length)} عنصر
                  </div>
                  <div
                    data-testid="live-boq-total-cost"
                    className="text-base font-extrabold text-[#0D7A72] tabular-nums"
                  >
                    {formatMoney(fullModelBoq.totalCostRial, currency)}
                  </div>
                </div>
                {isDirty && canManageBim && (
                  <button
                    type="button"
                    onClick={() => void handleSaveEditedVersion()}
                    disabled={savingEdit}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0E7C7B] text-white text-xs font-bold hover:bg-[#0A6261]"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingEdit ? 'در حال ذخیره...' : 'ذخیره مدل فعلی'}</span>
                  </button>
                )}
              </div>
            </div>

            {fullModelBoq.rows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                هنوز هیچ دیواری در این Viewport ترسیم نشده است. به تب «مدل و ترسیم» بروید و با ابزار دیوار، فضای خود را ترسیم کنید تا برآورد آن اینجا نمایش داده شود.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[340px]">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">عنصر / دیوار</th>
                      <th className="py-2.5 px-3 font-semibold">طبقه</th>
                      <th className="py-2.5 px-3 font-semibold">مقدار / متره</th>
                      <th className="py-2.5 px-3 font-semibold">ردیف فهرست‌بها</th>
                      <th className="py-2.5 px-3 font-semibold">بهای واحد</th>
                      <th className="py-2.5 px-4 font-semibold">مبلغ کل</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {fullModelBoq.rows.map((row) => {
                      const isNewlyDrawn = !savedElementIdSet.has(row.globalId);
                      return (
                        <tr key={row.globalId} className={isNewlyDrawn ? 'bg-emerald-50/40' : ''}>
                          <td className="py-2.5 px-4">
                            <div className="font-bold text-[#0F2537] flex items-center gap-2">
                              <span>{row.name}</span>
                              {isNewlyDrawn && (
                                <span className="text-[10px] font-bold text-emerald-700">
                                  (تازه‌ساخت)
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono" dir="ltr">
                              {row.ifcType}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">{row.storey}</td>
                          <td className="py-2.5 px-3 font-semibold tabular-nums">
                            {toPersianDigits(row.quantity)} {row.unit}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-mono text-slate-700">{row.rateCode}</div>
                            <div className="text-[10px] text-slate-500">
                              {row.rateDescription}
                              {row.isAutoMatched ? ' · تطبیق خودکار' : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 tabular-nums">
                            {formatMoney(row.unitRateRial, currency)}
                          </td>
                          <td className="py-2.5 px-4 font-bold tabular-nums text-[#0D7A72]">
                            {formatMoney(row.amountRial, currency)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* SECTION B: Stage-Aware Change Cost Estimate (Version Diff + Live Draft) */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#0F2537] flex items-center gap-2">
                  <span>برآورد هزینه تغییرات متناسب با وضعیت اجرا</span>
                  {activeCatalog?.isSampleData && (
                    <span className="text-[11px] font-semibold text-amber-800">
                      (نرخ‌های پایه نمونه)
                    </span>
                  )}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  مقایسه نسخه مبنا با مدل فعلی (شامل دیوارهای جدید و اصلاحات ذخیره‌نشده) — تفکیک «پیش از اجرا»، «در حال اجرا» و «اجرا شده»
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
                  desc: 'فقط اختلاف متراژ و عناصر تازه‌ساخت (بدون هزینه تخریب)',
                },
                {
                  key: 'in_progress' as ConstructionStage,
                  title: 'در حال اجرا',
                  desc: 'تفکیک بخش اجراشده (نیازمند اصلاح) از بخش باقی‌مانده',
                },
                {
                  key: 'installed' as ConstructionStage,
                  title: 'اجرا شده (پس از اجرا)',
                  desc: 'تخریب و ترمیم موارد تغییریافته + اجرای کامل دیوارهای جدید',
                },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setStage(opt.key)}
                  className={`text-right rounded-lg p-3.5 border transition-colors ${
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
                <span>فقط تمرکز روی دیوار راهرو پرونده تغییر ۰۱۳ (در حالت خاموش، همه دیوارهای ساخته‌شده نمایش داده می‌شوند)</span>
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
              <div className="bg-white border border-slate-200 rounded-lg p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-slate-500">برآورد تغییر در حالت «پیش از اجرا»</div>
                  <div className="text-xl font-extrabold text-[#0D7A72] tabular-nums mt-1">
                    {formatMoney(preEstimatePreview.netCostRial, currency)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {toPersianDigits(preEstimatePreview.lines.length)} ردیف (اختلاف متراژ و عناصر جدید)
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#0D7A72]">کم‌هزینه‌ترین حالت</span>
              </div>

              <div className="bg-white border border-amber-300 rounded-lg p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-amber-900">برآورد تغییر در حالت «پس از اجرا (اجرا شده)»</div>
                  <div className="text-xl font-extrabold text-amber-900 tabular-nums mt-1">
                    {formatMoney(installedEstimatePreview.netCostRial, currency)}
                  </div>
                  <div className="text-[11px] text-amber-800 mt-1">
                    {toPersianDigits(installedEstimatePreview.lines.length)} ردیف (تخریب + اجرا + ترمیم)
                  </div>
                </div>
                <span className="text-xs font-semibold text-amber-900 tabular-nums">
                  تفاوت: +{formatMoney(installedEstimatePreview.netCostRial - preEstimatePreview.netCostRial, currency)}
                </span>
              </div>
            </div>
          )}

          {/* Detailed Breakdown Table for Active Stage */}
          {activeStagePreview && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#0F2537]">
                    ریز برآورد هزینه تغییرات — وضعیت انتخابی:{' '}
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
                    <span>موارد ناقص نیازمند تطبیق:</span>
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

      {/* New Blank Project / Viewport Modal */}
      <NewBimProjectModal
        open={newModelModalOpen}
        composites={composites}
        busy={busy}
        onClose={() => setNewModelModalOpen(false)}
        onCreateModel={(payload) => void handleCreateNewModel(payload)}
      />

      {/* Model Versions & Honest IFC Validation/Import Modal */}
      <ImportBimModal
        key={importModalOpen ? `import_${importModalInitialTab}` : 'import_closed'}
        open={importModalOpen}
        initialTab={importModalInitialTab}
        versions={versions}
        activeVersionId={activeVersion?.id || ''}
        nextVersionNumber={nextVersionNumber}
        canManageBim={canManageBim}
        busy={busy}
        ifcWorkerConfigured={state.integrations.ifcWorkerConfigured}
        lastValidationError={lastUploadError}
        onClose={() => {
          setLastUploadError(null);
          setImportModalOpen(false);
        }}
        onSelectVersion={(id) => {
          setDraftState(null);
          setSelectedVersionId(id);
          setRevisedId(id);
          setFitNonce((n) => n + 1);
        }}
        onUploadFile={handleUploadModalFile}
      />

      {/* Element Library Modal (Types, Parametric Templates, Materials/Profiles, Favorites) */}
      <BimElementLibraryModal
        open={libraryModalOpen}
        onClose={() => setLibraryModalOpen(false)}
        projectId={projectId}
        library={projectLibrary}
        elements={displayedElements}
        canManage={canManageBim}
        apiFetch={apiFetch}
        onLibrarySynced={(_nextLib, updatedElements) => {
          if (updatedElements && activeDraft) {
            setDraftState((cur) => (cur ? { ...cur, elements: updatedElements } : cur));
          }
          void refresh();
        }}
        onApplyTypeToTool={handleApplyTypeToTool}
        showToast={showToast}
      />

      {/* Origin & Survey Coordinates Modal (4 Frames, 1-pt & 2-pt Alignment, Audit & Rollback) */}
      <BimCoordinatesModal
        open={coordsModalOpen}
        onClose={() => setCoordsModalOpen(false)}
        projectId={projectId}
        coordinateSystem={projectCoords}
        activeFrame={activeFrame}
        onSelectActiveFrame={setActiveFrame}
        displayUnit={displayUnit}
        onSelectDisplayUnit={setDisplayUnit}
        userTempOrigin={userTempOrigin}
        onUpdateUserTempOrigin={setUserTempOrigin}
        pickedInternalPoint={pickedInternalPoint}
        pickedPointLabel={pickedPointLabel}
        onStartPickPointFromViewport={(slot) => {
          setCoordinatePickSlot(slot);
          setCoordsModalOpen(false);
          showToast('روی نقطه دلخواه در نمای مدل کلیک کنید (Esc برای لغو).', 'info');
        }}
        ifcGeoreference={
          activeVersion?.validationReport
            ? {
                status: activeVersion.validationReport.georeferenceStatus,
                rawSummary: activeVersion.validationReport.georeferenceSummary,
              }
            : null
        }
        canManage={canManageBim}
        apiFetch={apiFetch}
        onCoordinateSystemSynced={() => {
          void refresh();
        }}
        showToast={showToast}
      />

      {/* Tool Defaults / Selection Settings Modal (Single & Multi-Select) */}
      <BimToolSettingsModal
        key={toolSettingsOpen ? `settings_${selectedIds.join('_')}_${activeTool}` : 'settings_closed'}
        open={toolSettingsOpen}
        onClose={() => setToolSettingsOpen(false)}
        activeToolLabel={activeTool}
        selectedElements={selectedElements}
        toolDefaults={
          {
            thicknessM: drawThickness,
            heightM: drawHeight,
            baseOffsetM: baseOffset,
            referenceLine,
            geometryMethod,
            compositeId: activeComposite.id,
            layerId: activeLayerId,
            typeId: activeTypeId,
            fireRating: activeComposite.fireRating || 'REI 60',
            isExternal: activeComposite.category === 'wall_ext',
            loadBearing: true,
          } satisfies BimToolDefaultValues
        }
        library={projectLibrary}
        stories={displayedStories.map((s) => s.name)}
        canManage={canManageBim}
        onApplyToolDefaults={(next) => {
          setDrawThickness(next.thicknessM);
          setDrawHeight(next.heightM);
          setBaseOffset(next.baseOffsetM);
          setReferenceLine(next.referenceLine);
          setGeometryMethod(next.geometryMethod);
          setActiveCompositeId(next.compositeId);
          setActiveLayerId(next.layerId);
          const l = projectLibrary.layers.find((x) => x.id === next.layerId);
          if (l) setActiveLayerName(l.name);
          setActiveTypeId(next.typeId);
          showToast('پیش‌فرض‌های ابزار ذخیره شد.', 'info');
        }}
        onApplyToSelectedElements={(patch) => {
          for (const el of selectedElements) {
            if (!guardElementMutation(el)) return;
          }
          const selSet = new Set(selectedIds);
          const next = displayedElements.map((el) => {
            if (!selSet.has(el.globalId)) return el;
            const dims: [number, number, number] = [
              el.dimensions[0],
              patch.heightM ?? el.dimensions[1],
              patch.thicknessM ?? el.dimensions[2],
            ];
            return {
              ...el,
              name: patch.name || el.name,
              storey: patch.storey || el.storey,
              dimensions: dims,
              baseOffset: patch.baseOffset ?? el.baseOffset,
              compositeId: patch.compositeId || el.compositeId,
              layerId: patch.layerId || el.layerId,
              layerName: patch.layerName || el.layerName,
              typeRevisionPolicy: patch.typeRevisionPolicy || el.typeRevisionPolicy,
              psets: {
                ...el.psets,
                fireRating: patch.fireRating ?? el.psets?.fireRating,
              },
            };
          });
          pushEdit(next);
          showToast('تغییرات روی المان‌های انتخاب‌شده اعمال شد.');
        }}
      />

      {/* ArchiCAD Story Settings / Revit Levels Modal */}
      <StorySettingsModal
        open={storyModalOpen}
        stories={displayedStories}
        activeStorey={effectiveActiveStorey}
        onClose={() => setStoryModalOpen(false)}
        onUpdateStory={handleUpdateStory}
        onInsertStory={handleInsertStory}
        onDeleteStory={handleDeleteStory}
        onSelectActiveStory={(st) => {
          setActiveStorey(st.name);
          setStoreyBaseY(st.elevation);
          setDrawHeight(Math.max(2.0, Math.round((st.heightToNext - 0.25) * 100) / 100));
        }}
      />

      {/* ArchiCAD Composites / Multi-Layer Construction Assembly Editor Modal */}
      <CompositeConstructionModal
        key={compositeModalOpen ? `comp_${compositeModalId}` : 'comp_closed'}
        open={compositeModalOpen}
        composites={composites}
        selectedCompositeId={compositeModalId}
        onClose={() => setCompositeModalOpen(false)}
        onSaveComposite={handleSaveComposite}
        onUseCompositeForDrawing={(compId) => {
          handleSelectComposite(compId);
          setCompositeModalOpen(false);
          showToast('ساختار چندلایه انتخاب‌شده برای ترسیم فعال شد.', 'info');
        }}
      />

      {/* Keyboard Shortcuts & Escape Chain Modal */}
      <BimShortcutsModal open={shortcutsModalOpen} onClose={() => setShortcutsModalOpen(false)} />
    </div>
  );
}
