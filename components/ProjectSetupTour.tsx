'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Compass,
  FolderPlus,
  Users,
  ListChecks,
  GanttChartSquare,
  Cuboid,
  ClipboardCheck,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  X,
  CheckCircle2,
  Minimize2,
  Maximize2,
  SkipForward,
} from 'lucide-react';
import { toPersianDigits } from '@/lib/jalali';

export const TOUR_STORAGE_KEY = 'jointwork_setup_tour_dismissed_v1';

interface TourStep {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  checklist: string[];
  ctaLabel: string;
  getHref: (projectId: string) => string;
  icon: React.ComponentType<{ className?: string }>;
}

const TOUR_STEPS: TourStep[] = [
  {
    id: 'create_project',
    title: 'تعریف پروژه جدید و اصلاح محدوده با AI',
    subtitle: 'گام ۱ — راه‌اندازی شناسنامه پروژه',
    description:
      'برای شروع یک پروژه جدید، عنوان، نوع کاربری، تاریخ شروع و مدت هدف را وارد کنید. سپس شرح پروژه را بنویسید و با دکمه «اصلاح املا و نگارش معماری با AI» آن را به متن حرفه‌ای معماری و عمرانی تبدیل کنید.',
    checklist: [
      'تکمیل عنوان، نوع پروژه و تاریخ شروع در فرم ایجاد پروژه',
      'استفاده از دکمه هوش مصنوعی برای ویرایش املایی و نگارشی محدوده پروژه',
      'انتخاب مدیر پروژه و اعضای اولیه از بانک افراد سازمان',
    ],
    ctaLabel: 'رفتن به صفحه ایجاد پروژه جدید',
    getHref: () => '/projects/new',
    icon: FolderPlus,
  },
  {
    id: 'project_team',
    title: 'چیدمان تیم پروژه از بانک افراد سازمان',
    subtitle: 'گام ۲ — تخصیص نیروها و نقش‌ها',
    description:
      'در هر پروژه بخش اختصاصی «تیم و اعضای پروژه» قرار دارد. مهندسان معماری، سازه و تأسیسات را از بانک افراد سازمان انتخاب کنید، نقش دسترسی آن‌ها را مشخص نمایید یا فرد جدیدی به بانک افراد اضافه کنید.',
    checklist: [
      'جستجو و فیلتر افراد بر اساس رشته تخصصی در بانک افراد سازمان',
      'افزودن عضو به پروژه با نقش «مدیر پروژه»، «سرپرست تیم» یا «عضو تیم»',
      'امکان تعریف فرد جدید و افزودن هم‌زمان به بانک افراد و پروژه',
    ],
    ctaLabel: 'باز کردن تیم و اعضای پروژه',
    getHref: (pid) => `/projects/${pid}/team`,
    icon: Users,
  },
  {
    id: 'phases_subtasks',
    title: 'ساخت فازها، فعالیت‌ها و زیرکارها (WBS)',
    subtitle: 'گام ۳ — ساختار شکست کار پروژه',
    description:
      'در تب «کارها و فازها» می‌توانید فازهای جدید بسازید، نام آن‌ها را ویرایش کنید یا ترتیبشان را تغییر دهید. برای هر فعالیت نیز مستقیماً زیرکارها (Subtasks) را ثبت و تیک بزنید.',
    checklist: [
      'افزودن فاز جدید، تغییر نام یا مرتب‌سازی فازها',
      'ثبت فعالیت جدید در هر فاز و تعیین مسئول از اعضای همان پروژه',
      'باز کردن کشوی زیرکارها (Subtasks) و مدیریت چک‌لیست اجرایی هر کار',
    ],
    ctaLabel: 'رفتن به کارها، فازها و زیرکارها',
    getHref: (pid) => `/projects/${pid}/tasks`,
    icon: ListChecks,
  },
  {
    id: 'gantt_schedule',
    title: 'زمان‌بندی، پیش‌نیازها و نمودار گانت',
    subtitle: 'گام ۴ — کنترل برنامه زمان‌بندی',
    description:
      'پس از ثبت فعالیت‌ها، برنامه زمان‌بندی را در نمودار گانت حرفه‌ای بررسی کنید. مسیر بحرانی (CPM)، وابستگی‌ها و مقایسه با برنامه مبنا (Baseline) به‌صورت زنده محاسبه می‌شود.',
    checklist: [
      'مشاهده مسیر بحرانی و خطوط وابستگی بین فعالیت‌ها',
      'تغییر مقیاس نمایش (روز، هفته، ماه) و خط مبنا',
      'ثبت سریع درصد پیشرفت و پایش تأخیرها روی هر فعالیت',
    ],
    ctaLabel: 'مشاهده نمودار گانت پروژه',
    getHref: (pid) => `/projects/${pid}/gantt`,
    icon: GanttChartSquare,
  },
  {
    id: 'bim_takeoff',
    title: 'مدل‌سازی BIM و استخراج متره',
    subtitle: 'گام ۵ — فضای مهندسی ۲D / ۳D',
    description:
      'در نمایشگر BIM می‌توانید فایل IFC پروژه را بارگذاری کنید یا دیوارها، ستون‌ها، دال‌ها و بازشوها را مستقیم ترسیم نمایید تا متره و برآورد مصالح به‌طور خودکار آماده شود.',
    checklist: [
      'بارگذاری مدل IFC یا ترسیم المان‌های معماری و سازه‌ای در پلان و سه‌بعدی',
      'بررسی مقادیر متره و اتصال ردیف‌ها به فهرست‌بها',
      'محاسبه برآورد ریالی تغییرات پیش از اجرای کار',
    ],
    ctaLabel: 'ورود به نمایشگر BIM',
    getHref: (pid) => `/projects/${pid}/bim`,
    icon: Cuboid,
  },
  {
    id: 'procurement_approvals',
    title: 'تدارکات، انبار و تأییدیه‌های اختصاصی پروژه',
    subtitle: 'گام ۶ — کنترل اجرا و تصمیم‌گیری',
    description:
      'خرید مصالح و فاکتورها را در کنترل خرید ثبت کنید و درخواست‌های تغییر و گزارش‌ها را در «بررسی و تأیید» ببینید. داده‌های هر پروژه کاملاً مستقل و فیلترشده نمایش داده می‌شوند.',
    checklist: [
      'ثبت خرید، تحویل در کارگاه و کنترل مغایرت فاکتورها',
      'بررسی گزارش‌ها و درخواست‌های تغییر اختصاصی همین پروژه',
      'پیش‌نمایش اثر تغییر بر نمودار گانت پیش از تأیید نهایی',
    ],
    ctaLabel: 'باز کردن کارتابل بررسی و تأیید این پروژه',
    getHref: (pid) => `/approvals?projectId=${pid}`,
    icon: ClipboardCheck,
  },
];

export function ProjectSetupTour({
  activeProjectId,
  projects,
  open,
  onOpen,
  onClose,
}: {
  activeProjectId: string;
  projects: { id: string; title: string }[];
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const [docked, setDocked] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);

  const handleDismiss = useCallback(() => {
    setDocked(false);
    setStepIndex(0);
    onClose();
    try {
      window.localStorage.setItem(TOUR_STORAGE_KEY, '1');
    } catch {
      // ignore storage failures
    }
  }, [onClose]);

  // Open tour only when explicitly requested via ?tour=1 (never interrupt arrival with unsolicited popups)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('tour') === '1') {
      const timer = window.setTimeout(() => onOpen(), 0);
      return () => window.clearTimeout(timer);
    }
  }, [onOpen]);

  // Escape key closes/skips tour cleanly
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, handleDismiss]);

  const currentStep = useMemo(() => TOUR_STEPS[stepIndex] ?? TOUR_STEPS[0], [stepIndex]);
  const totalSteps = TOUR_STEPS.length;
  const progressPct = Math.round(((stepIndex + 1) / totalSteps) * 100);

  const [selectedId, setSelectedId] = useState('');
  const targetId = activeProjectId || (projects.length === 1 ? projects[0].id : projects.find(p => p.id === selectedId)?.id);
  const requiresSelection = stepIndex > 0 && !activeProjectId && projects.length > 1;
  const selector = requiresSelection && <select aria-label="پروژهٔ راهنما" value={targetId || ''} onChange={e => setSelectedId(e.target.value)}
    className="w-full min-w-0 rounded-lg border border-slate-300 bg-white p-2 text-sm">
    <option value="" disabled>پروژه را انتخاب کنید</option>
    {projects.map(p => <option value={p.id} key={p.id}>{p.title}</option>)}
  </select>;
  const handleGoToStepPage = () => {
    const target = targetId ? currentStep.getHref(targetId) : '/projects/new';
    setDocked(true);
    router.push(target);
  };

  const handleNext = () => {
    if (stepIndex < totalSteps - 1) {
      setStepIndex((i) => i + 1);
    } else {
      handleDismiss();
    }
  };

  const handlePrev = () => {
    if (stepIndex > 0) {
      setStepIndex((i) => i - 1);
    }
  };

  if (!open) return null;

  const StepIcon = currentStep.icon;

  // Compact docked guide card when user navigates to a step's page
  if (docked) {
    return (
      <aside
        aria-label="تور راهنمای ساخت پروژه"
        data-testid="project-setup-tour"
        data-mode="docked"
        className="fixed bottom-5 left-5 z-50 w-[360px] max-w-[calc(100vw-2rem)] bg-white border border-[#0E7C7B]/35 rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="bg-[#0F2537] text-white px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Compass className="w-4 h-4 text-[#2DD4BF] shrink-0" />
            <span className="text-xs font-bold leading-relaxed">
              تور ساخت پروژه · گام {toPersianDigits(stepIndex + 1)} از {toPersianDigits(totalSteps)}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              aria-label="بزرگ‌نمایی تور راهنما"
              onClick={() => setDocked(false)}
              className="p-1 rounded hover:bg-white/10 text-slate-300 hover:text-white"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-testid="tour-skip-btn"
              onClick={handleDismiss}
              className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[11px] font-medium text-slate-200"
            >
              رد کردن تور
            </button>
          </div>
        </div>

        <div className="h-1 bg-slate-100">
          <div
            className="h-full bg-[#0E7C7B] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="p-4 space-y-3">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#E6F6F3] text-[#0E7C7B] flex items-center justify-center shrink-0">
              <StepIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#0E7C7B]">{currentStep.subtitle}</div>
              <h3 className="text-xs font-bold text-[#0F2537] mt-0.5">{currentStep.title}</h3>
            </div>
          </div>

          <p className="text-[11.5px] leading-relaxed text-slate-600">{currentStep.description}</p>

          {selector}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={requiresSelection && !targetId}
              onClick={handleGoToStepPage}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0E7C7B] hover:underline"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>باز کردن صفحه این گام</span>
            </button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={stepIndex === 0}
                onClick={handlePrev}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-40"
              >
                قبلی
              </button>
              <button
                type="button"
                data-testid="tour-next-btn"
                onClick={handleNext}
                className="px-3 py-1.5 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261]"
              >
                {stepIndex === totalSteps - 1 ? 'پایان تور' : 'مرحله بعد'}
              </button>
            </div>
          </div>
        </div>
      </aside>
    );
  }

  // Full centered guided tour dialog
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
      onClick={handleDismiss}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-setup-tour-title"
        data-testid="project-setup-tour"
        data-mode="modal"
        className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top dark header */}
        <div className="bg-[#0F2537] text-white px-6 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0E7C7B]/25 border border-[#2DD4BF]/40 flex items-center justify-center text-[#2DD4BF] shrink-0">
              <Compass className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="project-setup-tour-title"
                className="text-sm sm:text-base font-bold leading-relaxed"
              >
                تور گام‌به‌گام ساخت و راه‌اندازی پروژه در Jointwork
              </h2>
              <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                مرحله {toPersianDigits(stepIndex + 1)} از {toPersianDigits(totalSteps)} · هر زمان می‌توانید تور را رد کنید یا از نوار بالا دوباره باز نمایید
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              aria-label="کوچک‌نمایی به راهنمای شناور"
              title="نمایش به‌صورت راهنمای کوچک شناور"
              onClick={() => setDocked(true)}
              className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <Minimize2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="بستن تور راهنما"
              onClick={handleDismiss}
              className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="h-1.5 bg-slate-100">
          <div
            className="h-full bg-[#0E7C7B] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Stepper Navigation Strip */}
        <div className="px-6 pt-4 pb-2 flex items-center gap-1.5 overflow-x-auto border-b border-slate-100">
          {TOUR_STEPS.map((st, idx) => {
            const isCurrent = idx === stepIndex;
            const isDone = idx < stepIndex;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setStepIndex(idx)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                  isCurrent
                    ? 'bg-[#E6F6F3] text-[#0D7A72] border border-[#0E7C7B]/30'
                    : isDone
                      ? 'text-emerald-700 hover:bg-emerald-50'
                      : 'text-slate-500 hover:bg-slate-100'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full text-[10px] flex items-center justify-center font-bold ${
                    isCurrent
                      ? 'bg-[#0E7C7B] text-white'
                      : isDone
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {toPersianDigits(idx + 1)}
                </span>
                <span>گام {toPersianDigits(idx + 1)}</span>
              </button>
            );
          })}
        </div>

        {/* Active Step Content */}
        <div className="p-6 space-y-4">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-[#E6F6F3] text-[#0E7C7B] flex items-center justify-center shrink-0">
              <StepIcon className="w-6 h-6" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-[#0E7C7B]">{currentStep.subtitle}</div>
              <h3 className="text-base sm:text-lg font-bold text-[#0F2537] mt-0.5">
                {currentStep.title}
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed mt-2">
                {currentStep.description}
              </p>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-4 space-y-2">
            <div className="text-xs font-bold text-[#0F2537]">کارهایی که در این مرحله انجام می‌دهید:</div>
            <ul className="space-y-1.5">
              {currentStep.checklist.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2 text-xs text-slate-700">
                  <CheckCircle2 className="w-4 h-4 text-[#0E7C7B] shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          {selector}
          <div className="flex items-center justify-between flex-wrap gap-2 pt-1">
            <button
              type="button"
              data-testid="tour-go-to-page-btn"
              disabled={requiresSelection && !targetId}
              onClick={handleGoToStepPage}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#0E7C7B] text-[#0E7C7B] bg-[#E6F6F3]/60 hover:bg-[#E6F6F3] text-xs font-semibold transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{!projects.length ? TOUR_STEPS[0].ctaLabel : currentStep.ctaLabel}</span>
            </button>
            <span className="text-[11px] text-slate-400">
              با کلیک روی این دکمه، به صفحه مربوطه می‌روید و راهنما به‌صورت کوچک در گوشه صفحه باقی می‌ماند.
            </span>
          </div>
        </div>

        {/* Footer Actions: Skip (Always accessible) + Prev/Next */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 flex-wrap">
          <button
            type="button"
            data-testid="tour-skip-btn"
            onClick={handleDismiss}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 transition-colors"
          >
            <SkipForward className="w-3.5 h-3.5" />
            <span>رد کردن تور (Skip)</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={stepIndex === 0}
              onClick={handlePrev}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4" />
              <span>مرحله قبل</span>
            </button>
            <button
              type="button"
              data-testid="tour-next-btn"
              onClick={handleNext}
              className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261]"
            >
              <span>{stepIndex === totalSteps - 1 ? 'شروع کار با سامانه' : 'مرحله بعد'}</span>
              {stepIndex < totalSteps - 1 && <ChevronLeft className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
