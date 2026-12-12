'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useJointwork } from '@/components/JointworkProvider';
import { ErrorBanner, PageHeader, PermissionDenied, ProjectSubNav } from '@/components/ui/JointworkPrimitives';
import { getTeamParty, PROJECT_PARTIES, positionsForTeam } from '@/lib/projectOrganization';
import { PROJECT_ROLE_LABELS } from '@/lib/rbac';

export default function OrganizationPage() {
  const projectId = String(useParams().id);
  const { state, getProject, getUser, can, apiFetch, refresh } = useJointwork();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!state) return null;
  const project = getProject(projectId);
  if (!project) return <PermissionDenied />;
  const canManage = can(projectId, 'manage_members');
  const teams = state.teams.filter((item) => item.projectId === projectId);
  const memberships = state.memberships.filter((item) => item.projectId === projectId);
  return (
    <div className="space-y-5">
      <PageHeader title="چارت سازمانی پروژه" subtitle={project.title} actions={canManage ?
        <Link className="rounded-lg bg-teal-800 px-4 py-2 text-sm text-white" href={`/teams/users?projectId=${projectId}`}>افزودن فرد</Link> : undefined} />
      <ProjectSubNav projectId={projectId} />
      <div className="rounded-2xl bg-[#0F2537] p-5 text-white">
        <p className="text-sm text-teal-200">هماهنگی پروژه</p>
        <h2 className="mt-1 text-lg font-bold">{getUser(project.managerId)?.fullName || 'مدیر پروژه'}</h2>
      </div>
      {error && <ErrorBanner message={error} />}
      {canManage && <details className="rounded-xl border bg-white p-4">
        <summary className="cursor-pointer font-bold">افزودن تیم یا واحد پروژه</summary>
        <form className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5" onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const fields = Object.fromEntries(new FormData(form));
          setError('');
          setBusy(true);
          try {
            const response = await apiFetch('/api/organization', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ...fields, projectId }),
            });
            if (!response.ok) throw new Error((await response.json()).error);
            form.reset();
            await refresh();
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'خطا در ایجاد تیم');
          } finally {
            setBusy(false);
          }
        }}>
          <label className="text-sm">طرف پروژه<select name="party" className="mt-1 block w-full rounded-lg border p-2">{PROJECT_PARTIES.map((party) => <option key={party.id} value={party.id}>{party.label}</option>)}</select></label>
          <label className="text-sm">نام شرکت یا مجموعه<input name="organizationName" className="mt-1 block w-full rounded-lg border p-2" /></label>
          <label className="text-sm">نام تیم<input name="name" required className="mt-1 block w-full rounded-lg border p-2" /></label>
          <label className="text-sm">رشتهٔ اصلی<select name="discipline" defaultValue="architecture" className="mt-1 block w-full rounded-lg border p-2">
            <option value="architecture">معماری</option><option value="civil">عمران</option><option value="mep">تأسیسات</option><option value="electrical">برق</option>
          </select></label>
          <button disabled={busy} className="self-end rounded-lg bg-teal-800 px-4 py-2 text-white disabled:opacity-50">ذخیرهٔ تیم</button>
        </form>
      </details>}
      {PROJECT_PARTIES.map((party) => (
        <details key={party.id} className="space-y-3 rounded-xl border bg-white p-3">
          <summary className="cursor-pointer text-sm font-bold text-teal-900">{party.label} · {teams.filter(t => getTeamParty(t) === party.id).length} واحد · {memberships.filter(m => teams.some(t => t.id === m.teamId && getTeamParty(t) === party.id)).length} نفر</summary>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {teams.filter((team) => getTeamParty(team) === party.id).map((team) => {
              const members = memberships.filter((member) => member.teamId === team.id);
              const ordered = [...members].sort((a, b) =>
                Number(b.projectRole === 'team_lead') - Number(a.projectRole === 'team_lead'));
              const positions = positionsForTeam(team);
              return <article className="rounded-xl border bg-white p-4" key={team.id}>
                <h3 className="font-bold">{team.name}</h3>
                {team.organizationName && <p className="text-xs text-slate-600">{team.organizationName}</p>}
                {members.length > 0 ? <ul className="mt-3 space-y-2 text-sm">
                  {ordered.map((member) => <li key={member.id} className="flex flex-wrap justify-between gap-2">
                    <span>{getUser(member.userId)?.fullName || 'عضو پروژه'}</span>
                    <span className="text-xs text-teal-800">{member.positionTitle || PROJECT_ROLE_LABELS[member.projectRole]}</span>
                  </li>)}
                </ul> : <p className="mt-2 text-xs text-slate-500">هنوز فردی تعیین نشده است.</p>}
                {positions.length > 0 && <details className="mt-3 text-xs text-slate-600">
                  <summary className="cursor-pointer">سمت‌های قابل انتخاب</summary>
                  <p className="mt-2 leading-relaxed">{positions.join('، ')}</p>
                </details>}
              </article>;
            })}
          </div>
        </details>
      ))}
    </div>
  );
}
