'use client';

import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useJointwork } from '@/components/JointworkProvider';
import { ErrorBanner, PageHeader, PermissionDenied, ProjectSubNav } from '@/components/ui/JointworkPrimitives';
import { PROJECT_PARTIES } from '@/lib/projectOrganization';
import { ChartViewPicker, type ChartView } from '@/components/PeopleBank';
import { ProjectOrganizationViews } from '@/components/ProjectOrganizationViews';

export default function OrganizationPage() {
  const projectId = String(useParams().id);
  const { state, getProject, getUser, can, apiFetch, refresh } = useJointwork();
  const [view, setView] = useState<ChartView>('tree');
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
      <PageHeader title="چارت سازمانی پروژه" subtitle={project.title} />
      <ProjectSubNav projectId={projectId} />
      <ChartViewPicker view={view} onChange={setView} />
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
          <button type="submit" disabled={busy} style={{ fontFamily: 'Tahoma, "Segoe UI", sans-serif' }}
            className="self-end min-h-10 rounded-lg bg-[#0E7C7B] px-4 py-2 text-[0.8rem] font-normal text-white hover:bg-[#0A6261] disabled:opacity-50">
            {busy ? 'در حال ذخیره...' : 'ذخیره تیم'}
          </button>
        </form>
      </details>}
      <ProjectOrganizationViews key={projectId} view={view} teams={teams} memberships={memberships}
        managerName={getUser(project.managerId)?.fullName || 'مدیر پروژه'} />
    </div>
  );
}
