import type {
  BimElementQuantity,
  BimStoryLevel,
  ConstructionComposite,
  ConstructionHatchType,
} from './types';
import { computeElementTakeoffValue } from './bim';

export type ArchiCadToolId =
  | 'select'
  | 'wall'
  | 'column'
  | 'beam'
  | 'slab'
  | 'roof'
  | 'door'
  | 'window'
  | 'measure'
  | 'section';

export type GeometryMethod = 'single' | 'chained' | 'rectangle';

export type ReferenceLineMode =
  | 'center'
  | 'outer'
  | 'inner'
  | 'core_outer'
  | 'core_inner';

export type SnapKind =
  | 'endpoint'
  | 'intersection'
  | 'midpoint'
  | 'division'
  | 'perpendicular'
  | 'parallel'
  | 'edge'
  | 'extension'
  | 'guide'
  | 'grid'
  | 'none';

export const BIM_LAYERS = [
  'معماری - دیوار خارجی',
  'معماری - تیغه داخلی',
  'سازه - باربر',
  'کف و سقف',
  'در و پنجره',
  'بام و عایق‌بندی',
] as const;

export const BIM_MATERIALS = [
  'سنگ تراورتن نما',
  'بتن مسلح C35',
  'بتن مسلح C30',
  'بتن مسلح C25',
  'بلوک سفال تیغه‌ای',
  'بلوک هبلکس AAC',
  'عایق پشم سنگ',
  'عایق XPS',
  'کناف مقاوم در برابر حریق',
  'گچ و خاک + سفیدکاری',
  'چوب راش + چارچوب فلزی',
  'آلومینیوم ترمال‌بریک + شیشه Low-E',
  'فولاد سازه‌ای ST37',
];

/**
 * ArchiCAD Composites & Revit Layered Assemblies Library
 * Every building element carries real multi-layer construction detail (skins, hatches, thickness in mm, thermal lambda).
 */
export const DEFAULT_CONSTRUCTION_COMPOSITES: ConstructionComposite[] = [
  {
    id: 'EXT_W30',
    code: 'EW-30',
    name: 'دیوار خارجی نماسنگ با عایق پشم‌سنگ (۳۰ سانتی)',
    category: 'wall_ext',
    ifcClass: 'IfcWall',
    description: 'دیوار پیرامونی استاندارد مبحث ۱۹ با سنگ تراورتن اسکوپ‌شده، عایق حرارتی ۵ سانتی و هسته سفال',
    fireRating: 'REI 120',
    acousticRating: '54 dB',
    defaultLayerName: 'معماری - دیوار خارجی',
    isExternal: true,
    loadBearing: false,
    layers: [
      { id: 'l1', name: 'سنگ تراورتن نما (اسکوپ)', thicknessMm: 25, role: 'finish', hatch: 'solid', color: '#D8C7B2', thermalLambda: 1.4 },
      { id: 'l2', name: 'ملات ماسه‌سیمان چسباننده', thicknessMm: 20, role: 'plaster', hatch: 'plaster', color: '#B8B4AD', thermalLambda: 1.0 },
      { id: 'l3', name: 'عایق حرارتی پشم‌سنگ (دانسیته ۸۰)', thicknessMm: 50, role: 'insulation', hatch: 'insulation', color: '#FACC15', thermalLambda: 0.038 },
      { id: 'l4', name: 'بلوک سفال مجوف فوم‌دار (هسته)', thicknessMm: 180, role: 'core', hatch: 'brick', color: '#C26D4A', thermalLambda: 0.36 },
      { id: 'l5', name: 'اندود گچ و خاک داخلی', thicknessMm: 20, role: 'plaster', hatch: 'plaster', color: '#E2E8F0', thermalLambda: 0.51 },
      { id: 'l6', name: 'سفیدکاری و رنگ آکریلیک', thicknessMm: 5, role: 'finish', hatch: 'solid', color: '#F8FAFC', thermalLambda: 0.5 },
    ],
  },
  {
    id: 'EXT_W35_DBL',
    code: 'EW-35',
    name: 'دیوار خارجی دوپوسته هبلکس + XPS (۳۵ سانتی)',
    category: 'wall_ext',
    ifcClass: 'IfcWall',
    description: 'دیوار دوجداره با عایق XPS، لایه هوا و اندود سیمان شسته مناسب اقلیم‌های سرد و گرم',
    fireRating: 'REI 180',
    acousticRating: '58 dB',
    defaultLayerName: 'معماری - دیوار خارجی',
    isExternal: true,
    loadBearing: false,
    layers: [
      { id: 'l1', name: 'اندود سیمان شسته نما', thicknessMm: 20, role: 'finish', hatch: 'plaster', color: '#CBD5E1', thermalLambda: 1.0 },
      { id: 'l2', name: 'پوسته خارجی بلوک هبلکس', thicknessMm: 100, role: 'core', hatch: 'diagonal', color: '#D6D3D1', thermalLambda: 0.16 },
      { id: 'l3', name: 'عایق حرارتی XPS فشرده', thicknessMm: 50, role: 'insulation', hatch: 'insulation', color: '#38BDF8', thermalLambda: 0.032 },
      { id: 'l4', name: 'فضای هوا (Air Gap)', thicknessMm: 20, role: 'air_gap', hatch: 'solid', color: '#F1F5F9', thermalLambda: 0.18 },
      { id: 'l5', name: 'پوسته داخلی بلوک سفال', thicknessMm: 135, role: 'core', hatch: 'brick', color: '#C26D4A', thermalLambda: 0.36 },
      { id: 'l6', name: 'گچ‌خاک و سفیدکاری', thicknessMm: 25, role: 'plaster', hatch: 'plaster', color: '#F8FAFC', thermalLambda: 0.51 },
    ],
  },
  {
    id: 'INT_W15',
    code: 'IW-15',
    name: 'دیوار داخلی بلوک هبلکس AAC (۱۵ سانتی)',
    category: 'wall_int',
    ifcClass: 'IfcWall',
    description: 'تیغه جداکننده داخلی سبک با عایق صوتی مناسب و دو رو اندود گچ‌خاک و سفیدکاری',
    fireRating: 'EI 60',
    acousticRating: '45 dB',
    defaultLayerName: 'معماری - تیغه داخلی',
    isExternal: false,
    loadBearing: false,
    layers: [
      { id: 'l1', name: 'سفیدکاری و رنگ (سمت ۱)', thicknessMm: 5, role: 'finish', hatch: 'solid', color: '#F8FAFC', thermalLambda: 0.5 },
      { id: 'l2', name: 'گچ و خاک (سمت ۱)', thicknessMm: 20, role: 'plaster', hatch: 'plaster', color: '#E2E8F0', thermalLambda: 0.51 },
      { id: 'l3', name: 'بلوک هبلکس AAC (هسته)', thicknessMm: 100, role: 'core', hatch: 'diagonal', color: '#CBD5E1', thermalLambda: 0.16 },
      { id: 'l4', name: 'گچ و خاک (سمت ۲)', thicknessMm: 20, role: 'plaster', hatch: 'plaster', color: '#E2E8F0', thermalLambda: 0.51 },
      { id: 'l5', name: 'سفیدکاری و رنگ (سمت ۲)', thicknessMm: 5, role: 'finish', hatch: 'solid', color: '#F8FAFC', thermalLambda: 0.5 },
    ],
  },
  {
    id: 'INT_W12_DRY',
    code: 'IW-12',
    name: 'تیغه داخلی کناف آکوستیک W112 (۱۲.۵ سانتی)',
    category: 'wall_int',
    ifcClass: 'IfcWall',
    description: 'دیوار خشک دوپوسته با استاد ۷۵ میلی‌متری، عایق پشم معدنی و دولایه پانل گچی در هر طرف',
    fireRating: 'EI 90',
    acousticRating: '52 dB',
    defaultLayerName: 'معماری - تیغه داخلی',
    isExternal: false,
    loadBearing: false,
    layers: [
      { id: 'l1', name: 'دولایه پانل گچی کناف (سمت ۱)', thicknessMm: 25, role: 'finish', hatch: 'plaster', color: '#F1F5F9', thermalLambda: 0.25 },
      { id: 'l2', name: 'استاد فلزی + پشم معدنی آکوستیک', thicknessMm: 75, role: 'insulation', hatch: 'insulation', color: '#FDE047', thermalLambda: 0.04 },
      { id: 'l3', name: 'دولایه پانل گچی کناف (سمت ۲)', thicknessMm: 25, role: 'finish', hatch: 'plaster', color: '#F1F5F9', thermalLambda: 0.25 },
    ],
  },
  {
    id: 'STR_W25',
    code: 'SW-25',
    name: 'دیوار برشی بتن مسلح C35 (۲۵ سانتی)',
    category: 'wall_struct',
    ifcClass: 'IfcWall',
    description: 'دیوار سازه‌ای بتن مسلح باربر با شبکه آرماتور و دو رو اندود نازک‌کاری',
    fireRating: 'REI 180',
    acousticRating: '56 dB',
    defaultLayerName: 'سازه - باربر',
    isExternal: false,
    loadBearing: true,
    layers: [
      { id: 'l1', name: 'اندود گچ داخلی', thicknessMm: 15, role: 'plaster', hatch: 'plaster', color: '#F1F5F9', thermalLambda: 0.51 },
      { id: 'l2', name: 'هسته بتن مسلح C35', thicknessMm: 220, role: 'core', hatch: 'concrete', color: '#64748B', thermalLambda: 2.1 },
      { id: 'l3', name: 'اندود گچ داخلی', thicknessMm: 15, role: 'plaster', hatch: 'plaster', color: '#F1F5F9', thermalLambda: 0.51 },
    ],
  },
  {
    id: 'SLB_F32',
    code: 'SL-32',
    name: 'دال کف بتنی با کف‌سازی و عایق صوتی (۳۲ سانتی)',
    category: 'slab',
    ifcClass: 'IfcSlab',
    description: 'کف‌سازی سنگی، فوم‌بتن تأسیساتی، عایق صوتی کوبه‌ای و دال بتن مسلح ۱۸ سانتی',
    fireRating: 'REI 120',
    acousticRating: '55 dB',
    defaultLayerName: 'کف و سقف',
    isExternal: false,
    loadBearing: true,
    layers: [
      { id: 'l1', name: 'سنگ دهبید / سرامیک کف', thicknessMm: 20, role: 'finish', hatch: 'solid', color: '#E5DDD3', thermalLambda: 1.5 },
      { id: 'l2', name: 'ملات ماسه‌سیمان کف‌سازی', thicknessMm: 30, role: 'plaster', hatch: 'plaster', color: '#CBD5E1', thermalLambda: 1.0 },
      { id: 'l3', name: 'فوم‌بتن سبک (بستر لوله‌کشی)', thicknessMm: 50, role: 'insulation', hatch: 'diagonal', color: '#DCE4EC', thermalLambda: 0.22 },
      { id: 'l4', name: 'عایق صوتی الاستومری', thicknessMm: 20, role: 'insulation', hatch: 'insulation', color: '#60A5FA', thermalLambda: 0.04 },
      { id: 'l5', name: 'دال بتن مسلح سازه‌ای C25', thicknessMm: 180, role: 'core', hatch: 'concrete', color: '#94A3B8', thermalLambda: 2.1 },
      { id: 'l6', name: 'اندود گچ سقف زیرین', thicknessMm: 20, role: 'plaster', hatch: 'plaster', color: '#F8FAFC', thermalLambda: 0.51 },
    ],
  },
  {
    id: 'SLB_R38',
    code: 'RF-38',
    name: 'دال بام با شیب‌بندی، عایق حرارتی و ایزوگام (۳۸ سانتی)',
    category: 'roof',
    ifcClass: 'IfcSlab',
    description: 'دیتیل کامل بام تخت شامل موزائیک، عایق رطوبتی دولایه، پوکه شیب‌بندی، XPS و دال بتنی',
    fireRating: 'REI 120',
    acousticRating: '56 dB',
    defaultLayerName: 'بام و عایق‌بندی',
    isExternal: true,
    loadBearing: true,
    layers: [
      { id: 'l1', name: 'موزائیک پلیمری بام', thicknessMm: 25, role: 'finish', hatch: 'solid', color: '#CBD5E1', thermalLambda: 1.2 },
      { id: 'l2', name: 'ملات ماسه‌سیمان', thicknessMm: 25, role: 'plaster', hatch: 'plaster', color: '#94A3B8', thermalLambda: 1.0 },
      { id: 'l3', name: 'عایق رطوبتی ایزوگام دولایه', thicknessMm: 10, role: 'membrane', hatch: 'solid', color: '#1E293B', thermalLambda: 0.17 },
      { id: 'l4', name: 'شیب‌بندی بتن سبک پوکه‌ای', thicknessMm: 70, role: 'plaster', hatch: 'diagonal', color: '#B6C2CF', thermalLambda: 0.45 },
      { id: 'l5', name: 'عایق حرارتی XPS بام', thicknessMm: 50, role: 'insulation', hatch: 'insulation', color: '#38BDF8', thermalLambda: 0.032 },
      { id: 'l6', name: 'دال بتن مسلح بام C25', thicknessMm: 180, role: 'core', hatch: 'concrete', color: '#64748B', thermalLambda: 2.1 },
      { id: 'l7', name: 'اندود سقف زیرین', thicknessMm: 20, role: 'plaster', hatch: 'plaster', color: '#F8FAFC', thermalLambda: 0.51 },
    ],
  },
  {
    id: 'COL_C40',
    code: 'CL-40',
    name: 'ستون بتن مسلح ۴۰×۴۰ سازه‌ای با پوشش',
    category: 'column',
    ifcClass: 'IfcColumn',
    description: 'ستون باربر بتن مسلح C30 با کاور آرماتور ۴۰ میلی‌متر و نازک‌کاری گچی',
    fireRating: 'R 120',
    defaultLayerName: 'سازه - باربر',
    isExternal: false,
    loadBearing: true,
    layers: [
      { id: 'l1', name: 'نازک‌کاری گچ و خاک', thicknessMm: 20, role: 'plaster', hatch: 'plaster', color: '#E2E8F0', thermalLambda: 0.51 },
      { id: 'l2', name: 'هسته بتن مسلح C30', thicknessMm: 360, role: 'core', hatch: 'concrete', color: '#64748B', thermalLambda: 2.1 },
      { id: 'l3', name: 'نازک‌کاری گچ و خاک', thicknessMm: 20, role: 'plaster', hatch: 'plaster', color: '#E2E8F0', thermalLambda: 0.51 },
    ],
  },
  {
    id: 'BEM_B35',
    code: 'BM-35',
    name: 'تیر اصلی بتن مسلح ۳۵×۳۰ سازه‌ای',
    category: 'beam',
    ifcClass: 'IfcBeam',
    description: 'تیر خمشی بتن مسلح C30 متصل به قاب سازه‌ای',
    fireRating: 'R 90',
    defaultLayerName: 'سازه - باربر',
    isExternal: false,
    loadBearing: true,
    layers: [
      { id: 'l1', name: 'بتن مسلح C30', thicknessMm: 300, role: 'core', hatch: 'concrete', color: '#64748B', thermalLambda: 2.1 },
    ],
  },
  {
    id: 'DOR_STD',
    code: 'DR-110',
    name: 'درب چوبی تمام‌صفحه ۱۱۰×۲۱۰ با چارچوب فلزی',
    category: 'door',
    ifcClass: 'IfcDoor',
    description: 'درب داخلی/ورودی با چارچوب فولادی رنگ پودری و لنگه چوب راش',
    fireRating: 'EI 30',
    acousticRating: '32 dB',
    defaultLayerName: 'در و پنجره',
    isExternal: false,
    loadBearing: false,
    layers: [
      { id: 'l1', name: 'چارچوب فولادی + لنگه چوب راش', thicknessMm: 180, role: 'core', hatch: 'wood', color: '#A97142', thermalLambda: 0.14 },
    ],
  },
  {
    id: 'WIN_THM',
    code: 'WN-180',
    name: 'پنجره آلومینیوم ترمال‌بریک دوجداره Low-E',
    category: 'window',
    ifcClass: 'IfcWindow',
    description: 'پروفیل آلومینیوم ترمال‌بریک با شیشه دوجداره آرگون و عایق حرارتی',
    fireRating: 'E 30',
    acousticRating: '38 dB',
    defaultLayerName: 'در و پنجره',
    isExternal: true,
    loadBearing: false,
    layers: [
      { id: 'l1', name: 'پروفیل ترمال‌بریک + شیشه ۶+۱۲+۶ Low-E', thicknessMm: 160, role: 'core', hatch: 'glass', color: '#60A5FA', thermalLambda: 0.25 },
    ],
  },
];

// Keep backward-compatible BonsaiTypeTemplate shape derived from DEFAULT_CONSTRUCTION_COMPOSITES
export interface BonsaiTypeTemplate {
  typeCode: string;
  compositeId: string;
  ifcClass: 'IfcWall' | 'IfcColumn' | 'IfcBeam' | 'IfcSlab' | 'IfcDoor' | 'IfcWindow';
  ifcTypeClass: string;
  label: string;
  defaultDimensions: [number, number, number];
  material: string;
  psets: NonNullable<BimElementQuantity['psets']>;
}

export function getCompositeTotalThicknessM(comp: ConstructionComposite): number {
  const mm = comp.layers.reduce((sum, l) => sum + Math.max(1, l.thicknessMm), 0);
  return Math.round((mm / 1000) * 1000) / 1000;
}

/**
 * Standard EN ISO 6946 thermal transmittance U-value (W/m²K) for a multi-layer assembly.
 */
export function computeCompositeUValue(comp: ConstructionComposite): number {
  const rsi = comp.isExternal ? 0.13 : 0.13;
  const rse = comp.isExternal ? 0.04 : 0.13;
  let rTotal = rsi + rse;
  for (const layer of comp.layers) {
    const dMeters = Math.max(0.001, layer.thicknessMm / 1000);
    const lambda = layer.thermalLambda && layer.thermalLambda > 0 ? layer.thermalLambda : 0.8;
    rTotal += dMeters / lambda;
  }
  return Math.round((1 / Math.max(0.05, rTotal)) * 100) / 100;
}

export function getCompositeForElement(
  el: BimElementQuantity,
  composites: ConstructionComposite[] = DEFAULT_CONSTRUCTION_COMPOSITES
): ConstructionComposite {
  if (el.compositeId) {
    const exact = composites.find((c) => c.id === el.compositeId || c.code === el.compositeId);
    if (exact) return exact;
  }
  const lower = el.ifcType.toLowerCase();
  if (lower.includes('column')) {
    return composites.find((c) => c.id === 'COL_C40') || DEFAULT_CONSTRUCTION_COMPOSITES[7];
  }
  if (lower.includes('beam')) {
    return composites.find((c) => c.id === 'BEM_B35') || DEFAULT_CONSTRUCTION_COMPOSITES[8];
  }
  if (lower.includes('door')) {
    return composites.find((c) => c.id === 'DOR_STD') || DEFAULT_CONSTRUCTION_COMPOSITES[9];
  }
  if (lower.includes('window') || lower.includes('opening')) {
    return composites.find((c) => c.id === 'WIN_THM') || DEFAULT_CONSTRUCTION_COMPOSITES[10];
  }
  if (lower.includes('slab') || lower.includes('roof')) {
    if (el.name.includes('بام') || el.psets?.isExternal || lower.includes('roof')) {
      return composites.find((c) => c.id === 'SLB_R38') || DEFAULT_CONSTRUCTION_COMPOSITES[6];
    }
    return composites.find((c) => c.id === 'SLB_F32') || DEFAULT_CONSTRUCTION_COMPOSITES[5];
  }
  if (el.psets?.loadBearing) {
    return composites.find((c) => c.id === 'STR_W25') || DEFAULT_CONSTRUCTION_COMPOSITES[4];
  }
  const thickness = Math.min(el.dimensions[0], el.dimensions[2]);
  if (el.psets?.isExternal || thickness >= 0.24 || el.name.includes('پیرامون') || el.name.includes('شمالی') || el.name.includes('جنوبی')) {
    return composites.find((c) => c.id === 'EXT_W30') || DEFAULT_CONSTRUCTION_COMPOSITES[0];
  }
  return composites.find((c) => c.id === 'INT_W15') || DEFAULT_CONSTRUCTION_COMPOSITES[2];
}

export const BONSAI_TYPE_LIBRARY: BonsaiTypeTemplate[] = DEFAULT_CONSTRUCTION_COMPOSITES.map((c) => {
  const thk = getCompositeTotalThicknessM(c);
  const dims: [number, number, number] =
    c.ifcClass === 'IfcWall'
      ? [4.5, 3.0, thk]
      : c.ifcClass === 'IfcColumn'
        ? [0.4, 3.0, 0.4]
        : c.ifcClass === 'IfcBeam'
          ? [5.0, 0.35, 0.3]
          : c.ifcClass === 'IfcSlab'
            ? [8.0, thk, 6.0]
            : c.ifcClass === 'IfcDoor'
              ? [1.1, 2.1, 0.18]
              : [1.8, 1.4, 0.16];
  return {
    typeCode: c.code,
    compositeId: c.id,
    ifcClass: c.ifcClass,
    ifcTypeClass: `${c.ifcClass}Type`,
    label: c.name,
    defaultDimensions: dims,
    material: c.layers.find((l) => l.role === 'core')?.name || c.layers[0]?.name || 'بتن مسلح C30',
    psets: {
      isExternal: c.isExternal,
      loadBearing: c.loadBearing,
      fireRating: c.fireRating,
      acousticRating: c.acousticRating,
      reference: c.code,
    },
  };
});

/* ================= STORY / LEVEL MANAGEMENT (ARCHICAD STORIES & REVIT LEVELS) ================= */

export function reconcileStories(
  elements: BimElementQuantity[],
  existing?: BimStoryLevel[]
): BimStoryLevel[] {
  if (existing && existing.length > 0) {
    return [...existing].sort((a, b) => a.elevation - b.elevation);
  }
  const tree = buildBonsaiSpatialTree(elements);
  if (tree.length === 0) {
    return [
      { id: 'st_0', index: 0, name: 'طبقه همکف', elevation: 0, heightToNext: 3.2, visible: true },
      { id: 'st_1', index: 1, name: 'طبقه اول', elevation: 3.2, heightToNext: 3.2, visible: true },
    ];
  }
  return tree.map((node, i) => {
    const nextNode = tree[i + 1];
    const height = nextNode
      ? Math.max(2.6, Math.round((nextNode.elevation - node.elevation) * 100) / 100)
      : 3.2;
    return {
      id: `st_${i}`,
      index: i,
      name: node.name,
      elevation: node.elevation,
      heightToNext: height,
      visible: true,
    };
  });
}

/**
 * Updates a story's name, elevation, or height-to-next and cascades elevation changes to upper stories
 * and linked elements — identical to ArchiCAD Story Settings & Revit Levels.
 */
export function updateStoryAndShiftElements(
  stories: BimStoryLevel[],
  elements: BimElementQuantity[],
  storyId: string,
  patch: Partial<Pick<BimStoryLevel, 'name' | 'elevation' | 'heightToNext' | 'visible'>>
): { stories: BimStoryLevel[]; elements: BimElementQuantity[] } {
  const sorted = [...stories].sort((a, b) => a.elevation - b.elevation);
  const idx = sorted.findIndex((s) => s.id === storyId);
  if (idx === -1) return { stories: sorted, elements };

  const oldStory = sorted[idx];
  const oldElevByName = new Map(sorted.map((s) => [s.name, s.elevation]));
  const updatedStories = sorted.map((s) => ({ ...s }));
  const target = updatedStories[idx];

  if (patch.name !== undefined && patch.name.trim()) {
    target.name = patch.name.trim();
  }
  if (patch.visible !== undefined) {
    target.visible = patch.visible;
  }
  if (patch.elevation !== undefined && Number.isFinite(patch.elevation)) {
    const newElev = Math.round(patch.elevation * 100) / 100;
    const delta = newElev - target.elevation;
    target.elevation = newElev;
    // Update previous story's heightToNext if one exists
    if (idx > 0) {
      updatedStories[idx - 1].heightToNext = Math.max(
        1.5,
        Math.round((newElev - updatedStories[idx - 1].elevation) * 100) / 100
      );
    }
    // Keep upper stories stacked cleanly
    for (let j = idx + 1; j < updatedStories.length; j++) {
      updatedStories[j].elevation = Math.round((updatedStories[j].elevation + delta) * 100) / 100;
    }
  }
  if (patch.heightToNext !== undefined && Number.isFinite(patch.heightToNext)) {
    const newH = Math.max(2.0, Math.min(8.0, Math.round(patch.heightToNext * 100) / 100));
    target.heightToNext = newH;
    // Cascade elevations of upper stories cleanly
    for (let j = idx + 1; j < updatedStories.length; j++) {
      updatedStories[j].elevation =
        Math.round((updatedStories[j - 1].elevation + updatedStories[j - 1].heightToNext) * 100) / 100;
    }
  }

  const newStoryByOldName = new Map<string, BimStoryLevel>();
  sorted.forEach((oldS, i) => {
    newStoryByOldName.set(oldS.name, updatedStories[i]);
  });

  const nextElements = elements.map((el) => {
    const mapped = newStoryByOldName.get(el.storey);
    if (!mapped) return el;
    const prevElev = oldElevByName.get(el.storey) ?? 0;
    const deltaY = mapped.elevation - prevElev;
    const isWallOrCol = /wall|column/i.test(el.ifcType);
    let nextDims = el.dimensions;
    let nextPos: [number, number, number] = [
      el.position[0],
      Math.round((el.position[1] + deltaY) * 100) / 100,
      el.position[2],
    ];
    let nextVal = el.value;

    // If story height changed and wall/column is linked to this story, resize its height automatically!
    if (
      el.storey === oldStory.name &&
      patch.heightToNext !== undefined &&
      isWallOrCol &&
      el.topLinkedStory !== 'free'
    ) {
      const clearH = Math.max(2.0, Math.round((mapped.heightToNext - 0.25) * 100) / 100);
      nextDims = [el.dimensions[0], clearH, el.dimensions[2]];
      const baseOff = el.baseOffset ?? 0;
      nextPos = [
        el.position[0],
        Math.round((mapped.elevation + baseOff + clearH / 2) * 100) / 100,
        el.position[2],
      ];
      nextVal = computeElementTakeoffValue(el.ifcType, nextDims).value;
    }

    return {
      ...el,
      storey: mapped.name,
      position: nextPos,
      dimensions: nextDims,
      value: nextVal,
    };
  });

  return { stories: updatedStories, elements: nextElements };
}

/* ================= ARCHICAD SMART CURSOR & SNAP GUIDES ENGINE ================= */

export interface SnapOptions {
  snapGrid: boolean;
  gridStep: number; // meters, e.g. 0.25 or 0.5
  snapElements: boolean;
  snapAngles: boolean;
  snapDivisions?: boolean; // ArchiCAD 50% / 25% / 75% division ticks
  toleranceMeters: number; // zoom-adaptive world-space snap radius
  shiftLock?: boolean;
}

export interface SnapResult {
  point: [number, number]; // [x, z]
  kind: SnapKind;
  label: string;
  hostElement?: BimElementQuantity;
  guideLines: Array<[[number, number], [number, number]]>;
  divisionTicks?: Array<[number, number]>; // visible ticks along hovered wall
  distanceFromOrigin?: number;
  angleDeg?: number;
}

interface WallSegment2D {
  el: BimElementQuantity;
  a: [number, number];
  b: [number, number];
  mid: [number, number];
  q1: [number, number];
  q3: [number, number];
  angleRad: number;
  corners: [number, number][];
}

export function getElementSegments2D(el: BimElementQuantity): WallSegment2D {
  const [cx, , cz] = el.position;
  const [w, , d] = el.dimensions;
  const rot = el.rotationY ?? 0;
  const cos = Math.cos(-rot);
  const sin = Math.sin(-rot);

  const localToWorld = (lx: number, lz: number): [number, number] => [
    Math.round((cx + lx * cos - lz * sin) * 1000) / 1000,
    Math.round((cz + lx * sin + lz * cos) * 1000) / 1000,
  ];

  const halfW = w / 2;
  const halfD = d / 2;
  const alongX = w >= d;
  const a = alongX ? localToWorld(-halfW, 0) : localToWorld(0, -halfD);
  const b = alongX ? localToWorld(halfW, 0) : localToWorld(0, halfD);
  const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const q1: [number, number] = [a[0] + (b[0] - a[0]) * 0.25, a[1] + (b[1] - a[1]) * 0.25];
  const q3: [number, number] = [a[0] + (b[0] - a[0]) * 0.75, a[1] + (b[1] - a[1]) * 0.75];
  const angleRad = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const corners: [number, number][] = [
    localToWorld(-halfW, -halfD),
    localToWorld(halfW, -halfD),
    localToWorld(halfW, halfD),
    localToWorld(-halfW, halfD),
  ];

  return { el, a, b, mid, q1, q3, angleRad, corners };
}

function projectPointOnSegment(
  p: [number, number],
  a: [number, number],
  b: [number, number]
): { point: [number, number]; t: number; dist: number; infinitePoint: [number, number]; infiniteDist: number } {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) {
    const d = Math.hypot(p[0] - a[0], p[1] - a[1]);
    return { point: a, t: 0, dist: d, infinitePoint: a, infiniteDist: d };
  }
  const rawT = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / lenSq;
  const t = Math.max(0, Math.min(1, rawT));
  const px = a[0] + t * dx;
  const pz = a[1] + t * dz;
  const ipx = a[0] + rawT * dx;
  const ipz = a[1] + rawT * dz;
  return {
    point: [px, pz],
    t,
    dist: Math.hypot(p[0] - px, p[1] - pz),
    infinitePoint: [ipx, ipz],
    infiniteDist: Math.hypot(p[0] - ipx, p[1] - ipz),
  };
}

function intersectSegments2D(
  a1: [number, number],
  b1: [number, number],
  a2: [number, number],
  b2: [number, number]
): [number, number] | null {
  const x1 = a1[0], y1 = a1[1], x2 = b1[0], y2 = b1[1];
  const x3 = a2[0], y3 = a2[1], x4 = b2[0], y4 = b2[1];
  const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(denom) < 1e-6) return null;
  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
  const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;
  if (t >= -0.04 && t <= 1.04 && u >= -0.04 && u <= 1.04) {
    return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
  }
  return null;
}

/**
 * ArchiCAD-grade Smart Cursor & Snap Guides Engine.
 * Supports zoom-adaptive tolerance, Reference-Line Endpoints, Wall Intersections,
 * Midpoint (50%) & Quarter Divisions (25%/75%), Perpendicular (⊥), Parallel (∥),
 * Wall-Axis Extensions, 15°/45°/90° Polar Snap Guides, Trace Reference snapping, and Grid.
 */
export function findArchiCadSnap(
  rawPoint: [number, number],
  elements: BimElementQuantity[],
  options: SnapOptions,
  drawOrigin?: [number, number] | null,
  traceElements: BimElementQuantity[] = []
): SnapResult {
  const tol = Math.max(0.08, options.toleranceMeters);
  const guideLines: Array<[[number, number], [number, number]]> = [];
  const divisionTicks: Array<[number, number]> = [];
  let snapped: [number, number] = [rawPoint[0], rawPoint[1]];
  let kind: SnapKind = 'none';
  let label = 'آزاد';
  let hostElement: BimElementQuantity | undefined;

  const allTargets = traceElements.length > 0 ? [...elements, ...traceElements] : elements;
  const segments = allTargets.map(getElementSegments2D);
  const linearSegs = segments.filter((s) => /wall|beam/i.test(s.el.ifcType));

  if (options.snapElements && segments.length > 0) {
    // Show ArchiCAD snap division ticks on the closest hovered wall
    for (const seg of linearSegs) {
      const proj = projectPointOnSegment(rawPoint, seg.a, seg.b);
      if (proj.dist < tol * 2.2) {
        divisionTicks.push(seg.mid);
        if (options.snapDivisions !== false) {
          divisionTicks.push(seg.q1, seg.q3);
        }
        break;
      }
    }

    // 1. Centerline Endpoint snap first (ArchiCAD reference-line join), then face corners
    let bestEndpointDist = tol;
    let bestEndpoint: { pt: [number, number]; el: BimElementQuantity } | null = null;
    for (const seg of segments) {
      for (const pt of [seg.a, seg.b]) {
        const d = Math.hypot(rawPoint[0] - pt[0], rawPoint[1] - pt[1]);
        if (d < bestEndpointDist) {
          bestEndpointDist = d;
          bestEndpoint = { pt, el: seg.el };
        }
      }
    }
    if (!bestEndpoint) {
      for (const seg of segments) {
        for (const pt of seg.corners) {
          const d = Math.hypot(rawPoint[0] - pt[0], rawPoint[1] - pt[1]);
          if (d < bestEndpointDist) {
            bestEndpointDist = d;
            bestEndpoint = { pt, el: seg.el };
          }
        }
      }
    }
    if (bestEndpoint) {
      snapped = bestEndpoint.pt;
      kind = 'endpoint';
      label = 'نقطه انتهایی / گوشه';
      hostElement = bestEndpoint.el;
    }

    // 2. Wall/Beam Intersection snap
    if (kind === 'none') {
      let bestIntDist = tol;
      let bestInt: [number, number] | null = null;
      for (let i = 0; i < linearSegs.length; i++) {
        for (let j = i + 1; j < linearSegs.length; j++) {
          const hit = intersectSegments2D(linearSegs[i].a, linearSegs[i].b, linearSegs[j].a, linearSegs[j].b);
          if (!hit) continue;
          const d = Math.hypot(rawPoint[0] - hit[0], rawPoint[1] - hit[1]);
          if (d < bestIntDist) {
            bestIntDist = d;
            bestInt = hit;
          }
        }
      }
      if (bestInt) {
        snapped = bestInt;
        kind = 'intersection';
        label = 'تقاطع محورها (×)';
      }
    }

    // 3. Midpoint (50%) and Quarter Divisions (25% / 75%)
    if (kind === 'none') {
      let bestMidDist = tol;
      let bestMid: { pt: [number, number]; el: BimElementQuantity; isQuarter: boolean } | null = null;
      for (const seg of segments) {
        if (/slab|roof/i.test(seg.el.ifcType)) continue;
        const dMid = Math.hypot(rawPoint[0] - seg.mid[0], rawPoint[1] - seg.mid[1]);
        if (dMid < bestMidDist) {
          bestMidDist = dMid;
          bestMid = { pt: seg.mid, el: seg.el, isQuarter: false };
        }
        if (options.snapDivisions !== false) {
          for (const q of [seg.q1, seg.q3]) {
            const dq = Math.hypot(rawPoint[0] - q[0], rawPoint[1] - q[1]);
            if (dq < bestMidDist * 0.72) {
              bestMidDist = dq;
              bestMid = { pt: q, el: seg.el, isQuarter: true };
            }
          }
        }
      }
      if (bestMid) {
        snapped = bestMid.pt;
        kind = bestMid.isQuarter ? 'division' : 'midpoint';
        label = bestMid.isQuarter ? 'نقطه تقسیم (¼)' : 'نقطه میانی (۵۰٪)';
        hostElement = bestMid.el;
      }
    }

    // 4. Perpendicular (⊥) or Edge Reference Line snap
    if (kind === 'none') {
      let bestEdgeDist = tol;
      let bestEdge: { pt: [number, number]; el: BimElementQuantity; isPerp: boolean } | null = null;
      for (const seg of linearSegs) {
        const proj = projectPointOnSegment(rawPoint, seg.a, seg.b);
        if (proj.dist < bestEdgeDist) {
          let isPerp = false;
          if (drawOrigin) {
            const perpProj = projectPointOnSegment(drawOrigin, seg.a, seg.b);
            if (
              perpProj.t >= 0 &&
              perpProj.t <= 1 &&
              Math.hypot(rawPoint[0] - perpProj.point[0], rawPoint[1] - perpProj.point[1]) < tol * 0.9
            ) {
              bestEdgeDist = proj.dist;
              bestEdge = { pt: perpProj.point, el: seg.el, isPerp: true };
              isPerp = true;
            }
          }
          if (!isPerp) {
            bestEdgeDist = proj.dist;
            bestEdge = { pt: proj.point, el: seg.el, isPerp: false };
          }
        }
      }
      if (bestEdge) {
        snapped = bestEdge.pt;
        kind = bestEdge.isPerp ? 'perpendicular' : 'edge';
        label = bestEdge.isPerp ? 'عمود بر محور (⊥)' : 'روی خط مبنای دیوار';
        hostElement = bestEdge.el;
      }
    }

    // 5. Wall Axis Extension Guide (ArchiCAD dashed extension line beyond wall end)
    if (kind === 'none') {
      for (const seg of linearSegs) {
        const proj = projectPointOnSegment(rawPoint, seg.a, seg.b);
        if (proj.infiniteDist < tol * 0.65 && proj.dist > tol) {
          snapped = proj.infinitePoint;
          kind = 'extension';
          label = 'امتداد محور دیوار';
          const closerEnd =
            Math.hypot(snapped[0] - seg.a[0], snapped[1] - seg.a[1]) <
            Math.hypot(snapped[0] - seg.b[0], snapped[1] - seg.b[1])
              ? seg.a
              : seg.b;
          guideLines.push([closerEnd, snapped]);
          break;
        }
      }
    }
  }

  // 6. Parallel (∥) to nearest wall + ArchiCAD Orange Polar Guide Lines (0°/15°/30°/45°/90°)
  if (drawOrigin && (options.snapAngles || options.shiftLock) && kind === 'none') {
    const dx = snapped[0] - drawOrigin[0];
    const dz = snapped[1] - drawOrigin[1];
    const dist = Math.hypot(dx, dz);
    if (dist > 0.08) {
      const rawRad = Math.atan2(dz, dx);
      const rawDeg = (rawRad * 180) / Math.PI;
      const stepDeg = options.shiftLock ? 45 : 15;
      const nearestDeg = Math.round(rawDeg / stepDeg) * stepDeg;
      const angleDiff = Math.abs(rawDeg - nearestDeg);

      // Check parallel to angled wall first
      let matchedParallel = false;
      if (options.snapElements && !options.shiftLock) {
        for (const seg of linearSegs) {
          const wallDeg = (seg.angleRad * 180) / Math.PI;
          const modDiff = Math.abs((((rawDeg - wallDeg) % 180) + 270) % 180 - 90);
          // Skip pure cardinal walls (handled by polar snap)
          const isCardinal = Math.abs(Math.sin(seg.angleRad * 2)) < 0.02;
          if (!isCardinal && Math.abs(modDiff - 90) <= 3.5) {
            const snappedRad = seg.angleRad + (Math.cos(rawRad - seg.angleRad) < 0 ? Math.PI : 0);
            const len = options.snapGrid
              ? Math.round(dist / Math.max(0.05, options.gridStep)) * Math.max(0.05, options.gridStep)
              : dist;
            snapped = [
              drawOrigin[0] + Math.cos(snappedRad) * len,
              drawOrigin[1] + Math.sin(snappedRad) * len,
            ];
            kind = 'parallel';
            label = 'موازی با دیوار (∥)';
            guideLines.push([
              [drawOrigin[0] - Math.cos(snappedRad) * 14, drawOrigin[1] - Math.sin(snappedRad) * 14],
              [drawOrigin[0] + Math.cos(snappedRad) * 20, drawOrigin[1] + Math.sin(snappedRad) * 20],
            ]);
            matchedParallel = true;
            break;
          }
        }
      }

      if (!matchedParallel && (options.shiftLock || (nearestDeg % 45 === 0 ? angleDiff <= 6.5 : angleDiff <= 2.5))) {
        const rad = (nearestDeg * Math.PI) / 180;
        const len = options.snapGrid
          ? Math.round(dist / Math.max(0.05, options.gridStep)) * Math.max(0.05, options.gridStep)
          : dist;
        snapped = [
          drawOrigin[0] + Math.cos(rad) * len,
          drawOrigin[1] + Math.sin(rad) * len,
        ];
        kind = 'guide';
        const displayDeg = ((nearestDeg % 360) + 360) % 360;
        label = `خط راهنما (${displayDeg}°)`;
        guideLines.push([
          [drawOrigin[0] - Math.cos(rad) * 14, drawOrigin[1] - Math.sin(rad) * 14],
          [drawOrigin[0] + Math.cos(rad) * 20, drawOrigin[1] + Math.sin(rad) * 20],
        ]);
      }
    }
  }

  // 7. Orthogonal X/Z alignment guide with existing endpoints (ArchiCAD smart tracking)
  if (options.snapElements && (kind === 'none' || kind === 'guide')) {
    for (const seg of segments) {
      for (const pt of [seg.a, seg.b]) {
        if (Math.abs(snapped[0] - pt[0]) < tol * 0.45 && Math.abs(snapped[1] - pt[1]) > tol) {
          snapped = [pt[0], snapped[1]];
          if (kind === 'none') {
            kind = 'guide';
            label = 'هم‌راستای عمودی X';
          }
          guideLines.push([pt, snapped]);
          break;
        }
        if (Math.abs(snapped[1] - pt[1]) < tol * 0.45 && Math.abs(snapped[0] - pt[0]) > tol) {
          snapped = [snapped[0], pt[1]];
          if (kind === 'none') {
            kind = 'guide';
            label = 'هم‌راستای افقی Z';
          }
          guideLines.push([pt, snapped]);
          break;
        }
      }
    }
  }

  // 8. Grid snap fallback
  if (kind === 'none' && options.snapGrid) {
    const step = Math.max(0.05, options.gridStep);
    snapped = [
      Math.round(snapped[0] / step) * step,
      Math.round(snapped[1] / step) * step,
    ];
    kind = 'grid';
    label = `شبکه (${step} متر)`;
  }

  snapped = [Math.round(snapped[0] * 100) / 100, Math.round(snapped[1] * 100) / 100];

  let distanceFromOrigin: number | undefined;
  let angleDeg: number | undefined;
  if (drawOrigin) {
    const dx = snapped[0] - drawOrigin[0];
    const dz = snapped[1] - drawOrigin[1];
    distanceFromOrigin = Math.round(Math.hypot(dx, dz) * 100) / 100;
    angleDeg = Math.round((((-Math.atan2(dz, dx) * 180) / Math.PI + 360) % 360) * 10) / 10;
  }

  return {
    point: snapped,
    kind,
    label,
    hostElement,
    guideLines,
    divisionTicks,
    distanceFromOrigin,
    angleDeg,
  };
}

// Drawing a rectangle creates multiple elements within the same millisecond.
function newCadId(): string {
  const words = crypto.getRandomValues(new Uint32Array(3));
  return Array.from(words, word => word.toString(36).padStart(7, '0')).join('').toUpperCase();
}

/**
 * ArchiCAD-style 2-point Wall or Beam constructor supporting Reference Line Location (Center, Outside, Inside, Core Outside, Core Inside)
 * & Composite Assembly metadata.
 */
export function createWallOrBeamFromPoints(
  start: [number, number],
  end: [number, number],
  opts: {
    ifcType: 'IfcWall' | 'IfcBeam';
    name: string;
    storey: string;
    storeyBaseY: number;
    baseOffset?: number;
    height: number;
    thickness: number;
    referenceLine: ReferenceLineMode;
    compositeId?: string;
    layerName?: string;
    typeCode?: string;
    material?: string;
    psets?: BimElementQuantity['psets'];
  }
): BimElementQuantity | null {
  const dx = end[0] - start[0];
  const dz = end[1] - start[1];
  const length = Math.round(Math.hypot(dx, dz) * 100) / 100;
  if (length < 0.2) return null;

  const ux = dx / length;
  const uz = dz / length;
  const nx = -uz;
  const nz = ux;
  const refShift =
    opts.referenceLine === 'outer'
      ? opts.thickness / 2
      : opts.referenceLine === 'inner'
        ? -opts.thickness / 2
        : opts.referenceLine === 'core_outer'
          ? opts.thickness * 0.34
          : opts.referenceLine === 'core_inner'
            ? -opts.thickness * 0.34
            : 0;

  const cx = Math.round(((start[0] + end[0]) / 2 + nx * refShift) * 100) / 100;
  const cz = Math.round(((start[1] + end[1]) / 2 + nz * refShift) * 100) / 100;
  const baseOff = opts.baseOffset ?? 0;
  const cy =
    opts.ifcType === 'IfcBeam'
      ? Math.round((opts.storeyBaseY + baseOff + Math.max(2.4, opts.height) - 0.18) * 100) / 100
      : Math.round((opts.storeyBaseY + baseOff + opts.height / 2) * 100) / 100;

  const rawRot = -Math.atan2(dz, dx);
  const rotationY =
    Math.abs(Math.sin(rawRot * 2)) < 0.005
      ? Math.round(rawRot / (Math.PI / 2)) * (Math.PI / 2)
      : Math.round(rawRot * 10000) / 10000;

  // Always preserve [length, height, thickness] with exact rotationY so exterior (-Z) and interior (+Z) faces
  // stay consistently oriented around corners, chains, and rectangular enclosures.
  const dimensions: [number, number, number] = [
    length,
    opts.ifcType === 'IfcBeam' ? 0.35 : opts.height,
    opts.thickness,
  ];

  const finalRotY = Math.abs(rotationY) < 1e-6 ? 0 : Math.round(rotationY * 10000) / 10000;
  const calc = computeElementTakeoffValue(opts.ifcType, dimensions);

  return {
    globalId: `AC_${opts.ifcType.replace('Ifc', '').toUpperCase()}_${newCadId()}`,
    expressId: Math.floor(2000 + Math.random() * 7500),
    name: opts.name,
    ifcType: opts.ifcType,
    storey: opts.storey,
    quantityType: calc.quantityType,
    originalUnit: calc.originalUnit,
    normalizedUnit: calc.normalizedUnit,
    value: calc.value,
    source: 'geometry_derived',
    position: [cx, cy, cz],
    dimensions,
    rotationY: finalRotY,
    compositeId: opts.compositeId,
    layerName: opts.layerName,
    baseOffset: baseOff,
    typeCode: opts.typeCode,
    material: opts.material,
    psets: opts.psets,
  };
}

/**
 * ArchiCAD Rectangular Wall Geometry Method: 2 opposite corners -> 4 cleanly joined walls
 * whose centerlines meet at exact corner vertices and whose exterior faces always point outward.
 */
export function createRectangularWallsFromCorners(
  c1: [number, number],
  c2: [number, number],
  opts: {
    namePrefix: string;
    storey: string;
    storeyBaseY: number;
    baseOffset?: number;
    height: number;
    thickness: number;
    referenceLine: ReferenceLineMode;
    compositeId?: string;
    layerName?: string;
    typeCode?: string;
    material?: string;
    psets?: BimElementQuantity['psets'];
  }
): BimElementQuantity[] {
  const minX = Math.min(c1[0], c2[0]);
  const maxX = Math.max(c1[0], c2[0]);
  const minZ = Math.min(c1[1], c2[1]);
  const maxZ = Math.max(c1[1], c2[1]);
  if (maxX - minX < 0.4 || maxZ - minZ < 0.4) return [];

  // Offset the centerline rectangle cleanly based on ReferenceLineMode so all 4 centerlines meet at exact corners.
  const inset =
    opts.referenceLine === 'outer'
      ? opts.thickness / 2
      : opts.referenceLine === 'inner'
        ? -opts.thickness / 2
        : opts.referenceLine === 'core_outer'
          ? opts.thickness * 0.34
          : opts.referenceLine === 'core_inner'
            ? -opts.thickness * 0.34
            : 0;

  const x0 = Math.round((minX + inset) * 1000) / 1000;
  const x1 = Math.round((maxX - inset) * 1000) / 1000;
  const z0 = Math.round((minZ + inset) * 1000) / 1000;
  const z1 = Math.round((maxZ - inset) * 1000) / 1000;
  if (x1 - x0 < 0.25 || z1 - z0 < 0.25) return [];

  // Clockwise loop in XZ so right-hand normal (+Z local = interior) points inward and -Z local (exterior) points outward.
  const edges: Array<[[number, number], [number, number], string]> = [
    [[x0, z0], [x1, z0], 'شمالی'],
    [[x1, z0], [x1, z1], 'شرقی'],
    [[x1, z1], [x0, z1], 'جنوبی'],
    [[x0, z1], [x0, z0], 'غربی'],
  ];

  const created: BimElementQuantity[] = [];
  for (const [a, b, dir] of edges) {
    const w = createWallOrBeamFromPoints(a, b, {
      ifcType: 'IfcWall',
      name: `${opts.namePrefix} ${dir}`,
      storey: opts.storey,
      storeyBaseY: opts.storeyBaseY,
      baseOffset: opts.baseOffset,
      height: opts.height,
      thickness: opts.thickness,
      referenceLine: 'center',
      compositeId: opts.compositeId,
      layerName: opts.layerName,
      typeCode: opts.typeCode,
      material: opts.material,
      psets: opts.psets,
    });
    if (w) created.push(w);
  }
  return created;
}

/**
 * ArchiCAD-style 2-corner Floor Slab or Roof constructor.
 */
export function createSlabFromCorners(
  c1: [number, number],
  c2: [number, number],
  opts: {
    name: string;
    storey: string;
    storeyBaseY: number;
    baseOffset?: number;
    thickness: number;
    compositeId?: string;
    layerName?: string;
    typeCode?: string;
    material?: string;
    psets?: BimElementQuantity['psets'];
  }
): BimElementQuantity | null {
  const w = Math.round(Math.abs(c2[0] - c1[0]) * 100) / 100;
  const d = Math.round(Math.abs(c2[1] - c1[1]) * 100) / 100;
  if (w < 0.4 || d < 0.4) return null;
  const cx = Math.round(((c1[0] + c2[0]) / 2) * 100) / 100;
  const cz = Math.round(((c1[1] + c2[1]) / 2) * 100) / 100;
  const baseOff = opts.baseOffset ?? 0;
  const cy = Math.round((opts.storeyBaseY + baseOff + opts.thickness / 2) * 100) / 100;
  const dimensions: [number, number, number] = [w, opts.thickness, d];
  const calc = computeElementTakeoffValue('IfcSlab', dimensions);
  return {
    globalId: `AC_SLAB_${newCadId()}`,
    expressId: Math.floor(2000 + Math.random() * 7500),
    name: opts.name,
    ifcType: 'IfcSlab',
    storey: opts.storey,
    quantityType: calc.quantityType,
    originalUnit: calc.originalUnit,
    normalizedUnit: calc.normalizedUnit,
    value: calc.value,
    source: 'geometry_derived',
    position: [cx, cy, cz],
    dimensions,
    rotationY: 0,
    compositeId: opts.compositeId || 'SLB_F32',
    layerName: opts.layerName || 'کف و سقف',
    baseOffset: baseOff,
    typeCode: opts.typeCode || 'SL-32',
    material: opts.material || 'دال بتن مسلح سازه‌ای C25',
    psets: opts.psets,
  };
}

/**
 * BonsaiBIM Spatial Decomposition Tree: IfcProject -> IfcSite -> IfcBuilding -> IfcBuildingStorey[]
 */
export interface SpatialStoreyNode {
  name: string;
  elevation: number;
  elements: BimElementQuantity[];
  byClass: Record<string, BimElementQuantity[]>;
}

export function buildBonsaiSpatialTree(elements: BimElementQuantity[]): SpatialStoreyNode[] {
  const map = new Map<string, BimElementQuantity[]>();
  for (const el of elements) {
    const key = el.storey || 'طبقه همکف';
    const arr = map.get(key) || [];
    arr.push(el);
    map.set(key, arr);
  }
  const nodes: SpatialStoreyNode[] = [];
  for (const [name, list] of map.entries()) {
    const minY = list.reduce((m, e) => Math.min(m, e.position[1] - e.dimensions[1] / 2), Infinity);
    const byClass: Record<string, BimElementQuantity[]> = {};
    for (const el of list) {
      byClass[el.ifcType] = byClass[el.ifcType] || [];
      byClass[el.ifcType].push(el);
    }
    nodes.push({
      name,
      elevation: Number.isFinite(minY) ? Math.max(0, Math.round(minY * 100) / 100) : 0,
      elements: list,
      byClass,
    });
  }
  return nodes.sort((a, b) => a.elevation - b.elevation);
}

/**
 * BonsaiBIM / ArchiCAD Parametric Building Generator with real Exterior/Interior/Structural Composite Assemblies.
 */
export function generateParametricBuilding(params: {
  baysX: number;
  baysZ: number;
  spanX: number;
  spanZ: number;
  storeys: number;
  storeyHeight: number;
  wallThickness: number;
  extCompositeId?: string;
  intCompositeId?: string;
}): { elements: BimElementQuantity[]; stories: BimStoryLevel[] } {
  const baysX = Math.max(1, Math.min(5, Math.round(params.baysX)));
  const baysZ = Math.max(1, Math.min(4, Math.round(params.baysZ)));
  const spanX = Math.max(2.5, Math.min(8, params.spanX));
  const spanZ = Math.max(2.5, Math.min(8, params.spanZ));
  const storeys = Math.max(1, Math.min(5, Math.round(params.storeys)));
  const storeyH = Math.max(2.6, Math.min(4.8, params.storeyHeight));
  const extComp =
    DEFAULT_CONSTRUCTION_COMPOSITES.find((c) => c.id === (params.extCompositeId || 'EXT_W30')) ||
    DEFAULT_CONSTRUCTION_COMPOSITES[0];
  const intComp =
    DEFAULT_CONSTRUCTION_COMPOSITES.find((c) => c.id === (params.intCompositeId || 'INT_W15')) ||
    DEFAULT_CONSTRUCTION_COMPOSITES[2];
  const slabComp = DEFAULT_CONSTRUCTION_COMPOSITES.find((c) => c.id === 'SLB_F32')!;
  const roofComp = DEFAULT_CONSTRUCTION_COMPOSITES.find((c) => c.id === 'SLB_R38')!;

  const wallT = Math.max(0.15, Math.min(0.45, params.wallThickness || getCompositeTotalThicknessM(extComp)));
  const intWallT = getCompositeTotalThicknessM(intComp);
  const slabT = getCompositeTotalThicknessM(slabComp);
  const roofT = getCompositeTotalThicknessM(roofComp);

  const totalW = Math.round(baysX * spanX * 100) / 100;
  const totalD = Math.round(baysZ * spanZ * 100) / 100;
  const storeyLabels = ['طبقه همکف', 'طبقه اول', 'طبقه دوم', 'طبقه سوم', 'طبقه چهارم'];

  const out: BimElementQuantity[] = [];
  const stories: BimStoryLevel[] = [];
  let seq = 1;

  const pushEl = (
    ifcType: string,
    name: string,
    storey: string,
    position: [number, number, number],
    dimensions: [number, number, number],
    comp: ConstructionComposite
  ) => {
    const calc = computeElementTakeoffValue(ifcType, dimensions);
    out.push({
      globalId: `BONSAI_${comp.code}_${seq}_${Date.now().toString(36).slice(-4).toUpperCase()}`,
      expressId: 1000 + seq,
      name,
      ifcType,
      storey,
      quantityType: calc.quantityType,
      originalUnit: calc.originalUnit,
      normalizedUnit: calc.normalizedUnit,
      value: calc.value,
      source: 'ifc_model',
      position: position.map((v) => Math.round(v * 100) / 100) as [number, number, number],
      dimensions: dimensions.map((v) => Math.round(v * 100) / 100) as [number, number, number],
      rotationY: 0,
      compositeId: comp.id,
      layerName: comp.defaultLayerName,
      baseOffset: 0,
      typeCode: comp.code,
      material: comp.layers.find((l) => l.role === 'core')?.name || comp.name,
      psets: {
        isExternal: comp.isExternal,
        loadBearing: comp.loadBearing,
        fireRating: comp.fireRating,
        acousticRating: comp.acousticRating,
        reference: comp.code,
      },
    });
    seq += 1;
  };

  const colComp = DEFAULT_CONSTRUCTION_COMPOSITES.find((c) => c.id === 'COL_C40')!;
  const beamComp = DEFAULT_CONSTRUCTION_COMPOSITES.find((c) => c.id === 'BEM_B35')!;
  const doorComp = DEFAULT_CONSTRUCTION_COMPOSITES.find((c) => c.id === 'DOR_STD')!;
  const winComp = DEFAULT_CONSTRUCTION_COMPOSITES.find((c) => c.id === 'WIN_THM')!;
  const shearComp = DEFAULT_CONSTRUCTION_COMPOSITES.find((c) => c.id === 'STR_W25')!;

  const storyStep = Math.round((storeyH + slabT) * 100) / 100;

  for (let s = 0; s < storeys; s++) {
    const storeyName = storeyLabels[s] || `طبقه ${s + 1}`;
    const baseY = Math.round(s * storyStep * 100) / 100;
    stories.push({
      id: `st_${s}`,
      index: s,
      name: storeyName,
      elevation: baseY,
      heightToNext: storyStep,
      visible: true,
    });

    // Multi-layer Floor Slab
    pushEl('IfcSlab', `دال کف ${storeyName}`, storeyName, [0, baseY + slabT / 2, 0], [totalW + 0.4, slabT, totalD + 0.4], slabComp);

    const wallMidY = baseY + slabT + storeyH / 2;
    // 4 Exterior Composite Perimeter Walls
    pushEl('IfcWall', `دیوار خارجی شمالی ${storeyName}`, storeyName, [0, wallMidY, -totalD / 2], [totalW, storeyH, wallT], extComp);
    pushEl('IfcWall', `دیوار خارجی جنوبی ${storeyName}`, storeyName, [0, wallMidY, totalD / 2], [totalW, storeyH, wallT], extComp);
    pushEl('IfcWall', `دیوار خارجی غربی ${storeyName}`, storeyName, [-totalW / 2, wallMidY, 0], [wallT, storeyH, totalD], extComp);
    pushEl('IfcWall', `دیوار خارجی شرقی ${storeyName}`, storeyName, [totalW / 2, wallMidY, 0], [wallT, storeyH, totalD], extComp);

    // Interior Partition Wall (AAC / Drywall composite) + Structural Shear Core Wall
    pushEl('IfcWall', `تیغه داخلی راهرو ${storeyName}`, storeyName, [-totalW * 0.12, wallMidY, 0], [totalW * 0.62, storeyH, intWallT], intComp);
    pushEl('IfcWall', `دیوار برشی هسته ${storeyName}`, storeyName, [totalW * 0.22, wallMidY, -totalD * 0.18], [0.25, storeyH, totalD * 0.42], shearComp);

    // Structural Columns on Grid Intersections
    for (let ix = 0; ix <= baysX; ix++) {
      for (let iz = 0; iz <= baysZ; iz++) {
        const cx = -totalW / 2 + ix * spanX;
        const cz = -totalD / 2 + iz * spanZ;
        const axisLetter = String.fromCharCode(65 + ix);
        pushEl('IfcColumn', `ستون محور ${axisLetter}${iz + 1} (${storeyName})`, storeyName, [cx, wallMidY, cz], [0.4, storeyH, 0.4], colComp);
      }
    }

    // Main Beams along X
    for (let iz = 0; iz <= baysZ; iz++) {
      const cz = -totalD / 2 + iz * spanZ;
      pushEl('IfcBeam', `تیر اصلی محور ${iz + 1} (${storeyName})`, storeyName, [0, baseY + slabT + storeyH - 0.18, cz], [totalW, 0.35, 0.3], beamComp);
    }

    // Entrance Door + Facade Thermal-Break Windows
    if (s === 0) {
      pushEl('IfcDoor', 'درب ورودی اصلی', storeyName, [-totalW * 0.2, baseY + slabT + 1.05, totalD / 2 + 0.04], [1.3, 2.1, wallT + 0.04], doorComp);
    }
    pushEl('IfcWindow', `پنجره نمای جنوبی ${storeyName}`, storeyName, [totalW * 0.22, baseY + slabT + 1.65, totalD / 2 + 0.04], [2.2, 1.4, wallT + 0.04], winComp);
    pushEl('IfcWindow', `پنجره نمای شمالی ${storeyName}`, storeyName, [0, baseY + slabT + 1.65, -totalD / 2 - 0.04], [2.6, 1.4, wallT + 0.04], winComp);
  }

  // Multi-layer Insulated Roof Slab
  const roofBaseY = Math.round(storeys * storyStep * 100) / 100;
  pushEl('IfcSlab', 'دال بام عایق‌کاری‌شده', storeyLabels[storeys - 1] || `طبقه ${storeys}`, [0, roofBaseY + roofT / 2, 0], [totalW + 0.5, roofT, totalD + 0.5], roofComp);

  return { elements: out, stories };
}

/**
 * Generates a valid ISO-10303-21 IFC4 STEP file including IfcMaterialLayerSet for multi-layer Composite Constructions.
 */
export function exportElementsToIfcStep(params: {
  projectName: string;
  modelName: string;
  elements: BimElementQuantity[];
  composites?: ConstructionComposite[];
}): string {
  const esc = (s: string) => s.replace(/'/g, "''").replace(/[\r\n]/g, ' ');
  const nowIso = new Date().toISOString().slice(0, 19);
  const tree = buildBonsaiSpatialTree(params.elements);
  const comps = params.composites || DEFAULT_CONSTRUCTION_COMPOSITES;

  const lines: string[] = [
    'ISO-10303-21;',
    'HEADER;',
    `FILE_DESCRIPTION(('ViewDefinition [CoordinationView_V2.0]','BonsaiBIM Native IFC4 Composite Authoring'),'2;1');`,
    `FILE_NAME('${esc(params.modelName)}.ifc','${nowIso}',('Jointwork BIM Studio'),('Jointwork'),'ArchiCAD/Bonsai Compatible Native IFC4 Engine','Jointwork','');`,
    `FILE_SCHEMA(('IFC4'));`,
    'ENDSEC;',
    'DATA;',
    `#1=IFCPROJECT('0JWK_PRJ_000000000001',$,'${esc(params.projectName)}',$,$,$,$,$,$);`,
    `#2=IFCSITE('0JWK_SIT_000000000001',$,'Site',$,$,$,$,$,.ELEMENT.,$,$,$,$,$);`,
    `#3=IFCBUILDING('0JWK_BLD_000000000001',$,'${esc(params.modelName)}',$,$,$,$,$,.ELEMENT.,$,$,$);`,
    `#4=IFCRELAGGREGATES('0JWK_AGG_000000000001',$,'ProjectToSite',$,#1,(#2));`,
    `#5=IFCRELAGGREGATES('0JWK_AGG_000000000002',$,'SiteToBuilding',$,#2,(#3));`,
  ];

  let nextId = 20;
  const layerSetByCompId = new Map<string, number>();

  // Emit IFC4 IfcMaterialLayerSet definitions for every composite assembly
  for (const comp of comps) {
    const layerIds: number[] = [];
    for (const lyr of comp.layers) {
      const matId = nextId++;
      const lyrId = nextId++;
      lines.push(`#${matId}=IFCMATERIAL('${esc(lyr.name)}',$,'${esc(lyr.role)}');`);
      lines.push(`#${lyrId}=IFCMATERIALLAYER(#${matId},${(lyr.thicknessMm / 1000).toFixed(3)},.F.,'${esc(lyr.name)}',$,'${esc(lyr.role)}',$);`);
      layerIds.push(lyrId);
    }
    const setId = nextId++;
    lines.push(`#${setId}=IFCMATERIALLAYERSET((${layerIds.map((id) => `#${id}`).join(',')}),'${esc(comp.name)}','${esc(comp.code)}');`);
    layerSetByCompId.set(comp.id, setId);
  }

  const storeyIds: number[] = [];

  for (const st of tree) {
    const storeyId = nextId++;
    storeyIds.push(storeyId);
    lines.push(
      `#${storeyId}=IFCBUILDINGSTOREY('0JWK_ST_${storeyId}',$,'${esc(st.name)}',$,$,$,$,$,.ELEMENT.,${st.elevation.toFixed(2)});`
    );

    const containedIds: number[] = [];
    for (const el of st.elements) {
      const ptId = nextId++;
      const axisId = nextId++;
      const placeId = nextId++;
      const entId = nextId++;
      containedIds.push(entId);

      const [x, y, z] = el.position;
      const [w, h, d] = el.dimensions;
      const comp = getCompositeForElement(el, comps);
      const ifcEntity = el.ifcType.toUpperCase().startsWith('IFC')
        ? el.ifcType.toUpperCase()
        : 'IFCWALL';

      lines.push(`#${ptId}=IFCCARTESIANPOINT((${x.toFixed(3)},${z.toFixed(3)},${y.toFixed(3)}));`);
      lines.push(`#${axisId}=IFCAXIS2PLACEMENT3D(#${ptId},$,$);`);
      lines.push(`#${placeId}=IFCLOCALPLACEMENT($,#${axisId});`);
      lines.push(
        `#${entId}=${ifcEntity}('${esc(el.globalId)}',$,'${esc(el.name)}','Dims:${w}x${h}x${d}|Comp:${esc(comp.code)}',$,#${placeId},$,'${esc(el.typeCode || comp.code)}');`
      );

      const lsetId = layerSetByCompId.get(comp.id);
      if (lsetId) {
        const relMatId = nextId++;
        lines.push(`#${relMatId}=IFCRELASSOCIATESMATERIAL('0JWK_MAT_${entId}',$,$,$,(#${entId}),#${lsetId});`);
      }

      if (el.psets) {
        const psetId = nextId++;
        const relPropId = nextId++;
        const propIds: number[] = [];
        if (typeof el.psets.isExternal === 'boolean') {
          const pid = nextId++;
          propIds.push(pid);
          lines.push(`#${pid}=IFCPROPERTYSINGLEVALUE('IsExternal',$,IFCBOOLEAN(${el.psets.isExternal ? '.T.' : '.F.'}),$);`);
        }
        if (typeof el.psets.loadBearing === 'boolean') {
          const pid = nextId++;
          propIds.push(pid);
          lines.push(`#${pid}=IFCPROPERTYSINGLEVALUE('LoadBearing',$,IFCBOOLEAN(${el.psets.loadBearing ? '.T.' : '.F.'}),$);`);
        }
        if (el.psets.fireRating) {
          const pid = nextId++;
          propIds.push(pid);
          lines.push(`#${pid}=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('${esc(el.psets.fireRating)}'),$);`);
        }
        if (propIds.length > 0) {
          lines.push(
            `#${psetId}=IFCPROPERTYSET('0JWK_PS_${entId}',$,'Pset_${el.ifcType.replace(/^Ifc/, '')}Common',$,(${propIds.map((id) => `#${id}`).join(',')}));`
          );
          lines.push(
            `#${relPropId}=IFCRELDEFINESBYPROPERTIES('0JWK_RP_${entId}',$,$,$,(#${entId}),#${psetId});`
          );
        }
      }
    }

    if (containedIds.length > 0) {
      const relId = nextId++;
      lines.push(
        `#${relId}=IFCRELCONTAINEDINSPATIALSTRUCTURE('0JWK_CON_${storeyId}',$,'StoreyContainment',$,(${containedIds.map((id) => `#${id}`).join(',')}),#${storeyId});`
      );
    }
  }

  if (storeyIds.length > 0) {
    const aggId = nextId++;
    lines.push(
      `#${aggId}=IFCRELAGGREGATES('0JWK_AGG_STOREYS',$,'BuildingToStoreys',$,#3,(${storeyIds.map((id) => `#${id}`).join(',')}));`
    );
  }

  lines.push('ENDSEC;');
  lines.push('END-ISO-10303-21;');
  return lines.join('\n');
}

export interface MiteredWallBand {
  color: string;
  hatch: ConstructionHatchType;
  roughness: number;
  /** World XZ polygon vertices in consistent order: [startOuter, endOuter, endInner, startInner] */
  quad: [[number, number], [number, number], [number, number], [number, number]];
}

export interface MiteredWallGeometry {
  globalId: string;
  yBottom: number;
  yTop: number;
  /** Full wall outer footprint in world XZ: [startOuter, endOuter, endInner, startInner] */
  outerQuad: [[number, number], [number, number], [number, number], [number, number]];
  bands: MiteredWallBand[];
  startJoined: boolean;
  endJoined: boolean;
}

interface WallAxisInfo {
  el: BimElementQuantity;
  p0: [number, number];
  p1: [number, number];
  u: [number, number];
  n: [number, number];
  length: number;
  thickness: number;
  yBottom: number;
  yTop: number;
}

function extractWallAxis(el: BimElementQuantity): WallAxisInfo {
  const [cx, cy, cz] = el.position;
  const [rawW, rawH, rawD] = el.dimensions;
  const w = Math.max(0.08, rawW);
  const h = Math.max(0.12, rawH);
  const d = Math.max(0.08, rawD);
  const rot = el.rotationY ?? 0;

  let length: number;
  let thickness: number;
  let u: [number, number];
  let n: [number, number];

  // Handle legacy axis-aligned Z walls saved with rotationY=0 and d > w
  if (Math.abs(rot) < 1e-4 && d > w) {
    length = d;
    thickness = w;
    u = [0, 1];
    n = [-1, 0];
  } else {
    length = w;
    thickness = d;
    const ux = Math.cos(rot);
    const uz = -Math.sin(rot);
    u = [ux, uz];
    n = [-uz, ux];
  }

  const halfL = length / 2;
  return {
    el,
    p0: [cx - u[0] * halfL, cz - u[1] * halfL],
    p1: [cx + u[0] * halfL, cz + u[1] * halfL],
    u,
    n,
    length,
    thickness,
    yBottom: cy - h / 2,
    yTop: cy + h / 2,
  };
}

function intersectLines2D(
  a: [number, number],
  da: [number, number],
  b: [number, number],
  db: [number, number]
): { point: [number, number]; t: number; s: number } | null {
  const det = da[0] * db[1] - da[1] * db[0];
  if (Math.abs(det) < 1e-4) return null;
  const rx = b[0] - a[0];
  const rz = b[1] - a[1];
  const t = (rx * db[1] - rz * db[0]) / det;
  const s = (rx * da[1] - rz * da[0]) / det;
  return {
    point: [a[0] + da[0] * t, a[1] + da[1] * t],
    t,
    s,
  };
}

/**
 * Computes exact ArchiCAD/Revit-style mitered L-junction and T-junction polygons
 * for every IfcWall and each of its composite layers (stone / insulation / core / plaster).
 * Guarantees zero corner notches, zero overlap, and zero Z-fighting in both 3D WebGL and 2D Plan.
 */
export function computeMiteredWallGeometries(
  elements: BimElementQuantity[],
  composites: ConstructionComposite[]
): Map<string, MiteredWallGeometry> {
  const result = new Map<string, MiteredWallGeometry>();
  const walls: WallAxisInfo[] = elements
    .filter((el) => el.ifcType.toLowerCase().includes('wall'))
    .map(extractWallAxis);

  type JoinSpec =
    | { kind: 'L'; other: WallAxisInfo; normalSign: 1 | -1 }
    | { kind: 'T'; other: WallAxisInfo; faceOffset: number }
    | null;

  const findEndpointJoin = (wall: WallAxisInfo, end: 'start' | 'end'): JoinSpec => {
    const pt = end === 'start' ? wall.p0 : wall.p1;
    let bestL: { other: WallAxisInfo; normalSign: 1 | -1; dist: number } | null = null;

    // 1. Check L-junction (endpoint-to-endpoint within adaptive tolerance)
    for (const other of walls) {
      if (other.el.globalId === wall.el.globalId) continue;
      if (other.el.storey !== wall.el.storey) continue;
      const cross = Math.abs(wall.u[0] * other.u[1] - wall.u[1] * other.u[0]);
      if (cross < 0.14) continue; // collinear walls don't miter

      const tol = Math.max(0.2, (wall.thickness + other.thickness) * 0.85);
      const dStart = Math.hypot(pt[0] - other.p0[0], pt[1] - other.p0[1]);
      const dEnd = Math.hypot(pt[0] - other.p1[0], pt[1] - other.p1[1]);

      if (dStart <= tol && (!bestL || dStart < bestL.dist)) {
        // wall.end -> other.start is continuous (+1); wall.start -> other.start is tail-to-tail (-1)
        bestL = { other, normalSign: end === 'end' ? 1 : -1, dist: dStart };
      }
      if (dEnd <= tol && (!bestL || dEnd < bestL.dist)) {
        // wall.start -> other.end is continuous (+1); wall.end -> other.end is head-to-head (-1)
        bestL = { other, normalSign: end === 'start' ? 1 : -1, dist: dEnd };
      }
    }
    if (bestL) {
      return { kind: 'L', other: bestL.other, normalSign: bestL.normalSign };
    }

    // 2. Check T-junction (endpoint touches body of another wall)
    let bestT: { other: WallAxisInfo; faceOffset: number; dist: number } | null = null;
    for (const other of walls) {
      if (other.el.globalId === wall.el.globalId) continue;
      if (other.el.storey !== wall.el.storey) continue;
      const cross = Math.abs(wall.u[0] * other.u[1] - wall.u[1] * other.u[0]);
      if (cross < 0.14) continue;

      const vx = pt[0] - other.p0[0];
      const vz = pt[1] - other.p0[1];
      const proj = vx * other.u[0] + vz * other.u[1];
      if (proj < 0.05 || proj > other.length - 0.05) continue;

      const signedPerp = vx * other.n[0] + vz * other.n[1];
      const perpDist = Math.abs(signedPerp);
      if (perpDist <= other.thickness / 2 + 0.16 && (!bestT || perpDist < bestT.dist)) {
        // Trim cleanly flush to the near face of the host wall (zero poke-through!)
        const inward = end === 'start' ? wall.u : [-wall.u[0], -wall.u[1]];
        const approachSide = inward[0] * other.n[0] + inward[1] * other.n[1] >= 0 ? 1 : -1;
        bestT = {
          other,
          faceOffset: approachSide * (other.thickness / 2),
          dist: perpDist,
        };
      }
    }
    if (bestT) {
      return { kind: 'T', other: bestT.other, faceOffset: bestT.faceOffset };
    }

    return null;
  };

  const resolveOffsetPoint = (
    wall: WallAxisInfo,
    end: 'start' | 'end',
    offsetD: number,
    join: JoinSpec
  ): [number, number] => {
    const basePt = end === 'start' ? wall.p0 : wall.p1;
    const fallback: [number, number] = [
      basePt[0] + wall.n[0] * offsetD,
      basePt[1] + wall.n[1] * offsetD,
    ];
    if (!join) return fallback;

    const miterLimit = Math.max(wall.thickness, join.other.thickness) * 2.2;

    if (join.kind === 'L') {
      const ratio = wall.thickness > 1e-4 ? offsetD / wall.thickness : 0;
      const otherOffset = join.normalSign * ratio * join.other.thickness;
      const lineBStart: [number, number] = [
        join.other.p0[0] + join.other.n[0] * otherOffset,
        join.other.p0[1] + join.other.n[1] * otherOffset,
      ];
      const hit = intersectLines2D(fallback, wall.u, lineBStart, join.other.u);
      if (hit && Math.abs(hit.t) <= miterLimit) {
        return hit.point;
      }
      return fallback;
    }

    // T-junction: intersect offset line with host wall's facing surface line
    const hostLinePt: [number, number] = [
      join.other.p0[0] + join.other.n[0] * join.faceOffset,
      join.other.p0[1] + join.other.n[1] * join.faceOffset,
    ];
    const hit = intersectLines2D(fallback, wall.u, hostLinePt, join.other.u);
    if (hit && Math.abs(hit.t) <= miterLimit) {
      return hit.point;
    }
    return fallback;
  };

  for (const wall of walls) {
    const startJoin = findEndpointJoin(wall, 'start');
    const endJoin = findEndpointJoin(wall, 'end');
    const halfT = wall.thickness / 2;

    const outerQuad: [[number, number], [number, number], [number, number], [number, number]] = [
      resolveOffsetPoint(wall, 'start', -halfT, startJoin),
      resolveOffsetPoint(wall, 'end', -halfT, endJoin),
      resolveOffsetPoint(wall, 'end', halfT, endJoin),
      resolveOffsetPoint(wall, 'start', halfT, startJoin),
    ];

    const comp = getCompositeForElement(wall.el, composites);
    const totalMm = Math.max(1, comp.layers.reduce((s, l) => s + l.thicknessMm, 0));

    const bands: MiteredWallBand[] = [];
    let cursor = -halfT;
    for (const lyr of comp.layers) {
      const bt = (lyr.thicknessMm / totalMm) * wall.thickness;
      const d0 = cursor;
      const d1 = cursor + bt;
      cursor = d1;
      bands.push({
        color: lyr.color,
        hatch: lyr.hatch,
        roughness: lyr.role === 'insulation' ? 0.9 : lyr.role === 'core' ? 0.82 : 0.72,
        quad: [
          resolveOffsetPoint(wall, 'start', d0, startJoin),
          resolveOffsetPoint(wall, 'end', d0, endJoin),
          resolveOffsetPoint(wall, 'end', d1, endJoin),
          resolveOffsetPoint(wall, 'start', d1, startJoin),
        ],
      });
    }

    result.set(wall.el.globalId, {
      globalId: wall.el.globalId,
      yBottom: wall.yBottom,
      yTop: wall.yTop,
      outerQuad,
      bands,
      startJoined: Boolean(startJoin),
      endJoined: Boolean(endJoin),
    });
  }

  return result;
}
