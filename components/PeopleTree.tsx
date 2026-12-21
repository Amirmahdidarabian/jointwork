import { useId, useRef, useState } from 'react';
import { BriefcaseBusiness, Building2, DraftingCompass, HardHat, Landmark, ScanEye, Users, Wrench, X } from 'lucide-react';
import { toPersianDigits } from '@/lib/jalali';
import type { Unit } from './PeopleBankChart';
import styles from './PeopleTree.module.css';

type Section = { title: string; units: Unit[] };
type TreeProps = {
  employer?: Unit;
  management?: Unit;
  consultants: Unit[];
  contractor?: Unit;
  manager?: Unit;
  site: Unit[];
  technical: Unit[];
  external: Unit[];
  others: Section[];
};

type Node = Section & {
  icon: typeof Users;
  color: string;
  role?: string;
};

function TreeCard({ node, open }: { node: Node; open: (section: Section) => void }) {
  const { title, units, color, role, icon: Icon } = node;
  const rows = units.flatMap(unit => unit.rows);
  const featured = rows.find(row => row.position.title === role) ?? rows[0];

  return (
    <button className={styles.card} type="button" data-color={color}
      aria-haspopup="dialog" onClick={() => open(node)}>
      <span className={styles.avatar} aria-hidden="true">
        <span className={styles.portrait} />
      </span>
      <span className={styles.label}>{title}</span>
      <strong dir="auto">{featured.name}</strong>
      {featured.position.title !== title && <span className={styles.role}>{featured.position.title}</span>}
      <span className={styles.count}>
        <Icon size={17} aria-hidden="true" />
        {toPersianDigits(rows.length)} سمت
      </span>
    </button>
  );
}

function MemberDialog({ section, close }: { section: Section; close: () => void }) {
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <dialog ref={element => {
      dialog.current = element;
      element?.showModal();
    }} onClose={close} aria-labelledby={heading} className={styles.dialog}>
      <header>
        <h3 id={heading}>{section.title}</h3>
        <button type="button" aria-label="بستن" onClick={() => dialog.current?.close()}><X size={20} /></button>
      </header>
      {section.units.map(unit => (
        <section key={unit.name}>
          {unit.name !== section.title && <h4>{unit.name}</h4>}
          {unit.rows.map(({ id, name, position }) => (
            <details key={id}>
              <summary><strong dir="auto">{name}</strong> · {position.title || 'بدون سمت'}</summary>
              <p>{position.duties || 'شرح وظایف ثبت نشده است.'}</p>
              {position.outcome && <p><strong>خروجی مورد انتظار </strong>{position.outcome}</p>}
            </details>
          ))}
        </section>
      ))}
    </dialog>
  );
}

export function PeopleTree({ employer, management, consultants, contractor, manager, site, technical, external, others }: TreeProps) {
  const [selected, setSelected] = useState<Section | null>(null);
  const contractorUnits = [manager, contractor].filter((unit): unit is Unit => !!unit);
  const branches = [
    {
      title: 'مدیریت و مشاوره',
      parent: management && { title: management.name, units: [management], icon: BriefcaseBusiness, color: 'rose', role: 'مدیر طرح' },
      children: consultants.map(unit => {
        const design = unit.name.includes('طراحی');
        return { title: unit.name, units: [unit], icon: design ? DraftingCompass : ScanEye,
          color: design ? 'amber' : 'rose', role: design ? 'مدیر طراحی' : 'مدیر نظارت' };
      }),
    },
    {
      title: 'پیمانکار و اجرا',
      parent: contractorUnits.length ? { title: 'پیمانکار اصلی', units: contractorUnits, icon: Building2,
        color: 'rose', role: 'مدیر پروژهٔ پیمانکار' } : undefined,
      children: [
        { title: 'اجرای کارگاه', units: site, icon: HardHat, color: 'rose', role: 'مدیر اجرا' },
        { title: 'فنی و پشتیبانی پیمانکار', units: technical, icon: Wrench, color: 'amber', role: 'مدیر دفتر فنی' },
      ].filter(child => child.units.length),
    },
  ].filter(branch => branch.parent || branch.children.length);

  const additional = external.map(unit => ({ title: unit.name, units: [unit] })).concat(others);
  return (
    <section className={styles.tree} aria-label="چارت درختی بانک افراد">
      {employer && <TreeCard node={{ title: employer.name, units: [employer], icon: Landmark,
        color: 'violet', role: 'کارفرما' }} open={setSelected} />}
      {branches.length > 0 && (
        <div className={styles.branches} data-connected={!!employer}>
          {branches.map(({ title, parent, children }) => (
            <section key={title} aria-label={title} className={styles.branch}>
              {parent && <TreeCard node={parent} open={setSelected} />}
              {children.length > 0 && (
                <div className={styles.children} data-connected={!!parent}>
                  {children.map(child => <TreeCard key={child.title} node={child} open={setSelected} />)}
                </div>
              )}
            </section>
          ))}
        </div>
      )}
      {additional.length > 0 && (
        <div className={styles.additional}>
          {additional.map(section => (
            <TreeCard key={section.title} node={{ ...section, icon: Users, color: 'teal' }} open={setSelected} />
          ))}
        </div>
      )}
      {selected && <MemberDialog section={selected} close={() => setSelected(null)} />}
    </section>
  );
}
