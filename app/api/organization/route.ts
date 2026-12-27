import { readDatabaseAsync } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';
import { requireProjectAccess } from '@/lib/auth';
import { mutateDatabase } from '@/lib/db';
import { hasProjectPermission } from '@/lib/rbac';
import { PROJECT_PARTIES, type ProjectParty } from '@/lib/projectOrganization';
import type { DisciplineKey } from '@/lib/types';
import { randomUUID } from 'node:crypto';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const party = PROJECT_PARTIES.find((item) => item.id === body?.party)?.id;
  if (!party || typeof body?.projectId !== 'string' || typeof body.name !== 'string' || !body.name.trim()) {
    return NextResponse.json({ error: 'پروژه، طرف پروژه و نام تیم را مشخص کنید.' }, { status: 400 });
  }
  const access = requireProjectAccess(req, body.projectId, 'manage_members', await readDatabaseAsync());
  if ('errorStatus' in access) return NextResponse.json({ error: access.errorMessage }, { status: access.errorStatus });
  const discipline: DisciplineKey = body.discipline === 'civil' || body.discipline === 'mep' || body.discipline === 'electrical'
    ? body.discipline : 'architecture';
  const name = body.name.trim().slice(0, 100);
  const organizationName = typeof body.organizationName === 'string' ? body.organizationName.trim().slice(0, 100) : undefined;
  const created = await mutateDatabase((db) => {
    if (!hasProjectPermission(db, access.user.id, body.projectId, 'manage_members')) return null;
    if (db.teams.some((t) => t.projectId === body.projectId && t.party === party && t.name === name &&
      (t.organizationName || '') === (organizationName || ''))) return null;
    const team = { id: `team_${randomUUID()}`, projectId: body.projectId as string, party: party as ProjectParty, name, organizationName, discipline };
    db.teams.push(team);
    return team;
  });
  return created
    ? NextResponse.json({ team: created }, { status: 201 })
    : NextResponse.json({ error: 'این تیم موجود است یا مجوز ساخت آن تغییر کرده است.' }, { status: 409 });
}
