import { NextRequest, NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth';
import { readDatabase, readUploadedBuffer } from '@/lib/db';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ fileId: string }> }
) {
  const { fileId } = await context.params;
  const db = readDatabase();
  const file = db.files.find((f) => f.id === fileId);
  if (!file) {
    return NextResponse.json({ error: 'فایل مورد نظر یافت نشد.' }, { status: 404 });
  }

  // Enforce strict server-side project isolation
  const access = requireProjectAccess(req, file.projectId, 'view_project', db);
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  const versionParam = new URL(req.url).searchParams.get('version');
  const versionEntry = versionParam
    ? file.versions.find((v) => v.version === Number(versionParam)) || file.versions[0]
    : file.versions[0];

  if (!versionEntry) {
    return NextResponse.json({ error: 'نسخه فایل در دسترس نیست.' }, { status: 404 });
  }

  const buffer = readUploadedBuffer(versionEntry.storageKey);
  if (!buffer) {
    return NextResponse.json({ error: 'فایل فیزیکی در مخزن یافت نشد.' }, { status: 404 });
  }

  const inline = new URL(req.url).searchParams.get('inline') === '1';
  const encodedName = encodeURIComponent(versionEntry.fileName);

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': versionEntry.mimeType || 'application/octet-stream',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodedName}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
