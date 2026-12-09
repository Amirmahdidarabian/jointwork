/**
 * Jointwork BIM Element Library, Parametric Templates, Types vs Instances, Favorites,
 * Materials/Profiles/Composites, Layer Sets, and Strict Analytical Geometry Validators.
 */

import type {
  BimElementQuantity,
  BimLayerDefinition,
  BimLayerSet,
  ConstructionComposite,
} from './types';
import { DEFAULT_CONSTRUCTION_COMPOSITES, getCompositeTotalThicknessM } from './bimCad';

export type BimLibraryCategory = 'wall' | 'beam' | 'column' | 'slab';

export interface BimMaterialAttribute {
  id: string;
  code: string;
  name: string;
  colorHex: string;
  densityKgM3: number;
  thermalLambda: number;
  category: 'concrete' | 'masonry' | 'steel' | 'insulation' | 'finish' | 'glass';
}

export interface BimProfileAttribute {
  id: string;
  code: string;
  name: string;
  shape: 'rectangle' | 'circle' | 'i_section' | 'l_section';
  allowedCategories: BimLibraryCategory[];
  widthM: number;
  depthM: number;
  flangeThicknessM?: number;
  webThicknessM?: number;
  origin: [number, number];
}

export interface BimElementTemplate {
  id: string;
  code: string;
  name: string;
  category: BimLibraryCategory;
  revision: number;
  scope: 'system_jointwork';
  geometryRecipe: 'wall_straight_extrusion' | 'beam_axis_extrusion' | 'column_vertical_extrusion' | 'slab_polygon_extrusion';
  description: string;
  constraints: {
    minThicknessM: number;
    maxThicknessM: number;
    minHeightM: number;
    maxHeightM: number;
  };
}

export interface BimElementType {
  id: string;
  projectId: string;
  code: string;
  name: string;
  category: BimLibraryCategory;
  templateId: string;
  status: 'draft' | 'published' | 'archived';
  revision: number;
  authorId: string;
  updatedAt: string;
  compositeId?: string;
  profileId?: string;
  materialId: string;
  defaultLayerId: string;
  defaultParams: {
    thicknessM: number;
    heightM: number;
    widthM?: number;
    referenceLine?: 'center' | 'outer' | 'inner' | 'core_outer' | 'core_inner';
    fireRating?: string;
    isExternal?: boolean;
    loadBearing?: boolean;
  };
  /** Unsaved draft edits kept separate from published parameters until Publish */
  draftPatch?: {
    name?: string;
    thicknessM?: number;
    heightM?: number;
    widthM?: number;
    materialId?: string;
    compositeId?: string;
    profileId?: string;
    defaultLayerId?: string;
    fireRating?: string;
    editedBy?: string;
    editedAt?: string;
  };
}

export interface BimToolFavorite {
  id: string;
  projectId: string;
  ownerId: string;
  name: string;
  category: BimLibraryCategory;
  typeId: string;
  typeRevision: number;
  /** Whitelisted placement defaults ONLY — never element IDs, host IDs, coordinates, or quantities */
  defaults: {
    thicknessM: number;
    heightM: number;
    baseOffsetM: number;
    referenceLine: 'center' | 'outer' | 'inner' | 'core_outer' | 'core_inner';
    layerId: string;
    geometryMethod: 'single' | 'chained' | 'rectangle';
  };
  createdAt: string;
}

export interface BimSavedView {
  id: string;
  projectId: string;
  name: string;
  viewMode: '3d' | 'plan' | 'section' | 'elevation' | 'sheet' | 'schedule';
  activeStorey: string;
  detailLevel: 'detail' | 'schematic';
  hiddenLayerIds: string[];
  sectionActive: boolean;
  sectionAxis: 'x' | 'y' | 'z';
  sectionOffset: number;
  createdBy: string;
  createdAt: string;
}

export interface ProjectBimLibrary {
  projectId: string;
  materials: BimMaterialAttribute[];
  profiles: BimProfileAttribute[];
  templates: BimElementTemplate[];
  types: BimElementType[];
  favorites: BimToolFavorite[];
  layers: BimLayerDefinition[];
  layerSets: BimLayerSet[];
  savedViews: BimSavedView[];
}

export const SYSTEM_BIM_TEMPLATES: BimElementTemplate[] = [
  {
    id: 'tpl_wall_std',
    code: 'JW-TPL-WALL',
    name: 'قالب پارامتریک دیوار مستقیم و چندلایه',
    category: 'wall',
    revision: 1,
    scope: 'system_jointwork',
    geometryRecipe: 'wall_straight_extrusion',
    description: 'دیوار اکسترودشده با خط مرجع قابل تنظیم و ساختار مرکب چندلایه یا تک‌مصالحی (بدون ادعای اجرای RFA/GDL).',
    constraints: { minThicknessM: 0.05, maxThicknessM: 1.2, minHeightM: 0.5, maxHeightM: 12 },
  },
  {
    id: 'tpl_beam_std',
    code: 'JW-TPL-BEAM',
    name: 'قالب پارامتریک تیر سازه‌ای مستقیم',
    category: 'beam',
    revision: 1,
    scope: 'system_jointwork',
    geometryRecipe: 'beam_axis_extrusion',
    description: 'تیر خطی با مقطع مستطیلی یا پروفیل بسته معتبر و محاسبه دقیق طول محور و حجم مقطع.',
    constraints: { minThicknessM: 0.1, maxThicknessM: 1.5, minHeightM: 0.15, maxHeightM: 2.0 },
  },
  {
    id: 'tpl_column_std',
    code: 'JW-TPL-COL',
    name: 'قالب پارامتریک ستون قائم سازه‌ای',
    category: 'column',
    revision: 1,
    scope: 'system_jointwork',
    geometryRecipe: 'column_vertical_extrusion',
    description: 'ستون قائم با مقطع مستطیلی یا دایره‌ای، قید طبقه مبنا/ارتفاع و زاویه چرخش.',
    constraints: { minThicknessM: 0.15, maxThicknessM: 2.0, minHeightM: 1.0, maxHeightM: 15 },
  },
  {
    id: 'tpl_slab_std',
    code: 'JW-TPL-SLAB',
    name: 'قالب پارامتریک دال چندضلعی / مستطیلی',
    category: 'slab',
    revision: 1,
    scope: 'system_jointwork',
    geometryRecipe: 'slab_polygon_extrusion',
    description: 'دال افقی با ضخامت ثابت یا ساختار مرکب، اعتبارسنجی چندضلعی بدون خودمتقاطعی و کسر بازشوهای معتبر.',
    constraints: { minThicknessM: 0.08, maxThicknessM: 1.2, minHeightM: 0.08, maxHeightM: 1.2 },
  },
];

export const DEFAULT_BIM_MATERIALS: BimMaterialAttribute[] = [
  { id: 'mat_concrete_c30', code: 'M-C30', name: 'بتن مسلح C30', colorHex: '#64748B', densityKgM3: 2450, thermalLambda: 2.1, category: 'concrete' },
  { id: 'mat_concrete_c35', code: 'M-C35', name: 'بتن مسلح C35 سازه‌ای', colorHex: '#475569', densityKgM3: 2500, thermalLambda: 2.1, category: 'concrete' },
  { id: 'mat_brick_clay', code: 'M-BRK', name: 'بلوک سفال مجوف فوم‌دار', colorHex: '#C26D4A', densityKgM3: 950, thermalLambda: 0.36, category: 'masonry' },
  { id: 'mat_aac_block', code: 'M-AAC', name: 'بلوک هبلکس AAC', colorHex: '#CBD5E1', densityKgM3: 600, thermalLambda: 0.16, category: 'masonry' },
  { id: 'mat_travertine', code: 'M-TRV', name: 'سنگ تراورتن نما', colorHex: '#D8C7B2', densityKgM3: 2350, thermalLambda: 1.4, category: 'finish' },
  { id: 'mat_rockwool', code: 'M-RKW', name: 'عایق پشم‌سنگ دانسیته ۸۰', colorHex: '#FACC15', densityKgM3: 80, thermalLambda: 0.038, category: 'insulation' },
  { id: 'mat_steel_st37', code: 'M-ST37', name: 'فولاد سازه‌ای ST37', colorHex: '#334155', densityKgM3: 7850, thermalLambda: 50, category: 'steel' },
];

export const DEFAULT_BIM_PROFILES: BimProfileAttribute[] = [
  { id: 'prf_col_40x40', code: 'P-C40', name: 'مقطع مربع ۴۰×۴۰ سانتی‌متر', shape: 'rectangle', allowedCategories: ['column'], widthM: 0.4, depthM: 0.4, origin: [0, 0] },
  { id: 'prf_col_50x50', code: 'P-C50', name: 'مقطع مربع ۵۰×۵۰ سانتی‌متر', shape: 'rectangle', allowedCategories: ['column'], widthM: 0.5, depthM: 0.5, origin: [0, 0] },
  { id: 'prf_col_d45', code: 'P-D45', name: 'مقطع دایره‌ای قطر ۴۵ سانتی‌متر', shape: 'circle', allowedCategories: ['column'], widthM: 0.45, depthM: 0.45, origin: [0, 0] },
  { id: 'prf_beam_30x35', code: 'P-B35', name: 'مقطع تیر بتنی ۳۰×۳۵ سانتی‌متر', shape: 'rectangle', allowedCategories: ['beam'], widthM: 0.3, depthM: 0.35, origin: [0, 0] },
  { id: 'prf_beam_ipe240', code: 'P-IPE240', name: 'تیرآهن IPE 240 (فولادی)', shape: 'i_section', allowedCategories: ['beam'], widthM: 0.12, depthM: 0.24, flangeThicknessM: 0.0098, webThicknessM: 0.0062, origin: [0, 0] },
];

export const DEFAULT_PROJECT_LAYERS: BimLayerDefinition[] = [
  { id: 'lyr_wall_ext', name: 'معماری - دیوار خارجی', discipline: 'architecture', locked: false, colorHex: '#0E7C7B' },
  { id: 'lyr_wall_int', name: 'معماری - تیغه داخلی', discipline: 'architecture', locked: false, colorHex: '#64748B' },
  { id: 'lyr_struct', name: 'سازه - باربر', discipline: 'civil', locked: false, colorHex: '#334155' },
  { id: 'lyr_slab', name: 'کف و سقف', discipline: 'civil', locked: false, colorHex: '#0284C7' },
  { id: 'lyr_openings', name: 'در و پنجره', discipline: 'architecture', locked: false, colorHex: '#D97706' },
  { id: 'lyr_ifc_ref', name: 'مرجع IFC (فقط‌خواندنی)', discipline: 'architecture', locked: true, colorHex: '#7C3AED' },
];

export const DEFAULT_LAYER_SETS: BimLayerSet[] = [
  { id: 'lset_all', name: 'نمایش کامل همه لایه‌ها', hiddenLayerIds: [] },
  { id: 'lset_arch', name: 'ترکیب معماری (بدون سازه)', hiddenLayerIds: ['lyr_struct'] },
  { id: 'lset_struct', name: 'ترکیب سازه (ستون، تیر، دال)', hiddenLayerIds: ['lyr_wall_int', 'lyr_openings'] },
];

export function createDefaultBimLibrary(projectId: string): ProjectBimLibrary {
  const now = '2026-12-01T08:00:00.000Z';
  const extComp = DEFAULT_CONSTRUCTION_COMPOSITES.find((c) => c.id === 'EXT_W30')!;
  const intComp = DEFAULT_CONSTRUCTION_COMPOSITES.find((c) => c.id === 'INT_W15')!;
  const strComp = DEFAULT_CONSTRUCTION_COMPOSITES.find((c) => c.id === 'STR_W25')!;
  const slbComp = DEFAULT_CONSTRUCTION_COMPOSITES.find((c) => c.id === 'SLB_F32')!;

  const types: BimElementType[] = [
    {
      id: 'type_wall_ext30',
      projectId,
      code: 'WT-EW30',
      name: 'دیوار خارجی نماسنگ + عایق (۳۰ سانتی)',
      category: 'wall',
      templateId: 'tpl_wall_std',
      status: 'published',
      revision: 1,
      authorId: 'usr_pm',
      updatedAt: now,
      compositeId: extComp.id,
      materialId: 'mat_brick_clay',
      defaultLayerId: 'lyr_wall_ext',
      defaultParams: {
        thicknessM: getCompositeTotalThicknessM(extComp),
        heightM: 3.0,
        referenceLine: 'center',
        fireRating: 'REI 120',
        isExternal: true,
        loadBearing: false,
      },
    },
    {
      id: 'type_wall_int15',
      projectId,
      code: 'WT-IW15',
      name: 'تیغه داخلی هبلکس AAC (۱۵ سانتی)',
      category: 'wall',
      templateId: 'tpl_wall_std',
      status: 'published',
      revision: 1,
      authorId: 'usr_pm',
      updatedAt: now,
      compositeId: intComp.id,
      materialId: 'mat_aac_block',
      defaultLayerId: 'lyr_wall_int',
      defaultParams: {
        thicknessM: getCompositeTotalThicknessM(intComp),
        heightM: 3.0,
        referenceLine: 'center',
        fireRating: 'EI 60',
        isExternal: false,
        loadBearing: false,
      },
    },
    {
      id: 'type_wall_shear25',
      projectId,
      code: 'WT-SW25',
      name: 'دیوار برشی بتن مسلح C35 (۲۵ سانتی)',
      category: 'wall',
      templateId: 'tpl_wall_std',
      status: 'published',
      revision: 1,
      authorId: 'usr_pm',
      updatedAt: now,
      compositeId: strComp.id,
      materialId: 'mat_concrete_c35',
      defaultLayerId: 'lyr_struct',
      defaultParams: {
        thicknessM: getCompositeTotalThicknessM(strComp),
        heightM: 3.0,
        referenceLine: 'center',
        fireRating: 'REI 180',
        isExternal: false,
        loadBearing: true,
      },
    },
    {
      id: 'type_beam_b35',
      projectId,
      code: 'BM-30x35',
      name: 'تیر اصلی بتن مسلح ۳۰×۳۵',
      category: 'beam',
      templateId: 'tpl_beam_std',
      status: 'published',
      revision: 1,
      authorId: 'usr_pm',
      updatedAt: now,
      compositeId: 'BEM_B35',
      profileId: 'prf_beam_30x35',
      materialId: 'mat_concrete_c30',
      defaultLayerId: 'lyr_struct',
      defaultParams: {
        thicknessM: 0.3,
        heightM: 0.35,
        widthM: 0.3,
        referenceLine: 'center',
        fireRating: 'R 90',
        isExternal: false,
        loadBearing: true,
      },
    },
    {
      id: 'type_col_c40',
      projectId,
      code: 'CL-40x40',
      name: 'ستون بتن مسلح ۴۰×۴۰ سازه‌ای',
      category: 'column',
      templateId: 'tpl_column_std',
      status: 'published',
      revision: 1,
      authorId: 'usr_pm',
      updatedAt: now,
      compositeId: 'COL_C40',
      profileId: 'prf_col_40x40',
      materialId: 'mat_concrete_c30',
      defaultLayerId: 'lyr_struct',
      defaultParams: {
        thicknessM: 0.4,
        widthM: 0.4,
        heightM: 3.0,
        fireRating: 'R 120',
        isExternal: false,
        loadBearing: true,
      },
    },
    {
      id: 'type_slab_f32',
      projectId,
      code: 'SL-32',
      name: 'دال کف بتنی با عایق صوتی (۳۲ سانتی)',
      category: 'slab',
      templateId: 'tpl_slab_std',
      status: 'published',
      revision: 1,
      authorId: 'usr_pm',
      updatedAt: now,
      compositeId: slbComp.id,
      materialId: 'mat_concrete_c30',
      defaultLayerId: 'lyr_slab',
      defaultParams: {
        thicknessM: getCompositeTotalThicknessM(slbComp),
        heightM: getCompositeTotalThicknessM(slbComp),
        fireRating: 'REI 120',
        isExternal: false,
        loadBearing: true,
      },
    },
  ];

  const favorites: BimToolFavorite[] = [
    {
      id: 'fav_ext_wall',
      projectId,
      ownerId: 'usr_pm',
      name: 'پیش‌فرض دیوار پیرامونی ۳۰ سانتی',
      category: 'wall',
      typeId: 'type_wall_ext30',
      typeRevision: 1,
      defaults: {
        thicknessM: 0.3,
        heightM: 3.0,
        baseOffsetM: 0,
        referenceLine: 'outer',
        layerId: 'lyr_wall_ext',
        geometryMethod: 'chained',
      },
      createdAt: now,
    },
    {
      id: 'fav_int_part',
      projectId,
      ownerId: 'usr_pm',
      name: 'پیش‌فرض تیغه داخلی ۱۵ سانتی',
      category: 'wall',
      typeId: 'type_wall_int15',
      typeRevision: 1,
      defaults: {
        thicknessM: 0.15,
        heightM: 3.0,
        baseOffsetM: 0,
        referenceLine: 'center',
        layerId: 'lyr_wall_int',
        geometryMethod: 'single',
      },
      createdAt: now,
    },
  ];

  const savedViews: BimSavedView[] = [
    {
      id: 'sview_3d_iso',
      projectId,
      name: 'پرسپکتیو کلی سه‌بعدی (پیش‌فرض)',
      viewMode: '3d',
      activeStorey: 'طبقه همکف',
      detailLevel: 'detail',
      hiddenLayerIds: [],
      sectionActive: false,
      sectionAxis: 'y',
      sectionOffset: 2.2,
      createdBy: 'usr_pm',
      createdAt: now,
    },
    {
      id: 'sview_plan_gf',
      projectId,
      name: 'پلان اجرایی طبقه همکف (۱:۵۰)',
      viewMode: 'plan',
      activeStorey: 'طبقه همکف',
      detailLevel: 'detail',
      hiddenLayerIds: [],
      sectionActive: false,
      sectionAxis: 'y',
      sectionOffset: 2.2,
      createdBy: 'usr_pm',
      createdAt: now,
    },
  ];

  return {
    projectId,
    materials: DEFAULT_BIM_MATERIALS.map((m) => ({ ...m })),
    profiles: DEFAULT_BIM_PROFILES.map((p) => ({ ...p, allowedCategories: [...p.allowedCategories] })),
    templates: SYSTEM_BIM_TEMPLATES.map((t) => ({ ...t, constraints: { ...t.constraints } })),
    types,
    favorites,
    layers: DEFAULT_PROJECT_LAYERS.map((l) => ({ ...l })),
    layerSets: DEFAULT_LAYER_SETS.map((ls) => ({ ...ls, hiddenLayerIds: [...ls.hiddenLayerIds] })),
    savedViews,
  };
}

/* ================= TYPE VS INSTANCE LIFECYCLE RULES ================= */

export function countAffectedTrackingInstances(
  elements: BimElementQuantity[],
  typeId: string
): { totalLinked: number; trackingCount: number; pinnedCount: number } {
  const linked = elements.filter((el) => el.typeId === typeId && el.originKind !== 'ifc_reference');
  const pinnedCount = linked.filter((el) => el.typeRevisionPolicy === 'pinned').length;
  return {
    totalLinked: linked.length,
    trackingCount: linked.length - pinnedCount,
    pinnedCount,
  };
}

/**
 * Publishes a draft on an ElementType (incrementing revision) and atomically updates ONLY
 * instances whose typeRevisionPolicy !== 'pinned' (and never touches read-only IFC references).
 */
export function publishTypeAndSyncInstances(
  typeDef: BimElementType,
  elements: BimElementQuantity[],
  actorId: string,
  nowIso: string
): {
  publishedType: BimElementType;
  updatedElements: BimElementQuantity[];
  updatedCount: number;
  pinnedSkippedCount: number;
} {
  const patch = typeDef.draftPatch;
  const nextParams = {
    ...typeDef.defaultParams,
    thicknessM: patch?.thicknessM ?? typeDef.defaultParams.thicknessM,
    heightM: patch?.heightM ?? typeDef.defaultParams.heightM,
    widthM: patch?.widthM ?? typeDef.defaultParams.widthM,
    fireRating: patch?.fireRating ?? typeDef.defaultParams.fireRating,
  };
  const nextType: BimElementType = {
    ...typeDef,
    name: patch?.name?.trim() || typeDef.name,
    materialId: patch?.materialId || typeDef.materialId,
    compositeId: patch?.compositeId ?? typeDef.compositeId,
    profileId: patch?.profileId ?? typeDef.profileId,
    defaultLayerId: patch?.defaultLayerId || typeDef.defaultLayerId,
    defaultParams: nextParams,
    draftPatch: undefined,
    status: 'published',
    revision: typeDef.revision + 1,
    authorId: actorId,
    updatedAt: nowIso,
  };

  let updatedCount = 0;
  let pinnedSkippedCount = 0;

  const updatedElements = elements.map((el) => {
    if (el.typeId !== typeDef.id || el.originKind === 'ifc_reference') return el;
    if (el.typeRevisionPolicy === 'pinned') {
      pinnedSkippedCount += 1;
      return el;
    }
    updatedCount += 1;
    const dims: [number, number, number] = [...el.dimensions];
    let nextValue = el.value;
    if (nextType.category === 'wall') {
      if (dims[0] >= dims[2]) dims[2] = nextParams.thicknessM;
      else dims[0] = nextParams.thicknessM;
      dims[1] = nextParams.heightM;
      nextValue = Math.round(Math.max(dims[0], dims[2]) * dims[1] * 100) / 100;
    } else if (nextType.category === 'column') {
      dims[0] = nextParams.widthM ?? nextParams.thicknessM;
      dims[1] = nextParams.heightM;
      dims[2] = nextParams.thicknessM;
      nextValue = Math.round(dims[0] * dims[1] * dims[2] * 100) / 100;
    } else if (nextType.category === 'beam') {
      dims[1] = nextParams.heightM;
      dims[2] = nextParams.thicknessM;
      nextValue = Math.round(dims[0] * dims[1] * dims[2] * 100) / 100;
    } else if (nextType.category === 'slab') {
      dims[1] = nextParams.thicknessM;
      nextValue = Math.round(dims[0] * dims[2] * 100) / 100;
    }
    return {
      ...el,
      typeRevision: nextType.revision,
      typeCode: nextType.code,
      compositeId: nextType.compositeId,
      dimensions: dims,
      value: nextValue,
      psets: {
        ...el.psets,
        fireRating: nextParams.fireRating,
        reference: nextType.code,
      },
    };
  });

  return { publishedType: nextType, updatedElements, updatedCount, pinnedSkippedCount };
}

export function canDeleteElementType(
  typeId: string,
  elements: BimElementQuantity[]
): { allowed: boolean; referencingCount: number; reason?: string } {
  const referencingCount = elements.filter((el) => el.typeId === typeId).length;
  if (referencingCount > 0) {
    return {
      allowed: false,
      referencingCount,
      reason: `حذف تیپ مجاز نیست؛ ${referencingCount} نمونه فعال در مدل به این تیپ ارجاع دارند. می‌توانید آن را بایگانی کنید.`,
    };
  }
  return { allowed: true, referencingCount: 0 };
}

/**
 * Create a sanitized Favorite preset — guarantees NO element ID, host ID, coordinates, or quantities leak.
 */
export function buildSanitizedFavorite(params: {
  projectId: string;
  ownerId: string;
  name: string;
  typeDef: BimElementType;
  baseOffsetM?: number;
  referenceLine?: 'center' | 'outer' | 'inner' | 'core_outer' | 'core_inner';
  geometryMethod?: 'single' | 'chained' | 'rectangle';
}): BimToolFavorite {
  return {
    id: `fav_${Date.now().toString(36)}_${Math.floor(Math.random() * 900 + 100)}`,
    projectId: params.projectId,
    ownerId: params.ownerId,
    name: params.name.trim() || `دلخواه — ${params.typeDef.name}`,
    category: params.typeDef.category,
    typeId: params.typeDef.id,
    typeRevision: params.typeDef.revision,
    defaults: {
      thicknessM: params.typeDef.defaultParams.thicknessM,
      heightM: params.typeDef.defaultParams.heightM,
      baseOffsetM: Number.isFinite(params.baseOffsetM) ? Number(params.baseOffsetM) : 0,
      referenceLine: params.referenceLine || params.typeDef.defaultParams.referenceLine || 'center',
      layerId: params.typeDef.defaultLayerId,
      geometryMethod: params.geometryMethod || 'chained',
    },
    createdAt: new Date().toISOString(),
  };
}

/* ================= ANALYTICAL GEOMETRY VALIDATION & QUANTITIES ================= */

export interface AnalyticalQuantityResult {
  valid: boolean;
  error?: string;
  lengthM?: number;
  sectionAreaM2?: number;
  grossAreaM2?: number;
  netAreaM2?: number;
  grossVolumeM3?: number;
  netVolumeM3?: number;
  method: string;
}

export function validateAndComputeWall(params: {
  start: [number, number];
  end: [number, number];
  thicknessM: number;
  heightM: number;
  openingAreaM2?: number;
}): AnalyticalQuantityResult {
  const len = Math.hypot(params.end[0] - params.start[0], params.end[1] - params.start[1]);
  if (!Number.isFinite(len) || len < 0.05) {
    return { valid: false, error: 'نقاط ابتدا و انتهای دیوار منطبق یا کوتاه‌تر از ۵ سانتی‌متر هستند.', method: 'analytical_wall' };
  }
  if (!Number.isFinite(params.thicknessM) || params.thicknessM <= 0) {
    return { valid: false, error: 'ضخامت دیوار باید عددی مثبت باشد.', method: 'analytical_wall' };
  }
  if (!Number.isFinite(params.heightM) || params.heightM <= 0) {
    return { valid: false, error: 'ارتفاع / تراز بالای دیوار نامعتبر است.', method: 'analytical_wall' };
  }
  const grossArea = Math.round(len * params.heightM * 1000) / 1000;
  const opening = Math.max(0, params.openingAreaM2 ?? 0);
  if (opening >= grossArea) {
    return { valid: false, error: 'مساحت بازشو نمی‌تواند بزرگ‌تر یا مساوی سطح ناخالص دیوار باشد.', method: 'analytical_wall' };
  }
  const netArea = Math.round((grossArea - opening) * 1000) / 1000;
  const grossVol = Math.round(grossArea * params.thicknessM * 1000) / 1000;
  const netVol = Math.round(netArea * params.thicknessM * 1000) / 1000;
  return {
    valid: true,
    lengthM: Math.round(len * 1000) / 1000,
    grossAreaM2: grossArea,
    netAreaM2: netArea,
    grossVolumeM3: grossVol,
    netVolumeM3: netVol,
    method: 'analytical_straight_wall_extrusion',
  };
}

export function validateAndComputeBeam(params: {
  start: [number, number];
  end: [number, number];
  widthM: number;
  depthM: number;
}): AnalyticalQuantityResult {
  const axisLen = Math.hypot(params.end[0] - params.start[0], params.end[1] - params.start[1]);
  if (!Number.isFinite(axisLen) || axisLen < 0.1) {
    return { valid: false, error: 'دهانه تیر صفر یا نامعتبر است.', method: 'analytical_beam' };
  }
  if (!Number.isFinite(params.widthM) || params.widthM <= 0 || !Number.isFinite(params.depthM) || params.depthM <= 0) {
    return { valid: false, error: 'ابعاد مقطع تیر باید مثبت باشند.', method: 'analytical_beam' };
  }
  const secArea = Math.round(params.widthM * params.depthM * 10000) / 10000;
  const vol = Math.round(secArea * axisLen * 1000) / 1000;
  return {
    valid: true,
    lengthM: Math.round(axisLen * 1000) / 1000,
    sectionAreaM2: secArea,
    grossVolumeM3: vol,
    netVolumeM3: vol,
    method: 'analytical_straight_uncut_beam_extrusion',
  };
}

export function validateAndComputeColumn(params: {
  shape: 'rectangle' | 'circle';
  widthM: number;
  depthM: number;
  heightM: number;
}): AnalyticalQuantityResult {
  if (!Number.isFinite(params.heightM) || params.heightM <= 0) {
    return { valid: false, error: 'ارتفاع ستون باید عددی مثبت باشد.', method: 'analytical_column' };
  }
  if (!Number.isFinite(params.widthM) || params.widthM <= 0 || !Number.isFinite(params.depthM) || params.depthM <= 0) {
    return { valid: false, error: 'ابعاد مقطع ستون باید عددی مثبت باشند.', method: 'analytical_column' };
  }
  const secArea =
    params.shape === 'circle'
      ? Math.round(Math.PI * Math.pow(params.widthM / 2, 2) * 10000) / 10000
      : Math.round(params.widthM * params.depthM * 10000) / 10000;
  const vol = Math.round(secArea * params.heightM * 1000) / 1000;
  return {
    valid: true,
    lengthM: Math.round(params.heightM * 1000) / 1000,
    sectionAreaM2: secArea,
    grossVolumeM3: vol,
    netVolumeM3: vol,
    method: params.shape === 'circle' ? 'analytical_circular_column' : 'analytical_rect_column',
  };
}

function segmentsProperlyIntersect(
  a: [number, number],
  b: [number, number],
  c: [number, number],
  d: [number, number]
): boolean {
  const ccw = (p1: [number, number], p2: [number, number], p3: [number, number]) =>
    (p3[1] - p1[1]) * (p2[0] - p1[0]) - (p2[1] - p1[1]) * (p3[0] - p1[0]);
  const d1 = ccw(a, b, c);
  const d2 = ccw(a, b, d);
  const d3 = ccw(c, d, a);
  const d4 = ccw(c, d, b);
  return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9));
}

export function polygonArea2D(ring: Array<[number, number]>): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

export function isPolygonSelfIntersecting(ring: Array<[number, number]>): boolean {
  const n = ring.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // adjacent closing edge
      const c = ring[j];
      const d = ring[(j + 1) % n];
      if (segmentsProperlyIntersect(a, b, c, d)) return true;
    }
  }
  return false;
}

function pointInPolygon2D(pt: [number, number], ring: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect =
      yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function validateAndComputeSlab(params: {
  outerRing: Array<[number, number]>;
  holes?: Array<Array<[number, number]>>;
  thicknessM: number;
}): AnalyticalQuantityResult {
  if (!Number.isFinite(params.thicknessM) || params.thicknessM <= 0) {
    return { valid: false, error: 'ضخامت دال باید عددی مثبت باشد.', method: 'analytical_slab' };
  }
  if (!Array.isArray(params.outerRing) || params.outerRing.length < 3) {
    return { valid: false, error: 'مرز دال باید حداقل ۳ رأس معتبر داشته باشد.', method: 'analytical_slab' };
  }
  if (isPolygonSelfIntersecting(params.outerRing)) {
    return { valid: false, error: 'مرز دال خودمتقاطع است؛ چندضلعی نامعتبر ثبت نمی‌شود.', method: 'analytical_slab' };
  }
  const grossArea = polygonArea2D(params.outerRing);
  if (grossArea < 0.04) {
    return { valid: false, error: 'مساحت مرز دال صفر یا ناچیز است.', method: 'analytical_slab' };
  }

  let holesArea = 0;
  for (const hole of params.holes ?? []) {
    if (hole.length < 3 || isPolygonSelfIntersecting(hole)) {
      return { valid: false, error: 'بازشوی داخلی دال خودمتقاطع یا نامعتبر است.', method: 'analytical_slab' };
    }
    for (const pt of hole) {
      if (!pointInPolygon2D(pt, params.outerRing)) {
        return { valid: false, error: 'بازشوی داخلی باید کاملاً درون مرز بیرونی دال قرار بگیرد.', method: 'analytical_slab' };
      }
    }
    holesArea += polygonArea2D(hole);
  }

  if (holesArea >= grossArea) {
    return { valid: false, error: 'مجموع مساحت بازشوهای دال نمی‌تواند از مساحت کل دال بیشتر باشد.', method: 'analytical_slab' };
  }

  const netArea = Math.round((grossArea - holesArea) * 1000) / 1000;
  const roundedGross = Math.round(grossArea * 1000) / 1000;
  return {
    valid: true,
    grossAreaM2: roundedGross,
    netAreaM2: netArea,
    grossVolumeM3: Math.round(roundedGross * params.thicknessM * 1000) / 1000,
    netVolumeM3: Math.round(netArea * params.thicknessM * 1000) / 1000,
    method: 'analytical_shoelace_polygon_slab',
  };
}

/**
 * Checks whether a layer is locked on a project (used by BOTH UI and Server HTTP validation).
 */
export function isLayerLockedForElement(
  el: Pick<BimElementQuantity, 'layerId' | 'layerName' | 'originKind'>,
  layers: BimLayerDefinition[]
): { locked: boolean; reason?: string } {
  if (el.originKind === 'ifc_reference') {
    return {
      locked: true,
      reason: 'این المان «مرجع IFC / فقط‌خواندنی» است و ویرایش مستقیم روی آن مجاز نیست.',
    };
  }
  const matched = layers.find(
    (l) => (el.layerId && l.id === el.layerId) || (el.layerName && l.name === el.layerName)
  );
  if (matched?.locked) {
    return {
      locked: true,
      reason: `لایه «${matched.name}» قفل است؛ ویرایش روی عناصر این لایه در سرور مسدود شده است.`,
    };
  }
  return { locked: false };
}

/**
 * Helper to resolve default composite when creating a native element from a BimElementType.
 */
export function resolveCompositeForType(
  typeDef: BimElementType,
  composites: ConstructionComposite[]
): ConstructionComposite {
  if (typeDef.compositeId) {
    const exact = composites.find((c) => c.id === typeDef.compositeId);
    if (exact) return exact;
  }
  if (typeDef.category === 'column') {
    return composites.find((c) => c.category === 'column') || composites[0];
  }
  if (typeDef.category === 'beam') {
    return composites.find((c) => c.category === 'beam') || composites[0];
  }
  if (typeDef.category === 'slab') {
    return composites.find((c) => c.category === 'slab') || composites[0];
  }
  return composites.find((c) => c.category === 'wall_ext') || composites[0];
}
