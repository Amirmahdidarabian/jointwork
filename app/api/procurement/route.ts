import { readDatabaseAsync } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, requireProjectAccess } from '@/lib/auth';
import {
  createUniqueStorageKey,
  deleteUploadedBuffer,
  mutateDatabase,
  promoteTempUploadToStorage,
} from '@/lib/db';
import { MultipartUploadError, parseMultipartStream } from '@/lib/multipartStream';
import {
  canFinalizePurchase,
  computeInvoiceDataHash,
  detectPurchaseDiscrepancies,
  isValidTaxInvoiceIdFormat,
} from '@/lib/procurement';
import type {
  DatabaseState,
  InvoiceAllocation,
  InvoiceStatus,
  MaterialUsageRecord,
} from '@/lib/types';

const MAX_INVOICE_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

function refreshProjectDiscrepancies(db: DatabaseState, projectId: string): void {
  const projectPurchases = db.purchases.filter((p) => p.projectId === projectId);
  const projectUsages = db.materialUsages.filter((u) => u.projectId === projectId);
  const projectCatalogs = db.rateCatalogs.filter((c) => c.projectId === projectId);
  const projectInvoices = db.purchaseInvoices.filter((i) => i.projectId === projectId);
  const existing = db.procurementDiscrepancies.filter((d) => d.projectId === projectId);

  const regenerated = projectPurchases.flatMap((p) =>
    detectPurchaseDiscrepancies(p, projectUsages, projectCatalogs, projectInvoices, existing)
  );
  // Preserve manually resolved invoice_mismatch items if any
  const manualInvoiceDiscs = existing.filter((d) => d.type === 'invoice_mismatch');
  db.procurementDiscrepancies = db.procurementDiscrepancies
    .filter((d) => d.projectId !== projectId)
    .concat(regenerated, manualInvoiceDiscs);
}

export async function POST(req: NextRequest) {
  const contentType = req.headers.get('content-type') || '';

  // Multipart upload for invoice attachment (PDF/JPG/PNG) or manual verification evidence
  if (contentType.includes('multipart/form-data')) {
    const auth = requireAuth(req, await readDatabaseAsync());
    if ('errorStatus' in auth) {
      return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
    }

    let parsed: Awaited<ReturnType<typeof parseMultipartStream>>;
    try {
      parsed = await parseMultipartStream(req, {
        maxFileBytes: MAX_INVOICE_FILE_BYTES,
        limitExceededMessage: 'حجم فایل فاکتور نباید بیشتر از ۲۰ مگابایت باشد.',
      });
    } catch (err) {
      if (err instanceof MultipartUploadError) {
        return NextResponse.json({ error: err.message }, { status: err.httpStatus });
      }
      return NextResponse.json({ error: 'خطا در دریافت فایل بارگذاری‌شده.' }, { status: 400 });
    }

    let promotedKey: string | null = null;
    try {
      const action = (parsed.fields.action || 'upload_invoice_file').trim();
      const projectId = (parsed.fields.projectId || '').trim();
      const purchaseId = (parsed.fields.purchaseId || '').trim();
      const invoiceId = (parsed.fields.invoiceId || '').trim();
      const file = parsed.getFile('file') || parsed.getFile();

      if (!projectId || !file) {
        return NextResponse.json({ error: 'پروژه و فایل بارگذاری الزامی است.' }, { status: 400 });
      }

      const requiredPerm = action === 'verify_invoice_manual' ? 'verify_invoices' : 'manage_procurement';
      const access = requireProjectAccess(req, projectId, requiredPerm, auth.db);
      if ('errorStatus' in access) {
        return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
      }

      const lowerName = file.fileName.toLowerCase();
      const allowedExt =
        lowerName.endsWith('.pdf') ||
        lowerName.endsWith('.jpg') ||
        lowerName.endsWith('.jpeg') ||
        lowerName.endsWith('.png');
      if (!allowedExt) {
        return NextResponse.json(
          { error: 'فقط فایل‌های PDF، JPG و PNG برای فاکتور یا مستند استعلام مجاز هستند.' },
          { status: 400 }
        );
      }

      const ext = lowerName.split('.').pop() || 'pdf';
      const storageKey = promoteTempUploadToStorage(file.tempPath, createUniqueStorageKey('inv', ext));
      promotedKey = storageKey;
      const mimeType =
        ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : 'image/jpeg';

      const outcome = await mutateDatabase((db) => {
        const now = new Date().toISOString();
        const procFolder =
          db.folders.find((f) => f.projectId === projectId && f.name.includes('فاکتور')) ||
          db.folders.find((f) => f.projectId === projectId);

        const newFileId = `fil_${Date.now()}_inv`;
        const fileEntry = {
          id: newFileId,
          projectId,
          folderId: procFolder?.id || '',
          name: file.fileName,
          fileType: (ext === 'pdf' ? 'PDF' : 'IMAGE') as 'PDF' | 'IMAGE',
          currentVersion: 1,
          updatedAt: now,
          versions: [
            {
              version: 1,
              fileName: file.fileName,
              sizeBytes: file.sizeBytes,
              mimeType,
              storageKey,
              uploadedBy: access.user.id,
              uploadedAt: now,
              note: action === 'verify_invoice_manual' ? 'مستند استعلام فاکتور' : 'فایل فاکتور خرید',
            },
          ],
        };

        // Case A: Upload evidence + verify invoice manually
        if (action === 'verify_invoice_manual') {
          const resultVal = (parsed.fields.result || 'verified') as 'verified' | 'discrepancy';
          const note = (parsed.fields.note || '').trim();
          const invoice = db.purchaseInvoices.find(
            (i) => i.id === invoiceId && i.projectId === projectId
          );
          if (!invoice) return { error: 'فاکتور یافت نشد.', status: 404 as const };
          if (note.length < 3) {
            return { error: 'ثبت شرح و نتیجه استعلام الزامی است.', status: 400 as const };
          }
          db.files.unshift(fileEntry);
          const dataHash = computeInvoiceDataHash(invoice);
          invoice.status = resultVal === 'verified' ? 'verified' : 'discrepancy';
          if (resultVal === 'verified') {
            invoice.verifiedAttachmentVersion = invoice.attachmentVersion;
            invoice.verifiedDataHash = dataHash;
          }
          invoice.verifications.unshift({
            id: `ver_${Date.now()}`,
            verifierId: access.user.id,
            method: 'manual_documented',
            result: resultVal,
            note,
            evidenceFileId: newFileId,
            evidenceFileName: file.fileName,
            attachmentVersion: invoice.attachmentVersion,
            verifiedAt: now,
          });
          invoice.updatedAt = now;

          db.auditEvents.unshift({
            id: `aud_${Date.now()}_invv`,
            projectId,
            actorId: access.user.id,
            actorLabel: access.user.fullName,
            eventType: 'invoice_verified',
            title: resultVal === 'verified' ? 'تأیید مستند فاکتور خرید' : 'ثبت مغایرت فاکتور خرید',
            referenceLabel: `فاکتور شماره ${invoice.invoiceNumber}`,
            afterValue: resultVal === 'verified' ? 'تأییدشده' : 'دارای مغایرت',
            createdAt: now,
          });
          return { invoice };
        }

        // Case B: Upload invoice attachment for a purchase/invoice
        db.files.unshift(fileEntry);
        let invoice = invoiceId
          ? db.purchaseInvoices.find((i) => i.id === invoiceId && i.projectId === projectId)
          : undefined;
        const purchase = purchaseId
          ? db.purchases.find((p) => p.id === purchaseId && p.projectId === projectId)
          : undefined;

        if (!invoice && purchase?.invoiceId) {
          invoice = db.purchaseInvoices.find((i) => i.id === purchase.invoiceId);
        }

        if (!invoice) {
          invoice = {
            id: `inv_${Date.now()}`,
            projectId,
            sellerName: purchase?.supplier || 'فروشنده ثبت‌نشده',
            invoiceNumber: `${Math.floor(1000 + Math.random() * 9000)}`,
            invoiceDate: purchase?.purchaseDate || now.slice(0, 10),
            totalAmountRial: purchase ? Math.round(purchase.orderedQuantity * purchase.unitPriceRial) : 0,
            taxInvoiceId: '',
            status: 'needs_inquiry',
            attachmentFileId: newFileId,
            attachmentFileName: file.fileName,
            attachmentMimeType: mimeType,
            attachmentVersion: 1,
            allocations: purchase
              ? [{ purchaseId: purchase.id, allocatedAmountRial: Math.round(purchase.orderedQuantity * purchase.unitPriceRial) }]
              : [],
            verifications: [],
            preliminaryChecks: {
              fileUploaded: true,
              taxIdFormatValid: false,
              ocrStatus: 'not_run',
            },
            updatedAt: now,
          };
          db.purchaseInvoices.unshift(invoice);
          if (purchase) purchase.invoiceId = invoice.id;
        } else {
          const wasVerified = invoice.status === 'verified';
          invoice.attachmentFileId = newFileId;
          invoice.attachmentFileName = file.fileName;
          invoice.attachmentMimeType = mimeType;
          invoice.attachmentVersion += 1;
          invoice.preliminaryChecks.fileUploaded = true;
          // Critical rule: uploading a new attachment version invalidates prior verification!
          if (wasVerified || invoice.status === 'unregistered') {
            invoice.status = 'needs_inquiry';
            invoice.verifiedAttachmentVersion = undefined;
            invoice.verifiedDataHash = undefined;
          }
          invoice.updatedAt = now;
        }

        db.activityEvents.unshift({
          id: `act_${Date.now()}_invup`,
          projectId,
          userId: access.user.id,
          category: 'upload',
          actionLabel: `بارگذاری فایل فاکتور «${file.fileName}»`,
          outcome: 'success',
          source: 'server_observed',
          verificationStatus: 'verified',
          referenceType: 'invoice',
          referenceId: invoice.id,
          detail: `نسخه پیوست ${invoice.attachmentVersion} ذخیره شد؛ وضعیت فاکتور: نیازمند استعلام.`,
          createdAt: now,
        });

        refreshProjectDiscrepancies(db, projectId);
        return { invoice };
      });

      if ('error' in outcome) {
        deleteUploadedBuffer(storageKey);
        promotedKey = null;
        return NextResponse.json({ error: outcome.error }, { status: outcome.status });
      }
      promotedKey = null;
      return NextResponse.json(outcome, { status: 201 });
    } catch (err) {
      if (promotedKey) deleteUploadedBuffer(promotedKey);
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'خطا در ذخیره‌سازی پیوست فاکتور.' },
        { status: 500 }
      );
    } finally {
      parsed.cleanup();
    }
  }

  // JSON actions
  const body = (await req.json().catch(() => ({}))) as {
    action?:
      | 'upsert_purchase'
      | 'add_delivery'
      | 'record_usage'
      | 'upsert_invoice'
      | 'verify_invoice'
      | 'finalize_purchase'
      | 'resolve_discrepancy';
    projectId?: string;
    purchaseId?: string;
    invoiceId?: string;
    discrepancyId?: string;
    // Purchase fields
    itemName?: string;
    specification?: string;
    supplier?: string;
    purchaseDate?: string;
    estimatedQuantity?: number;
    orderedQuantity?: number;
    unit?: string;
    unitPriceRial?: number;
    priceScope?: 'material_only' | 'installed_work';
    relatedTaskId?: string;
    rateCatalogId?: string;
    rateItemId?: string;
    // Delivery fields
    deliveryDate?: string;
    quantity?: number;
    note?: string;
    // Usage fields
    location?: string;
    usageDate?: string;
    // Invoice fields
    sellerName?: string;
    invoiceNumber?: string;
    invoiceDate?: string;
    totalAmountRial?: number;
    taxInvoiceId?: string;
    allocations?: InvoiceAllocation[];
    // Verification fields
    method?: 'manual_documented' | 'tax_provider_api';
    result?: 'verified' | 'discrepancy';
    evidenceFileId?: string;
    evidenceFileName?: string;
    // Discrepancy resolution
    resolutionReason?: string;
    approvedCorrection?: string;
    discrepancyStatus?: 'resolved' | 'approved_exception';
  };

  if (!body.projectId || !body.action) {
    return NextResponse.json({ error: 'پروژه و نوع عملیات تدارکات الزامی است.' }, { status: 400 });
  }

  const needsVerifyPerm =
    body.action === 'verify_invoice' ||
    body.action === 'finalize_purchase' ||
    body.action === 'resolve_discrepancy';

  const access = requireProjectAccess(
    req,
    body.projectId,
    needsVerifyPerm ? 'verify_invoices' : 'manage_procurement', await readDatabaseAsync()
  );
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  const now = new Date().toISOString();

  if (body.action === 'upsert_purchase') {
    if (!body.itemName?.trim() || !body.supplier?.trim() || !body.unit?.trim()) {
      return NextResponse.json({ error: 'نام قلم، تأمین‌کننده و واحد الزامی است.' }, { status: 400 });
    }
    const purchase = await mutateDatabase((db) => {
      let rec = body.purchaseId
        ? db.purchases.find((p) => p.id === body.purchaseId && p.projectId === body.projectId)
        : undefined;
      if (rec) {
        rec.itemName = body.itemName!.trim();
        rec.specification = body.specification?.trim() || rec.specification;
        rec.supplier = body.supplier!.trim();
        rec.purchaseDate = body.purchaseDate || rec.purchaseDate;
        rec.estimatedQuantity = Math.max(0, Number(body.estimatedQuantity ?? rec.estimatedQuantity));
        rec.orderedQuantity = Math.max(0, Number(body.orderedQuantity ?? rec.orderedQuantity));
        rec.unit = body.unit!.trim();
        rec.unitPriceRial = Math.max(0, Math.round(Number(body.unitPriceRial ?? rec.unitPriceRial)));
        rec.priceScope = body.priceScope || rec.priceScope;
        rec.relatedTaskId = body.relatedTaskId || undefined;
        rec.rateCatalogId = body.rateCatalogId || undefined;
        rec.rateItemId = body.rateItemId || undefined;
        rec.updatedAt = now;
      } else {
        rec = {
          id: `pur_${Date.now()}`,
          projectId: body.projectId!,
          itemName: body.itemName!.trim(),
          specification: body.specification?.trim() || '',
          supplier: body.supplier!.trim(),
          purchaseDate: body.purchaseDate || now.slice(0, 10),
          estimatedQuantity: Math.max(0, Number(body.estimatedQuantity ?? 0)),
          orderedQuantity: Math.max(0, Number(body.orderedQuantity ?? 0)),
          unit: body.unit!.trim(),
          unitPriceRial: Math.max(0, Math.round(Number(body.unitPriceRial ?? 0))),
          priceScope: body.priceScope || 'material_only',
          relatedTaskId: body.relatedTaskId || undefined,
          rateCatalogId: body.rateCatalogId || undefined,
          rateItemId: body.rateItemId || undefined,
          deliveries: [],
          status: 'draft',
          createdBy: access.user.id,
          createdAt: now,
          updatedAt: now,
        };
        db.purchases.unshift(rec);
      }

      refreshProjectDiscrepancies(db, body.projectId!);
      db.auditEvents.unshift({
        id: `aud_${Date.now()}_pur`,
        projectId: body.projectId!,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'procurement_updated',
        title: body.purchaseId ? 'ویرایش رکورد خرید مصالح' : 'ثبت پیش‌نویس خرید مصالح',
        referenceLabel: `${rec.itemName} (${rec.orderedQuantity} ${rec.unit})`,
        createdAt: now,
      });
      return rec;
    });

    return NextResponse.json({ purchase }, { status: body.purchaseId ? 200 : 201 });
  }

  if (body.action === 'add_delivery') {
    const qty = Number(body.quantity);
    if (!body.purchaseId || !Number.isFinite(qty) || qty <= 0) {
      return NextResponse.json({ error: 'شناسه خرید و مقدار تحویل معتبر الزامی است.' }, { status: 400 });
    }
    const purchase = await mutateDatabase((db) => {
      const rec = db.purchases.find(
        (p) => p.id === body.purchaseId && p.projectId === body.projectId
      );
      if (!rec) return null;
      rec.deliveries.push({
        id: `dlv_${Date.now()}`,
        deliveryDate: body.deliveryDate || now.slice(0, 10),
        quantity: qty,
        note: body.note?.trim() || 'تحویل جزئی در کارگاه',
        recordedBy: access.user.id,
        recordedAt: now,
      });
      rec.updatedAt = now;
      refreshProjectDiscrepancies(db, body.projectId!);
      return rec;
    });
    if (!purchase) return NextResponse.json({ error: 'رکورد خرید یافت نشد.' }, { status: 404 });
    return NextResponse.json({ purchase });
  }

  if (body.action === 'record_usage') {
    const qty = Number(body.quantity);
    if (!body.purchaseId || !Number.isFinite(qty) || qty <= 0 || !body.location?.trim()) {
      return NextResponse.json({ error: 'قلم خرید، مقدار مصرف و محل نصب/مصرف الزامی است.' }, { status: 400 });
    }
    const outcome = await mutateDatabase((db) => {
      const purchase = db.purchases.find(
        (p) => p.id === body.purchaseId && p.projectId === body.projectId
      );
      if (!purchase) return { error: 'رکورد خرید یافت نشد.', status: 404 as const };
      const rec: MaterialUsageRecord = {
        id: `usg_${Date.now()}`,
        projectId: body.projectId!,
        purchaseId: purchase.id,
        relatedTaskId: body.relatedTaskId || purchase.relatedTaskId,
        location: body.location!.trim(),
        quantity: qty,
        usageDate: body.usageDate || now.slice(0, 10),
        note: body.note?.trim(),
        recordedBy: access.user.id,
        createdAt: now,
      };
      db.materialUsages.unshift(rec);
      refreshProjectDiscrepancies(db, body.projectId!);
      return { usage: rec };
    });
    if ('error' in outcome) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    return NextResponse.json(outcome, { status: 201 });
  }

  if (body.action === 'upsert_invoice') {
    if (!body.sellerName?.trim() || !body.invoiceNumber?.trim()) {
      return NextResponse.json({ error: 'نام فروشنده و شماره فاکتور الزامی است.' }, { status: 400 });
    }
    if (body.totalAmountRial !== undefined) {
      const amt = Number(body.totalAmountRial);
      if (!Number.isFinite(amt) || amt < 0) {
        return NextResponse.json({ error: 'مبلغ کل فاکتور معتبر نیست.' }, { status: 400 });
      }
    }
    const outcome = await mutateDatabase((db) => {
      let inv = body.invoiceId
        ? db.purchaseInvoices.find((i) => i.id === body.invoiceId && i.projectId === body.projectId)
        : undefined;
      const taxId = (body.taxInvoiceId || '').trim();
      const taxValid = isValidTaxInvoiceIdFormat(taxId);

      // Strictly scope allocations to purchases belonging to this project
      const validAllocations = Array.isArray(body.allocations)
        ? body.allocations.filter((alloc) =>
            db.purchases.some(
              (item) => item.id === alloc.purchaseId && item.projectId === body.projectId
            )
          )
        : undefined;

      if (
        Array.isArray(body.allocations) &&
        body.allocations.length > 0 &&
        validAllocations!.length !== body.allocations.length
      ) {
        return {
          error: 'یکی از ردیف‌های خرید تخصیص‌داده‌شده متعلق به این پروژه نیست.',
          status: 400 as const,
        };
      }

      if (inv) {
        const beforeHash = computeInvoiceDataHash(inv);
        inv.sellerName = body.sellerName!.trim();
        inv.invoiceNumber = body.invoiceNumber!.trim();
        inv.invoiceDate = body.invoiceDate || inv.invoiceDate;
        inv.totalAmountRial = Math.max(0, Math.round(Number(body.totalAmountRial ?? inv.totalAmountRial)));
        inv.taxInvoiceId = taxId;
        inv.preliminaryChecks.taxIdFormatValid = taxValid;
        if (validAllocations && validAllocations.length > 0) {
          inv.allocations = validAllocations;
          for (const alloc of validAllocations) {
            const p = db.purchases.find(
              (item) => item.id === alloc.purchaseId && item.projectId === body.projectId
            );
            if (p) p.invoiceId = inv.id;
          }
        }
        const afterHash = computeInvoiceDataHash(inv);
        // Critical rule: modifying verified invoice details invalidates verification!
        if (inv.status === 'verified' && beforeHash !== afterHash) {
          inv.status = 'needs_inquiry';
          inv.verifiedDataHash = undefined;
          inv.verifiedAttachmentVersion = undefined;
        } else if (inv.status === 'unregistered') {
          inv.status = 'needs_inquiry';
        }
        inv.updatedAt = now;
      } else {
        const purchase = body.purchaseId
          ? db.purchases.find((p) => p.id === body.purchaseId && p.projectId === body.projectId)
          : undefined;
        const allocations =
          validAllocations && validAllocations.length > 0
            ? validAllocations
            : purchase
              ? [
                  {
                    purchaseId: purchase.id,
                    allocatedAmountRial: Math.round(
                      Number(body.totalAmountRial ?? purchase.orderedQuantity * purchase.unitPriceRial)
                    ),
                  },
                ]
              : [];

        inv = {
          id: `inv_${Date.now()}`,
          projectId: body.projectId!,
          sellerName: body.sellerName!.trim(),
          invoiceNumber: body.invoiceNumber!.trim(),
          invoiceDate: body.invoiceDate || now.slice(0, 10),
          totalAmountRial: Math.max(0, Math.round(Number(body.totalAmountRial ?? 0))),
          taxInvoiceId: taxId,
          status: 'needs_inquiry' as InvoiceStatus,
          attachmentVersion: 0,
          allocations,
          verifications: [],
          preliminaryChecks: {
            fileUploaded: false,
            taxIdFormatValid: taxValid,
            ocrStatus: 'not_run',
          },
          updatedAt: now,
        };
        db.purchaseInvoices.unshift(inv);
        for (const alloc of allocations) {
          const p = db.purchases.find(
            (item) => item.id === alloc.purchaseId && item.projectId === body.projectId
          );
          if (p) p.invoiceId = inv.id;
        }
      }

      // Duplicate check across project invoices
      const dup = db.purchaseInvoices.find(
        (other) =>
          other.id !== inv!.id &&
          other.projectId === inv!.projectId &&
          other.sellerName.trim() === inv!.sellerName.trim() &&
          other.invoiceNumber.trim() === inv!.invoiceNumber.trim()
      );
      inv.duplicateWarning = dup
        ? `هشدار: فاکتور مشابهی با شماره ${inv.invoiceNumber} از همین فروشنده قبلاً ثبت شده است.`
        : undefined;

      refreshProjectDiscrepancies(db, body.projectId!);
      return { invoice: inv };
    });

    if ('error' in outcome) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    return NextResponse.json({ invoice: outcome.invoice });
  }

  if (body.action === 'verify_invoice') {
    if (!body.invoiceId) {
      return NextResponse.json({ error: 'شناسه فاکتور الزامی است.' }, { status: 400 });
    }

    const existingInv = access.db.purchaseInvoices.find(
      (i) => i.id === body.invoiceId && i.projectId === body.projectId
    );
    if (!existingInv) {
      return NextResponse.json({ error: 'فاکتور یافت نشد.' }, { status: 404 });
    }
    if (!existingInv.attachmentFileId) {
      return NextResponse.json(
        { error: 'پیش از تأیید فاکتور، فایل فاکتور (PDF/JPG/PNG) باید بارگذاری شده باشد.' },
        { status: 400 }
      );
    }

    let derivedResult: 'verified' | 'discrepancy' =
      body.result === 'discrepancy' ? 'discrepancy' : 'verified';
    let verificationNote = (body.note || '').trim();

    // Automated provider verification ONLY if explicitly configured
    if (body.method === 'tax_provider_api') {
      const providerUrl = process.env.TAX_VERIFICATION_API_URL?.trim();
      const providerApiKey =
        process.env.TAX_VERIFICATION_API_KEY?.trim() ||
        process.env.TAX_VERIFICATION_API_TOKEN?.trim();

      if (!providerUrl || providerUrl.length < 8) {
        return NextResponse.json(
          {
            error:
              'سرویس استعلام خودکار مالیاتی (TAX_VERIFICATION_API_URL) پیکربندی نشده است. وضعیت فاکتور در حالت «نیازمند استعلام» باقی ماند؛ می‌توانید از روش بررسی مستند دستی استفاده کنید.',
            code: 'TAX_PROVIDER_NOT_CONFIGURED',
          },
          { status: 503 }
        );
      }

      if (!existingInv.taxInvoiceId || !isValidTaxInvoiceIdFormat(existingInv.taxInvoiceId)) {
        return NextResponse.json(
          {
            error:
              'برای استعلام خودکار مالیاتی، ثبت شماره مالیاتی معتبر (۲۲ کاراکتر) روی فاکتور الزامی است.',
          },
          { status: 400 }
        );
      }

      // Call configured external provider with real invoice metadata and derive result strictly from its response
      try {
        const providerRes = await fetch(providerUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(providerApiKey ? { Authorization: `Bearer ${providerApiKey}` } : {}),
          },
          body: JSON.stringify({
            taxInvoiceId: existingInv.taxInvoiceId,
            invoiceNumber: existingInv.invoiceNumber,
            sellerName: existingInv.sellerName,
            totalAmountRial: existingInv.totalAmountRial,
            invoiceDate: existingInv.invoiceDate,
          }),
        });
        if (!providerRes.ok) {
          return NextResponse.json(
            {
              error:
                'پاسخ معتبر از سرویس استعلام مالیاتی دریافت نشد. وضعیت فاکتور در «نیازمند استعلام» حفظ شد.',
            },
            { status: 502 }
          );
        }
        const providerData = (await providerRes.json().catch(() => null)) as {
          verified?: boolean;
          status?: string;
          taxInvoiceId?: string;
          totalAmountRial?: number;
          trackingCode?: string;
          message?: string;
        } | null;

        if (!providerData || typeof providerData !== 'object') {
          return NextResponse.json(
            {
              error:
                'ساختار پاسخ سرویس استعلام مالیاتی معتبر نبود. وضعیت فاکتور بدون تغییر حفظ شد.',
            },
            { status: 502 }
          );
        }

        const hasTaxId =
          typeof providerData.taxInvoiceId === 'string' &&
          providerData.taxInvoiceId.trim().length > 0;
        const providerAmount =
          providerData.totalAmountRial !== undefined && providerData.totalAmountRial !== null
            ? Number(providerData.totalAmountRial)
            : NaN;
        const hasValidAmount = Number.isFinite(providerAmount) && providerAmount > 0;

        if (!hasTaxId || !hasValidAmount) {
          return NextResponse.json(
            {
              error:
                'پاسخ سرویس استعلام مالیاتی فاقد شماره مالیاتی یا مبلغ معتبر بود؛ وضعیت فاکتور بدون تغییر حفظ شد.',
            },
            { status: 502 }
          );
        }

        const taxIdMatches =
          providerData.taxInvoiceId!.trim().toUpperCase() ===
          existingInv.taxInvoiceId.trim().toUpperCase();
        const amountMatches = Math.abs(providerAmount - existingInv.totalAmountRial) <= 1;
        const providerConfirmed =
          providerData.verified === true ||
          providerData.status === 'verified' ||
          providerData.status === 'valid';

        derivedResult =
          providerConfirmed && taxIdMatches && amountMatches ? 'verified' : 'discrepancy';
        const trackingSuffix = providerData.trackingCode
          ? ` (کد پیگیری: ${providerData.trackingCode})`
          : '';
        verificationNote =
          providerData.message?.trim() ||
          verificationNote ||
          (derivedResult === 'verified'
            ? `استعلام خودکار مالیاتی تأیید شد${trackingSuffix}`
            : `عدم انطباق شماره مالیاتی یا مبلغ در پاسخ سرویس استعلام${trackingSuffix}`);
      } catch {
        return NextResponse.json(
          {
            error:
              'برقراری ارتباط با سرویس استعلام مالیاتی ممکن نشد. وضعیت فاکتور در «نیازمند استعلام» حفظ شد.',
          },
          { status: 502 }
        );
      }
    } else if (verificationNote.length < 4) {
      // Documented manual verification by authorized finance reviewer
      return NextResponse.json(
        { error: 'ثبت شرح مستند نتیجه بررسی (شماره پیگیری یا مرجع استعلام) الزامی است.' },
        { status: 400 }
      );
    }

    const outcome = await mutateDatabase((db) => {
      const inv = db.purchaseInvoices.find(
        (i) => i.id === body.invoiceId && i.projectId === body.projectId
      );
      if (!inv) return { error: 'فاکتور یافت نشد.', status: 404 as const };
      if (!inv.attachmentFileId) {
        return {
          error: 'پیش از تأیید فاکتور، فایل فاکتور (PDF/JPG/PNG) باید بارگذاری شده باشد.',
          status: 400 as const,
        };
      }
      const resVal = derivedResult;
      inv.status = resVal;
      if (resVal === 'verified') {
        inv.verifiedAttachmentVersion = inv.attachmentVersion;
        inv.verifiedDataHash = computeInvoiceDataHash(inv);
      } else {
        inv.verifiedAttachmentVersion = undefined;
        inv.verifiedDataHash = undefined;
      }
      inv.verifications.unshift({
        id: `ver_${Date.now()}`,
        verifierId: access.user.id,
        method: body.method || 'manual_documented',
        result: resVal,
        note: verificationNote,
        evidenceFileId: body.evidenceFileId,
        evidenceFileName: body.evidenceFileName,
        attachmentVersion: inv.attachmentVersion,
        verifiedAt: now,
      });
      inv.updatedAt = now;

      db.auditEvents.unshift({
        id: `aud_${Date.now()}_ver`,
        projectId: body.projectId!,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'invoice_verified',
        title: resVal === 'verified' ? 'تأیید مستند فاکتور خرید' : 'ثبت مغایرت در فاکتور خرید',
        referenceLabel: `فاکتور شماره ${inv.invoiceNumber}`,
        beforeValue: 'نیازمند استعلام',
        afterValue: resVal === 'verified' ? 'تأییدشده' : 'دارای مغایرت',
        createdAt: now,
      });
      return { invoice: inv };
    });

    if ('error' in outcome) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    return NextResponse.json(outcome);
  }

  if (body.action === 'finalize_purchase') {
    if (!body.purchaseId) {
      return NextResponse.json({ error: 'شناسه خرید الزامی است.' }, { status: 400 });
    }
    const outcome = await mutateDatabase((db) => {
      const purchase = db.purchases.find(
        (p) => p.id === body.purchaseId && p.projectId === body.projectId
      );
      if (!purchase) return { error: 'رکورد خرید یافت نشد.', status: 404 as const };
      const invoice = db.purchaseInvoices.find((i) => i.id === purchase.invoiceId);
      const gate = canFinalizePurchase(purchase, invoice);
      if (!gate.allowed) {
        return { error: gate.reason || 'فاکتور خرید هنوز تأیید نشده است.', status: 409 as const };
      }

      purchase.status = 'finalized';
      purchase.finalizedBy = access.user.id;
      purchase.finalizedAt = now;
      purchase.updatedAt = now;

      db.auditEvents.unshift({
        id: `aud_${Date.now()}_fin`,
        projectId: body.projectId!,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'procurement_updated',
        title: 'نهایی‌کردن خرید پس از تأیید فاکتور',
        referenceLabel: `${purchase.itemName} (فاکتور ${invoice?.invoiceNumber || '—'})`,
        beforeValue: 'پیش‌نویس',
        afterValue: 'نهایی‌شده',
        createdAt: now,
      });
      return { purchase };
    });

    if ('error' in outcome) {
      return NextResponse.json({ error: outcome.error }, { status: outcome.status });
    }
    return NextResponse.json(outcome);
  }

  if (body.action === 'resolve_discrepancy') {
    if (!body.discrepancyId || !body.resolutionReason?.trim()) {
      return NextResponse.json({ error: 'شناسه مغایرت و دلیل بررسی الزامی است.' }, { status: 400 });
    }
    const updated = await mutateDatabase((db) => {
      const disc = db.procurementDiscrepancies.find(
        (d) => d.id === body.discrepancyId && d.projectId === body.projectId
      );
      if (!disc) return null;
      disc.status = body.discrepancyStatus || 'resolved';
      disc.resolutionReason = body.resolutionReason!.trim();
      disc.approvedCorrection = body.approvedCorrection?.trim();
      disc.resolvedBy = access.user.id;
      disc.resolvedAt = now;

      db.auditEvents.unshift({
        id: `aud_${Date.now()}_disc`,
        projectId: body.projectId!,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'procurement_updated',
        title: 'ثبت نتیجه بررسی مغایرت خرید و مصالح',
        referenceLabel: disc.title,
        afterValue: `${disc.status === 'approved_exception' ? 'تأیید با استثناء' : 'بررسی و حل‌شده'} · ${disc.resolutionReason}`,
        createdAt: now,
      });
      return disc;
    });
    if (!updated) return NextResponse.json({ error: 'مغایرت یافت نشد.' }, { status: 404 });
    return NextResponse.json({ discrepancy: updated });
  }

  return NextResponse.json({ error: 'عملیات تدارکات نامعتبر است.' }, { status: 400 });
}
