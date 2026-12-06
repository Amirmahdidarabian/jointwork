import { NextRequest, NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth';
import { readDatabase, readUploadedBuffer } from '@/lib/db';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ audioId: string }> }
) {
  const { audioId } = await context.params;
  const db = readDatabase();

  const meeting = db.meetings.find((m) => m.audioFileId === audioId);
  const chatMsg = db.chatMessages.find((m) => m.audioFileId === audioId);
  const projectId = meeting?.projectId || chatMsg?.projectId;

  if (!projectId) {
    return NextResponse.json({ error: 'فایل صوتی یافت نشد.' }, { status: 404 });
  }

  const access = requireProjectAccess(req, projectId, 'view_project', db);
  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  const buffer = readUploadedBuffer(audioId);
  if (!buffer) {
    return NextResponse.json({ error: 'محتوای صوتی در دسترس نیست.' }, { status: 404 });
  }

  const mime = meeting?.audioMimeType || (audioId.endsWith('.webm') ? 'audio/webm' : 'audio/wav');
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': mime,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
