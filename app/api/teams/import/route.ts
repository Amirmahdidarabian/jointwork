import { readFile } from 'node:fs/promises';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import roster from '@/lib/data/people-roster.fa.json';
import { mutateDatabase } from '@/lib/db';
import { MultipartUploadError, parseMultipartStream } from '@/lib/multipartStream';
import {
  canImportPeopleBank, importPeopleBank, previewPeopleBankImport, readPeopleBankWorkbook,
  type PeopleBankRow,
} from '@/lib/peopleBankImport';

export const runtime = 'nodejs';

const forbidden = () => NextResponse.json({ error: 'برای ورود گروهی به مجوز مدیریت اعضا نیاز دارید.' }, { status: 403 });

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if ('errorStatus' in auth) return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  if (!canImportPeopleBank(auth.db, auth.user.id)) return forbidden();

  let upload: Awaited<ReturnType<typeof parseMultipartStream>> | undefined;
  let action: string | undefined;
  let rows: readonly PeopleBankRow[];
  try {
    upload = await parseMultipartStream(req, {
      maxFiles: 1, maxFields: 2, maxFieldBytes: 64, maxFileBytes: 2 * 1024 * 1024,
    });
    action = upload.fields.action;
    if (action !== 'preview' && action !== 'import') {
      return NextResponse.json({ error: 'عملیات ورود گروهی معتبر نیست.' }, { status: 400 });
    }
    if (upload.fields.source === 'sample' && !upload.files.length) {
      rows = roster;
    } else if (upload.fields.source === 'xlsx') {
      const file = upload.getFile('file');
      if (!file || !/\.xlsx$/i.test(file.fileName)) {
        return NextResponse.json({ error: 'یک فایل اکسل با پسوند XLSX انتخاب کنید.' }, { status: 400 });
      }
      rows = readPeopleBankWorkbook(await readFile(file.tempPath));
    } else {
      return NextResponse.json({ error: 'منبع افراد را انتخاب کنید.' }, { status: 400 });
    }
  } catch (error) {
    const status = error instanceof MultipartUploadError ? error.httpStatus : 400;
    const message = error instanceof Error ? error.message : 'خواندن فایل اکسل ممکن نشد.';
    return NextResponse.json({ error: message }, { status });
  } finally {
    upload?.cleanup();
  }

  if (action === 'preview') {
    return NextResponse.json(previewPeopleBankImport(auth.db, auth.user.id, rows));
  }

  const result = await mutateDatabase(db => {
    const fresh = requireAuth(req, db);
    if ('errorStatus' in fresh || !canImportPeopleBank(db, fresh.user.id)) return null;
    return importPeopleBank(db, fresh.user.id, rows);
  });
  return result ? NextResponse.json(result) : forbidden();
}
