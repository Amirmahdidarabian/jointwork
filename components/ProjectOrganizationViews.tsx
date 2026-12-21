import { useId, useRef, useState } from 'react';
import { Users, X } from 'lucide-react';
import { getTeamParty, positionsForTeam, PROJECT_PARTIES, type ProjectParty } from '@/lib/projectOrganization';
import { PROJECT_ROLE_LABELS } from '@/lib/rbac';
import { toPersianDigits } from '@/lib/jalali';
import type { ProjectMembership, ProjectTeam } from '@/lib/types';
import type { ChartView } from './PeopleBank';
import { useJointwork } from './JointworkProvider';
import tree from './PeopleTree.module.css';
import chart from './PeopleBankChart.module.css';
import styles from './ProjectOrganizationViews.module.css';

type Team = ProjectTeam & { members: ProjectMembership[] };
type Party = { id: ProjectParty; label: string; teams: Team[]; members: ProjectMembership[] };
type ViewProps = {
  teams: ProjectTeam[];
  memberships: ProjectMembership[];
  managerName: string;
  view: ChartView;
};

function teamSummary(party: Party) {
  return `${toPersianDigits(party.teams.length)} واحد · ${toPersianDigits(party.members.length)} نفر`;
}

function TeamDetails({ party }: { party: Party }) {
  const { getUser } = useJointwork();
  if (!party.teams.length) return <p className="py-4 text-sm text-slate-600">واحدی برای این بخش تعریف نشده است.</p>;
  return (
    <div className={styles.units}>
      {party.teams.map(team => {
        const positions = positionsForTeam(team);
        return (
          <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-4" key={team.id}>
            <h3 className="font-bold">{team.name}</h3>
            {team.organizationName && <p className="text-xs text-slate-600">{team.organizationName}</p>}
            {team.members.length > 0 ? (
              <ul className="mt-3 space-y-2 text-sm">
                {team.members.map(member => (
                  <li key={member.id} className="flex flex-wrap justify-between gap-2">
                    <span dir="auto">{getUser(member.userId)?.fullName || 'عضو پروژه'}</span>
                    <span className="text-xs text-teal-800">{member.positionTitle || PROJECT_ROLE_LABELS[member.projectRole]}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-2 text-xs text-slate-500">هنوز فردی تعیین نشده است.</p>}
            {positions.length > 0 && (
              <details className="mt-3 text-xs text-slate-600">
                <summary className="cursor-pointer">سمت‌های قابل انتخاب</summary>
                <p className="mt-2 leading-relaxed">{positions.join('، ')}</p>
              </details>
            )}
          </article>
        );
      })}
    </div>
  );
}

function ProjectTree({ parties, managerName }: { parties: Party[]; managerName: string }) {
  const { getUser } = useJointwork();
  const [partyId, setPartyId] = useState<ProjectParty>();
  const selected = parties.find(party => party.id === partyId);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  return (
    <section className={tree.tree} aria-label="چارت درختی پروژه">
      <div className={tree.card}>
        <span className={tree.avatar} aria-hidden="true"><span className={tree.portrait} /></span>
        <span className={tree.label}>هماهنگی پروژه</span>
        <strong dir="auto">{managerName}</strong>
        <span className={tree.role}>مدیر پروژه</span>
      </div>
      <div className={styles.parties}>
        {parties.map(party => {
          const member = party.members.find(entry => entry.projectRole === 'team_lead') ?? party.members[0];
          return (
            <div key={party.id} className={styles.slot}>
              <button className={tree.card} type="button" data-color={colors[party.id]}
                aria-haspopup="dialog" onClick={() => {
                  setPartyId(party.id);
                  dialog.current?.showModal();
                  dialog.current?.scrollTo(0, 0);
                }}>
                <span className={tree.avatar} aria-hidden="true">
                  {member ? <span className={tree.portrait} /> : <Users className="text-slate-500" />}
                </span>
                <span className={tree.label}>{party.label}</span>
                {member ? <>
                  <strong dir="auto">{getUser(member.userId)?.fullName || 'عضو پروژه'}</strong>
                  <span className={tree.role}>{member.positionTitle || PROJECT_ROLE_LABELS[member.projectRole]}</span>
                </> : <span className={tree.role}>بدون عضو</span>}
                <span className={tree.count}>{teamSummary(party)}</span>
              </button>
            </div>
          );
        })}
      </div>
      <dialog ref={dialog} onClose={() => setPartyId(undefined)} aria-labelledby={heading}
        className={`${tree.dialog} ${styles.panel}`}>
        <header>
          <h3 id={heading}>{selected?.label}</h3>
          <button type="button" aria-label="بستن" onClick={() => dialog.current?.close()}><X size={20} /></button>
        </header>
        {selected && <TeamDetails party={selected} />}
      </dialog>
    </section>
  );
}

const colors = {
  owner: 'teal', designer: 'blue', supervision: 'violet', contractor: 'amber',
  inspection: 'rose', authority: 'blue', operations: 'teal',
};

export function ProjectOrganizationViews({ teams, memberships, managerName, view }: ViewProps) {
  const parties = PROJECT_PARTIES.map(party => {
    const units = teams.filter(team => getTeamParty(team) === party.id).map(team => ({
      ...team,
      members: memberships.filter(member => member.teamId === team.id).sort((a, b) =>
        Number(b.projectRole === 'team_lead') - Number(a.projectRole === 'team_lead')),
    }));
    return { ...party, teams: units, members: units.flatMap(unit => unit.members) };
  });

  if (view === 'tree') return <ProjectTree parties={parties} managerName={managerName} />;

  if (view === 'chart') return (
    <section className={chart.chart} aria-label="نمای چارت پروژه">
      <div className={chart.canvas}>
        <div className={chart.lead}><h3>هماهنگی پروژه</h3><strong dir="auto">{managerName}</strong></div>
        {parties.map(party => (
          <section className={chart.branch} key={party.id} data-tone={colors[party.id]}>
            <h3 className={chart.heading}>{party.label} · {teamSummary(party)}</h3>
            <div className="px-2 pb-2"><TeamDetails party={party} /></div>
          </section>
        ))}
      </div>
    </section>
  );

  return (
    <>
      <div className="rounded-2xl bg-[#0F2537] p-5 text-white">
        <p className="text-sm text-teal-200">هماهنگی پروژه</p>
        <h2 className="mt-1 text-lg font-bold">{managerName}</h2>
      </div>
      {parties.map(party => (
        <details key={party.id} className="rounded-xl border bg-white p-3">
          <summary className="cursor-pointer text-sm font-bold text-teal-900">{party.label} · {teamSummary(party)}</summary>
          <TeamDetails party={party} />
        </details>
      ))}
    </>
  );
}
