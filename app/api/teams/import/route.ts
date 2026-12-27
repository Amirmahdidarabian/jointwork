import { readDatabaseAsync } from '@/lib/db';
import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, requireProjectAccess } from '@/lib/auth';
import { mutateDatabase } from '@/lib/db';
import { toEnglishDigits } from '@/lib/jalali';
import { getTeamParty, isPortalRole, rolesForParty } from '@/lib/projectOrganization';
import { hasProjectPermission } from '@/lib/rbac';
import { buildMinimalXlsxBuffer, readXlsxFirstSheetRows } from '@/lib/xlsxReader';
import type { DisciplineKey, ProjectRole } from '@/lib/types';

export const runtime = 'nodejs';

const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_ROWS = 500;

const TEMPLATE_HEADERS = [
  'نام کامل',
  'عنوان شغلی',
  'رشته',
  'ایمیل',
  'تلفن',
  'ظرفیت هفتگی',
  'نقش در پروژه',
  'تیم',
];

const TEMPLATE_ROWS: string[][] = [
  TEMPLATE_HEADERS,
  ['مریم رضایی', 'معمار ارشد', 'معماری', 'm.rezaei@example.com', '09120000101', '40', 'سرپرست تیم', 'تیم معماری'],
  ['حسین کریمی', 'مهندس سازه', 'سازه و عمران', 'h.karimi@example.com', '09120000102', '40', 'عضو تیم', 'تیم سازه'],
  ['نگار احمدی', 'مهندس تأسیسات مکانیکی', 'تأسیسات مکانیکی', 'n.ahmadi@example.com', '09120000103', '36', 'عضو تیم', ''],
];

function normalizeHeader(value: string): string {
  return value
    .replace(/^\ufeff/, '')
    .replace(/\u200c/g, ' ')
    .replace(/[يی]/g, 'ی')
    .replace(/[كک]/g, 'ک')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[\s_\-]+/g, ' ')
    .trim()
    .toLowerCase();
}

function normalizeTextKey(value: string): string {
  return normalizeHeader(value);
}

function parseDiscipline(raw: string): DisciplineKey {
  const k = normalizeHeader(raw);
  if (!k) return 'architecture';
  if (k.includes('معمار') || k.includes('arch')) return 'architecture';
  if (k.includes('سازه') || k.includes('عمران') || k.includes('اجرا') || k.includes('civil') || k.includes('struct')) {
    return 'civil';
  }
  if (k.includes('برق') || k.includes('الکتر') || k.includes('elec')) return 'electrical';
  if (k.includes('مکان') || k.includes('تاسیسات') || k.includes('mep') || k.includes('mech') || k.includes('hvac')) {
    return 'mep';
  }
  return 'architecture';
}

function parseProjectRole(raw: string): ProjectRole {
  const k = normalizeHeader(raw);
  if (!k) return 'team_member';
  if (k.includes('مدیر پروژه') || k === 'project manager' || k === 'pm') return 'project_manager';
  if (k.includes('سرپرست') || k.includes('لید') || k.includes('lead')) return 'team_lead';
  if (k.includes('کارفرما') || k === 'client' || k === 'owner') return 'client';
  if (k.includes('همکار') || k.includes('پیمانکار جزء') || k.includes('ناظر') || k === 'partner') {
    return 'partner';
  }
  return 'team_member';
}

function parseCapacity(raw: string): number {
  const eng = toEnglishDigits(raw).replace(/[^\d.]/g, '');
  const n = Number(eng);
  if (!Number.isFinite(n) || n <= 0) return 40;
  return Math.max(8, Math.min(80, Math.round(n)));
}

function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\ufeff/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',' || ch === ';') {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\n' || (ch === '\r' && next === '\n')) {
      if (ch === '\r') i += 1;
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else if (ch === '\r') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }
  currentRow.push(currentCell.trim());
  if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
  return rows;
}

const AVATAR_COLORS = ['#0E7C7B', '#2563EB', '#7C3AED', '#0F766E', '#D97706', '#0284C7', '#059669'];

export async function GET(req: NextRequest) {
  const auth = requireAuth(req, await readDatabaseAsync());
  if ('errorStatus' in auth) {
    return NextResponse.json({ error: auth.errorMessage }, { status: auth.errorStatus });
  }
  const buf = buildMinimalXlsxBuffer(TEMPLATE_ROWS);
  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="jointwork-team-template.xlsx"',
      'Cache-Control': 'private, no-store',
    },
  });
}

export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  if (!form) {
    return NextResponse.json({ error: 'درخواست بارگذاری فایل معتبر نیست.' }, { status: 400 });
  }

  const projectId = String(form.get('projectId') || '').trim();
  const addToProject = String(form.get('addToProject') || 'true') !== 'false' && Boolean(projectId);
  const file = form.get('file');

  const access = projectId
    ? requireProjectAccess(req, projectId, 'manage_members', await readDatabaseAsync())
    : requireAuth(req, await readDatabaseAsync());

  if ('errorStatus' in access) {
    return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  }

  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'لطفاً یک فایل اکسل (.xlsx) یا CSV انتخاب کنید.' }, { status: 400 });
  }
  if (file.size === 0) {
    return NextResponse.json({ error: 'فایل انتخاب‌شده خالی است.' }, { status: 400 });
  }
  if (file.size > MAX_IMPORT_BYTES) {
    return NextResponse.json({ error: 'حجم فایل نباید بیشتر از ۵ مگابایت باشد.' }, { status: 413 });
  }

  const fileName = (file.name || '').toLowerCase();
  const isXlsx = fileName.endsWith('.xlsx');
  const isCsv = fileName.endsWith('.csv');
  if (!isXlsx && !isCsv) {
    return NextResponse.json(
      { error: 'فقط فرمت‌های .xlsx و .csv پشتیبانی می‌شوند.' },
      { status: 400 }
    );
  }

  let tableRows: Array<{ rowNumber: number; cells: string[] }> = [];
  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    if (isXlsx) {
      tableRows = readXlsxFirstSheetRows(buffer);
    } else {
      tableRows = parseCsvRows(buffer.toString('utf8')).map((cells, idx) => ({
        rowNumber: idx + 1,
        cells,
      }));
    }
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'خواندن فایل اکسل انجام نشد. مطمئن شوید فایل سالم و با فرمت .xlsx است.',
      },
      { status: 400 }
    );
  }

  const nonEmptyRows = tableRows.filter((r) => r.cells.some((c) => String(c || '').trim().length > 0));
  if (nonEmptyRows.length < 2) {
    return NextResponse.json(
      { error: 'فایل باید شامل یک ردیف سرستون و حداقل یک ردیف اطلاعات افراد باشد.' },
      { status: 400 }
    );
  }

  const headerCells = nonEmptyRows[0].cells.map((c) => normalizeHeader(String(c || '')));
  const findCol = (aliases: string[]): number =>
    headerCells.findIndex((h) => aliases.some((a) => h === a || h.includes(a)));

  const colFullName = findCol(['نام کامل', 'نام و نام خانوادگی', 'نام فرد', 'fullname', 'full name', 'name']);
  const colJobTitle = findCol(['عنوان شغلی', 'سمت', 'شغل', 'پست', 'jobtitle', 'job title', 'title']);
  const colDiscipline = findCol(['رشته', 'تخصص', 'حوزه', 'discipline']);
  const colEmail = findCol(['ایمیل', 'پست الکترونیک', 'email', 'mail']);
  const colPhone = findCol(['تلفن', 'شماره تماس', 'موبایل', 'همراه', 'phone', 'mobile', 'tel']);
  const colCapacity = findCol(['ظرفیت هفتگی', 'ظرفیت', 'ساعت کاری', 'ساعت', 'capacity', 'hours']);
  const colRole = findCol(['نقش در پروژه', 'نقش', 'projectrole', 'role']);
  const colTeam = findCol(['تیم', 'گروه', 'team']);

  if (colFullName < 0 || colJobTitle < 0) {
    return NextResponse.json(
      {
        error:
          'ستون‌های اجباری «نام کامل» و «عنوان شغلی» در ردیف اول فایل یافت نشدند. می‌توانید از فایل نمونه اکسل استفاده کنید.',
      },
      { status: 400 }
    );
  }

  const dataRows = nonEmptyRows.slice(1, MAX_IMPORT_ROWS + 1);
  const truncated = nonEmptyRows.length - 1 > MAX_IMPORT_ROWS;
  const now = new Date().toISOString();

  const summary = await mutateDatabase((db) => {
    const canManageRoles = projectId
      ? hasProjectPermission(db, access.user.id, projectId, 'manage_roles')
      : false;
    const projectTeams = projectId ? db.teams.filter((t) => t.projectId === projectId) : [];

    let createdCount = 0;
    let updatedCount = 0;
    let addedToProjectCount = 0;
    let skippedCount = 0;
    const errors: string[] = [];

    if (truncated) {
      errors.push(`فقط ${MAX_IMPORT_ROWS} ردیف اول پردازش شد.`);
    }

    const userByEmail = new Map<string, (typeof db.users)[number]>();
    const userByNameJob = new Map<string, (typeof db.users)[number]>();
    for (const u of db.users) {
      if (u.email && !u.email.endsWith('@jointwork.local')) {
        userByEmail.set(u.email.trim().toLowerCase(), u);
      }
      userByNameJob.set(`${normalizeTextKey(u.fullName)}|${normalizeTextKey(u.jobTitle)}`, u);
    }

    for (const row of dataRows) {
      const cell = (idx: number) => (idx >= 0 ? String(row.cells[idx] ?? '').trim() : '');
      const fullName = cell(colFullName).slice(0, 120);
      const jobTitle = cell(colJobTitle).slice(0, 120);

      if (!fullName || !jobTitle) {
        skippedCount += 1;
        errors.push(`ردیف ${row.rowNumber}: نام کامل یا عنوان شغلی خالی است.`);
        continue;
      }

      const rawEmail = cell(colEmail).toLowerCase().slice(0, 160);
      const emailValid = !rawEmail || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail);
      const email = emailValid ? rawEmail : '';
      if (rawEmail && !emailValid) {
        errors.push(`ردیف ${row.rowNumber}: فرمت ایمیل «${rawEmail}» نامعتبر بود و نادیده گرفته شد.`);
      }

      const phone = toEnglishDigits(cell(colPhone)).slice(0, 40);
      const primaryDiscipline = parseDiscipline(cell(colDiscipline));
      const weeklyCapacityHours = parseCapacity(cell(colCapacity));
      const requestedRole = parseProjectRole(cell(colRole));
      const teamLabel = normalizeTextKey(cell(colTeam));

      const nameJobKey = `${normalizeTextKey(fullName)}|${normalizeTextKey(jobTitle)}`;
      let user =
        (email ? userByEmail.get(email) : undefined) ?? userByNameJob.get(nameJobKey);

      if (user) {
        const canEditTarget =
          user.id === access.user.id ||
          user.createdByUserId === access.user.id ||
          (projectId &&
            db.memberships.some((m) => m.projectId === projectId && m.userId === user!.id));
        if (canEditTarget) {
          user.fullName = fullName;
          user.jobTitle = jobTitle;
          if (email && !user.passwordHash) user.email = email;
          if (phone) user.phone = phone;
          user.primaryDiscipline = primaryDiscipline;
          user.weeklyCapacityHours = weeklyCapacityHours;
          updatedCount += 1;
        }
      } else {
        const initials = fullName
          .split(/\s+/)
          .slice(0, 2)
          .map((p) => p[0] || '')
          .join('');
        const id = `usr_${crypto.randomUUID().slice(0, 12)}`;
        const created = {
          id,
          fullName,
          jobTitle,
          email: email || `${id}@jointwork.local`,
          phone,
          avatarInitials: initials || 'ک',
          avatarColor: AVATAR_COLORS[db.users.length % AVATAR_COLORS.length],
          primaryDiscipline,
          weeklyCapacityHours,
          createdByUserId: access.user.id,
          createdAt: now,
        };
        db.users.push(created);
        if (email) userByEmail.set(email, created);
        userByNameJob.set(nameJobKey, created);
        user = created;
        createdCount += 1;
      }

      if (addToProject && projectId && user) {
        const existingMem = db.memberships.find(
          (m) => m.projectId === projectId && m.userId === user!.id
        );
        if (!existingMem) {
          const matchedTeam =
            (teamLabel
              ? projectTeams.find((t) => normalizeTextKey(t.name).includes(teamLabel))
              : undefined) ||
            projectTeams.find(
              (t) => getTeamParty(t) === 'contractor' && t.discipline === primaryDiscipline
            ) ||
            projectTeams[0];
          const allowedRoles = rolesForParty(getTeamParty(matchedTeam));
          let role: ProjectRole = allowedRoles.includes(requestedRole)
            ? requestedRole
            : allowedRoles.includes('team_member')
              ? 'team_member'
              : allowedRoles[0];
          if (role === 'project_manager' && !canManageRoles) {
            role = allowedRoles.includes('team_member') ? 'team_member' : allowedRoles[0];
          }
          if (isPortalRole(role) && !matchedTeam) {
            continue;
          }
          db.memberships.push({
            id: `mem_${crypto.randomUUID().slice(0, 12)}`,
            projectId,
            userId: user.id,
            teamId: matchedTeam?.id || '',
            projectRole: role,
            positionTitle: jobTitle,
          });
          addedToProjectCount += 1;
        }
      }
    }

    if (projectId && (createdCount > 0 || addedToProjectCount > 0)) {
      db.auditEvents.unshift({
        id: `aud_${Date.now()}_imp`,
        projectId,
        actorId: access.user.id,
        actorLabel: access.user.fullName,
        eventType: 'role_updated',
        title: 'ورود گروهی افراد از فایل اکسل',
        referenceLabel: file.name || 'Excel',
        beforeValue: '',
        afterValue: `${createdCount} کاربر جدید، ${addedToProjectCount} افزوده به پروژه`,
        createdAt: now,
      });
    }

    return {
      createdCount,
      updatedCount,
      addedToProjectCount,
      skippedCount,
      errors: errors.slice(0, 10),
    };
  });

  return NextResponse.json(summary);
}
