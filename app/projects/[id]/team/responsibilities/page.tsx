'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { Check, ChevronDown, Search, Users } from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import { ErrorBanner, PageHeader, ProjectSubNav } from '@/components/ui/JointworkPrimitives';
import { fieldsFrom, inputClass, panelClass, primaryClass, secondaryClass, useProjectEndpoint } from '@/components/design/controls';
import type { ResponsibilityRule } from '@/lib/designChangeTypes';
import { getTeamParty, PROJECT_PARTIES } from '@/lib/projectOrganization';
import { toPersianDigits } from '@/lib/jalali';
import type { ProjectTeam } from '@/lib/types';

function normalizeSearch(value: string) {
  return value.normalize('NFKD').toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\s\u200c\u064b-\u065f]/g, '');
}

function TeamPicker({ teams, membersByTeam, value, onChange, disabled, invalid }: {
  teams: ProjectTeam[];
  membersByTeam: Map<string, string[]>;
  value: string;
  onChange: (teamId: string) => void;
  disabled: boolean;
  invalid: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlighted, setHighlighted] = useState(0);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selected = teams.find(team => team.id === value);
  const term = normalizeSearch(query);
  const groups = PROJECT_PARTIES.map(party => ({
    ...party,
    teams: teams.filter(team => getTeamParty(team) === party.id && normalizeSearch([
      team.name, team.organizationName, party.label, ...(membersByTeam.get(team.id) ?? []),
    ].filter(Boolean).join(' ')).includes(term)),
  })).filter(group => group.teams.length > 0);
  const options = groups.flatMap(group => group.teams);
  const activeIndex = Math.min(highlighted, Math.max(0, options.length - 1));

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    function closeOutside(event: Event) {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
    };
  }, [open]);

  useEffect(() => {
    if (open) list.current?.querySelector(`[data-option-index="${activeIndex}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex, query]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (invalid) trigger.current?.focus();
  }, [invalid]);

  function toggle() {
    if (disabled) return;
    if (open) { setOpen(false); return; }
    setQuery('');
    const allTeams = PROJECT_PARTIES.flatMap(party => teams.filter(team => getTeamParty(team) === party.id));
    setHighlighted(Math.max(0, allTeams.findIndex(team => team.id === value)));
    setOpen(true);
  }

  function choose(teamId: string) {
    onChange(teamId);
    setOpen(false);
    trigger.current?.focus();
  }

  return <div ref={wrapper} className="relative min-w-0">
    <span id={`${listId}-label`} className="text-sm">تیم</span>
    <button ref={trigger} type="button" aria-labelledby={`${listId}-label ${listId}-value`}
      aria-haspopup="listbox" aria-expanded={open} aria-controls={listId} aria-invalid={invalid || undefined}
      disabled={disabled || !teams.length} onClick={toggle}
      onKeyDown={event => {
        if (event.key === 'ArrowDown' && !open) { event.preventDefault(); toggle(); }
      }}
      className={`flex min-h-10 w-full items-center gap-2 rounded-lg border bg-white px-3 py-2 text-start text-sm transition-colors disabled:bg-slate-50 ${invalid ? 'border-rose-500' : open ? 'border-[#0E7C7B]' : 'border-slate-300 hover:border-slate-400'}`}>
      <Users className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
      <span id={`${listId}-value`} className={`min-w-0 flex-1 truncate ${selected ? 'text-[#0F2537]' : 'text-slate-500'}`}>
        {selected?.name || (teams.length ? 'انتخاب تیم' : 'تیمی تعریف نشده است')}
      </span>
      <ChevronDown className={`size-4 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
    </button>
    {open && <div className="absolute right-0 top-full z-20 mt-1.5 w-full max-w-[30rem] rounded-xl border border-slate-200 bg-white shadow-lg">
      <div className="border-b border-slate-100 p-2">
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 focus-within:border-[#0E7C7B]">
          <Search className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
          <input ref={search} role="combobox" aria-label="جست‌وجوی تیم یا عضو تیم" aria-autocomplete="list" aria-expanded={true}
            aria-controls={listId} aria-activedescendant={options[activeIndex] ? `${listId}-option-${activeIndex}` : undefined}
            placeholder="جست‌وجوی نام تیم یا عضو…" value={query}
            onChange={event => { setQuery(event.target.value); setHighlighted(0); }}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Escape') { event.preventDefault(); setOpen(false); trigger.current?.focus(); }
              else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                setHighlighted(Math.max(0, Math.min(options.length - 1, activeIndex + (event.key === 'ArrowDown' ? 1 : -1))));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                if (options[activeIndex]) choose(options[activeIndex].id);
              }
            }}
            className="min-w-0 flex-1 bg-transparent py-2 text-xs outline-none placeholder:text-slate-400" />
        </div>
      </div>
      <div ref={list} id={listId} role="listbox" aria-label="تیم‌های پروژه" className="max-h-[min(16rem,45vh)] overflow-y-auto p-1.5">
        {groups.map(group => <div key={group.id} role="group" aria-label={group.label}>
          <div className="px-2 pt-2 pb-1 text-[0.72rem] font-semibold text-slate-500">{group.label}</div>
          {group.teams.map(team => {
            const index = options.findIndex(option => option.id === team.id);
            const members = membersByTeam.get(team.id) ?? [];
            const matchingMembers = term ? members.filter(name => normalizeSearch(name).includes(term)) : [];
            return <button key={team.id} type="button" role="option" id={`${listId}-option-${index}`} data-option-index={index}
              tabIndex={-1} aria-selected={value === team.id} onClick={() => choose(team.id)} onMouseMove={() => setHighlighted(index)}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start ${activeIndex === index ? 'bg-slate-100' : 'hover:bg-slate-50'}`}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium text-[#0F2537]">{team.name}</span>
                {(team.organizationName || matchingMembers.length > 0) && <span className="block truncate text-[0.72rem] text-slate-500">{matchingMembers.join('، ') || team.organizationName}</span>}
              </span>
              <span className="shrink-0 text-[0.72rem] text-slate-500">{toPersianDigits(members.length)} نفر</span>
              <span className="size-4 shrink-0 text-[#0E7C7B]">{value === team.id && <Check className="size-4" aria-hidden="true" />}</span>
            </button>;
          })}
        </div>)}
        {!options.length && <p role="status" className="p-4 text-center text-xs text-slate-500">تیمی با این عبارت پیدا نشد.</p>}
      </div>
    </div>}
    {invalid && <p role="alert" className="mt-1 text-xs text-rose-600">یک تیم انتخاب کنید.</p>}
  </div>;
}

export default function ResponsibilitiesPage() {
  const projectId = String(useParams().id);
  const { state, can } = useJointwork();
  const { data, busy, error, send } = useProjectEndpoint<{ rules: ResponsibilityRule[] }>('/api/design-changes', projectId);
  const teams = state?.teams.filter((team) => team.projectId === projectId) || [];
  const [teamId, setTeamId] = useState('');
  const [teamError, setTeamError] = useState(false);
  useEffect(() => {
    setTeamId('');
    setTeamError(false);
  }, [projectId]);
  const selectedTeamId = teams.some(team => team.id === teamId) ? teamId : '';
  const membersByTeam = new Map<string, string[]>();
  for (const membership of state?.memberships ?? []) {
    if (membership.projectId !== projectId) continue;
    const user = state?.users.find(item => item.id === membership.userId);
    if (user) membersByTeam.set(membership.teamId, [...(membersByTeam.get(membership.teamId) ?? []), user.fullName]);
  }
  const editable = can(projectId, 'approve_changes');
  return <div className="space-y-4">
    <PageHeader title="جدول مسئولیت پروژه" subtitle="موضوع را به تیم لازم یا مشورتی پیوند دهید." />
    <ProjectSubNav projectId={projectId} />
    {error && <ErrorBanner message={error} />}
    {editable && <form className={`${panelClass} sm:grid sm:grid-cols-2 sm:gap-3`} onSubmit={async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      if (!selectedTeamId) { setTeamError(true); return; }
      if (await send({ action: 'save_rule', ...fieldsFrom(form), teamId: selectedTeamId })) {
        form.reset();
        setTeamId('');
        setTeamError(false);
      }
    }}>
      <label className="text-sm">موضوع یا کلیدواژه<input name="keyword" required className={inputClass} placeholder="مثلاً تیغه یا مسیر لوله" /></label>
      <TeamPicker key={projectId} teams={teams} membersByTeam={membersByTeam} value={selectedTeamId}
        disabled={busy} invalid={teamError} onChange={id => { setTeamId(id); setTeamError(false); }} />
      <label className="flex gap-2 text-sm"><input name="required" type="checkbox" value="true" defaultChecked />نظر این تیم برای تصویب لازم است</label>
      <button className={primaryClass} disabled={busy}>ثبت قاعده</button>
    </form>}
    <section className={panelClass}>
      <h2 className="font-bold">قواعد ارجاع</h2>
      {!data?.rules.length && <p className="text-sm text-slate-600">قاعده‌ای برای این پروژه ثبت نشده است.</p>}
      <ul className="divide-y">{data?.rules.map((rule) => <li key={rule.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
        <span>{rule.keyword} ← {teams.find((team) => team.id === rule.teamId)?.name} · {rule.required ? 'لازم' : 'مشورتی'}</span>
        {editable && <button className={secondaryClass} disabled={busy} onClick={() => void send({ action: 'remove_rule', ruleId: rule.id })}>حذف قاعده</button>}
      </li>)}</ul>
    </section>
  </div>;
}
