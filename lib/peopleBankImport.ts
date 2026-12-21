import { randomUUID } from 'node:crypto';
import { hasProjectPermission, isSystemAdminUser } from './rbac';
import type { DatabaseState, DisciplineKey, PeopleBankPosition, User } from './types';
import { readXlsxFirstSheetRows } from './xlsxReader';

export interface PeopleBankRow extends PeopleBankPosition {
  fullName: string;
}

export interface PeopleBankImportPerson {
  fullName: string;
  positions: PeopleBankPosition[];
  exists: boolean;
}

export interface PeopleBankImportPreview {
  people: PeopleBankImportPerson[];
  rows: number;
  newPeople: number;
  existingPeople: number;
}

const COLUMNS = {
  fullName: ['نام فرضی', 'نام و نام خانوادگی', 'نام'],
  title: ['عنوان سمت', 'سمت', 'عنوان شغلی'],
  group: ['بخش'],
  unit: ['واحد'],
  duties: ['شرح وظایف اصلی', 'شرح وظایف'],
  outcome: ['خروجی مورد انتظار', 'خروجی اصلی'],
} as const;
const KEYS = Object.keys(COLUMNS) as (keyof PeopleBankRow)[];
const MAX_ROWS = 1000;

function comparable(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
    .replace(/[\s\u200c\u200d]+/g, '');
}

export function canImportPeopleBank(db: DatabaseState, userId: string) {
  return isSystemAdminUser(db, userId) || db.memberships.some(m =>
    m.userId === userId && hasProjectPermission(db, userId, m.projectId, 'manage_members')
  );
}

export function readPeopleBankWorkbook(buffer: Buffer): PeopleBankRow[] {
  const rows = readXlsxFirstSheetRows(buffer);
  let columns: Partial<Record<keyof PeopleBankRow, number>> | undefined;
  const result: PeopleBankRow[] = [];

  for (const row of rows) {
    if (!columns) {
      const header = row.cells.map(comparable);
      const found: Partial<Record<keyof PeopleBankRow, number>> = {};
      for (const key of KEYS) {
        const index = header.findIndex(cell => COLUMNS[key].some(label => comparable(label) === cell));
        if (index >= 0) found[key] = index;
      }
      if (found.fullName !== undefined && found.title !== undefined) columns = found;
      continue;
    }

    const mappedColumns = columns;
    const value = (key: keyof PeopleBankRow) => {
      const index = mappedColumns[key];
      return (index === undefined ? '' : row.cells[index] ?? '').trim();
    };
    const entry = {
      fullName: value('fullName'), title: value('title'), group: value('group'),
      unit: value('unit'), duties: value('duties'), outcome: value('outcome'),
    };
    if (KEYS.every(key => !entry[key])) continue;
    if (!comparable(entry.fullName) || !comparable(entry.title)) {
      throw new Error(`در ردیف ${row.rowNumber} نام و عنوان سمت باید پر باشند.`);
    }
    if (entry.fullName.length > 120 || entry.title.length > 160 || entry.unit.length > 160 ||
        entry.group.length > 160 || entry.duties.length > 2000 || entry.outcome.length > 1000) {
      throw new Error(`متن یکی از ستون‌های ردیف ${row.rowNumber} از حد مجاز بلندتر است.`);
    }
    result.push(entry);
    if (result.length > MAX_ROWS) throw new Error('هر فایل می‌تواند حداکثر ۱۰۰۰ ردیف سمت داشته باشد.');
  }

  if (!columns) throw new Error('در شیت اول، ستون‌های «نام و نام خانوادگی» و «عنوان سمت» را وارد کنید.');
  if (!result.length) throw new Error('فایل هیچ ردیف قابل ورودی ندارد.');
  return result;
}

export function previewPeopleBankImport(
  db: Pick<DatabaseState, 'users'>, actorId: string, rows: readonly PeopleBankRow[],
): PeopleBankImportPreview {
  const groups = new Map<string, PeopleBankImportPerson>();
  const actorBank = new Set(db.users
    .filter(user => user.id === actorId || user.createdByUserId === actorId)
    .map(user => comparable(user.fullName)));

  for (const { fullName, ...position } of rows) {
    const key = comparable(fullName);
    let person = groups.get(key);
    if (!person) {
      person = { fullName, positions: [], exists: actorBank.has(key) };
      groups.set(key, person);
    }
    // One profile may hold several positions. Preserve distinct assignments from the workbook.
    if (!person.positions.some(existing => KEYS.every(field =>
      field === 'fullName' || comparable(existing[field]) === comparable(position[field])
    ))) {
      person.positions.push(position);
    }
  }

  const people = Array.from(groups.values());
  const existingPeople = people.filter(person => person.exists).length;
  return { people, rows: rows.length, newPeople: people.length - existingPeople, existingPeople };
}

function primaryDiscipline(position: PeopleBankPosition): DisciplineKey {
  const label = `${position.unit} ${position.title}`;
  if (/برق|الکتریک|ارتینگ|جریان ضعیف/.test(label)) return 'electrical';
  if (/مکانیک|تأسیسات|تاسیسات|تهویه|لوله/.test(label)) return 'mep';
  if (/عمران|سازه|ژئوتکنیک|بتن|خاک/.test(label)) return 'civil';
  return 'architecture';
}

/** Called under mutateDatabase's lock so concurrent imports cannot create duplicate contacts. */
export function importPeopleBank(
  db: Pick<DatabaseState, 'users'>, actorId: string, rows: readonly PeopleBankRow[],
) {
  const preview = previewPeopleBankImport(db, actorId, rows);
  const createdAt = new Date().toISOString();
  const contacts: User[] = preview.people.filter(person => !person.exists).map(person => ({
    id: `usr_${randomUUID()}`,
    fullName: person.fullName,
    email: '',
    phone: '',
    jobTitle: person.positions[0].title,
    peopleBankPositions: person.positions,
    primaryDiscipline: primaryDiscipline(person.positions[0]),
    avatarInitials: person.fullName.split(/\s+/).slice(0, 2).map(part => part[0]).join(''),
    avatarColor: '#0E7C7B',
    weeklyCapacityHours: 40,
    createdByUserId: actorId,
    createdAt,
  }));

  db.users.push(...contacts);
  return { rows: preview.rows, created: contacts.length, skipped: preview.existingPeople };
}
