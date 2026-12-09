/**
 * Single Command Registry for the Jointwork Archicad-Style BIM Workbench.
 * Every Menu Bar item, Quick Command Strip button, Toolbox tool, and Keyboard Shortcut
 * resolves through this registry so there are zero dead menus or duplicated definitions.
 */

export type BimCommandCategory =
  | 'file'
  | 'edit'
  | 'view'
  | 'design'
  | 'document'
  | 'options'
  | 'window'
  | 'help';

export type BimCommandId =
  // File
  | 'file.import_ifc'
  | 'file.save_version'
  | 'file.new_blank'
  | 'file.export_boq_csv'
  | 'file.collapse_workbench'
  // Edit
  | 'edit.undo'
  | 'edit.redo'
  | 'edit.duplicate'
  | 'edit.delete'
  | 'edit.select_all'
  | 'edit.clear_selection'
  | 'edit.tool_settings'
  // View
  | 'view.fit_all'
  | 'view.fit_selection'
  | 'view.isolate_selection'
  | 'view.reset_visibility'
  | 'view.toggle_section'
  | 'view.toggle_wireframe'
  | 'view.toggle_browser_fullscreen'
  | 'view.save_view'
  // Design
  | 'design.tool_select'
  | 'design.tool_wall'
  | 'design.tool_beam'
  | 'design.tool_column'
  | 'design.tool_slab'
  | 'design.tool_door'
  | 'design.tool_window'
  | 'design.open_library'
  // Document
  | 'doc.tool_measure'
  | 'doc.open_boq'
  | 'doc.open_compare'
  | 'doc.open_mapping'
  | 'doc.open_cost_estimate'
  // Options
  | 'options.open_coordinates'
  | 'options.toggle_snap'
  | 'options.toggle_ortho'
  | 'options.cycle_unit'
  | 'options.open_stories'
  // Window
  | 'window.toggle_toolbox'
  | 'window.toggle_navigator'
  | 'window.toggle_inspector'
  | 'window.reset_workspace'
  // Help
  | 'help.shortcuts';

export interface BimCommandContext {
  canManageBim: boolean;
  hasSelection: boolean;
  selectionCount: number;
  selectedIsLocked: boolean;
  selectedLockReason?: string;
  canUndo: boolean;
  canRedo: boolean;
  hasHiddenOrIsolated: boolean;
  hasActiveModel: boolean;
  viewMode: '3d' | 'plan' | 'section' | 'elevation' | 'sheet' | 'schedule';
}

export interface BimCommandDefinition {
  id: BimCommandId;
  titleFa: string;
  titleEn: string;
  shortcut?: string;
  category: BimCommandCategory;
  undoLabel?: string;
  isVisible: (ctx: BimCommandContext) => boolean;
  isEnabled: (ctx: BimCommandContext) => boolean;
  disabledReason: (ctx: BimCommandContext) => string | undefined;
}

export const BIM_MENU_CATEGORIES: Array<{ id: BimCommandCategory; labelFa: string }> = [
  { id: 'file', labelFa: 'فایل' },
  { id: 'edit', labelFa: 'ویرایش' },
  { id: 'view', labelFa: 'نما' },
  { id: 'design', labelFa: 'طراحی' },
  { id: 'document', labelFa: 'مستندات' },
  { id: 'options', labelFa: 'تنظیمات' },
  { id: 'window', labelFa: 'پنجره' },
  { id: 'help', labelFa: 'راهنما' },
];

const alwaysVisible = () => true;
const alwaysEnabled = () => true;

export const BIM_COMMAND_REGISTRY: BimCommandDefinition[] = [
  // FILE
  {
    id: 'file.import_ifc',
    titleFa: 'ورود و اعتبارسنجی فایل IFC…',
    titleEn: 'Import IFC',
    shortcut: 'Ctrl+I',
    category: 'file',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.canManageBim,
    disabledReason: (c) => (!c.canManageBim ? 'نقش شما فقط‌خواندنی است' : undefined),
  },
  {
    id: 'file.save_version',
    titleFa: 'ذخیره نسخه جدید در پروژه',
    titleEn: 'Save Model Version',
    shortcut: 'Ctrl+S',
    category: 'file',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.canManageBim && c.hasActiveModel,
    disabledReason: (c) => (!c.canManageBim ? 'نقش شما فقط‌خواندنی است' : !c.hasActiveModel ? 'مدل فعالی وجود ندارد' : undefined),
  },
  {
    id: 'file.new_blank',
    titleFa: 'ساخت مدل معماری خالی جدید',
    titleEn: 'New Blank Model',
    category: 'file',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.canManageBim,
    disabledReason: (c) => (!c.canManageBim ? 'نقش شما فقط‌خواندنی است' : undefined),
  },
  {
    id: 'file.export_boq_csv',
    titleFa: 'خروجی CSV متره و برآورد',
    titleEn: 'Export BOQ CSV',
    category: 'file',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.hasActiveModel,
    disabledReason: (c) => (!c.hasActiveModel ? 'مدل فعالی وجود ندارد' : undefined),
  },
  {
    id: 'file.collapse_workbench',
    titleFa: 'بازگشت به نمایش کوچک',
    titleEn: 'Collapse Workbench',
    category: 'file',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },

  // EDIT
  {
    id: 'edit.undo',
    titleFa: 'بازگردانی (Undo)',
    titleEn: 'Undo',
    shortcut: 'Ctrl+Z',
    category: 'edit',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.canManageBim && c.canUndo,
    disabledReason: (c) => (!c.canManageBim ? 'حالت فقط‌خواندنی' : !c.canUndo ? 'تغییری برای بازگردانی نیست' : undefined),
  },
  {
    id: 'edit.redo',
    titleFa: 'انجام مجدد (Redo)',
    titleEn: 'Redo',
    shortcut: 'Ctrl+Y',
    category: 'edit',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.canManageBim && c.canRedo,
    disabledReason: (c) => (!c.canManageBim ? 'حالت فقط‌خواندنی' : !c.canRedo ? 'عملیاتی برای تکرار نیست' : undefined),
  },
  {
    id: 'edit.duplicate',
    titleFa: 'تکثیر المان انتخاب‌شده',
    titleEn: 'Duplicate Selection',
    shortcut: 'Ctrl+D',
    category: 'edit',
    undoLabel: 'تکثیر المان',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.canManageBim && c.hasSelection && !c.selectedIsLocked,
    disabledReason: (c) =>
      !c.canManageBim
        ? 'نقش فقط‌خواندنی'
        : !c.hasSelection
          ? 'ابتدا حداقل یک المان انتخاب کنید'
          : c.selectedIsLocked
            ? c.selectedLockReason || 'المان قفل است'
            : undefined,
  },
  {
    id: 'edit.delete',
    titleFa: 'حذف المان انتخاب‌شده',
    titleEn: 'Delete Selection',
    shortcut: 'Delete',
    category: 'edit',
    undoLabel: 'حذف المان',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.canManageBim && c.hasSelection && !c.selectedIsLocked,
    disabledReason: (c) =>
      !c.canManageBim
        ? 'نقش فقط‌خواندنی'
        : !c.hasSelection
          ? 'المانی انتخاب نشده است'
          : c.selectedIsLocked
            ? c.selectedLockReason || 'المان یا لایه قفل است'
            : undefined,
  },
  {
    id: 'edit.tool_settings',
    titleFa: 'تنظیمات کامل ابزار / المان…',
    titleEn: 'Tool / Selection Settings',
    shortcut: 'Ctrl+T',
    category: 'edit',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },
  {
    id: 'edit.clear_selection',
    titleFa: 'لغو انتخاب',
    titleEn: 'Clear Selection',
    shortcut: 'Esc',
    category: 'edit',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.hasSelection,
    disabledReason: (c) => (!c.hasSelection ? 'انتخابی فعال نیست' : undefined),
  },

  // VIEW
  {
    id: 'view.fit_all',
    titleFa: 'نمایش کل مدل (Fit All)',
    titleEn: 'Fit All',
    shortcut: 'F',
    category: 'view',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },
  {
    id: 'view.fit_selection',
    titleFa: 'برازش انتخاب (Fit Selection)',
    titleEn: 'Fit Selection',
    shortcut: 'Shift+F',
    category: 'view',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.hasSelection,
    disabledReason: (c) => (!c.hasSelection ? 'المانی انتخاب نشده است' : undefined),
  },
  {
    id: 'view.isolate_selection',
    titleFa: 'جداسازی موقت المان انتخاب‌شده',
    titleEn: 'Isolate Selection',
    shortcut: 'I',
    category: 'view',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.hasSelection,
    disabledReason: (c) => (!c.hasSelection ? 'ابتدا یک یا چند المان انتخاب کنید' : undefined),
  },
  {
    id: 'view.reset_visibility',
    titleFa: 'بازنشانی پنهان‌سازی و جداسازی',
    titleEn: 'Reset Visibility',
    shortcut: 'H',
    category: 'view',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.hasHiddenOrIsolated,
    disabledReason: (c) => (!c.hasHiddenOrIsolated ? 'همه لایه‌ها و عناصر قابل مشاهده‌اند' : undefined),
  },
  {
    id: 'view.toggle_section',
    titleFa: 'برش سه‌بعدی (Section Box)',
    titleEn: 'Toggle 3D Section',
    shortcut: 'X',
    category: 'view',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },
  {
    id: 'view.toggle_wireframe',
    titleFa: 'تغییر حالت سیمی / توپر',
    titleEn: 'Toggle Wireframe',
    category: 'view',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.viewMode === '3d',
    disabledReason: (c) => (c.viewMode !== '3d' ? 'فقط در نمای سه‌بعدی فعال است' : undefined),
  },
  {
    id: 'view.save_view',
    titleFa: 'ذخیره نمای فعلی در View Map…',
    titleEn: 'Save Current View',
    category: 'view',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.canManageBim,
    disabledReason: (c) => (!c.canManageBim ? 'نقش فقط‌خواندنی' : undefined),
  },
  {
    id: 'view.toggle_browser_fullscreen',
    titleFa: 'تمام‌صفحهٔ مرورگر (Fullscreen)',
    titleEn: 'Browser Fullscreen',
    shortcut: 'F11',
    category: 'view',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },

  // DESIGN
  {
    id: 'design.tool_select',
    titleFa: 'ابزار انتخاب (Arrow)',
    titleEn: 'Select Tool',
    shortcut: 'V',
    category: 'design',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },
  {
    id: 'design.tool_wall',
    titleFa: 'ترسیم دیوار (Wall)',
    titleEn: 'Wall Tool',
    shortcut: 'W',
    category: 'design',
    undoLabel: 'ترسیم دیوار',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.canManageBim,
    disabledReason: (c) => (!c.canManageBim ? 'نقش فقط‌خواندنی' : undefined),
  },
  {
    id: 'design.tool_beam',
    titleFa: 'ترسیم تیر سازه‌ای (Beam)',
    titleEn: 'Beam Tool',
    shortcut: 'B',
    category: 'design',
    undoLabel: 'ترسیم تیر',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.canManageBim,
    disabledReason: (c) => (!c.canManageBim ? 'نقش فقط‌خواندنی' : undefined),
  },
  {
    id: 'design.tool_column',
    titleFa: 'قراردادن ستون (Column)',
    titleEn: 'Column Tool',
    shortcut: 'C',
    category: 'design',
    undoLabel: 'افزودن ستون',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.canManageBim,
    disabledReason: (c) => (!c.canManageBim ? 'نقش فقط‌خواندنی' : undefined),
  },
  {
    id: 'design.tool_slab',
    titleFa: 'ترسیم دال کف/سقف (Slab)',
    titleEn: 'Slab Tool',
    shortcut: 'S',
    category: 'design',
    undoLabel: 'ترسیم دال',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.canManageBim,
    disabledReason: (c) => (!c.canManageBim ? 'نقش فقط‌خواندنی' : undefined),
  },
  {
    id: 'design.tool_door',
    titleFa: 'درج بازشوی در در دیوار (Door)',
    titleEn: 'Door Tool',
    shortcut: 'D',
    category: 'design',
    undoLabel: 'افزودن در',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.canManageBim,
    disabledReason: (c) => (!c.canManageBim ? 'نقش فقط‌خواندنی' : undefined),
  },
  {
    id: 'design.tool_window',
    titleFa: 'درج پنجره در دیوار (Window)',
    titleEn: 'Window Tool',
    shortcut: 'N',
    category: 'design',
    undoLabel: 'افزودن پنجره',
    isVisible: alwaysVisible,
    isEnabled: (c) => c.canManageBim,
    disabledReason: (c) => (!c.canManageBim ? 'نقش فقط‌خواندنی' : undefined),
  },
  {
    id: 'design.open_library',
    titleFa: 'کتابخانه المان‌ها (تیپ‌ها، مصالح و موارد دلخواه)…',
    titleEn: 'Element Library',
    shortcut: 'L',
    category: 'design',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },

  // DOCUMENT
  {
    id: 'doc.tool_measure',
    titleFa: 'اندازه‌گیری فاصله دونقطه‌ای (Measure)',
    titleEn: 'Measure Distance',
    shortcut: 'M',
    category: 'document',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },
  {
    id: 'doc.open_boq',
    titleFa: 'متره و برآورد ریالی (BOQ)',
    titleEn: 'BOQ Schedule',
    category: 'document',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },
  {
    id: 'doc.open_compare',
    titleFa: 'مقایسه نسخه‌های مدل (Diff)',
    titleEn: 'Compare Versions',
    category: 'document',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },
  {
    id: 'doc.open_mapping',
    titleFa: 'تطبیق المان‌ها با فهرست‌بها',
    titleEn: 'BOQ Rate Mapping',
    category: 'document',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },
  {
    id: 'doc.open_cost_estimate',
    titleFa: 'برآورد هزینه تغییر (مرحله‌ای)',
    titleEn: 'Stage-Aware Cost Estimate',
    category: 'document',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },

  // OPTIONS
  {
    id: 'options.open_coordinates',
    titleFa: 'مبدأ و مختصات / مرجع نقشه‌برداری…',
    titleEn: 'Origin & Survey Coordinates',
    shortcut: 'G',
    category: 'options',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },
  {
    id: 'options.toggle_snap',
    titleFa: 'روشن/خاموش کردن قفل نقاط (Snap)',
    titleEn: 'Toggle Snap',
    category: 'options',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },
  {
    id: 'options.toggle_ortho',
    titleFa: 'قید زاویه ۹۰ درجه (Ortho)',
    titleEn: 'Toggle Ortho',
    shortcut: 'O',
    category: 'options',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },
  {
    id: 'options.cycle_unit',
    titleFa: 'تغییر واحد نمایش (m / mm / ft)',
    titleEn: 'Switch Display Unit',
    category: 'options',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },
  {
    id: 'options.open_stories',
    titleFa: 'تنظیمات طبقات و تراز ارتفاعی…',
    titleEn: 'Story Settings',
    category: 'options',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },

  // WINDOW
  {
    id: 'window.toggle_toolbox',
    titleFa: 'نمایش/پنهان پنل ابزار چپ (Toolbox)',
    titleEn: 'Toggle Toolbox',
    category: 'window',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },
  {
    id: 'window.toggle_navigator',
    titleFa: 'نمایش/پنهان ناوبر و بازرس راست (Navigator)',
    titleEn: 'Toggle Navigator Dock',
    category: 'window',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },
  {
    id: 'window.reset_workspace',
    titleFa: 'بازنشانی چیدمان میزکار',
    titleEn: 'Reset Workspace Layout',
    category: 'window',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },

  // HELP
  {
    id: 'help.shortcuts',
    titleFa: 'راهنمای کلیدهای میانبر و جریان کار',
    titleEn: 'Shortcuts & Help',
    shortcut: '?',
    category: 'help',
    isVisible: alwaysVisible,
    isEnabled: alwaysEnabled,
    disabledReason: () => undefined,
  },
];

export function getCommandsByCategory(category: BimCommandCategory): BimCommandDefinition[] {
  return BIM_COMMAND_REGISTRY.filter((c) => c.category === category);
}
