import { canExecuteTask } from './rbac';
import type {
  DatabaseState,
  DisciplineKey,
  DisciplineRubric,
  Task,
  User,
} from './types';
import { diffWorkdays, toPersianDigits } from './jalali';
import { getAccessibleProjects, PROJECT_ROLE_LABELS } from './rbac';

export function createDefaultRubrics(): DisciplineRubric[] {
  return [
    {
      discipline: 'architecture',
      title: 'معماری',
      criteria: [
        { id: 'arch_concept', label: 'طراحی کانسپت و ایده‌پردازی', weight: 1 },
        { id: 'arch_plan', label: 'پلان‌چینی و کارکرد فضایی', weight: 1 },
        { id: 'arch_facade', label: 'طراحی نما و جزئیات پوسته', weight: 1 },
        { id: 'arch_phase2', label: 'نقشه‌های اجرایی فاز دو', weight: 1 },
        { id: 'arch_codes', label: 'تسلط بر مقررات ملی ساختمان', weight: 1 },
        { id: 'arch_bim', label: 'مدل‌سازی BIM و رویت', weight: 1 },
        { id: 'arch_coord', label: 'هماهنگی بین‌رشته‌ای (سازه/تأسیسات)', weight: 1 },
        { id: 'arch_docs', label: 'مستندسازی و کیفیت شیت‌بندی', weight: 1 },
        { id: 'arch_site', label: 'شناخت اجرا و جزئیات کارگاهی', weight: 1 },
        { id: 'arch_time', label: 'مدیریت زمان و تعهد به برنامه', weight: 1 },
      ],
    },
    {
      discipline: 'civil',
      title: 'عمران و سازه',
      criteria: [
        { id: 'civ_calc', label: 'تحلیل و طراحی سازه', weight: 1 },
        { id: 'civ_detail', label: 'جزئیات اجرایی آرماتور و اتصالات', weight: 1 },
        { id: 'civ_site', label: 'نظارت کارگاهی و بتن‌ریزی', weight: 1 },
        { id: 'civ_qty', label: 'متره، برآورد و کنترل مصالح', weight: 1 },
        { id: 'civ_time', label: 'تعهد به زمان‌بندی پروژه', weight: 1 },
      ],
    },
    {
      discipline: 'mep',
      title: 'تأسیسات مکانیکی',
      criteria: [
        { id: 'mep_hvac', label: 'طراحی تهویه مطبوع و کانال‌کشی', weight: 1 },
        { id: 'mep_plumb', label: 'لوله‌کشی آب و فاضلاب', weight: 1 },
        { id: 'mep_clash', label: 'رفع تداخل با سازه و معماری', weight: 1 },
        { id: 'mep_spec', label: 'انتخاب تجهیزات و مشخصات فنی', weight: 1 },
        { id: 'mep_time', label: 'مدیریت زمان تحویل نقشه‌ها', weight: 1 },
      ],
    },
    {
      discipline: 'electrical',
      title: 'تأسیسات برقی',
      criteria: [
        { id: 'elc_panel', label: 'طراحی تابلوهای برق و بارگذاری', weight: 1 },
        { id: 'elc_light', label: 'روشنایی، نورپردازی و برق اضطراری', weight: 1 },
        { id: 'elc_weak', label: 'جریان ضعیف و اعلام حریق', weight: 1 },
        { id: 'elc_coord', label: 'هماهنگی رایزرها و مسیر سینی کابل', weight: 1 },
        { id: 'elc_time', label: 'تحویل به‌موقع مدارک اجرایی', weight: 1 },
      ],
    },
  ];
}

export function computeOverallSkillScore(
  rubric: DisciplineRubric,
  scores: Record<string, number>
): number {
  if (!rubric.criteria.length) return 0;
  let totalWeighted = 0;
  let totalWeight = 0;
  for (const c of rubric.criteria) {
    const val = Math.min(100, Math.max(0, Number(scores[c.id] ?? 0)));
    const w = c.weight > 0 ? c.weight : 1;
    totalWeighted += val * w;
    totalWeight += w;
  }
  return totalWeight > 0 ? Math.round(totalWeighted / totalWeight) : 0;
}

export interface AssigneeRecommendation {
  userId: string;
  fullName: string;
  jobTitle: string;
  projectRole: string;
  skillScore: number;
  remainingCapacityHours: number | null;
  allocatedHours: number;
  windowCapacityHours: number;
  activeTaskCount: number;
  unknownCapacity: boolean;
  isOverloaded: boolean;
  capacityStatusLabel: 'ظرفیت کافی' | 'ظرفیت محدود' | 'اضافه‌بار' | 'ظرفیت نامشخص';
  crossProjectHiddenCount: number;
  compositeScore: number;
  reason: string;
}

function overlapsRange(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

/**
 * Ranks eligible project members by discipline skills, effort, active assignments,
 * deadlines, and remaining capacity across projects.
 * Enforces viewer authorization: cross-project workload details only expose projects
 * the viewer can access; inaccessible projects contribute aggregate hours only without leaking names.
 */
export function recommendAssignees(params: {
  db: DatabaseState;
  projectId: string;
  discipline: DisciplineKey;
  startDate: string;
  endDate: string;
  estimatedHours?: number | null;
  excludeTaskId?: string;
  viewerUserId?: string;
}): AssigneeRecommendation[] {
  const { db, projectId, discipline, startDate, endDate, excludeTaskId, viewerUserId } = params;
  const requestedHours = params.estimatedHours ?? 16;

  const windowWorkdays = Math.max(1, diffWorkdays(startDate, endDate) + 1);
  const members = db.memberships.filter((m) => m.projectId === projectId && canExecuteTask(db, m.userId, projectId));
  const viewerAllowedProjects = viewerUserId
    ? new Set(getAccessibleProjects(db, viewerUserId).map((p) => p.id))
    : null;

  const recs: AssigneeRecommendation[] = [];

  for (const mem of members) {
    const user = db.users.find((u) => u.id === mem.userId);
    if (!user) continue;

    const assessment = db.skillAssessments.find(
      (a) => a.userId === user.id && a.discipline === discipline
    );
    const rubric = db.rubrics.find((r) => r.discipline === discipline);
    const skillScore = assessment
      ? assessment.overallScore
      : user.primaryDiscipline === discipline
        ? 72
        : 55;

    const windowCapacityHours = Math.max(8, Math.round((user.weeklyCapacityHours / 6) * windowWorkdays));

    // Evaluate all overlapping active tasks across projects (respecting viewer visibility)
    const overlappingTasks = db.tasks.filter(
      (t) =>
        t.assigneeId === user.id &&
        t.id !== excludeTaskId &&
        t.status !== 'completed' &&
        overlapsRange(t.startDate, t.endDate, startDate, endDate)
    );

    const visibleTasks: Task[] = [];
    let hiddenCount = 0;
    let allocatedHours = 0;
    let unknownCapacity = false;

    for (const t of overlappingTasks) {
      const canSeeProject = !viewerAllowedProjects || viewerAllowedProjects.has(t.projectId);
      if (canSeeProject) {
        visibleTasks.push(t);
      } else {
        hiddenCount += 1;
      }
      if (t.estimatedHours == null || t.estimatedHours <= 0) {
        unknownCapacity = true;
      } else {
        allocatedHours += t.estimatedHours;
      }
    }

    const remainingCapacityHours = unknownCapacity
      ? null
      : Math.round(windowCapacityHours - allocatedHours);
    const isOverloaded =
      !unknownCapacity &&
      remainingCapacityHours !== null &&
      remainingCapacityHours < requestedHours;

    let capacityStatusLabel: AssigneeRecommendation['capacityStatusLabel'] = 'ظرفیت کافی';
    if (unknownCapacity) capacityStatusLabel = 'ظرفیت نامشخص';
    else if (isOverloaded) capacityStatusLabel = 'اضافه‌بار';
    else if (remainingCapacityHours !== null && remainingCapacityHours < requestedHours * 1.5) {
      capacityStatusLabel = 'ظرفیت محدود';
    }

    const capacityScore = unknownCapacity
      ? 45
      : isOverloaded
        ? 15
        : Math.min(100, Math.round(((remainingCapacityHours ?? 0) / windowCapacityHours) * 100));

    const disciplineBonus = user.primaryDiscipline === discipline ? 12 : 0;
    const compositeScore = Math.min(
      100,
      Math.round(skillScore * 0.55 + capacityScore * 0.35 + disciplineBonus)
    );

    const parts: string[] = [];
    parts.push(
      `مهارت ${rubric?.title ?? 'تخصصی'}: ${toPersianDigits(skillScore)} از ۱۰۰`
    );
    if (unknownCapacity) {
      parts.push('ظرفیت نامشخص (برخی کارهای فعال فاقد برآورد نفرساعت هستند)');
    } else if (isOverloaded) {
      parts.push(
        `هشدار اضافه‌بار: ${toPersianDigits(allocatedHours)} ساعت تخصیص‌یافته از ${toPersianDigits(windowCapacityHours)} ساعت ظرفیت این بازه`
      );
    } else {
      parts.push(
        `ظرفیت خالی: ${toPersianDigits(Math.max(0, remainingCapacityHours ?? 0))} ساعت (${toPersianDigits(visibleTasks.length)} کار هم‌زمان قابل مشاهده)`
      );
    }
    if (hiddenCount > 0) {
      parts.push(
        `شامل ${toPersianDigits(hiddenCount)} تعهد در سایر پروژه‌ها (جزئیات محدود به سطح دسترسی)`
      );
    }

    recs.push({
      userId: user.id,
      fullName: user.fullName,
      jobTitle: user.jobTitle,
      projectRole: PROJECT_ROLE_LABELS[mem.projectRole],
      skillScore,
      remainingCapacityHours,
      allocatedHours,
      windowCapacityHours,
      activeTaskCount: overlappingTasks.length,
      unknownCapacity,
      isOverloaded,
      capacityStatusLabel,
      crossProjectHiddenCount: hiddenCount,
      compositeScore,
      reason: parts.join(' · '),
    });
  }

  return recs.sort((a, b) => b.compositeScore - a.compositeScore);
}

export interface EmployeePerformanceSummary {
  userId: string;
  totalTasks: number;
  completedTasks: number;
  onTimeTasks: number;
  delayedTasks: number;
  prerequisiteLinkedDelays: number;
  onTimeRate: number;
  deliveries: Array<{
    taskId: string;
    projectId: string;
    title: string;
    plannedEnd: string;
    actualEnd: string | null;
    status: Task['status'];
    delayWorkdays: number;
    linkedToPrerequisite: boolean;
  }>;
}

export function computeEmployeePerformance(
  db: DatabaseState,
  userId: string,
  allowedProjectIds?: Set<string>
): EmployeePerformanceSummary {
  const userTasks = db.tasks.filter(
    (t) =>
      t.assigneeId === userId &&
      (!allowedProjectIds || allowedProjectIds.has(t.projectId))
  );

  let completedTasks = 0;
  let onTimeTasks = 0;
  let delayedTasks = 0;
  let prerequisiteLinkedDelays = 0;

  const deliveries = userTasks.map((t) => {
    const isCompleted = t.status === 'completed';
    if (isCompleted) completedTasks += 1;

    const comparisonDate = t.actualEndDate || (t.status === 'overdue' ? t.endDate : null);
    let delayWorkdays = 0;
    if (t.actualEndDate && t.actualEndDate > t.baselineEndDate) {
      delayWorkdays = diffWorkdays(t.baselineEndDate, t.actualEndDate);
    } else if (t.status === 'overdue') {
      delayWorkdays = Math.max(1, diffWorkdays(t.baselineEndDate, t.endDate) || 1);
    }

    const linkedToPrerequisite = t.dependencyIds.some((depId) => {
      const pred = db.tasks.find((item) => item.id === depId);
      if (!pred) return false;
      return (
        pred.status === 'overdue' ||
        (pred.actualEndDate != null && pred.actualEndDate > pred.baselineEndDate) ||
        pred.endDate > pred.baselineEndDate
      );
    });

    if (delayWorkdays > 0) {
      delayedTasks += 1;
      if (linkedToPrerequisite) prerequisiteLinkedDelays += 1;
    } else if (isCompleted) {
      onTimeTasks += 1;
    }

    return {
      taskId: t.id,
      projectId: t.projectId,
      title: t.title,
      plannedEnd: t.baselineEndDate,
      actualEnd: comparisonDate,
      status: t.status,
      delayWorkdays,
      linkedToPrerequisite,
    };
  });

  const onTimeRate =
    completedTasks > 0 ? Math.round((onTimeTasks / completedTasks) * 100) : userTasks.length > 0 ? 85 : 100;

  return {
    userId,
    totalTasks: userTasks.length,
    completedTasks,
    onTimeTasks,
    delayedTasks,
    prerequisiteLinkedDelays,
    onTimeRate,
    deliveries,
  };
}

export interface WorkloadSummary {
  activeTaskCount: number;
  allocatedHours: number;
  weeklyCapacityHours: number;
  status: 'sufficient' | 'limited' | 'overloaded' | 'unknown';
  statusLabel: 'ظرفیت کافی' | 'ظرفیت محدود' | 'اضافه‌بار' | 'ظرفیت نامشخص';
}

export function computeWorkloadSummary(user: User, tasks: Task[]): WorkloadSummary {
  const activeTasks = tasks.filter(
    (t) => t.assigneeId === user.id && t.status !== 'completed'
  );
  let allocatedHours = 0;
  let hasUnknownEstimate = false;

  for (const t of activeTasks) {
    if (t.estimatedHours == null || t.estimatedHours <= 0) {
      hasUnknownEstimate = true;
    } else {
      allocatedHours += t.estimatedHours;
    }
  }

  const weeklyCapacityHours = user.weeklyCapacityHours || 40;

  if (hasUnknownEstimate) {
    return {
      activeTaskCount: activeTasks.length,
      allocatedHours,
      weeklyCapacityHours,
      status: 'unknown',
      statusLabel: 'ظرفیت نامشخص',
    };
  }

  if (allocatedHours > weeklyCapacityHours) {
    return {
      activeTaskCount: activeTasks.length,
      allocatedHours,
      weeklyCapacityHours,
      status: 'overloaded',
      statusLabel: 'اضافه‌بار',
    };
  }

  if (allocatedHours >= weeklyCapacityHours * 0.75) {
    return {
      activeTaskCount: activeTasks.length,
      allocatedHours,
      weeklyCapacityHours,
      status: 'limited',
      statusLabel: 'ظرفیت محدود',
    };
  }

  return {
    activeTaskCount: activeTasks.length,
    allocatedHours,
    weeklyCapacityHours,
    status: 'sufficient',
    statusLabel: 'ظرفیت کافی',
  };
}

