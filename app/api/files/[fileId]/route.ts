import { canReadVersion } from '@/lib/rbac';
import { Readable } from 'node:stream';
import { NextRequest, NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth';
import { openUploadedFileStream, readDatabaseAsync } from '@/lib/db';

const SAFE_INLINE_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  txt: 'text/plain; charset=utf-8',
};

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ fileId: string }> }
) {
  const { fileId } = await context.params;
  const db = await readDatabaseAsync();
  const file = db.files.find((f) => f.id === fileId);
  if (!file) {
    return NextResponse.json({ error: 'فایل مورد نظر یافت نشد.' }, { status: 404 });
  }

  // Enforce strict server-side project isolation
  const access = requireProjectAccess(req, file.projectId, 'view_project', db);
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  const url = new URL(req.url);
  const versionParam = url.searchParams.get('version');
  let versionEntry = file.versions.find(v => v.version === file.currentVersion) || file.versions[0];
  if (versionParam !== null && versionParam.trim() !== '') {
    const requestedVersion = Number(versionParam);
    if (!Number.isInteger(requestedVersion) || requestedVersion < 1) {
      return NextResponse.json({ error: 'شماره نسخه فایل معتبر نیست.' }, { status: 400 });
    }
    const matched = file.versions.find((v) => v.version === requestedVersion);
    if (!matched) {
      return NextResponse.json({ error: 'نسخه درخواستی فایل یافت نشد.' }, { status: 404 });
    }
    versionEntry = matched;
  }

  if (!versionEntry) {
    return NextResponse.json({ error: 'نسخه فایل در دسترس نیست.' }, { status: 404 });
  }

  if (!canReadVersion(db, access.user.id, file.projectId, file.id, versionEntry.version)) {
    return NextResponse.json({error:'مجوز این نسخه را ندارید.'}, {status:403});
  }
  const opened = openUploadedFileStream(versionEntry.storageKey);
  if (!opened) {
    return NextResponse.json({ error: 'فایل فیزیکی در مخزن یافت نشد.' }, { status: 404 });
  }

  const ext = versionEntry.fileName.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || '';
  const safeInlineMime = SAFE_INLINE_BY_EXT[ext];
  const wantsInline = url.searchParams.get('inline') === '1';
  const serveInline = Boolean(wantsInline && safeInlineMime);
  const contentType = serveInline ? safeInlineMime : 'application/octet-stream';
  const encodedName = encodeURIComponent(versionEntry.fileName);

  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'Content-Length': String(opened.size),
    'Content-Disposition': `${serveInline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodedName}`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (serveInline) {
    headers['Content-Security-Policy'] = "default-src 'none'; sandbox";
  }

  // The embedded design workspace renders project PDFs from an authenticated blob.
  if (url.searchParams.get('preview') === 'bim' && ext === 'pdf') {
    headers['Content-Type'] = 'application/octet-stream';
    delete headers['Content-Disposition'];
    headers['Content-Security-Policy'] = "default-src 'none'; sandbox";
  }
  const webStream = Readable.toWeb(opened.stream) as ReadableStream<Uint8Array>;
  return new NextResponse(webStream, {
    status: 200,
    headers,
  });
}
