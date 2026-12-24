import {
  CatchballThread,
  GoalApproval,
  Initiative,
  KpiMetric,
  SafeQmsRole,
  StrategicGoal,
} from '../types/safeqms';
import {
  blockerMatchesScope,
  cbCanAct,
  cbCanRead,
  cbTurn,
  goalById,
  kpiById,
  xm4ScopeIncludes,
} from './syncEngine';

export type CatchballOverviewBucket =
  | 'awaiting_you'
  | 'awaiting_counterpart'
  | 'aligned_pending_approval'
  | 'closed_approved';

export type CatchballLifecycleStage =
  | 'proposal'
  | 'alignment'
  | 'formal_approval'
  | 'approved'
  | 'closed_other';

export interface CatchballActionPermissions {
  canRead: boolean;
  inActiveScope: boolean;
  canSend: boolean;
  canAlign: boolean;
  canCounter: boolean;
  canChanges: boolean;
  canApproval: boolean;
  canComment: boolean;
  hasPrimaryResponseTurn: boolean;
}

export interface CatchballThreadViewModel {
  thread: CatchballThread;
  goal: StrategicGoal | undefined;
  kpi: KpiMetric | undefined;
  linkedApproval: GoalApproval | undefined;
  turnRole: string | null;
  bucket: CatchballOverviewBucket;
  lifecycleStage: CatchballLifecycleStage;
  isAlignedNotApproved: boolean;
  isPendingFormalApproval: boolean;
  isFormallyApproved: boolean;
  /** Only populated when `thread.proposal.due` actually exists on the real record (never fabricated). */
  realDeadline: string | null;
  permissions: CatchballActionPermissions;
}

export interface CatchballOverviewGroups {
  awaiting_you: CatchballThreadViewModel[];
  awaiting_counterpart: CatchballThreadViewModel[];
  aligned_pending_approval: CatchballThreadViewModel[];
  closed_approved: CatchballThreadViewModel[];
  allVisible: CatchballThreadViewModel[];
  excludedByScopeCount: number;
  counts: {
    awaiting_you: number;
    awaiting_counterpart: number;
    aligned_pending_approval: number;
    closed_approved: number;
    totalVisible: number;
  };
}

export interface CatchballViewContext {
  activeRole: SafeQmsRole;
  scope: string;
  goals: StrategicGoal[];
  initiatives: Initiative[];
  kpis: KpiMetric[];
  approvals: GoalApproval[];
}

export function isCatchballInActiveScope(
  thread: CatchballThread,
  goal: StrategicGoal | undefined,
  scope: string,
  goals: StrategicGoal[],
  activeRole: SafeQmsRole
): boolean {
  if (!scope || scope === 'Organization') return true;
  if (thread.recipientScope && thread.recipientScope.trim()) {
    return blockerMatchesScope(thread.recipientScope, scope);
  }
  if (goal) {
    if (blockerMatchesScope(goal.level, scope)) return true;
    if (xm4ScopeIncludes(goals, goal, scope, activeRole)) return true;
  }
  return false;
}

export function findLinkedCatchballApproval(
  thread: CatchballThread,
  approvals: GoalApproval[]
): GoalApproval | undefined {
  // Prefer an exact catchballId match (pending first, then latest resolved)
  const exactMatches = approvals.filter((a) => a.catchballId === thread.id);
  const exactPending = exactMatches.find((a) => a.status === 'Pending');
  if (exactPending) return exactPending;
  if (exactMatches.length > 0) return exactMatches[exactMatches.length - 1];

  // Fallback to an active pending approval on the same goal if Catchball is awaiting formal approval
  if (thread.status === 'Pending approval' || thread.status === 'Aligned') {
    const goalPending = approvals.find((a) => a.goal === thread.goal && a.status === 'Pending');
    if (goalPending) return goalPending;
  }

  if (thread.status === 'Approved') {
    const goalApproved = approvals
      .filter((a) => a.goal === thread.goal && a.status === 'Approved')
      .slice(-1)[0];
    if (goalApproved) return goalApproved;
  }

  return undefined;
}

export function deriveCatchballLifecycleStage(
  thread: CatchballThread,
  linkedApproval: GoalApproval | undefined
): CatchballLifecycleStage {
  if (thread.status === 'Approved') return 'approved';
  if (thread.status === 'Rejected' || thread.status === 'Cancelled') return 'closed_other';
  if (thread.status === 'Pending approval' || linkedApproval?.status === 'Pending') {
    return 'formal_approval';
  }
  if (thread.status === 'Aligned') return 'alignment';
  if (thread.status === 'Draft') return 'proposal';
  return 'alignment';
}

/**
 * Pure read-only view model built strictly from existing CatchballThread, StrategicGoal,
 * KpiMetric, GoalApproval, and syncEngine RBAC functions (`cbCanRead`, `cbCanAct`, `cbTurn`).
 * Never mutates state, invents fields, or bypasses existing authorization gates.
 */
export function buildCatchballThreadViewModel(
  thread: CatchballThread,
  ctx: CatchballViewContext
): CatchballThreadViewModel {
  const goal = goalById(ctx.goals, thread.goal);
  const kpi = goal?.kpi ? kpiById(ctx.kpis, goal.kpi) : undefined;
  const linkedApproval = findLinkedCatchballApproval(thread, ctx.approvals);
  const canRead = cbCanRead(thread, ctx.goals, ctx.activeRole);
  const inActiveScope = isCatchballInActiveScope(thread, goal, ctx.scope, ctx.goals, ctx.activeRole);

  const canSend = canRead && cbCanAct(thread, 'send', ctx.activeRole, ctx.goals, ctx.initiatives);
  const canAlign = canRead && cbCanAct(thread, 'align', ctx.activeRole, ctx.goals, ctx.initiatives);
  const canCounter = canRead && cbCanAct(thread, 'counter', ctx.activeRole, ctx.goals, ctx.initiatives);
  const canChanges = canRead && cbCanAct(thread, 'changes', ctx.activeRole, ctx.goals, ctx.initiatives);
  const canApproval = canRead && cbCanAct(thread, 'approval', ctx.activeRole, ctx.goals, ctx.initiatives);
  const canComment = canRead && cbCanAct(thread, 'comment', ctx.activeRole, ctx.goals, ctx.initiatives);

  const turnRole = cbTurn(thread);
  const hasPrimaryResponseTurn =
    ctx.activeRole !== 'Auditor' &&
    inActiveScope &&
    (canAlign || canCounter || canChanges || canSend);

  const isFormallyApproved = thread.status === 'Approved';
  const isPendingFormalApproval = thread.status === 'Pending approval';
  const isAlignedNotApproved = thread.status === 'Aligned';

  let bucket: CatchballOverviewBucket;
  if (thread.status === 'Approved' || thread.status === 'Rejected' || thread.status === 'Cancelled') {
    bucket = 'closed_approved';
  } else if (thread.status === 'Aligned' || thread.status === 'Pending approval') {
    bucket = 'aligned_pending_approval';
  } else if (hasPrimaryResponseTurn) {
    bucket = 'awaiting_you';
  } else {
    bucket = 'awaiting_counterpart';
  }

  const realDeadlineRaw = typeof thread.proposal?.due === 'string' ? thread.proposal.due.trim() : '';

  return {
    thread,
    goal,
    kpi,
    linkedApproval,
    turnRole,
    bucket,
    lifecycleStage: deriveCatchballLifecycleStage(thread, linkedApproval),
    isAlignedNotApproved,
    isPendingFormalApproval,
    isFormallyApproved,
    realDeadline: realDeadlineRaw || null,
    permissions: {
      canRead,
      inActiveScope,
      canSend,
      canAlign,
      canCounter,
      canChanges,
      canApproval,
      canComment,
      hasPrimaryResponseTurn,
    },
  };
}

function compareCatchballThreads(a: CatchballThreadViewModel, b: CatchballThreadViewModel): number {
  const dateA = a.thread.updatedDate || a.thread.createdDate || '';
  const dateB = b.thread.updatedDate || b.thread.createdDate || '';
  if (dateA !== dateB) return dateB.localeCompare(dateA);
  return a.thread.id.localeCompare(b.thread.id);
}

/**
 * Groups readable Catchball threads into the 4 actionable overview buckets for the active role & scope.
 * Never counts unreadable or out-of-scope threads inside "Awaiting your response".
 */
export function groupCatchballThreadsForOverview(
  catchballs: CatchballThread[],
  ctx: CatchballViewContext
): CatchballOverviewGroups {
  const readable = catchballs
    .map((thread) => buildCatchballThreadViewModel(thread, ctx))
    .filter((vm) => vm.permissions.canRead);

  const inScope = readable.filter((vm) => vm.permissions.inActiveScope);
  const excludedByScopeCount = readable.length - inScope.length;

  const awaiting_you: CatchballThreadViewModel[] = [];
  const awaiting_counterpart: CatchballThreadViewModel[] = [];
  const aligned_pending_approval: CatchballThreadViewModel[] = [];
  const closed_approved: CatchballThreadViewModel[] = [];

  for (const vm of inScope) {
    if (vm.bucket === 'awaiting_you') awaiting_you.push(vm);
    else if (vm.bucket === 'awaiting_counterpart') awaiting_counterpart.push(vm);
    else if (vm.bucket === 'aligned_pending_approval') aligned_pending_approval.push(vm);
    else closed_approved.push(vm);
  }

  awaiting_you.sort(compareCatchballThreads);
  awaiting_counterpart.sort(compareCatchballThreads);
  aligned_pending_approval.sort(compareCatchballThreads);
  closed_approved.sort(compareCatchballThreads);

  return {
    awaiting_you,
    awaiting_counterpart,
    aligned_pending_approval,
    closed_approved,
    allVisible: [...awaiting_you, ...awaiting_counterpart, ...aligned_pending_approval, ...closed_approved],
    excludedByScopeCount,
    counts: {
      awaiting_you: awaiting_you.length,
      awaiting_counterpart: awaiting_counterpart.length,
      aligned_pending_approval: aligned_pending_approval.length,
      closed_approved: closed_approved.length,
      totalVisible: inScope.length,
    },
  };
}
