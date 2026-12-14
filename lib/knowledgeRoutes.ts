// Public collection IDs are stable keys in Jointwork-RAG/groups.json.
// Group 14 holds public templates only. Private evidence has its own authorized endpoint.
export const collections = [
  '', 'مقررات ملی ساختمان', 'معماری و شهرداری', 'مشخصات فنی و روش اجرا',
  'کنترل پروژه', 'ساختار شکست کار', 'قراردادها و تعهدات', 'متره و فهرست‌بها',
  'تأخیرات و ادعاها', 'مدل‌سازی BIM', 'خرید و انبار', 'کنترل کیفیت و ایمنی',
  'تیم و مسئولیت‌ها', 'جلسات و مکاتبات', 'مدارک هر پروژه', 'راهنمای Jointwork',
];
function area(title:string, groups:number[], example:string) {
  return {title,groups,example};
}
export const areas = {
  home: area('خانه و راهنمای سایت',[15,4,12],'واگذاری کار'),
  projects: area('پروژه‌ها و تعریف محدوده',[2,1,6,5,4,15],'پارکینگ و رمپ'),
  tasks: area('کارها و فازها',[5,3,11,1,2,4,15],'عدم انطباق'),
  gantt: area('برنامه و گانت',[4,5,8,15],'مسیر بحرانی'),
  delay: area('بررسی تأخیر',[8,4,6,14,15],'ثبت رویداد تأخیر'),
  reports: area('گزارش‌ها',[14,11,4,13,15],'گزارش روزانه کارگاه'),
  meetings: area('جلسات و گفتگو',[13,14,12,15],'جلسه طراحی'),
  decisions: area('تغییرات و تأییدها',[13,6,1,2,11,14,15],'درخواست تغییر'),
  files: area('اسناد و شواهد',[14,6,13,15],'مدارک تحویل'),
  bim: area('مدل BIM و متره',[9,7,3,1,2,15],'مدل IFC'),
  procurement: area('خرید و انبار',[10,7,6,11,15],'کنترل فاکتور'),
  rates: area('فهرست‌بها',[7,3,9,10,15],'صورت وضعیت'),
  team: area('تیم و مسئولیت‌ها',[12,4,15],'مهندس سازه'),
  client: area('پنل کارفرما',[6,13,14,15],'جلسه کارفرما'),
  history: area('سوابق و ارزیابی',[14,13,15],'مدارک تغییر'),
  help: area('راهنمای سامانه',[15],'گانت'),
};
export type Area = keyof typeof areas;
const routes: Record<string,Area> = {
  projects:'projects', new:'projects', edit:'projects', tasks:'tasks', gantt:'gantt',
  delay:'delay', reports:'reports', meetings:'meetings', chat:'meetings', approvals:'decisions',
  decisions:'decisions', files:'files', bim:'bim', procurement:'procurement',
  'rate-library':'rates', team:'team', organization:'team', teams:'team', client:'client',
  research:'history', audit:'history', activity:'history', settings:'help', notifications:'help',
};
export function areaForPath(path:string):Area {
  const [base,,section] = path.split('?')[0].split('/').filter(Boolean);
  if (base==='workspace') return path.startsWith('/workspace/gantt')?'gantt':'home';
  const key = base==='projects' && section ? section : base;
  return Object.hasOwn(routes,key) ? routes[key] : 'home';
}
export function usedIn(group:number) {
  return Object.values(areas).filter(a=>a.groups.includes(group)).map(a=>a.title);
}