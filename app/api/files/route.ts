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
import type { ProjectFile } from '@/lib/types';

const MAX_GENERAL_FILE_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_BIM_FILE_BYTES = 100 * 1024 * 1024; // 100 MB

const EXTENSION_MIME_MAP: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  ifc: 'application/x-step',
  dwg: 'application/acad',
  dxf: 'application/dxf',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
  obj: 'text/plain; charset=utf-8',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  webm: 'audio/webm',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  zip: 'application/zip',
};

function detectFileType(fileName: string): ProjectFile['fileType'] {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.ifc')) return 'IFC';
  if (lower.endsWith('.pdf')) return 'PDF';
  if (lower.endsWith('.dwg') || lower.endsWith('.dxf')) return 'DWG';
  if (
    lower.endsWith('.glb') ||
    lower.endsWith('.gltf') ||
    lower.endsWith('.obj') ||
    lower.endsWith('.fbx') ||
    lower.endsWith('.rvt') ||
    lower.endsWith('.rfa') ||
    lower.endsWith('.pln') ||
    lower.endsWith('.pla') ||
    lower.endsWith('.bpn') ||
    lower.endsWith('.bimx')
  )
    return '3D';
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) return 'XLSX';
  if (lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.webp')) return 'IMAGE';
  if (lower.endsWith('.mp3') || lower.endsWith('.wav') || lower.endsWith('.webm') || lower.endsWith('.m4a') || lower.endsWith('.ogg')) return 'AUDIO';
  return 'OTHER';
}

function deriveSafeMimeFromFileName(fileName: string): string {
  const ext = fileName.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || '';
  return EXTENSION_MIME_MAP[ext] || 'application/octet-stream';
}

export async function POST(req: NextRequest) {
  const contentType = req.headers.get('content-type') || '';

  if (contentType.includes('multipart/form-data')) {
    const auth = requireAuth(req, await readDatabaseAsync());
    if ('errorStatus' in auth) {
      return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
    }

    let parsed: Awaited<ReturnType<typeof parseMultipartStream>>;
    try {
      parsed = await parseMultipartStream(req, {
        maxFileBytes: MAX_BIM_FILE_BYTES,
        maxFileBytesForPart: ({ fileName }) => {
          const ft = detectFileType(fileName);
          if (ft === 'IFC' || ft === '3D') {
            return {
              maxBytes: MAX_BIM_FILE_BYTES,
              errorMessage: 'حجم فایل مدل سه‌بعدی/IFC نباید بیشتر از ۱۰۰ مگابایت باشد.',
            };
          }
          return {
            maxBytes: MAX_GENERAL_FILE_BYTES,
            errorMessage: 'حجم فایل اسناد عمومی نباید بیشتر از ۵۰ مگابایت باشد.',
          };
        },
      });
    } catch (err) {
      if (err instanceof MultipartUploadError) {
        return NextResponse.json({ error: err.message }, { status: err.httpStatus });
      }
      return NextResponse.json({ error: 'خطا در دریافت فایل بارگذاری‌شده.' }, { status: 400 });
    }

    let promotedKey: string | null = null;
    try {
      const projectId = (parsed.fields.projectId || '').trim();
      const folderId = (parsed.fields.folderId || '').trim();
      const existingFileId = (parsed.fields.existingFileId || '').trim();
      const note = (parsed.fields.note || '').trim();
      const file = parsed.getFile('file') || parsed.getFile();

      if (!projectId || !file) {
        return NextResponse.json({ error: 'پروژه و فایل بارگذاری الزامی است.' }, { status: 400 });
      }

      const access = requireProjectAccess(req, projectId, 'manage_files', auth.db);
      if ('errorStatus' in access) {
        return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
      }

      const fileType = detectFileType(file.fileName);
      const ext = file.fileName.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'bin';
      const safeMimeType = deriveSafeMimeFromFileName(file.fileName);

      // Promote streamed temp file atomically to private uploads directory (zero full-file RAM copy)
      const storageKey = promoteTempUploadToStorage(file.tempPath, createUniqueStorageKey('doc', ext));
      promotedKey = storageKey;

      const outcome = await mutateDatabase((db) => {
        const now = new Date().toISOString();
        if (folderId && !db.folders.some((f) => f.id === folderId && f.projectId === projectId)) {
          return { error: 'پوشه انتخاب‌شده متعلق به این پروژه نیست.', status: 400 as const };
        }
        const targetFolderId =
          folderId || db.folders.find((f) => f.projectId === projectId)?.id || '';

        let projFile = existingFileId
          ? db.files.find((f) => f.id === existingFileId && f.projectId === projectId)
          : undefined;

        if (projFile) {
          const nextVer = projFile.currentVersion + 1;
          projFile.currentVersion = nextVer;
          projFile.updatedAt = now;
          projFile.versions.unshift({
            version: nextVer,
            taskIds: projFile.versions[0]?.taskIds,
            fileName: file.fileName,
            sizeBytes: file.sizeBytes,
            mimeType: safeMimeType,
            storageKey,
            uploadedBy: access.user.id,
            uploadedAt: now,
            note: note || `نسخه ${nextVer}`,
          });
        } else {
          projFile = {
            id: `fil_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            projectId,
            folderId: targetFolderId,
            name: file.fileName,
            fileType,
            currentVersion: 1,
            updatedAt: now,
            versions: [
              {
                version: 1,
                fileName: file.fileName,
                sizeBytes: file.sizeBytes,
                mimeType: safeMimeType,
                storageKey,
                uploadedBy: access.user.id,
                uploadedAt: now,
                note: note || 'نسخه اولیه',
              },
            ],
          };
          db.files.unshift(projFile);
        }

        db.auditEvents.unshift({
          id: `aud_${Date.now()}_fil`,
          projectId,
          actorId: access.user.id,
          actorLabel: access.user.fullName,
          eventType: 'file_uploaded',
          title: 'بارگذاری سند جدید پروژه',
          referenceLabel: `${projFile.name} (نسخه ${projFile.currentVersion})`,
          createdAt: now,
        });

        db.activityEvents.unshift({
          id: `act_${Date.now()}_fil`,
          projectId,
          userId: access.user.id,
          category: 'upload',
          actionLabel: `بارگذاری فایل «${projFile.name}»`,
          outcome: 'success',
          source: 'server_observed',
          verificationStatus: 'verified',
          referenceType: 'file',
          referenceId: projFile.id,
          detail: `نسخه ${projFile.currentVersion} با موفقیت در مخزن خصوصی پروژه ذخیره شد.`,
          createdAt: now,
        });

        return { file: projFile };
      });

      if ('error' in outcome) {
        deleteUploadedBuffer(storageKey);
        promotedKey = null;
        return NextResponse.json({ error: outcome.error }, { status: outcome.status });
      }
      promotedKey = null;
      return NextResponse.json({ file: outcome.file }, { status: 201 });
    } catch (err) {
      if (promotedKey) deleteUploadedBuffer(promotedKey);
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'خطا در ذخیره‌سازی فایل.' },
        { status: 500 }
      );
    } finally {
      parsed.cleanup();
    }
  }

  // Create folder action via JSON
  const body = (await req.json().catch(() => ({}))) as {
    action?: 'create_folder' | 'scope_version';
    fileId?: string; version?:number; taskIds?: string[] | null;
    projectId?: string;
    name?: string;
  };
  if (body.action === 'scope_version' && body.projectId) {
    const access = requireProjectAccess(req, body.projectId, 'manage_files', await readDatabaseAsync());
    if ('errorStatus' in access) return NextResponse.json({error:access.errorMessage}, {status:access.errorStatus});
    const ok = await mutateDatabase(db => {
      const entry = db.files.find(f => f.projectId === body.projectId && f.id === body.fileId)?.versions.find(v => v.version === body.version);
      const ids = body.taskIds;
      if (!entry || (ids !== null && (!Array.isArray(ids) ||
        ids.some(id => !db.tasks.some(t => t.projectId === body.projectId && t.id === id))))) return false;
      entry.taskIds = ids === null ? undefined : [...new Set(ids)];
      return true;
    });
    return ok ? NextResponse.json({ok}) : NextResponse.json({error:'نسخه یا فعالیت معتبر نیست.'}, {status:400});
  }
  if (body.action === 'create_folder' && body.projectId && body.name?.trim()) {
    const access = requireProjectAccess(req, body.projectId, 'manage_files', await readDatabaseAsync());
    if ('errorStatus' in access) {
      return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
    }
    const folder = await mutateDatabase((db) => {
      const f = {
        id: `fld_${Date.now()}`,
        projectId: body.projectId!,
        name: body.name!.trim(),
      };
      db.folders.push(f);
      return f;
    });
    return NextResponse.json({ folder }, { status: 201 });
  }

  return NextResponse.json({ error: 'درخواست مدیریت فایل نامعتبر است.' }, { status: 400 });
}
