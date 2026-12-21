import type { CSSProperties } from 'react';
import type { PeopleBankPosition, User } from '@/lib/types';
import { PeopleTree } from './PeopleTree';
import styles from './PeopleBankChart.module.css';

type Row = { id: string; name: string; position: PeopleBankPosition };
export type Unit = { name: string; rows: Row[] };

const upperUnits = [
  { group: 'کارفرما', label: 'تیم مدیریت کارفرما', tone: 'teal' },
  { group: 'مشاوران', label: 'مشاور طراحی', tone: 'blue' },
  { group: 'پیمانکار اصلی', label: 'پیمانکار اصلی', tone: 'slate' },
  { group: 'مشاوران', label: 'مشاور نظارت', tone: 'violet' },
] as const;

const accents = ['blue', 'slate', 'teal', 'amber', 'violet'] as const;
type Tone = (typeof accents)[number];

export function peopleBankSearchKey(text: string) {
  return text.normalize('NFKC').toLowerCase()
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[\s\u200c\u200d]+/g, '');
}

function Branch({ title, units, tone = 'slate' }: { title: string; units: Unit[]; tone?: Tone }) {
  return (
    <section className={styles.branch} data-tone={tone} aria-label={title}>
      <h3 className={styles.heading}>{title}</h3>
      {units.map(unit => (
        <div key={unit.name}>
          {unit.name !== title && <h4 className={styles.unitHeading}>{unit.name}</h4>}
          <ul className={styles.rows} aria-label={unit.name}>
            {unit.rows.map(row => (
              <li key={row.id}>
                <span>{row.position.title || 'سمت ثبت نشده'}</span>
                <strong dir="auto">{row.name}</strong>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function Lead({ unit, manager = false }: { unit: Unit; manager?: boolean }) {
  return (
    <section className={manager ? styles.manager : styles.lead}>
      <h3>{unit.name}</h3>
      <ul>
        {unit.rows.map(row => (
          <li key={row.id}>
            {!manager && <span>{row.position.title} · </span>}
            <strong dir="auto">{row.name}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}

function UnitsPanel({ title, units }: { title: string; units: Unit[] }) {
  return (
    <section className={styles.panel}>
      <h3>{title}</h3>
      <div className={styles.panelGrid}>
        {units.map((unit, index) => (
          <Branch key={unit.name} title={unit.name} units={[unit]} tone={accents[index % accents.length]} />
        ))}
      </div>
    </section>
  );
}

export function PeopleBankChart({ people, query, tree }: { people: User[]; query: string; tree: boolean }) {
  const term = peopleBankSearchKey(query);
  const groups = new Map<string, { name: string; units: Map<string, Unit> }>();
  for (const person of people) {
    const positions = person.peopleBankPositions?.length ? person.peopleBankPositions : [{
      title: person.jobTitle, group: '', unit: '', duties: '', outcome: '',
    }];

    positions.forEach((position, index) => {
      if (!peopleBankSearchKey([person.fullName, position.title, position.unit, position.group].join(' ')).includes(term)) return;
      const groupName = position.group.trim() || 'افراد بدون گروه';
      const unitName = position.unit.trim() || 'افراد بدون واحد';
      const groupKey = peopleBankSearchKey(groupName);
      const unitKey = peopleBankSearchKey(unitName);
      const group = groups.get(groupKey) ?? { name: groupName, units: new Map<string, Unit>() };
      const unit = group.units.get(unitKey) ?? { name: unitName, rows: [] };
      unit.rows.push({ id: `${person.id}-${index}`, name: person.fullName, position });
      group.units.set(unitKey, unit);
      groups.set(groupKey, group);
    });
  }

  if (!groups.size) return <p className="py-3 text-sm text-slate-600">{people.length ? 'فردی پیدا نشد.' : 'هنوز مخاطبی ثبت نشده است.'}</p>;

  function takeGroup(name: string) {
    const key = peopleBankSearchKey(name);
    const group = groups.get(key);
    groups.delete(key);
    return [...(group?.units.values() ?? [])];
  }

  function takeUnit(groupName: string, unitName: string) {
    const group = groups.get(peopleBankSearchKey(groupName));
    const key = peopleBankSearchKey(unitName);
    const unit = group?.units.get(key);
    group?.units.delete(key);
    return unit;
  }

  const employer = takeUnit('کارفرما', 'کارفرما و نمایندهٔ مجاز');
  const manager = takeUnit('پیمانکار اصلی', 'مدیر پروژهٔ پیمانکار');
  const upper: { title: string; units: Unit[]; tone: Tone; group: string }[] = upperUnits.flatMap(({ group, label, tone }) => {
    const unit = takeUnit(group, label);
    return unit ? [{ title: unit.name, units: [unit], tone, group }] : [];
  });
  const external = takeGroup('مراجع، بازرسی و بهره‌برداری');
  if (external.length) upper.push({ title: 'مراجع، بازرسی و بهره‌برداری', units: external, tone: 'violet', group: 'مراجع، بازرسی و بهره‌برداری' });

  const siteLead = takeUnit('اجرای کارگاه', 'مدیر اجرا و سرپرست کارگاه');
  const siteUnits = takeGroup('اجرای کارگاه');
  if (siteLead) siteUnits.unshift(siteLead);
  const technicalUnits = takeGroup('فنی و پشتیبانی پیمانکار');
  const otherGroups = [...groups.values()].filter(group => group.units.size > 0);
  if (tree) {
    return (
      <PeopleTree
        employer={employer}
        management={upper.find(branch => branch.group === 'کارفرما')?.units[0]}
        consultants={upper.filter(branch => branch.group === 'مشاوران')
          .flatMap(branch => branch.units)}
        contractor={upper.find(branch => branch.group === 'پیمانکار اصلی')?.units[0]}
        manager={manager}
        site={siteUnits}
        technical={technicalUnits}
        external={external}
        others={otherGroups.map(group => ({ title: group.name, units: [...group.units.values()] }))}
      />
    );
  }
  const connectContractor = upper.length === 5 && !!manager;

  return (
    <div className={styles.chart} aria-label="نمای چارت سازمانی بانک افراد">
      <div className={styles.canvas}>
        {employer && <Lead unit={employer} />}
        {!!upper.length && (
          <div className={styles.upper} data-linked={!!employer} style={{ '--branch-count': upper.length } as CSSProperties}>
            {upper.map(branch => (
              <div key={branch.title} className={styles.upperSlot} data-continues={branch.group === 'پیمانکار اصلی' && connectContractor}>
                <Branch {...branch} />
                {branch.group === 'پیمانکار اصلی' && connectContractor && <span className={styles.extension} aria-hidden="true" />}
              </div>
            ))}
          </div>
        )}
        {manager && <Lead unit={manager} manager />}
        {(!!siteUnits.length || !!technicalUnits.length) && (
          <div className={styles.lower} data-linked={!!manager} data-split={!!siteUnits.length && !!technicalUnits.length}>
            {!!siteUnits.length && <UnitsPanel title="اجرای کارگاه" units={siteUnits} />}
            {!!technicalUnits.length && <UnitsPanel title="واحدهای فنی و پشتیبانی پیمانکار" units={technicalUnits} />}
          </div>
        )}
        {otherGroups.map(group => (
          <UnitsPanel key={group.name} title={group.name} units={[...group.units.values()]} />
        ))}
      </div>
    </div>
  );
}
