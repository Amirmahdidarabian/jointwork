import { NextRequest, NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth';
import { mutateDatabase, saveUploadedBuffer } from '@/lib/db';
import type { ProjectFile } from '@/lib/types';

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
  if (lower.endsWith('.mp3') || lower.endsWith('.wav') || lower.endsWith('.webm') || lower.endsWith('.m4a')) return 'AUDIO';
  return 'OTHER';
}

export async function POST(req: NextRequest) {
  const contentType = req.headers.get('content-type') || '';

  if (contentType.includes('multipart/form-data')) {
    const formData = await req.formData();
    const projectId = String(formData.get('projectId') || '');
    const folderId = String(formData.get('folderId') || '');
    const existingFileId = String(formData.get('existingFileId') || '');
    const note = String(formData.get('note') || '').trim();
    const file = formData.get('file');

    if (!projectId || !file || typeof file === 'string') {
      return NextResponse.json({ error: 'پروژه و فایل بارگذاری الزامی است.' }, { status: 400 });
    }

    const access = requireProjectAccess(req, projectId, 'manage_files');
    if ('errorStatus' in access) {
      return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const fileType = detectFileType(file.name);
    if (fileType !== 'IFC' && fileType !== '3D' && buf.length > 50 * 1024 * 1024) {
      return NextResponse.json({ error: 'حجم فایل اسناد عمومی نباید بیشتر از ۵۰ مگابایت باشد.' }, { status: 400 });
    }

    const ext = file.name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '') || 'bin';
    const storageKey = saveUploadedBuffer(`doc_${Date.now()}.${ext}`, buf);

    const saved = await mutateDatabase((db) => {
      const now = new Date().toISOString();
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
          fileName: file.name,
          sizeBytes: buf.length,
          mimeType: file.type || 'application/octet-stream',
          storageKey,
          uploadedBy: access.user.id,
          uploadedAt: now,
          note: note || `نسخه ${nextVer}`,
        });
      } else {
        projFile = {
          id: `fil_${Date.now()}`,
          projectId,
          folderId: targetFolderId,
          name: file.name,
          fileType,
          currentVersion: 1,
          updatedAt: now,
          versions: [
            {
              version: 1,
              fileName: file.name,
              sizeBytes: buf.length,
              mimeType: file.type || 'application/octet-stream',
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

      return projFile;
    });

    return NextResponse.json({ file: saved }, { status: 201 });
  }

  // Create folder action via JSON
  const body = (await req.json().catch(() => ({}))) as {
    action?: 'create_folder';
    projectId?: string;
    name?: string;
  };
  if (body.action === 'create_folder' && body.projectId && body.name?.trim()) {
    const access = requireProjectAccess(req, body.projectId, 'manage_files');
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
