'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Users,
  UserPlus,
  Search,
  Trash2,
  Pencil,
  Save,
  CheckCircle2,
  ShieldCheck,
  Building2,
  Clock,
  Award,
  X,
  Plus,
  FileSpreadsheet,
} from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { TeamExcelImportModal } from '@/components/TeamExcelImportModal';
import {
  PageHeader,
  ProjectSubNav,
  EmptyState,
  PermissionDenied,
} from '@/components/ui/JointworkPrimitives';
import { toPersianDigits } from '@/lib/jalali';
import { PROJECT_ROLE_LABELS } from '@/lib/rbac';
import type { DisciplineKey, ProjectMembership, ProjectRole, User } from '@/lib/types';

const DISCIPLINE_LABELS: Record<DisciplineKey, string> = {
  architecture: 'معماری',
  civil: 'سازه و عمران',
  mep: 'تأسیسات مکانیکی',
  electrical: 'تأسیسات برقی',
};

const DISCIPLINES: DisciplineKey[] = ['architecture', 'civil', 'mep', 'electrical'];
import { getTeamParty, rolesForParty, positionsForTeam } from '@/lib/projectOrganization';

export default function ProjectTeamPage() {
  const params = useParams();
  const projectId = String(params?.id || '');
  const { state, refresh, showToast, can, apiFetch } = useJointwork();

  const [searchQuery, setSearchQuery] = useState('');
  const [disciplineFilter, setDisciplineFilter] = useState<string>('all');
  const [pendingRoleByUser, setPendingRoleByUser] = useState<Record<string, ProjectRole>>({});
  const [pendingTeamByUser, setPendingTeamByUser] = useState<Record<string, string>>({});
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<{ projectId: string; userId: string; membershipId: string; fullName: string } | null>(null);
  const [removingMember, setRemovingMember] = useState(false);
  const [removeError, setRemoveError] = useState('');
  const removeDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!removeTarget) return;
    const dialog = removeDialog.current;
    if (!dialog) return;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, [removeTarget]);

  // Shared add/edit person modal
  const [newPersonOpen, setNewPersonOpen] = useState(false);
  const [excelImportOpen, setExcelImportOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<{
    userId: string;
    membershipId: string;
    teamId: string;
    projectRole: ProjectRole;
  } | null>(null);
  const [newFullName, setNewFullName] = useState('');
  const [newJobTitle, setNewJobTitle] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newDiscipline, setNewDiscipline] = useState<DisciplineKey>('architecture');
  const [newCapacity, setNewCapacity] = useState(40);
  const [newProjectRole, setNewProjectRole] = useState<ProjectRole>('team_member');
  const [newTeamId, setNewTeamId] = useState('');
  const [creatingPerson, setCreatingPerson] = useState(false);

  const project = useMemo(
    () => state?.projects.find((p) => p.id === projectId),
    [state, projectId]
  );

  const projectTeams = useMemo(
    () => state?.teams.filter((t) => t.projectId === projectId) ?? [],
    [state, projectId]
  );

  const memberships = useMemo(
    () => state?.memberships.filter((m) => m.projectId === projectId) ?? [],
    [state, projectId]
  );

  const memberUserIds = useMemo(
    () => new Set(memberships.map((m) => m.userId)),
    [memberships]
  );

  const projectTasks = useMemo(
    () => state?.tasks.filter((t) => t.projectId === projectId) ?? [],
    [state, projectId]
  );

  const skillByUser = useMemo(() => {
    const map = new Map<string, number>();
    for (const a of state?.skillAssessments ?? []) {
      const prev = map.get(a.userId) ?? 0;
      if (a.overallScore > prev) map.set(a.userId, a.overallScore);
    }
    return map;
  }, [state]);

  const projectMemberDetails = useMemo(() => {
    if (!state) return [];
    return memberships
      .map((m) => {
        const user = state.users.find((u) => u.id === m.userId);
        if (!user) return null;
        const team = projectTeams.find((t) => t.id === m.teamId);
        const taskCount = projectTasks.filter((t) => t.assigneeId === user.id).length;
        const skill = skillByUser.get(user.id) ?? null;
        return { membership: m, user, team, taskCount, skill };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [state, memberships, projectTeams, projectTasks, skillByUser]);

  const filteredBankUsers = useMemo(() => {
    if (!state) return [];
    const q = searchQuery.trim().toLowerCase();
    return state.users.filter((u) => {
      if (disciplineFilter !== 'all' && u.primaryDiscipline !== disciplineFilter) return false;
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.jobTitle.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q)
      );
    });
  }, [state, searchQuery, disciplineFilter]);

  if (!state) return null;
  if (!project) {
    return (
      <PermissionDenied message="این پروژه یافت نشد یا نقش شما دسترسی مشاهده آن را ندارد." />
    );
  }

  const teamRoles = (id: string) => rolesForParty(getTeamParty(projectTeams.find(t => t.id === id)));
  const roleForTeam = (id: string, requested: ProjectRole): ProjectRole => {
    const allowed = teamRoles(id);
    return allowed.includes(requested) ? requested : allowed.includes('team_member') ? 'team_member' : allowed[0];
  };
  const canManageMembers = can(projectId, 'manage_members');

  const totalWeeklyCapacity = projectMemberDetails.reduce(
    (sum, item) => sum + item.user.weeklyCapacityHours,
    0
  );
  const availableBankCount = state.users.filter((u) => !memberUserIds.has(u.id)).length;

  const getDefaultTeamForUser = (discipline: DisciplineKey) => {
    return (
      projectTeams.find((t) => getTeamParty(t) === 'contractor' && t.discipline === discipline)?.id ||
      projectTeams[0]?.id ||
      ''
    );
  };

  const editedMembership = editingMember ? memberships.find(m =>
    m.id === editingMember.membershipId && m.userId === editingMember.userId
  ) : undefined;
  const modalRole = editingMember && editingMember.teamId === newTeamId && editingMember.projectRole === newProjectRole
    ? newProjectRole
    : roleForTeam(newTeamId, newProjectRole);
  const allowedModalRoles = teamRoles(newTeamId);
  const modalRoles = allowedModalRoles.includes(modalRole) ? allowedModalRoles : [modalRole, ...allowedModalRoles];

  function openPersonModal(member?: { user: User; membership: ProjectMembership }) {
    if (creatingPerson) return;
    const user = member?.user;
    const discipline = user?.primaryDiscipline ?? 'architecture';
    setEditingMember(member ? {
      userId: member.user.id,
      membershipId: member.membership.id,
      teamId: member.membership.teamId,
      projectRole: member.membership.projectRole,
    } : null);
    setNewFullName(user?.fullName ?? '');
    setNewJobTitle(user?.jobTitle ?? '');
    setNewEmail(user?.email ?? '');
    setNewPhone(user?.phone ?? '');
    setNewDiscipline(discipline);
    setNewCapacity(user?.weeklyCapacityHours ?? 40);
    setNewProjectRole(member?.membership.projectRole ?? 'team_member');
    setNewTeamId(member?.membership.teamId ?? getDefaultTeamForUser(discipline));
    setNewPersonOpen(true);
  }

  function closePersonModal() {
    if (creatingPerson) return;
    setNewPersonOpen(false);
    setEditingMember(null);
  }

  const handleUpsertMembership = async (
    userId: string,
    projectRole: ProjectRole,
    teamId: string,
    isAdding: boolean
  ) => {
    setBusyUserId(userId);
    try {
      const res = await apiFetch('/api/teams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_membership',
          projectId,
          userId,
          projectRole,
          teamId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'خطا در به‌روزرسانی عضویت پروژه', 'error');
        return;
      }
      await refresh();
      showToast(
        isAdding
          ? 'فرد انتخاب‌شده از بانک افراد به تیم پروژه اضافه شد.'
          : 'نقش و تیم عضو پروژه به‌روزرسانی شد.'
      );
    } finally {
      setBusyUserId(null);
    }
  };

  function closeRemoveConfirmation() {
    if (removingMember) return;
    setRemoveTarget(null);
    setRemoveError('');
  }

  const handleRemoveMembership = async () => {
    if (!removeTarget || removingMember) return;
    const { userId, membershipId, fullName } = removeTarget;
    if (removeTarget.projectId !== projectId || !canManageMembers || project.managerId === userId ||
      !memberships.some(m => m.id === membershipId && m.userId === userId)) {
      setRemoveError('عضویت یا دسترسی این فرد تغییر کرده است. پنجره را ببندید و دوباره بررسی کنید.');
      return;
    }
    setRemovingMember(true);
    setRemoveError('');
    setBusyUserId(userId);
    try {
      const res = await apiFetch('/api/teams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'remove_membership',
          projectId,
          userId,
          membershipId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRemoveError(data.error || 'خطا در حذف عضو از پروژه');
        return;
      }
      setRemoveTarget(null);
      await refresh();
      showToast(`${fullName} از این پروژه حذف شد (اطلاعات او در بانک افراد سازمان حفظ می‌شود).`, 'info');
    } catch (error) {
      setRemoveError(error instanceof Error ? error.message : 'خطا در حذف عضو از پروژه');
    } finally {
      setRemovingMember(false);
      setBusyUserId(null);
    }
  };

  const handleSavePerson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingPerson) return;
    if (!newFullName.trim() || !newJobTitle.trim()) {
      showToast('نام کامل و عنوان شغلی الزامی است.', 'error');
      return;
    }
    if (editingMember && !editedMembership) {
      showToast('این فرد دیگر عضو پروژه نیست.', 'error');
      return;
    }
    const teamId = editingMember ? newTeamId : newTeamId || getDefaultTeamForUser(newDiscipline);
    const role = roleForTeam(teamId, newProjectRole);
    const updateMembership = !editingMember || editingMember.teamId !== teamId || editingMember.projectRole !== newProjectRole;
    setCreatingPerson(true);
    try {
      const res = await apiFetch('/api/teams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert_user',
          projectId,
          userId: editingMember?.userId,
          membershipId: editingMember?.membershipId,
          fullName: newFullName.trim(),
          jobTitle: newJobTitle.trim(),
          email: newEmail.trim(),
          phone: newPhone.trim(),
          primaryDiscipline: newDiscipline,
          weeklyCapacityHours: newCapacity,
          projectRole: updateMembership ? role : undefined,
          positionTitle: editingMember ? undefined : newJobTitle.trim(),
          teamId: updateMembership ? teamId : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'خطا در ذخیره اطلاعات فرد', 'error');
        return;
      }
      setNewPersonOpen(false);
      setEditingMember(null);
      await refresh();
      showToast(editingMember ? 'اطلاعات عضو پروژه به‌روزرسانی شد.' : 'فرد جدید در بانک افراد سازمان ثبت و بلافاصله به این پروژه اضافه شد.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'خطا در ذخیره اطلاعات فرد', 'error');
    } finally {
      setCreatingPerson(false);
    }
  };

  return (
    <div data-testid="project-team-page">
      <PageHeader
        title={`تیم و اعضای پروژه — ${project.title}`}
        subtitle="اعضای تیم، نقش و ظرفیت هفتگی آن‌ها را مدیریت کنید."
        actions={
          <>
            {canManageMembers && (
              <>
                <button
                  type="button"
                  data-testid="open-new-person-modal"
                  onClick={() => openPersonModal()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs sm:text-sm font-medium hover:bg-[#0A6261]"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>افزودن فرد جدید</span>
                </button>
                <button
                  type="button"
                  data-testid="open-excel-import-modal"
                  onClick={() => setExcelImportOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#99DDD6] bg-[#E6F6F3] text-[#0B5D56] text-xs sm:text-sm font-medium hover:bg-[#d2f0ea]"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>ورود با اکسل</span>
                </button>
              </>
            )}
            <Link
              href={`/teams?projectId=${projectId}`}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Building2 className="w-4 h-4 text-[#0E7C7B]" />
              <span>بانک افراد</span>
            </Link>
          </>
        }
      />

      <ProjectSubNav projectId={projectId} />

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] text-slate-500">اعضای فعال این پروژه</div>
          <div className="text-xl font-bold text-[#0F2537] mt-1 tabular-nums">
            {toPersianDigits(projectMemberDetails.length)} نفر
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] text-slate-500">تیم‌های تخصصی پروژه</div>
          <div className="text-xl font-bold text-[#0E7C7B] mt-1 tabular-nums">
            {toPersianDigits(projectTeams.length)} تیم
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] text-slate-500">ظرفیت کل هفتگی تیم</div>
          <div className="text-xl font-bold text-[#0F2537] mt-1 tabular-nums">
            {toPersianDigits(totalWeeklyCapacity)} ساعت
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] text-slate-500">آمادهٔ تخصیص در بانک افراد</div>
          <div className="text-xl font-bold text-slate-700 mt-1 tabular-nums">
            {toPersianDigits(availableBankCount)} نفر
          </div>
        </div>
      </div>

      {/* Main Split Workspace: Current Project Members + Organization People Bank */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Current Project Members (7 cols) */}
        <section
          aria-label="اعضای فعلی پروژه"
          data-testid="project-current-members"
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#0E7C7B]" />
              <h2 className="text-sm font-bold text-[#0F2537]">
                اعضای تخصیص‌یافته به این پروژه ({toPersianDigits(projectMemberDetails.length)})
              </h2>
            </div>
            <Link
              href={`/projects/${projectId}/tasks`}
              className="text-xs font-medium text-[#0E7C7B] hover:underline"
            >
              مرحله بعد: فازها و کارها
            </Link>
          </div>

          {projectMemberDetails.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="هنوز عضوی به این پروژه اضافه نشده است"
                description="از ستون «بانک افراد سازمان» افراد مورد نیاز را با یک کلیک به پروژه اضافه کنید."
              />
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {projectMemberDetails.map(({ membership, user, taskCount, skill }) => {
                const isPrimaryManager = user.id === project.managerId;
                const isBusy = busyUserId === user.id;
                return (
                  <div
                    key={membership.id}
                    data-testid={`project-member-row-${user.id}`}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-10 h-10 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                        style={{ backgroundColor: user.avatarColor }}
                      >
                        {user.avatarInitials}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-[#0F2537] truncate">
                            {user.fullName}
                          </span>
                          {isPrimaryManager && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E6F6F3] text-[#0D7A72] text-[10px] font-semibold">
                              <ShieldCheck className="w-3 h-3" />
                              مدیر اصلی پروژه
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                          <span>{user.jobTitle}</span>
                          <span>·</span>
                          <span>{DISCIPLINE_LABELS[user.primaryDiscipline]}</span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {toPersianDigits(user.weeklyCapacityHours)} ساعت/هفته
                          </span>
                          {skill !== null && (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-0.5 text-[#0E7C7B] font-semibold">
                                <Award className="w-3 h-3" />
                                مهارت {toPersianDigits(skill)}
                              </span>
                            </>
                          )}
                          <span>·</span>
                          <span>{toPersianDigits(taskCount)} کار</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      <select
                        aria-label={`نقش ${user.fullName} در پروژه`}
                        disabled={!canManageMembers || isBusy}
                        value={membership.projectRole}
                        onChange={(e) =>
                          void handleUpsertMembership(
                            user.id,
                            e.target.value as ProjectRole,
                            membership.teamId,
                            false
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-[#0F2537] disabled:bg-slate-50"
                      >
                        {teamRoles(membership.teamId).map((r) => (
                          <option key={r} value={r}>
                            {PROJECT_ROLE_LABELS[r]}
                          </option>
                        ))}
                      </select>

                      {projectTeams.length > 0 && (
                        <select
                          aria-label={`تیم تخصصی ${user.fullName}`}
                          disabled={!canManageMembers || isBusy}
                          value={membership.teamId}
                          onChange={(e) =>
                            void handleUpsertMembership(
                              user.id,
                              roleForTeam(e.target.value, membership.projectRole),
                              e.target.value,
                              false
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 disabled:bg-slate-50 max-w-[140px]"
                        >
                          {projectTeams.filter(t => teamRoles(t.id).includes(membership.projectRole)).map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      )}

                      {canManageMembers && (<div dir="rtl" className="flex shrink-0 items-center gap-2">
                        <button type="button" disabled={isBusy}
                          title={`ویرایش ${user.fullName}`} aria-label={`ویرایش ${user.fullName}`}
                          data-testid={`edit-project-member-${user.id}`}
                          onClick={() => openPersonModal({ user, membership })}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-[#0E7C7B] hover:border-[#0E7C7B]/40 hover:bg-teal-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors">
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={isPrimaryManager || isBusy}
                          title={
                            isPrimaryManager
                              ? 'مدیر اصلی پروژه قابل حذف نیست'
                              : `حذف ${user.fullName} از این پروژه`
                          }
                          aria-label={`حذف ${user.fullName} از پروژه`}
                          onClick={() => {
                            setRemoveError('');
                            setRemoveTarget({ projectId, userId: user.id, membershipId: membership.id, fullName: user.fullName });
                          }}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Organization People Bank Picker (5 cols) */}
        <section
          aria-label="بانک افراد سازمان"
          data-testid="organization-people-bank"
          className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/70">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#0F2537]">بانک افراد سازمان</h2>
              <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                {toPersianDigits(state.users.length)} نفر در بانک
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-1">
              افراد سازمان را جستجو کنید و با نقش دلخواه به این پروژه اضافه نمایید.
            </p>

            {/* Search + Discipline Filter */}
            <div className="mt-3 space-y-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                <input
                  type="text"
                  aria-label="جستجو در بانک افراد سازمان"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجوی نام، سمت یا ایمیل..."
                  className="w-full pr-9 pl-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-[#0F2537] focus:outline-none focus:border-[#0E7C7B]"
                />
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setDisciplineFilter('all')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                    disciplineFilter === 'all'
                      ? 'bg-[#0F2537] text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  همه رشته‌ها
                </button>
                {DISCIPLINES.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDisciplineFilter(d)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      disciplineFilter === d
                        ? 'bg-[#0E7C7B] text-white'
                        : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {DISCIPLINE_LABELS[d]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
            {filteredBankUsers.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                فردی با این جستجو در بانک افراد یافت نشد.
              </div>
            ) : (
              filteredBankUsers.map((u) => {
                const isMember = memberUserIds.has(u.id);

                const selectedTeam =
                  pendingTeamByUser[u.id] || getDefaultTeamForUser(u.primaryDiscipline);
                const selectedRole = roleForTeam(selectedTeam, pendingRoleByUser[u.id] || 'team_member');
                const skill = skillByUser.get(u.id);
                const isBusy = busyUserId === u.id;

                return (
                  <div
                    key={u.id}
                    data-testid={`bank-user-card-${u.id}`}
                    className="p-3.5 space-y-2.5 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="w-8 h-8 rounded-full text-white text-[11px] font-bold flex items-center justify-center shrink-0"
                          style={{ backgroundColor: u.avatarColor }}
                        >
                          {u.avatarInitials}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#0F2537] truncate">
                            {u.fullName}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {u.jobTitle} · {DISCIPLINE_LABELS[u.primaryDiscipline]}
                          </div>
                        </div>
                      </div>

                      {isMember ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[11px] font-semibold shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          عضو پروژه
                        </span>
                      ) : skill !== undefined ? (
                        <span className="text-[11px] font-semibold text-[#0E7C7B] shrink-0">
                          امتیاز {toPersianDigits(skill)}
                        </span>
                      ) : null}
                    </div>

                    {!isMember && canManageMembers && (
                      <div className="flex items-center gap-2 pt-1">
                        <select
                          aria-label={`انتخاب نقش برای ${u.fullName}`}
                          value={selectedRole}
                          onChange={(e) =>
                            setPendingRoleByUser((prev) => ({
                              ...prev,
                              [u.id]: e.target.value as ProjectRole,
                            }))
                          }
                          className="flex-1 px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] text-[#0F2537]"
                        >
                          {teamRoles(selectedTeam).map((r) => (
                            <option key={r} value={r}>
                              {PROJECT_ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                        {projectTeams.length > 0 && (
                          <select
                            aria-label={`انتخاب تیم برای ${u.fullName}`}
                            value={selectedTeam}
                            onChange={(e) =>
                              setPendingTeamByUser((prev) => ({
                                ...prev,
                                [u.id]: e.target.value,
                              }))
                            }
                            className="flex-1 px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] text-slate-700"
                          >
                            {projectTeams.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          data-testid={`add-bank-user-${u.id}`}
                          onClick={() =>
                            void handleUpsertMembership(u.id, selectedRole, selectedTeam, true)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0E7C7B] text-white text-[11px] font-semibold hover:bg-[#0A6261] disabled:opacity-60 shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>افزودن</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {removeTarget && <dialog ref={removeDialog} role="alertdialog" aria-modal="true"
        aria-labelledby="remove-member-title" aria-describedby="remove-member-description" data-testid="remove-member-confirmation"
        onCancel={event => { event.preventDefault(); closeRemoveConfirmation(); }}
        onClick={event => { if (event.target === event.currentTarget) closeRemoveConfirmation(); }}
        className="m-auto w-[min(94vw,25rem)] rounded-xl border border-slate-200 bg-white p-0 text-[#0F2537] shadow-2xl backdrop:bg-slate-900/50">
        <div className="p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-600">
              <Trash2 className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="remove-member-title" className="text-base font-bold">حذف عضو از پروژه</h2>
              <p id="remove-member-description" className="mt-1 text-sm leading-relaxed text-slate-600">
                آیا از حذف «{removeTarget.fullName}» از این پروژه مطمئن هستید؟ اطلاعات فرد در بانک افراد حفظ می‌شود.
              </p>
            </div>
          </div>
          {removeError && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700">{removeError}</p>}
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <button type="button" autoFocus disabled={removingMember} onClick={closeRemoveConfirmation}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">انصراف</button>
            <button type="button" disabled={removingMember} onClick={() => void handleRemoveMembership()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              data-testid="confirm-remove-project-member">
              <Trash2 className="size-4" aria-hidden="true" />{removingMember ? 'در حال حذف...' : 'بله، حذف شود'}
            </button>
          </div>
        </div>
      </dialog>}

      {/* Shared modal for adding a person or editing an existing project member */}
      {newPersonOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={closePersonModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-person-modal-title"
            data-testid="new-person-modal"
            data-mode={editingMember ? 'edit' : 'add'}
            className="w-full max-w-lg max-h-[90dvh] bg-white rounded-xl border border-slate-200 shadow-2xl overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 id="new-person-modal-title" className="text-sm font-bold text-[#0F2537]">
                  {editingMember ? 'ویرایش عضو پروژه' : 'تعریف فرد جدید در بانک افراد و افزودن به پروژه'}
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {editingMember ? `اطلاعات فرد در بانک افراد و عضویت او در «${project.title}» به‌روزرسانی می‌شود.` : `این فرد در بانک افراد سازمان ذخیره شده و هم‌زمان به «${project.title}» اضافه می‌شود.`}
                </p>
              </div>
              <button
                type="button"
                aria-label="بستن پنجره"
                onClick={closePersonModal} disabled={creatingPerson}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePerson} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="np-name" className="block text-xs font-semibold text-[#0F2537] mb-1">
                    نام و نام خانوادگی *
                  </label>
                  <input
                    id="np-name"
                    type="text"
                    required
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    placeholder="مثلاً: مهندس علی کریمی"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-[#0E7C7B]"
                  />
                </div>
                <div>
                  <label htmlFor="np-job" className="block text-xs font-semibold text-[#0F2537] mb-1">
                    عنوان شغلی / تخصص *
                  </label>
                  <input
                    id="np-job"
                    type="text"
                    required
                    list="team-positions" value={newJobTitle}
                    onChange={(e) => setNewJobTitle(e.target.value)}
                    placeholder="مثلاً: مهندس ناظر سازه"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-[#0E7C7B]"
                  />
                </div>
                <div>
                  <label htmlFor="np-discipline" className="block text-xs font-semibold text-[#0F2537] mb-1">
                    رشته تخصصی
                  </label>
                  <select
                    id="np-discipline"
                    value={newDiscipline}
                    onChange={(e) => {
                      const d = e.target.value as DisciplineKey;
                      setNewDiscipline(d);
                      if (!editingMember) setNewTeamId(getDefaultTeamForUser(d));
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                  >
                    {DISCIPLINES.map((d) => (
                      <option key={d} value={d}>
                        {DISCIPLINE_LABELS[d]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="np-capacity" className="block text-xs font-semibold text-[#0F2537] mb-1">
                    ظرفیت هفتگی (ساعت)
                  </label>
                  <input
                    id="np-capacity"
                    type="number"
                    min={8}
                    max={80}
                    value={newCapacity}
                    onChange={(e) => setNewCapacity(Number(e.target.value) || 40)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <datalist id="team-positions">{positionsForTeam(projectTeams.find(t => t.id === newTeamId)).map(p => <option value={p} key={p}/>)}</datalist>
                  <label htmlFor="np-role" className="block text-xs font-semibold text-[#0F2537] mb-1">
                    نقش در این پروژه
                  </label>
                  <select
                    id="np-role"
                    value={modalRole}
                    onChange={(e) => setNewProjectRole(e.target.value as ProjectRole)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                  >
                    {modalRoles.map((r) => (
                      <option key={r} value={r}>
                        {PROJECT_ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="np-team" className="block text-xs font-semibold text-[#0F2537] mb-1">
                    تیم تخصصی در پروژه
                  </label>
                  <select
                    id="np-team"
                    value={newTeamId}
                    onChange={(e) => {
                      const teamId = e.target.value;
                      setNewTeamId(teamId);
                      setNewProjectRole(roleForTeam(teamId, newProjectRole));
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs"
                  >
                    {!projectTeams.some(t => t.id === newTeamId) && <option value={newTeamId}>{newTeamId ? 'تیم قبلی' : 'بدون تیم'}</option>}
                    {projectTeams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="np-email" className="block text-xs font-semibold text-[#0F2537] mb-1">
                    ایمیل (اختیاری)
                  </label>
                  <input
                    id="np-email"
                    type="email"
                    dir="ltr"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="name@company.ir"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="np-phone" className="block text-xs font-semibold text-[#0F2537] mb-1">
                    شماره تماس (اختیاری)
                  </label>
                  <input
                    id="np-phone"
                    type="text"
                    dir="ltr"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="0912..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={closePersonModal} disabled={creatingPerson}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={creatingPerson}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-xs font-semibold hover:bg-[#0A6261] disabled:opacity-60"
                >
                  {editingMember ? <Save className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                  <span>{creatingPerson ? 'در حال ذخیره...' : editingMember ? 'ذخیره تغییرات' : 'ثبت در بانک و افزودن به پروژه'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <TeamExcelImportModal
        open={excelImportOpen}
        onClose={() => setExcelImportOpen(false)}
        projectId={projectId}
        projectTitle={project.title}
      />
    </div>
  );
}
