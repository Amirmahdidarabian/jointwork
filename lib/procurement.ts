import type {
  MaterialUsageRecord,
  ProcurementDiscrepancy,
  PurchaseInvoice,
  PurchaseRecord,
  ScheduleOfRatesCatalog,
  ScheduleOfRatesItem,
} from './types';
import { toPersianDigits } from './jalali';
import { areUnitsEquivalent } from './units';

export interface PurchaseMetrics {
  estimatedQuantity: number;
  orderedQuantity: number;
  receivedQuantity: number;
  consumedQuantity: number;
  remainingStock: number;
  overpurchaseQuantity: number;
  pendingDeliveryQuantity: number;
  totalOrderAmountRial: number;
}

export function formatMoney(amountRial: number, displayCurrency: 'IRT' | 'IRR' = 'IRT'): string {
  const safeRial = Math.round(amountRial);
  if (displayCurrency === 'IRT') {
    const toman = Math.round(safeRial / 10);
    return `${toPersianDigits(toman.toLocaleString('en-US'))} تومان`;
  }
  return `${toPersianDigits(safeRial.toLocaleString('en-US'))} ریال`;
}

export function computePurchaseMetrics(
  purchase: PurchaseRecord,
  usages: MaterialUsageRecord[]
): PurchaseMetrics {
  const receivedQuantity = purchase.deliveries.reduce((sum, d) => sum + Math.max(0, d.quantity), 0);
  const consumedQuantity = usages
    .filter((u) => u.purchaseId === purchase.id)
    .reduce((sum, u) => sum + Math.max(0, u.quantity), 0);
  const remainingStock = Math.max(0, receivedQuantity - consumedQuantity);
  const overpurchaseQuantity = Math.max(0, purchase.orderedQuantity - purchase.estimatedQuantity);
  const pendingDeliveryQuantity = Math.max(0, purchase.orderedQuantity - receivedQuantity);
  const totalOrderAmountRial = Math.round(purchase.orderedQuantity * purchase.unitPriceRial);

  return {
    estimatedQuantity: purchase.estimatedQuantity,
    orderedQuantity: purchase.orderedQuantity,
    receivedQuantity,
    consumedQuantity,
    remainingStock,
    overpurchaseQuantity,
    pendingDeliveryQuantity,
    totalOrderAmountRial,
  };
}

export function computeInvoiceDataHash(invoice: Pick<
  PurchaseInvoice,
  'sellerName' | 'invoiceNumber' | 'invoiceDate' | 'totalAmountRial' | 'taxInvoiceId' | 'attachmentVersion'
>): string {
  const payload = JSON.stringify({
    sellerName: invoice.sellerName.trim(),
    invoiceNumber: invoice.invoiceNumber.trim(),
    invoiceDate: invoice.invoiceDate,
    totalAmountRial: Math.round(invoice.totalAmountRial),
    taxInvoiceId: invoice.taxInvoiceId.trim(),
    attachmentVersion: invoice.attachmentVersion,
  });
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < payload.length; i += 1) {
    const ch = payload.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}${payload.length.toString(16).padStart(4, '0')}`;
}

export function isValidTaxInvoiceIdFormat(taxId: string): boolean {
  const clean = taxId.trim();
  // Iranian tax system unique identifier is typically 22 alphanumeric chars (allow 16..24 uppercase alnum)
  return /^[A-Za-z0-9]{16,24}$/.test(clean);
}

export function canFinalizePurchase(
  purchase: PurchaseRecord,
  invoice: PurchaseInvoice | undefined
): { allowed: boolean; reason?: string } {
  if (purchase.status === 'finalized' || purchase.status === 'payment_approved') {
    return { allowed: true };
  }
  if (!invoice) {
    return {
      allowed: false,
      reason: 'برای نهایی‌کردن خرید، ابتدا باید فاکتور خرید ثبت و تأیید شود.',
    };
  }
  if (!invoice.attachmentFileId) {
    return {
      allowed: false,
      reason: 'فایل فاکتور بارگذاری نشده است. پس از بارگذاری و تأیید استعلام، امکان نهایی‌کردن فعال می‌شود.',
    };
  }
  if (invoice.status !== 'verified') {
    const label =
      invoice.status === 'needs_inquiry'
        ? 'نیازمند استعلام'
        : invoice.status === 'discrepancy'
          ? 'دارای مغایرت'
          : 'ثبت‌نشده';
    return {
      allowed: false,
      reason: `وضعیت فاکتور «${label}» است. نهایی‌کردن خرید تنها پس از تأیید مستند فاکتور توسط بررسی‌کننده مجاز ممکن است.`,
    };
  }
  const currentHash = computeInvoiceDataHash(invoice);
  if (
    invoice.verifiedAttachmentVersion !== invoice.attachmentVersion ||
    (invoice.verifiedDataHash && invoice.verifiedDataHash !== currentHash)
  ) {
    return {
      allowed: false,
      reason: 'اطلاعات یا فایل فاکتور پس از آخرین تأیید تغییر کرده است و نیازمند بررسی مجدد است.',
    };
  }
  return { allowed: true };
}

export function detectPurchaseDiscrepancies(
  purchase: PurchaseRecord,
  usages: MaterialUsageRecord[],
  catalogs: ScheduleOfRatesCatalog[],
  allInvoices: PurchaseInvoice[],
  existingDiscrepancies: ProcurementDiscrepancy[]
): ProcurementDiscrepancy[] {
  const metrics = computePurchaseMetrics(purchase, usages);
  const generated: ProcurementDiscrepancy[] = [];
  const now = new Date().toISOString();

  const findExisting = (type: ProcurementDiscrepancy['type']) =>
    existingDiscrepancies.find((d) => d.purchaseId === purchase.id && d.type === type);

  // 1. Overpurchase against estimate
  if (metrics.overpurchaseQuantity > 0) {
    const prev = findExisting('overpurchase');
    generated.push(
      prev ?? {
        id: `disc_${purchase.id}_over`,
        projectId: purchase.projectId,
        purchaseId: purchase.id,
        invoiceId: purchase.invoiceId,
        type: 'overpurchase',
        title: `مازاد خرید ${purchase.itemName}`,
        differenceLabel: `${toPersianDigits(metrics.overpurchaseQuantity)} ${purchase.unit}`,
        status: 'open',
        createdAt: now,
      }
    );
  }

  // 2. Schedule of rates comparison (only compare prices when unit AND scope are comparable!)
  const catalog = catalogs.find((c) => c.id === purchase.rateCatalogId);
  const rateItem: ScheduleOfRatesItem | undefined = catalog?.items.find(
    (item) => item.id === purchase.rateItemId
  );

  if (!rateItem) {
    const prev = findExisting('unmatched_catalog');
    generated.push(
      prev ?? {
        id: `disc_${purchase.id}_nocat`,
        projectId: purchase.projectId,
        purchaseId: purchase.id,
        invoiceId: purchase.invoiceId,
        type: 'unmatched_catalog',
        title: `عدم تطبیق ردیف فهرست‌بها برای ${purchase.itemName}`,
        differenceLabel: 'بدون ردیف',
        status: 'open',
        createdAt: now,
      }
    );
  } else {
    const normPurchaseUnit = purchase.unit.trim();
    const normRateUnit = rateItem.unit.trim();
    if (!areUnitsEquivalent(normPurchaseUnit, normRateUnit)) {
      const prev = findExisting('unit_mismatch');
      generated.push(
        prev ?? {
          id: `disc_${purchase.id}_unit`,
          projectId: purchase.projectId,
          purchaseId: purchase.id,
          invoiceId: purchase.invoiceId,
          type: 'unit_mismatch',
          title: `واحد ناسازگار (${normPurchaseUnit} در برابر ${normRateUnit})`,
          differenceLabel: '—',
          status: 'open',
          createdAt: now,
        }
      );
    } else if (rateItem.scope === purchase.priceScope) {
      // Strictly compare price ONLY when unit AND scope match (material_only vs material_only)
      const diffRial = Math.round(purchase.unitPriceRial - rateItem.rateRial);
      if (Math.abs(diffRial) > 0) {
        const prev = findExisting('price_variance');
        generated.push(
          prev ?? {
            id: `disc_${purchase.id}_price`,
            projectId: purchase.projectId,
            purchaseId: purchase.id,
            invoiceId: purchase.invoiceId,
            type: 'price_variance',
            title: `اختلاف نرخ ${purchase.itemName} نسبت به فهرست‌بها`,
            differenceLabel: formatMoney(Math.abs(diffRial), 'IRT'),
            status: 'open',
            createdAt: now,
          }
        );
      }
    }
  }

  // 3. Duplicate invoice warning
  const invoice = allInvoices.find((inv) => inv.id === purchase.invoiceId);
  if (invoice && invoice.invoiceNumber.trim()) {
    const duplicate = allInvoices.find(
      (other) =>
        other.id !== invoice.id &&
        other.projectId === invoice.projectId &&
        other.sellerName.trim() === invoice.sellerName.trim() &&
        other.invoiceNumber.trim() === invoice.invoiceNumber.trim()
    );
    if (duplicate) {
      const prev = findExisting('duplicate_invoice');
      generated.push(
        prev ?? {
          id: `disc_${purchase.id}_dup`,
          projectId: purchase.projectId,
          purchaseId: purchase.id,
          invoiceId: invoice.id,
          type: 'duplicate_invoice',
          title: `احتمال فاکتور تکراری شماره ${toPersianDigits(invoice.invoiceNumber)}`,
          differenceLabel: formatMoney(invoice.totalAmountRial, 'IRT'),
          status: 'open',
          createdAt: now,
        }
      );
    }
  }

  return generated;
}
