'use client';

import React, { useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  Plus,
  Upload,
  FileText,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Download,
  Eye,
  Lock,
  Search,
  Package,
  Truck,
  Layers,
  RefreshCw,
  X,
} from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import {
  EmptyState,
  ErrorBanner,
  PageHeader,
  PermissionDenied,
  ProjectSubNav,
} from '@/components/ui/JointworkPrimitives';
import { ErpProcessStepper, type ErpProcessStep } from '@/components/ui/ErpProcessStepper';
import {
  canFinalizePurchase,
  computePurchaseMetrics,
  formatMoney,
} from '@/lib/procurement';
import { formatJalaliShort, getTodayISODate, toPersianDigits } from '@/lib/jalali';
import type { DiscrepancyType, InvoiceStatus } from '@/lib/types';

const INVOICE_STATUS_META: Record<InvoiceStatus, { label: string; className: string }> = {
  unregistered: { label: 'ثبت‌نشده', className: 'bg-slate-100 text-slate-700' },
  needs_inquiry: { label: 'نیازمند استعلام', className: 'bg-amber-100 text-amber-900' },
  verified: { label: 'تأییدشده', className: 'bg-emerald-100 text-emerald-800' },
  discrepancy: { label: 'دارای مغایرت', className: 'bg-rose-100 text-rose-800' },
};

const DISCREPANCY_TYPE_LABELS: Record<DiscrepancyType, string> = {
  overpurchase: 'مازاد خرید',
  price_variance: 'اختلاف نرخ',
  unit_mismatch: 'واحد ناسازگار',
  unmatched_catalog: 'بدون ردیف فهرست‌بها',
  duplicate_invoice: 'فاکتور تکراری احتمالی',
  invoice_mismatch: 'مغایرت فاکتور',
};

export default function ProjectProcurementPage() {
  const params = useParams<{ id: string }>();
  const projectId = params?.id || '';
  const { state, getProject, getUser, can, apiFetch, refresh, showToast } = useJointwork();

  const [activeTab, setActiveTab] = useState<'purchases' | 'usage' | 'discrepancies'>('purchases');
  const [selectedPurchaseId, setSelectedPurchaseId] = useState<string>('');
  const [selectedDiscrepancyId, setSelectedDiscrepancyId] = useState<string>('');
  const [discQuery, setDiscQuery] = useState('');
  const [discTypeFilter, setDiscTypeFilter] = useState('all');
  const [discStatusFilter, setDiscStatusFilter] = useState('all');

  // New purchase drawer/modal state
  const [showNewPurchase, setShowNewPurchase] = useState(false);
  const [pItemName, setPItemName] = useState('');
  const [pSpec, setPSpec] = useState('');
  const [pSupplier, setPSupplier] = useState('');
  const [pDate, setPDate] = useState(() => getTodayISODate());
  const [pEstQty, setPEstQty] = useState(90);
  const [pOrdQty, setPOrdQty] = useState(100);
  const [pUnit, setPUnit] = useState('کیسه');
  const [pUnitPriceToman, setPUnitPriceToman] = useState(185000);
  const [pScope, setPScope] = useState<'material_only' | 'installed_work'>('material_only');
  const [pTaskId, setPTaskId] = useState('');
  const [pRateItemId, setPRateItemId] = useState('');

  // Partial delivery form
  const [deliveryQty, setDeliveryQty] = useState(20);
  const [deliveryNote, setDeliveryNote] = useState('');

  // Material usage form
  const [usagePurchaseId, setUsagePurchaseId] = useState('');
  const [usageLocation, setUsageLocation] = useState('بلوک الف — طبقه همکف');
  const [usageQty, setUsageQty] = useState(10);
  const [usageNote, setUsageNote] = useState('');

  // Invoice upload & verification state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const evidenceInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [lastFailedFile, setLastFailedFile] = useState<File | null>(null);

  const [verifyNote, setVerifyNote] = useState('');
  const [verifyResult, setVerifyResult] = useState<'verified' | 'discrepancy'>('verified');
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);

  // Discrepancy resolution state
  const [resolutionReason, setResolutionReason] = useState('');
  const [approvedCorrection, setApprovedCorrection] = useState('');
  const [busy, setBusy] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  const project = getProject(projectId);
  const purchases = useMemo(
    () => (state?.purchases ?? []).filter((p) => p.projectId === projectId),
    [state?.purchases, projectId]
  );
  const invoices = useMemo(
    () => (state?.purchaseInvoices ?? []).filter((i) => i.projectId === projectId),
    [state?.purchaseInvoices, projectId]
  );
  const usages = useMemo(
    () => (state?.materialUsages ?? []).filter((u) => u.projectId === projectId),
    [state?.materialUsages, projectId]
  );
  const discrepancies = useMemo(
    () => (state?.procurementDiscrepancies ?? []).filter((d) => d.projectId === projectId),
    [state?.procurementDiscrepancies, projectId]
  );
  const projectTasks = useMemo(
    () => (state?.tasks ?? []).filter((t) => t.projectId === projectId),
    [state?.tasks, projectId]
  );
  const activeCatalog = useMemo(
    () => (state?.rateCatalogs ?? []).find((c) => c.projectId === projectId),
    [state?.rateCatalogs, projectId]
  );

  const effectivePurchase =
    purchases.find((p) => p.id === selectedPurchaseId) || purchases[0] || null;
  const effectiveInvoice = effectivePurchase
    ? invoices.find((i) => i.id === effectivePurchase.invoiceId)
    : undefined;

  const [orderOnly, setOrderOnly] = useState(false);
  const openInvoice = () => {
    setActiveTab('purchases');
    requestAnimationFrame(() => document.getElementById('invoice-panel')?.scrollIntoView({block:'start'}));
  };
  const filteredDiscrepancies = useMemo(() => {
    return discrepancies.filter((d) => {
      if (orderOnly && effectivePurchase && d.purchaseId !== effectivePurchase.id) return false;
      if (discTypeFilter !== 'all' && d.type !== discTypeFilter) return false;
      if (discStatusFilter !== 'all' && d.status !== discStatusFilter) return false;
      if (discQuery.trim()) {
        const p = purchases.find((item) => item.id === d.purchaseId);
        const q = discQuery.trim().toLowerCase();
        return (
          d.title.toLowerCase().includes(q) ||
          (p?.itemName.toLowerCase().includes(q) ?? false)
        );
      }
      return true;
    });
  }, [discrepancies, discTypeFilter, discStatusFilter, discQuery, purchases, orderOnly, effectivePurchase]);

  const effectiveDiscrepancy =
    filteredDiscrepancies.find((d) => d.id === selectedDiscrepancyId) ||
    filteredDiscrepancies[0] ||
    null;

  if (!state) return null;
  if (!project) return <PermissionDenied message="شما به این پروژه دسترسی ندارید." />;

  const canManageProc = can(projectId, 'manage_procurement');
  const canVerifyInv = can(projectId, 'verify_invoices');

  const handleCreatePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/procurement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert_purchase',
          projectId,
          itemName: pItemName,
          specification: pSpec,
          supplier: pSupplier,
          purchaseDate: pDate,
          estimatedQuantity: Number(pEstQty),
          orderedQuantity: Number(pOrdQty),
          unit: pUnit,
          unitPriceRial: Math.round(Number(pUnitPriceToman) * 10),
          priceScope: pScope,
          relatedTaskId: pTaskId || undefined,
          rateCatalogId: activeCatalog?.id,
          rateItemId: pRateItemId || undefined,
        }),
      });
      const data = (await res.json()) as { purchase?: { id: string }; error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ثبت خرید');
      setShowNewPurchase(false);
      setPItemName('');
      setPSpec('');
      setPSupplier('');
      if (data.purchase?.id) setSelectedPurchaseId(data.purchase.id);
      await refresh();
      showToast('پیش‌نویس خرید مصالح با موفقیت ثبت شد.');
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطای ثبت خرید');
    } finally {
      setBusy(false);
    }
  };

  const handleAddDelivery = async (purchaseId: string) => {
    setBusy(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/procurement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_delivery',
          projectId,
          purchaseId,
          quantity: Number(deliveryQty),
          note: deliveryNote || 'تحویل جزئی در انبار کارگاه',
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ثبت تحویل');
      setDeliveryNote('');
      await refresh();
      showToast('تحویل جزئی مصالح ثبت و موجودی به‌روزرسانی شد.');
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطای ثبت تحویل');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordUsage = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetPid = usagePurchaseId || purchases[0]?.id;
    if (!targetPid) return;
    setBusy(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/procurement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'record_usage',
          projectId,
          purchaseId: targetPid,
          location: usageLocation,
          quantity: Number(usageQty),
          note: usageNote,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ثبت مصرف مصالح');
      setUsageNote('');
      await refresh();
      showToast('مصرف مصالح ثبت شد و موجودی انبار به‌روزرسانی گردید.');
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطای ثبت مصرف');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadInvoiceFile = async (file: File) => {
    if (!effectivePurchase) return;
    setUploadError(null);
    setLastFailedFile(null);
    setUploadProgress(25);
    try {
      const fd = new FormData();
      fd.append('action', 'upload_invoice_file');
      fd.append('projectId', projectId);
      fd.append('purchaseId', effectivePurchase.id);
      if (effectiveInvoice?.id) fd.append('invoiceId', effectiveInvoice.id);
      fd.append('file', file);
      setUploadProgress(65);
      const res = await apiFetch('/api/procurement', { method: 'POST', body: fd });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در بارگذاری فاکتور');
      setUploadProgress(100);
      await refresh();
      showToast('فایل فاکتور بارگذاری شد. وضعیت فاکتور: نیازمند استعلام.');
      window.setTimeout(() => setUploadProgress(null), 1200);
    } catch (err) {
      setUploadProgress(null);
      setLastFailedFile(file);
      setUploadError(err instanceof Error ? err.message : 'خطا در بارگذاری فاکتور');
    }
  };

  const handleVerifyInvoice = async (method: 'manual_documented' | 'tax_provider_api') => {
    if (!effectiveInvoice) return;
    setBusy(true);
    setPageError(null);
    try {
      let res: Response;
      if (method === 'manual_documented' && evidenceFile) {
        const fd = new FormData();
        fd.append('action', 'verify_invoice_manual');
        fd.append('projectId', projectId);
        fd.append('invoiceId', effectiveInvoice.id);
        fd.append('result', verifyResult);
        fd.append('note', verifyNote || 'بررسی مستند در کارپوشه سامانه مودیان و تطابق با فاکتور خرید');
        fd.append('file', evidenceFile);
        res = await apiFetch('/api/procurement', { method: 'POST', body: fd });
      } else {
        res = await apiFetch('/api/procurement', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'verify_invoice',
            projectId,
            invoiceId: effectiveInvoice.id,
            method,
            result: verifyResult,
            note: verifyNote,
          }),
        });
      }
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ثبت استعلام فاکتور');
      setVerifyNote('');
      setEvidenceFile(null);
      await refresh();
      showToast(
        verifyResult === 'verified'
          ? 'استعلام مستند فاکتور تأیید شد. اکنون امکان نهایی‌کردن خرید فعال است.'
          : 'مغایرت فاکتور ثبت شد.'
      );
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطای استعلام فاکتور');
    } finally {
      setBusy(false);
    }
  };

  const handleFinalizePurchase = async (purchaseId: string) => {
    setBusy(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/procurement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'finalize_purchase', projectId, purchaseId }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در نهایی‌کردن خرید');
      await refresh();
      showToast('خرید مصالح با موفقیت نهایی شد.');
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'نهایی‌کردن خرید مسدود شد');
    } finally {
      setBusy(false);
    }
  };

  const handleResolveDiscrepancy = async (discId: string) => {
    if (!resolutionReason.trim()) {
      setPageError('لطفاً دلیل و توضیح بررسی مغایرت را وارد کنید.');
      return;
    }
    setBusy(true);
    setPageError(null);
    try {
      const res = await apiFetch('/api/procurement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'resolve_discrepancy',
          projectId,
          discrepancyId: discId,
          resolutionReason,
          approvedCorrection,
          discrepancyStatus: 'resolved',
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'خطا در ثبت نتیجه بررسی');
      setResolutionReason('');
      setApprovedCorrection('');
      await refresh();
      showToast('نتیجه بررسی مغایرت ثبت و ذخیره شد.');
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'خطا در ثبت نتیجه');
    } finally {
      setBusy(false);
    }
  };

  const effectiveMetrics = effectivePurchase
    ? computePurchaseMetrics(effectivePurchase, usages)
    : null;
  const finalizeGate = effectivePurchase
    ? canFinalizePurchase(effectivePurchase, effectiveInvoice)
    : { allowed: false, reason: '' };
  const linkedRateItem = effectivePurchase
    ? activeCatalog?.items.find((i) => i.id === effectivePurchase.rateItemId)
    : undefined;

  return (
    <div>
      <ProjectSubNav projectId={projectId} />

      <PageHeader
        title="کنترل خرید و مصالح"
        badge={
          <span className="px-2.5 py-1 rounded-md bg-[#E6F6F3] text-[#0D7A72] text-xs font-semibold">
            {project.title}
          </span>
        }
        subtitle="ثبت خرید، تحویل جزئی، مصرف مصالح، کنترل موجودی انبار، بارگذاری و استعلام مستند فاکتور خرید"
        actions={
          canManageProc ? (
            <button
              type="button"
              onClick={() => setShowNewPurchase((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs sm:text-sm font-semibold hover:bg-[#0A6261]"
            >
              <Plus className="w-4 h-4" />
              <span>ثبت خرید</span>
            </button>
          ) : null
        }
      />

      {/* 4-Stage Guided Procurement Workflow (Odoo Purchase -> Receipt -> Consumption -> Audit) */}
      {(() => {
        const finalized = effectivePurchase?.status === 'finalized';
        const usageCount = usages.filter(u => u.purchaseId === effectivePurchase?.id).length;
        const openDiscCount = discrepancies.filter(d => d.purchaseId === effectivePurchase?.id && d.status === 'open').length;
        const procSteps: ErpProcessStep[] = [
          {
            id: 'purchases',
            label: 'ثبت خرید و تحویل جزئی',
            subtitle: effectiveMetrics ? `تحویل ${toPersianDigits(effectiveMetrics.receivedQuantity)} از ${toPersianDigits(effectiveMetrics.orderedQuantity)}` : 'انتخاب سفارش',
            status: activeTab === 'purchases' ? 'current' : purchases.length > 0 ? 'completed' : 'upcoming',
          },
          {
            id: 'usage',
            label: 'مصرف و موجودی انبار',
            subtitle: `${toPersianDigits(usageCount)} سند مصرف`,
            count: usageCount,
            status: activeTab === 'usage' ? 'current' : usageCount > 0 ? 'completed' : 'upcoming',
          },
          {
            id: 'invoice_gate',
            label: 'استعلام فاکتور و نهایی‌سازی',
            subtitle: finalized ? 'نهایی شده' : effectiveInvoice ? INVOICE_STATUS_META[effectiveInvoice.status].label : 'در انتظار فاکتور',
            status: finalized ? 'completed' : 'upcoming',
          },
          {
            id: 'discrepancies',
            label: 'رسیدگی به مغایرت‌ها',
            subtitle: openDiscCount > 0 ? `${toPersianDigits(openDiscCount)} مغایرت باز` : 'بدون مغایرت باز',
            count: openDiscCount,
            status: activeTab === 'discrepancies' ? 'current' : openDiscCount === 0 ? 'completed' : 'upcoming',
          },
        ];

        const nextProcAction =
          activeTab === 'purchases' && openDiscCount > 0
            ? {
                label: 'مشاهده مغایرت‌های باز',
                description: 'برای نهایی‌کردن خرید، فاکتور را در ستون چپ بارگذاری و استعلام کنید یا مغایرت‌ها را ببندید.',
                onClick: () => {setOrderOnly(true);setActiveTab('discrepancies');},
              }
            : activeTab === 'usage'
              ? {
                  label: 'بازگشت به فاکتور و نهایی‌سازی',
                  description: 'مصرف مصالح را ثبت کنید تا موجودی انبار به‌صورت خودکار به‌روز شود.',
                  onClick: openInvoice,
                }
              : canManageProc
                ? {
                    label: 'ثبت سفارش خرید جدید',
                    description: 'گام ۱: ثبت سفارش خرید بر اساس برآورد و فهرست‌بها، سپس تحویل جزئی و استعلام فاکتور.',
                    onClick: () => setShowNewPurchase(true),
                  }
                : undefined;

        return (
          <div className="mb-5">
            {effectivePurchase && <div className="mb-3 flex flex-wrap gap-2">
              <select aria-label="سفارش فعال" className="max-w-full rounded-lg border bg-white p-2 text-sm" value={effectivePurchase.id} onChange={e => setSelectedPurchaseId(e.target.value)}>
                {purchases.map(p => <option key={p.id} value={p.id}>{p.itemName} · {p.id.slice(-5)}</option>)}
              </select>
              <button className="rounded-lg border bg-white px-4 py-2 text-sm" onClick={openInvoice}>فاکتور همین سفارش</button>
              {activeTab !== 'purchases' && <button className="rounded-lg border bg-white px-4 py-2 text-sm" onClick={() => setOrderOnly(!orderOnly)}>{orderOnly ? 'همهٔ سفارش‌ها' : 'فقط این سفارش'}</button>}
            </div>}
            <ErpProcessStepper
              title={effectivePurchase ? 'پیگیری سفارش · ' + effectivePurchase.itemName : 'کنترل خرید، انبار و فاکتور'}
              steps={procSteps}
              onSelectStep={(stepId) => {
                setOrderOnly(Boolean(effectivePurchase));
                if (stepId === 'invoice_gate') openInvoice();
                else setActiveTab(stepId as typeof activeTab);
              }}
              nextAction={nextProcAction}
            />
          </div>
        );
      })()}

      {pageError && (
        <div className="mb-4">
          <ErrorBanner message={pageError} />
        </div>
      )}

      {/* Progressive-Disclosure Modal for Creating a New Purchase Draft */}
      {showNewPurchase && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setShowNewPurchase(false)}
        >
          <form
            onSubmit={handleCreatePurchase}
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-bold text-[#0F2537]">مرحله ۱ — ثبت پیش‌نویس خرید جدید</h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  مقدار برآورد و ردیف فهرست‌بها را متصل کنید تا کنترل مغایرت به‌صورت خودکار فعال شود.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewPurchase(false)}
                aria-label="بستن فرم خرید"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">نام قلم مصالح</label>
              <input
                required
                value={pItemName}
                onChange={(e) => setPItemName(e.target.value)}
                placeholder="مثلاً: میلگرد آجدار ۱۴"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">مشخصات فنی</label>
              <input
                value={pSpec}
                onChange={(e) => setPSpec(e.target.value)}
                placeholder="استاندارد A3 ذوب‌آهن"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">تأمین‌کننده</label>
              <input
                required
                value={pSupplier}
                onChange={(e) => setPSupplier(e.target.value)}
                placeholder="شرکت تأمین مصالح..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">تاریخ خرید</label>
              <input
                type="date"
                value={pDate}
                onChange={(e) => setPDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">مقدار برآورد</label>
              <input
                type="number"
                min={0}
                value={pEstQty}
                onChange={(e) => setPEstQty(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">مقدار خرید (سفارش)</label>
              <input
                type="number"
                min={1}
                value={pOrdQty}
                onChange={(e) => setPOrdQty(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">واحد</label>
              <input
                required
                value={pUnit}
                onChange={(e) => setPUnit(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">قیمت واحد (تومان)</label>
              <input
                type="number"
                min={0}
                value={pUnitPriceToman}
                onChange={(e) => setPUnitPriceToman(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">محدوده قیمت</label>
              <select
                value={pScope}
                onChange={(e) => setPScope(e.target.value as 'material_only' | 'installed_work')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm bg-white"
              >
                <option value="material_only">فقط خرید مصالح (جدا از دستمزد اجرا)</option>
                <option value="installed_work">کار اجراشده (مصالح + اجرا)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">فعالیت مرتبط</label>
              <select
                value={pTaskId}
                onChange={(e) => setPTaskId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm bg-white"
              >
                <option value="">— انتخاب فعالیت —</option>
                {projectTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">ردیف مرجع فهرست‌بها</label>
              <select
                value={pRateItemId}
                onChange={(e) => setPRateItemId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm bg-white"
              >
                <option value="">— بدون تطبیق ردیف —</option>
                {(activeCatalog?.items ?? []).map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.code} — {it.description} ({it.unit} · {formatMoney(it.rateRial, 'IRT')})
                  </option>
                ))}
              </select>
            </div>
          </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowNewPurchase(false)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 text-xs sm:text-sm font-medium hover:bg-slate-50"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs sm:text-sm font-semibold hover:bg-[#0A6261]"
              >
                ذخیره پیش‌نویس خرید
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 1: خریدها */}
      {activeTab === 'purchases' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Purchases Table */}
          <div className="lg:col-span-7 space-y-4">
            {purchases.length === 0 ? (
              <EmptyState title="هنوز خریدی برای این پروژه ثبت نشده است" />
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#0F2537]">فهرست خریدهای پروژه</h2>
                  <span className="text-[11px] text-slate-500">
                    ارقام برآورد، خرید، دریافت، مصرف و موجودی به‌صورت تفکیک‌شده محاسبه می‌شوند
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">قلم مصالح / تأمین‌کننده</th>
                        <th className="py-2.5 px-3 font-semibold">برآورد / خرید</th>
                        <th className="py-2.5 px-3 font-semibold">مصرف / موجودی</th>
                        <th className="py-2.5 px-3 font-semibold">وضعیت فاکتور</th>
                        <th className="py-2.5 px-3 font-semibold">وضعیت خرید</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {purchases.map((p) => {
                        const m = computePurchaseMetrics(p, usages);
                        const inv = invoices.find((i) => i.id === p.invoiceId);
                        const invStatus: InvoiceStatus = inv?.status || 'unregistered';
                        const invMeta = INVOICE_STATUS_META[invStatus];
                        const isSelected = effectivePurchase?.id === p.id;
                        return (
                          <tr
                            key={p.id}
                            onClick={() => setSelectedPurchaseId(p.id)}
                            className={`cursor-pointer transition-colors ${
                              isSelected ? 'bg-[#E6F6F3]/70' : 'hover:bg-slate-50'
                            }`}
                          >
                            <td className="py-3 px-3">
                              <div className="font-bold text-[#0F2537]">{p.itemName}</div>
                              <div className="text-[11px] text-slate-500">{p.supplier}</div>
                            </td>
                            <td className="py-3 px-3 tabular-nums">
                              <div>برآورد: {toPersianDigits(m.estimatedQuantity)} {p.unit}</div>
                              <div className="font-semibold text-[#0F2537]">
                                خرید: {toPersianDigits(m.orderedQuantity)} {p.unit}
                              </div>
                            </td>
                            <td className="py-3 px-3 tabular-nums">
                              <div>مصرف: {toPersianDigits(m.consumedQuantity)} {p.unit}</div>
                              <div className="text-[#0D7A72] font-semibold">
                                موجودی: {toPersianDigits(m.remainingStock)} {p.unit}
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${invMeta.className}`}>
                                {invMeta.label}
                              </span>
                            </td>
                            <td className="py-3 px-3">
                              <span
                                className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${
                                  p.status === 'finalized'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {p.status === 'finalized' ? 'نهایی‌شده' : 'پیش‌نویس'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Selected Purchase Figures & Partial Deliveries */}
            {effectivePurchase && effectiveMetrics && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#0F2537]">
                      جزئیات و آمار تفکیکی: {effectivePurchase.itemName}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {effectivePurchase.specification} · قیمت واحد خرید مصالح:{' '}
                      <span className="font-semibold text-[#0F2537]">
                        {formatMoney(effectivePurchase.unitPriceRial, 'IRT')}
                      </span>
                    </p>
                  </div>
                  {linkedRateItem && (
                    <div className="text-[11px] bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                      فهرست‌بها ({activeCatalog?.yearVersion}): کد{' '}
                      <span className="font-bold">{linkedRateItem.code}</span> · واحد {linkedRateItem.unit} · نرخ مرجع{' '}
                      <span className="font-bold">{formatMoney(linkedRateItem.rateRial, 'IRT')}</span>
                      {linkedRateItem.isSampleData && (
                        <span className="mr-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">داده نمونه</span>
                      )}
                    </div>
                  )}
                </div>

                {/* 5 Distinct Separate Figures */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[11px] text-slate-500">مقدار برآورد</div>
                    <div className="text-base font-bold text-[#0F2537] tabular-nums mt-0.5">
                      {toPersianDigits(effectiveMetrics.estimatedQuantity)} {effectivePurchase.unit}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[11px] text-slate-500">خرید و تحویل</div>
                    <div className="text-base font-bold text-[#0F2537] tabular-nums mt-0.5">
                      {toPersianDigits(effectiveMetrics.receivedQuantity)} / {toPersianDigits(effectiveMetrics.orderedQuantity)} {effectivePurchase.unit}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="text-[11px] text-slate-500">مصرف‌شده</div>
                    <div className="text-base font-bold text-[#0F2537] tabular-nums mt-0.5">
                      {toPersianDigits(effectiveMetrics.consumedQuantity)} {effectivePurchase.unit}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#99DDD6] bg-[#E6F6F3] p-3">
                    <div className="text-[11px] text-[#0B5D56]">موجودی انبار (مصرف‌نشده)</div>
                    <div className="text-base font-bold text-[#0B5D56] tabular-nums mt-0.5">
                      {toPersianDigits(effectiveMetrics.remainingStock)} {effectivePurchase.unit}
                    </div>
                  </div>
                  <div
                    className={`rounded-lg border p-3 ${
                      effectiveMetrics.overpurchaseQuantity > 0
                        ? 'border-amber-300 bg-amber-50'
                        : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    <div className="text-[11px] text-amber-900">مازاد خرید نسبت به برآورد</div>
                    <div className="text-base font-bold text-amber-900 tabular-nums mt-0.5">
                      {toPersianDigits(effectiveMetrics.overpurchaseQuantity)} {effectivePurchase.unit}
                    </div>
                  </div>
                </div>

                {/* Partial Deliveries History */}
                <div className="border-t border-slate-100 pt-3">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-[#0F2537] flex items-center gap-1.5">
                      <Truck className="w-4 h-4 text-[#0E7C7B]" />
                      سوابق تحویل‌های جزئی ({toPersianDigits(effectivePurchase.deliveries.length)} مرحله)
                    </span>
                  </div>
                  <div className="space-y-1.5 mb-3">
                    {effectivePurchase.deliveries.map((dlv) => (
                      <div
                        key={dlv.id}
                        className="flex items-center justify-between text-xs bg-slate-50 rounded-lg px-3 py-2"
                      >
                        <span className="font-medium text-slate-700">
                          {toPersianDigits(dlv.quantity)} {effectivePurchase.unit} — {dlv.note || 'تحویل کارگاهی'}
                        </span>
                        <span className="text-slate-500 tabular-nums">{formatJalaliShort(dlv.deliveryDate)}</span>
                      </div>
                    ))}
                  </div>
                  {canManageProc && (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        value={deliveryQty}
                        onChange={(e) => setDeliveryQty(Number(e.target.value))}
                        className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        placeholder="مقدار"
                      />
                      <input
                        type="text"
                        value={deliveryNote}
                        onChange={(e) => setDeliveryNote(e.target.value)}
                        className="flex-1 min-w-[160px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                        placeholder="توضیح تحویل جدید (مثلاً پارت سوم)"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleAddDelivery(effectivePurchase.id)}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-semibold hover:bg-slate-900"
                      >
                        ثبت تحویل جزئی
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Left Panel: فاکتور خرید + بررسی و استعلام + نهایی‌کردن خرید */}
          <div className="lg:col-span-5 space-y-4">
            {effectivePurchase && (
              <div id="invoice-panel" className="scroll-mt-24 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#0F2537] flex items-center gap-2">
                    <FileText className="w-4 h-4 text-[#0E7C7B]" />
                    <span>فاکتور خرید</span>
                  </h2>
                  {effectiveInvoice ? (
                    <span
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold ${
                        INVOICE_STATUS_META[effectiveInvoice.status].className
                      }`}
                    >
                      {INVOICE_STATUS_META[effectiveInvoice.status].label}
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 rounded-md text-xs font-semibold bg-slate-100 text-slate-600">
                      ثبت‌نشده
                    </span>
                  )}
                </div>

                {/* Prominent Invoice Upload Dropzone */}
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const f = e.dataTransfer.files?.[0];
                    if (f) void handleUploadInvoiceFile(f);
                  }}
                  className="rounded-xl border-2 border-dashed border-[#0E7C7B]/50 bg-[#E6F6F3]/40 p-4 text-center space-y-2"
                >
                  <Upload className="w-6 h-6 text-[#0E7C7B] mx-auto" />
                  <div className="text-xs font-bold text-[#0F2537]">بارگذاری فاکتور</div>
                  <p className="text-[11px] text-slate-500">
                    فایل PDF، JPG یا PNG فاکتور را اینجا بکشید یا انتخاب کنید (ذخیره‌سازی خصوصی با کنترل دسترسی پروژه)
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadInvoiceFile(f);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={!canManageProc}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-[#0E7C7B] bg-white text-[#0E7C7B] text-xs font-semibold hover:bg-[#E6F6F3] disabled:opacity-50"
                  >
                    <span>انتخاب فایل</span>
                  </button>

                  {uploadProgress !== null && (
                    <div className="pt-1">
                      <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#0E7C7B] transition-all"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-[#0D7A72] mt-1 tabular-nums">
                        در حال بارگذاری: {toPersianDigits(uploadProgress)}٪
                      </div>
                    </div>
                  )}

                  {uploadError && (
                    <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2 flex items-center justify-between gap-2">
                      <span>{uploadError}</span>
                      {lastFailedFile && (
                        <button
                          type="button"
                          onClick={() => void handleUploadInvoiceFile(lastFailedFile)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-600 text-white text-[11px]"
                        >
                          <RefreshCw className="w-3 h-3" />
                          تلاش مجدد
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Attached Invoice Details */}
                {effectiveInvoice && (
                  <div className="space-y-3 border-t border-slate-100 pt-3">
                    <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 rounded-lg p-3">
                      <div>
                        <span className="text-slate-500 block">فروشنده</span>
                        <span className="font-semibold text-[#0F2537]">{effectiveInvoice.sellerName}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">شماره و تاریخ فاکتور</span>
                        <span className="font-semibold text-[#0F2537] tabular-nums inline-flex items-center gap-1.5 flex-wrap">
                          <bdi>شماره {toPersianDigits(effectiveInvoice.invoiceNumber)}</bdi>
                          <span className="text-slate-400">·</span>
                          <bdi>{formatJalaliShort(effectiveInvoice.invoiceDate)}</bdi>
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">مبلغ کل فاکتور</span>
                        <span className="font-bold text-[#0F2537] tabular-nums">
                          {formatMoney(effectiveInvoice.totalAmountRial, 'IRT')}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">شناسه مالیاتی (بررسی اولیه)</span>
                        <span className="font-mono text-[11px] text-slate-700" dir="ltr">
                          {effectiveInvoice.taxInvoiceId || 'ثبت‌نشده'}
                        </span>
                      </div>
                    </div>

                    {effectiveInvoice.attachmentFileId && (
                      <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs">
                        <div className="truncate">
                          <span className="font-semibold text-[#0F2537]">{effectiveInvoice.attachmentFileName}</span>
                          <span className="text-[11px] text-slate-500 mr-2">
                            نسخه پیوست {toPersianDigits(effectiveInvoice.attachmentVersion)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <a
                            href={`/api/files/${effectiveInvoice.attachmentFileId}?inline=1`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 text-[11px]"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            پیش‌نمایش
                          </a>
                          <a
                            href={`/api/files/${effectiveInvoice.attachmentFileId}`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#E6F6F3] text-[#0D7A72] hover:bg-[#d2f0ea] text-[11px]"
                          >
                            <Download className="w-3.5 h-3.5" />
                            دانلود
                          </a>
                        </div>
                      </div>
                    )}

                    {/* Preliminary checks notice */}
                    <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-1">
                      <div className="font-semibold text-[#0F2537]">بررسی‌های مقدماتی (تأیید رسمی محسوب نمی‌شوند):</div>
                      <div className="flex flex-wrap gap-3">
                        <span>
                          بارگذاری فایل: {effectiveInvoice.preliminaryChecks.fileUploaded ? 'انجام شد' : 'ناقص'}
                        </span>
                        <span>
                          قالب شناسه مالیاتی: {effectiveInvoice.preliminaryChecks.taxIdFormatValid ? 'ساختار معتبر' : 'نامعتبر/ناقص'}
                        </span>
                      </div>
                    </div>

                    {/* Verification Panel (بررسی و استعلام فاکتور) */}
                    {canVerifyInv && effectiveInvoice.status !== 'verified' && (
                      <div className="border border-amber-200 bg-amber-50/50 rounded-xl p-3.5 space-y-2.5">
                        <div className="text-xs font-bold text-[#0F2537] flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-[#0E7C7B]" />
                          <span>بررسی و استعلام فاکتور</span>
                        </div>
                        <div className="flex items-center gap-2 text-xs">
                          <label className="inline-flex items-center gap-1 cursor-pointer">
                            <input
                              type="radio"
                              checked={verifyResult === 'verified'}
                              onChange={() => setVerifyResult('verified')}
                            />
                            <span>تأییدشده</span>
                          </label>
                          <label className="inline-flex items-center gap-1 cursor-pointer">
                            <input
                              type="radio"
                              checked={verifyResult === 'discrepancy'}
                              onChange={() => setVerifyResult('discrepancy')}
                            />
                            <span>دارای مغایرت</span>
                          </label>
                        </div>
                        <textarea
                          rows={2}
                          value={verifyNote}
                          onChange={(e) => setVerifyNote(e.target.value)}
                          placeholder="شرح مستند استعلام از کارپوشه مالیاتی سازمان (شماره پیگیری، تطابق مبلغ و فروشنده)..."
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                        />
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <input
                            ref={evidenceInputRef}
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png"
                            className="hidden"
                            onChange={(e) => setEvidenceFile(e.target.files?.[0] || null)}
                          />
                          <button
                            type="button"
                            onClick={() => evidenceInputRef.current?.click()}
                            className="px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                          >
                            {evidenceFile ? `پیوست مدرک: ${evidenceFile.name}` : 'پیوست مدرک استعلام (اختیاری)'}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleVerifyInvoice('tax_provider_api')}
                            className="px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
                          >
                            استعلام خودکار مالیاتی
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleVerifyInvoice('manual_documented')}
                          className="w-full py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261]"
                        >
                          ثبت نتیجه بررسی مستند فاکتور
                        </button>
                      </div>
                    )}

                    {/* Verification History */}
                    {effectiveInvoice.verifications.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-bold text-slate-600">سابقه بررسی‌های فاکتور</div>
                        {effectiveInvoice.verifications.map((v) => (
                          <div
                            key={v.id}
                            className="text-[11px] bg-emerald-50/70 border border-emerald-200 rounded-lg p-2.5 space-y-0.5"
                          >
                            <div className="flex items-center justify-between font-semibold text-emerald-900">
                              <span>
                                {getUser(v.verifierId)?.fullName || 'بررسی‌کننده مالی'} ·{' '}
                                {v.result === 'verified' ? 'تأییدشده' : 'دارای مغایرت'}
                              </span>
                              <span className="tabular-nums">{formatJalaliShort(v.verifiedAt)}</span>
                            </div>
                            <p className="text-slate-700">{v.note}</p>
                            <div className="text-slate-500">
                              روش: {v.method === 'manual_documented' ? 'بررسی مستند دستی' : 'سرویس استعلام'} · نسخه پیوست {toPersianDigits(v.attachmentVersion)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Server-Enforced Finalization Gate */}
                <div className="border-t border-slate-200 pt-3 space-y-2">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={busy || !finalizeGate.allowed || effectivePurchase.status === 'finalized' || !canVerifyInv}
                      onClick={() => void handleFinalizePurchase(effectivePurchase.id)}
                      className={`inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-bold transition-colors shrink-0 ${
                        effectivePurchase.status === 'finalized'
                          ? 'bg-emerald-100 text-emerald-800 cursor-default'
                          : finalizeGate.allowed && canVerifyInv
                            ? 'bg-[#0E7C7B] text-white hover:bg-[#0A6261]'
                            : 'bg-slate-200 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      {effectivePurchase.status === 'finalized' ? (
                        <>
                          <CheckCircle2 className="w-4 h-4" />
                          <span>خرید نهایی شده است</span>
                        </>
                      ) : (
                        <>
                          <Lock className="w-4 h-4" />
                          <span>نهایی‌کردن خرید</span>
                        </>
                      )}
                    </button>
                    {!finalizeGate.allowed && finalizeGate.reason && (
                      <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 leading-relaxed">
                        {finalizeGate.reason}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: مصرف مصالح */}
      {activeTab === 'usage' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 space-y-4">
            {/* Stock Summary Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {purchases.filter(p => !orderOnly || p.id === effectivePurchase?.id).map((p) => {
                const m = computePurchaseMetrics(p, usages);
                return (
                  <div key={p.id} className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-sm text-[#0F2537] flex items-center gap-1.5">
                        <Package className="w-4 h-4 text-[#0E7C7B]" />
                        {p.itemName}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded bg-[#E6F6F3] text-[#0D7A72] font-semibold tabular-nums">
                        موجودی: {toPersianDigits(m.remainingStock)} {p.unit}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-2 text-[11px] text-center bg-slate-50 rounded-lg p-2 tabular-nums">
                      <div>
                        <span className="text-slate-500 block">برآورد</span>
                        <span className="font-bold">{toPersianDigits(m.estimatedQuantity)}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">دریافت</span>
                        <span className="font-bold">{toPersianDigits(m.receivedQuantity)}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">مصرف</span>
                        <span className="font-bold">{toPersianDigits(m.consumedQuantity)}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">مازاد خرید</span>
                        <span className={`font-bold ${m.overpurchaseQuantity > 0 ? 'text-amber-700' : ''}`}>
                          {toPersianDigits(m.overpurchaseQuantity)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Usage Log Table */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 font-bold text-sm text-[#0F2537]">
                سوابق مصرف مصالح در کارگاه
              </div>
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">قلم مصالح</th>
                    <th className="py-2.5 px-3 font-semibold">محل مصرف / نصب</th>
                    <th className="py-2.5 px-3 font-semibold">مقدار مصرف</th>
                    <th className="py-2.5 px-3 font-semibold">تاریخ و ثبت‌کننده</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {usages.filter(u => !orderOnly || u.purchaseId === effectivePurchase?.id).map((u) => {
                    const p = purchases.find((item) => item.id === u.purchaseId);
                    return (
                      <tr key={u.id}>
                        <td className="py-3 px-3 font-semibold text-[#0F2537]">{p?.itemName || '—'}</td>
                        <td className="py-3 px-3 text-slate-700">
                          <div>{u.location}</div>
                          {u.note && <div className="text-[11px] text-slate-500">{u.note}</div>}
                        </td>
                        <td className="py-3 px-3 font-bold tabular-nums text-[#0D7A72]">
                          {toPersianDigits(u.quantity)} {p?.unit || ''}
                        </td>
                        <td className="py-3 px-3 text-slate-500 tabular-nums">
                          {formatJalaliShort(u.usageDate)} · {getUser(u.recordedBy)?.fullName || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Record Material Usage Form */}
          <div className="lg:col-span-4">
            <form
              onSubmit={handleRecordUsage}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5"
            >
              <h3 className="text-sm font-bold text-[#0F2537] flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#0E7C7B]" />
                <span>ثبت مصرف جدید مصالح</span>
              </h3>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">قلم خریداری‌شده</label>
                <select
                  value={usagePurchaseId || purchases[0]?.id || ''}
                  onChange={(e) => setUsagePurchaseId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
                >
                  {purchases.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.itemName} ({p.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">محل نصب یا مصرف</label>
                <input
                  required
                  value={usageLocation}
                  onChange={(e) => setUsageLocation(e.target.value)}
                  placeholder="مثلاً: بلوک الف — دیوار راهرو طبقه دوم"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">مقدار مصرف‌شده</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={usageQty}
                  onChange={(e) => setUsageQty(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">توضیحات</label>
                <textarea
                  rows={2}
                  value={usageNote}
                  onChange={(e) => setUsageNote(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={busy || !canManageProc}
                className="w-full py-2.5 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261] disabled:opacity-50"
              >
                ثبت مصرف و کسر از موجودی
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 3: مغایرت‌ها (matching mockup layout) */}
      {activeTab === 'discrepancies' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Right: Discrepancies Table */}
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-[#0F2537]">مغایرت‌های خرید و مصرف</h2>
            <div className="flex flex-wrap gap-2.5">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                <input
                  type="text"
                  value={discQuery}
                  onChange={(e) => setDiscQuery(e.target.value)}
                  placeholder="جستجوی قلم..."
                  className="w-full rounded-lg border border-slate-200 pr-9 pl-3 py-2 text-xs"
                />
              </div>
              <select
                value={discStatusFilter}
                onChange={(e) => setDiscStatusFilter(e.target.value)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white"
              >
                <option value="all">همه وضعیت‌ها</option>
                <option value="open">نیازمند بررسی</option>
                <option value="resolved">بررسی و حل‌شده</option>
              </select>
              <select
                value={discTypeFilter}
                onChange={(e) => setDiscTypeFilter(e.target.value)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white"
              >
                <option value="all">همه انواع مغایرت</option>
                <option value="overpurchase">مازاد خرید</option>
                <option value="price_variance">اختلاف نرخ</option>
                <option value="unit_mismatch">واحد ناسازگار</option>
                <option value="unmatched_catalog">بدون ردیف فهرست‌بها</option>
                <option value="duplicate_invoice">فاکتور تکراری احتمالی</option>
              </select>
            </div>

            {filteredDiscrepancies.length === 0 ? (
              <EmptyState title="مغایرتی مطابق فیلتر یافت نشد" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs sm:text-sm">
                  <thead className="border-b border-slate-200 text-slate-600 text-xs">
                    <tr>
                      <th className="py-2.5 px-3 font-semibold">قلم</th>
                      <th className="py-2.5 px-3 font-semibold">نوع مغایرت</th>
                      <th className="py-2.5 px-3 font-semibold">مقدار اختلاف</th>
                      <th className="py-2.5 px-3 font-semibold">وضعیت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredDiscrepancies.map((d) => {
                      const p = purchases.find((item) => item.id === d.purchaseId);
                      const active = effectiveDiscrepancy?.id === d.id;
                      return (
                        <tr
                          key={d.id}
                          onClick={() => {
                            setSelectedDiscrepancyId(d.id);
                            setResolutionReason(d.resolutionReason || '');
                            setApprovedCorrection(d.approvedCorrection || '');
                          }}
                          className={`cursor-pointer transition-colors ${
                            active ? 'bg-[#E6F6F3]' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-3 px-3 font-bold text-[#0F2537]">{p?.itemName || d.title}</td>
                          <td className="py-3 px-3 text-slate-700">{DISCREPANCY_TYPE_LABELS[d.type]}</td>
                          <td className="py-3 px-3 font-semibold tabular-nums">{d.differenceLabel}</td>
                          <td className="py-3 px-3">
                            <span
                              className={`inline-block px-2.5 py-1 rounded-md text-xs font-semibold ${
                                d.status === 'open'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {d.status === 'open' ? 'نیازمند بررسی' : 'بررسی و حل‌شده'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Left: جزئیات مغایرت Card */}
          <div className="lg:col-span-4">
            {effectiveDiscrepancy ? (() => {
              const p = purchases.find((item) => item.id === effectiveDiscrepancy.purchaseId);
              const m = p ? computePurchaseMetrics(p, usages) : null;
              return (
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <h3 className="text-base font-bold text-[#0F2537] text-center">جزئیات مغایرت</h3>
                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 text-xs">
                    <div className="flex items-center justify-between px-3.5 py-2.5">
                      <span className="text-slate-500">قلم</span>
                      <span className="font-bold text-[#0F2537]">{p?.itemName || effectiveDiscrepancy.title}</span>
                    </div>
                    {m && p && (
                      <>
                        <div className="flex items-center justify-between px-3.5 py-2.5">
                          <span className="text-slate-500">برآورد</span>
                          <span className="font-bold tabular-nums">
                            {toPersianDigits(m.estimatedQuantity)} {p.unit}
                          </span>
                        </div>
                        <div className="flex items-center justify-between px-3.5 py-2.5">
                          <span className="text-slate-500">خرید</span>
                          <span className="font-bold tabular-nums">
                            {toPersianDigits(m.orderedQuantity)} {p.unit}
                          </span>
                        </div>
                      </>
                    )}
                  </div>

                  <div className="rounded-xl bg-amber-100/80 border border-amber-200 px-4 py-3 flex items-center justify-between text-xs font-bold text-amber-900">
                    <span>{DISCREPANCY_TYPE_LABELS[effectiveDiscrepancy.type]}</span>
                    <span className="tabular-nums">{effectiveDiscrepancy.differenceLabel}</span>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-slate-700">دلیل و توضیح بررسی</label>
                    <textarea
                      rows={3}
                      value={resolutionReason || effectiveDiscrepancy.resolutionReason || ''}
                      onChange={(e) => setResolutionReason(e.target.value)}
                      placeholder="مثلاً: خرید بیش از مقدار برآورد به دلیل افزایش ۱۰٪ مصرف اجرایی..."
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    />
                    <input
                      type="text"
                      value={approvedCorrection || effectiveDiscrepancy.approvedCorrection || ''}
                      onChange={(e) => setApprovedCorrection(e.target.value)}
                      placeholder="اصلاح مصوب (اختیاری)"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>

                  {effectiveDiscrepancy.resolvedAt && (
                    <div className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        بررسی‌شده توسط {getUser(effectiveDiscrepancy.resolvedBy)?.fullName || 'مدیر'} در{' '}
                        {formatJalaliShort(effectiveDiscrepancy.resolvedAt)}
                      </span>
                    </div>
                  )}

                  {canVerifyInv ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleResolveDiscrepancy(effectiveDiscrepancy.id)}
                      className="w-full py-2.5 rounded-xl bg-[#0E7C7B] text-white text-sm font-bold hover:bg-[#0A6261] flex items-center justify-center gap-2"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>ثبت نتیجه</span>
                    </button>
                  ) : (
                    <div className="text-xs text-slate-500 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-600" />
                      <span>فقط بررسی‌کننده مجاز می‌تواند نتیجه مغایرت را ثبت کند.</span>
                    </div>
                  )}
                </div>
              );
            })() : null}
          </div>
        </div>
      )}
    </div>
  );
}
