import type { DisciplineKey, ProjectRole, ProjectTeam } from './types';

export const PROJECT_PARTIES = [
  { id: 'owner', label: 'کارفرما و تیم مدیریت کارفرما' },
  { id: 'designer', label: 'مشاور طراحی' },
  { id: 'supervision', label: 'مشاور نظارت' },
  { id: 'contractor', label: 'پیمانکار اصلی و پیمانکاران جزء' },
  { id: 'inspection', label: 'بازرسی و آزمون مستقل' },
  { id: 'authority', label: 'مراجع و خدمات بیرونی' },
  { id: 'operations', label: 'بهره‌برداری و نگهداری' },
] as const;

export type ProjectParty = (typeof PROJECT_PARTIES)[number]['id'];

interface OrganizationUnit {
  id: string;
  party: ProjectParty;
  name: string;
  positions: readonly string[];
  discipline?: DisciplineKey;
}

export const ORGANIZATION_UNITS: readonly OrganizationUnit[] = [
  { id: 'owner', party: 'owner', name: 'تیم مدیریت کارفرما', positions: ['کارفرما', 'نمایندهٔ مجاز کارفرما', 'مدیر طرح', 'مدیر پروژهٔ کارفرما', 'مدیر سرمایه‌گذاری و تأمین مالی', 'مسئول بودجه و کنترل هزینه', 'مدیر قراردادها', 'کارشناس حقوقی', 'مسئول مجوزها و ارتباطات بیرونی', 'نمایندهٔ بهره‌بردار', 'نمایندهٔ کاربران نهایی'] },
  { id: 'design', party: 'designer', name: 'مدیریت و تخصص‌های طراحی', positions: ['مدیر طراحی', 'هماهنگ‌کنندهٔ رشته‌ها', 'مشاور ژئوتکنیک', 'متخصص نما', 'متخصص نورپردازی', 'طراح منظر', 'کارشناس حریق', 'کارشناس آکوستیک', 'کارشناس انرژی'] },
  { id: 'design_architecture', party: 'designer', name: 'طراحی معماری', discipline: 'architecture', positions: ['سرپرست طراحی معماری', 'معمار', 'طراح داخلی', 'نقشه‌کش معماری'] },
  { id: 'design_civil', party: 'designer', name: 'طراحی عمران و سازه', discipline: 'civil', positions: ['سرپرست طراحی سازه', 'مهندس سازه', 'مهندس عمران', 'نقشه‌کش سازه'] },
  { id: 'design_mep', party: 'designer', name: 'طراحی تأسیسات مکانیکی', discipline: 'mep', positions: ['سرپرست طراحی تأسیسات مکانیکی', 'مهندس مکانیک', 'طراح تهویه', 'طراح لوله‌کشی و اطفای حریق'] },
  { id: 'design_electrical', party: 'designer', name: 'طراحی برق و جریان ضعیف', discipline: 'electrical', positions: ['سرپرست طراحی برق', 'مهندس برق', 'طراح روشنایی', 'طراح جریان ضعیف'] },
  { id: 'supervision', party: 'supervision', name: 'دستگاه نظارت', positions: ['مدیر نظارت', 'مهندس مقیم', 'ناظر معماری', 'ناظر عمران و سازه', 'ناظر تأسیسات مکانیکی', 'ناظر برق', 'کارشناس کنترل کیفیت و بازرسی', 'ناظر ایمنی و محیط‌زیست', 'کارشناس متره و صورت‌وضعیت', 'کارشناس برنامه و تغییرات', 'مسئول کنترل مدارک و گزارش کارگاهی'] },
  { id: 'contractor_management', party: 'contractor', name: 'مدیریت پیمانکار و کارگاه', positions: ['مدیر پروژهٔ پیمانکار', 'معاون اجرایی', 'مدیر اجرا', 'سرپرست کارگاه', 'سرپرست ناحیه', 'سرپرست بستهٔ کاری', 'نمایندهٔ پیمانکار جزء'] },
  { id: 'architecture', party: 'contractor', name: 'تیم معماری', discipline: 'architecture', positions: ['سرپرست معماری', 'عضو تیم معماری', 'مهندس اجرای معماری', 'سرکارگر معماری', 'بنا', 'تیغه‌چین', 'عایق‌کار', 'گچکار', 'نصاب نما', 'نصاب در و پنجره', 'نصاب سقف کاذب', 'کاشی‌کار', 'نقاش', 'نصاب کف', 'نصاب کابینت'] },
  { id: 'civil', party: 'contractor', name: 'تیم عمران و سازه', discipline: 'civil', positions: ['سرپرست عمران', 'عضو تیم عمران', 'مهندس اجرای سازه', 'سرکارگر سازه', 'نقشه‌بردار', 'کمک‌نقشه‌بردار', 'اکیپ خاک‌برداری', 'اکیپ پایدارسازی و پی', 'قالب‌بند', 'آرماتوربند', 'بتن‌کار', 'جوشکار', 'مونتاژکار', 'نصاب اسکلت'] },
  { id: 'mep', party: 'contractor', name: 'تیم تأسیسات مکانیکی', discipline: 'mep', positions: ['سرپرست تأسیسات', 'عضو تیم تأسیسات', 'مهندس اجرای مکانیک', 'سرکارگر مکانیک', 'نصاب موتورخانه', 'لوله‌کش', 'نصاب تجهیزات بهداشتی', 'کانال‌ساز', 'نصاب تهویه', 'عایق‌کار مکانیک', 'نصاب اطفای حریق', 'تکنسین تست مکانیک'] },
  { id: 'electrical', party: 'contractor', name: 'تیم برق', discipline: 'electrical', positions: ['سرپرست تیم برق', 'عضو تیم برق', 'مهندس اجرای برق', 'سرکارگر برق', 'برق‌کار', 'نصاب تابلو', 'کابل‌کش', 'نصاب روشنایی و ارتینگ', 'تکنسین شبکه و دوربین', 'نصاب اعلام حریق', 'تکنسین BMS'] },
  { id: 'engineering', party: 'contractor', name: 'دفتر فنی و BIM', positions: ['مدیر دفتر فنی', 'مهندس هماهنگی طراحی', 'کارشناس شاپ‌دراوینگ', 'کارشناس استعلام فنی', 'مدیر BIM', 'هماهنگ‌کنندهٔ BIM', 'مدل‌ساز BIM', 'مسئول کنترل مدارک', 'کارشناس نقشه‌های چون‌ساخت'] },
  { id: 'controls', party: 'contractor', name: 'برنامه، هزینه و پیمان', positions: ['مدیر کنترل پروژه', 'برنامه‌ریز گانت', 'کارشناس پیشرفت و منابع', 'کارشناس ریسک', 'مترور', 'کارشناس برآورد و هزینه', 'کارشناس صورت‌وضعیت و تغییرات', 'مدیر پیمان', 'کارشناس ادعاهای قراردادی'] },
  { id: 'procurement', party: 'contractor', name: 'خرید و تدارکات', positions: ['مدیر تدارکات', 'کارشناس خرید', 'کارشناس تأمین', 'پیگیر سفارش', 'مسئول قرارداد پیمانکاران جزء', 'مسئول حمل و تحویل مصالح', 'انباردار', 'نمایندهٔ تأمین‌کننده'] },
  { id: 'plant', party: 'contractor', name: 'تجهیز و ماشین‌آلات', positions: ['مسئول تجهیز کارگاه', 'مسئول ماشین‌آلات', 'مکانیک و تعمیرکار تجهیزات', 'اپراتور بیل', 'اپراتور جرثقیل', 'اپراتور لیفتراک', 'ریگر', 'علامت‌دهنده', 'داربست‌بند', 'مسئول حمل داخلی'] },
  { id: 'quality', party: 'contractor', name: 'مدیریت کیفیت و QC', positions: ['مدیر کیفیت', 'بازرس کنترل کیفیت', 'بازرس کیفیت معماری', 'بازرس کیفیت سازه', 'بازرس کیفیت مکانیک', 'بازرس کیفیت برق', 'کارشناس برنامهٔ بازرسی و آزمون', 'مسئول عدم انطباق', 'تکنسین نمونه‌برداری و آزمون'] },
  { id: 'hse', party: 'contractor', name: 'ایمنی، بهداشت و محیط‌زیست', positions: ['مدیر HSE', 'افسر ایمنی کارگاه', 'کارشناس بهداشت حرفه‌ای', 'کارشناس محیط‌زیست', 'مسئول آموزش و مجوز کار', 'امدادگر', 'عضو تیم واکنش اضطراری'] },
  { id: 'commissioning', party: 'contractor', name: 'راه‌اندازی و تحویل', positions: ['مدیر راه‌اندازی و تحویل', 'تکنسین تست مکانیک', 'تکنسین تست برق', 'نمایندهٔ سازنده', 'مسئول فهرست نواقص', 'مسئول آموزش و اسناد تحویل'] },
  { id: 'administration', party: 'contractor', name: 'اداری و پشتیبانی', positions: ['مدیر اداری', 'کارشناس منابع انسانی', 'حسابدار پروژه', 'کارشناس پرداخت', 'مسئول حضور و رفاه کارگاه', 'مسئول فناوری اطلاعات', 'مسئول حفاظت فیزیکی', 'نگهبان'] },
  { id: 'inspection', party: 'inspection', name: 'بازرسی و آزمون مستقل', positions: ['بازرس شخص ثالث', 'نمایندهٔ آزمایشگاه مستقل', 'کارشناس آزمون خاک', 'کارشناس آزمون بتن', 'کارشناس آزمون جوش و مصالح', 'بازرس تجهیزات', 'بازرس برق', 'بازرس حریق', 'بازرس آسانسور', 'مسئول راه‌اندازی مستقل'] },
  { id: 'authorities', party: 'authority', name: 'مراجع و خدمات بیرونی', positions: ['نمایندهٔ شهرداری و صدور مجوز', 'نمایندهٔ مرجع کنترل ساختمان', 'نمایندهٔ آتش‌نشانی', 'نمایندهٔ شرکت آب', 'نمایندهٔ شرکت برق', 'نمایندهٔ شرکت گاز', 'نمایندهٔ مخابرات', 'بیمه‌گر', 'ضامن'] },
  { id: 'operations', party: 'operations', name: 'نمایندگان بهره‌برداری', positions: ['مدیر بهره‌برداری و نگهداری', 'مسئول مدیریت امکانات', 'مسئول تأسیسات ساختمان', 'اپراتور ساختمان', 'تکنسین نگهداری', 'نمایندهٔ پذیرش و پیگیری رفع نقص'] },
];

export function getTeamParty(team: ProjectTeam | undefined): ProjectParty {
  return team?.party ?? 'contractor';
}

export function isPortalRole(role: ProjectRole | null | undefined): role is 'client' | 'partner' {
  return role === 'client' || role === 'partner';
}

export function rolesForParty(party: ProjectParty): readonly ProjectRole[] {
  if (party === 'owner') return ['client', 'project_manager', 'partner'];
  if (party === 'contractor') return ['project_manager', 'team_lead', 'team_member'];
  return ['partner'];
}

export function organizationTeams(projectId: string, existing: ProjectTeam[]): ProjectTeam[] {
  return ORGANIZATION_UNITS.flatMap((unit) => {
    const legacy = existing.find((team) =>
      team.projectId === projectId &&
      (team.organizationUnitId === unit.id ||
        (!team.organizationUnitId && unit.id === team.discipline && team.party == null))
    );
    if (legacy) return [];
    return [{
      id: `tm_${projectId}_org_${unit.id}`,
      projectId,
      discipline: unit.discipline ?? 'architecture',
      name: unit.name,
      party: unit.party,
      organizationUnitId: unit.id,
    }];
  });
}

export function positionsForTeam(team: ProjectTeam | undefined): readonly string[] {
  if (!team) return [];
  return ORGANIZATION_UNITS.find((unit) =>
    unit.id === (team.organizationUnitId ?? (getTeamParty(team) === 'contractor' ? team.discipline : ''))
  )?.positions ?? [];
}
