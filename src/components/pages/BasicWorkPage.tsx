import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Info,
  Loader2,
  Plus,
  ShieldAlert,
} from 'lucide-react';
import { formatPeriodLabel } from '../../domain/reportingPeriod';
import { useLanguage } from '../../context/LanguageContext';
import {
  InjectedHierarchyData,
  InjectedHierarchyPulseCard,
  useWorkspace,
} from '../../context/WorkspaceDataContext';
import {
  BasicGoalContextItem,
  BasicWorkItem,
  buildBasicGoalContext,
  buildBasicWorkItems,
} from '../../domain/basicWorkView';
import { isInjectedHierarchyDataActive } from '../../domain/hierarchyDevFlag';
import {
  buildOrgHierarchyIndex,
  canWriteUnitTask,
  getUnitBreadcrumb,
  isOrgWideRole,
} from '../../domain/orgHierarchy';

function statusTextClass(tone: BasicWorkItem['statusTone']): string {
  switch (tone) {
    case 'overdue':
      return 'text-rose-700 dark:text-rose-400 font-semibold';
    case 'escalated':
      return 'text-amber-700 dark:text-amber-400 font-semibold';
    case 'active':
      return 'text-teal-700 dark:text-teal-300 font-medium';
    default:
      return 'text-[var(--muted)] font-medium';
  }
}

function goalToneClass(tone: BasicGoalContextItem['statusTone']): string {
  switch (tone) {
    case 'ok':
      return 'text-emerald-700 dark:text-emerald-400 font-semibold';
    case 'warn':
      return 'text-amber-700 dark:text-amber-400 font-semibold';
    case 'bad':
      return 'text-rose-700 dark:text-rose-400 font-semibold';
    default:
      return 'text-[var(--muted)] font-medium';
  }
}

const HierarchyBasicWorkView: React.FC<{ data: InjectedHierarchyData }> = ({ data }) => {
  const { t, tStatus } = useLanguage();
  const { activeRole, enabledModules, navigate } = useWorkspace();
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [failedTaskIds, setFailedTaskIds] = useState<Record<string, boolean>>({});
  const [completedNoticeState, setCompletedNoticeState] = useState<{
    uid: string;
    title: string;
  } | null>(null);
  const [openedPulseState, setOpenedPulseState] = useState<{
    uid: string;
    card: InjectedHierarchyPulseCard;
  } | null>(null);
  const completedDetailsRef = useRef<HTMLDetailsElement | null>(null);
  const pulseDetailRef = useRef<HTMLDivElement | null>(null);

  const completedNotice =
    completedNoticeState && completedNoticeState.uid === data.memberUid ? completedNoticeState : null;
  const openedPulseCard =
    openedPulseState && openedPulseState.uid === data.memberUid ? openedPulseState.card : null;

  useEffect(() => {
    if (!openedPulseCard) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpenedPulseState(null);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [openedPulseCard]);

  const openCompletedTasksSection = () => {
    if (completedDetailsRef.current) {
      completedDetailsRef.current.open = true;
      completedDetailsRef.current.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const index = useMemo(() => buildOrgHierarchyIndex(data.units), [data.units]);
  const principal = useMemo(
    () => ({
      uid: data.memberUid,
      role: activeRole,
      assignedUnitIds: data.assignedUnitIds,
    }),
    [data.memberUid, activeRole, data.assignedUnitIds]
  );

  const assignedBreadcrumbs = useMemo(
    () =>
      data.assignedUnitIds
        .map((id) => getUnitBreadcrumb(index, id))
        .filter((label): label is string => Boolean(label)),
    [data.assignedUnitIds, index]
  );

  const hasZeroAssignment = !isOrgWideRole(activeRole) && data.assignedUnitIds.length === 0;
  const canCreatePulseCard = !hasZeroAssignment && enabledModules.dailyBoard && activeRole !== 'Auditor';

  const myOpenTasks = useMemo(
    () => data.tasks.filter((tk) => tk.status !== 'Done' && canWriteUnitTask(index, principal, tk)),
    [data.tasks, index, principal]
  );
  const colleagueOpenTasks = useMemo(
    () => data.tasks.filter((tk) => tk.status !== 'Done' && !canWriteUnitTask(index, principal, tk)),
    [data.tasks, index, principal]
  );
  const doneTasks = useMemo(
    () => data.tasks.filter((tk) => tk.status === 'Done'),
    [data.tasks]
  );
  const openPulseCards = useMemo(
    () => (enabledModules.dailyBoard ? data.pulseCards.filter((pc) => pc.status !== 'Done') : []),
    [data.pulseCards, enabledModules.dailyBoard]
  );

  const handleCompleteTask = async (taskId: string, taskTitle: string) => {
    if (busyTaskId) return;
    setBusyTaskId(taskId);
    setFailedTaskIds((prev) => {
      if (!prev[taskId]) return prev;
      const next = { ...prev };
      delete next[taskId];
      return next;
    });
    try {
      const ok = await data.completeOwnTask(taskId);
      if (ok) {
        setCompletedNoticeState({ uid: data.memberUid, title: taskTitle });
      } else {
        setFailedTaskIds((prev) => ({ ...prev, [taskId]: true }));
      }
    } finally {
      setBusyTaskId(null);
    }
  };

  if (hasZeroAssignment) {
    return (
      <div className="max-w-4xl space-y-6" data-testid="basic-work-zero-assignment">
        <div className="border-b border-[var(--border)] pb-5 space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)]">
            {t('My Work', 'Mitt arbete')}
          </h1>
          <p className="text-sm text-[var(--muted)]" data-testid="basic-work-breadcrumbs">
            {t('No assigned department', 'Ingen tilldelad avdelning')}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center space-y-2">
          <ShieldAlert className="w-7 h-7 mx-auto text-amber-600 dark:text-amber-400" />
          <p className="text-sm font-semibold text-[var(--ink)]">
            {t('No department assigned yet', 'Ingen tilldelad avdelning ännu')}
          </p>
          <p className="text-xs text-[var(--muted)]">
            {t(
              'Without an assigned department you have no access to tasks, pulse cards, or goals.',
              'Utan tilldelad avdelning har du ingen åtkomst till uppgifter, pulskort eller mål.'
            )}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl space-y-8" data-testid="basic-work-hierarchy-view">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)]">
            {t('My Work', 'Mitt arbete')}
          </h1>
          <p className="text-sm text-[var(--muted)]" data-testid="basic-work-breadcrumbs">
            {assignedBreadcrumbs.length > 0
              ? assignedBreadcrumbs.join(' · ')
              : t('Group (all plants)', 'Koncern (alla anläggningar)')}
          </p>
        </div>

        {canCreatePulseCard && (
          <button
            type="button"
            onClick={() => navigate('daily', 'new')}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
            <span>{t('New pulse card', 'Nytt pulskort')}</span>
          </button>
        )}
      </div>

      {/* Section 1: Att göra nu — ONLY own actionable tasks and relevant pulse cards */}
      <section aria-labelledby="basic-todo-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 id="basic-todo-heading" className="text-base font-semibold tracking-tight text-[var(--ink)]">
              {t('To do now', 'Att göra nu')}
            </h2>
            <p className="text-xs text-[var(--muted)]">
              {t(
                'Your own open tasks and pulse cards for your department.',
                'Dina egna öppna uppgifter och aktuella pulskort för din avdelning.'
              )}
            </p>
          </div>
          {myOpenTasks.length + openPulseCards.length > 0 && (
            <span className="text-xs text-[var(--muted)] tabular-nums" data-testid="bw-todo-summary">
              {myOpenTasks.length}{' '}
              {t(
                myOpenTasks.length === 1 ? 'own task' : 'own tasks',
                myOpenTasks.length === 1 ? 'egen uppgift' : 'egna uppgifter'
              )}{' '}
              · {openPulseCards.length}{' '}
              {t(
                openPulseCards.length === 1 ? 'pulse card' : 'pulse cards',
                'pulskort'
              )}
            </span>
          )}
        </div>

        {completedNotice && (
          <div
            role="status"
            aria-live="polite"
            data-testid="bw-complete-confirmation"
            className="rounded-xl border border-emerald-600/30 bg-emerald-600/10 px-4 py-3 text-xs text-emerald-950 dark:border-emerald-400/30 dark:bg-emerald-400/10 dark:text-emerald-100 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span>
                <strong>{t('Marked as done', 'Klarmarkerad')}:</strong> {completedNotice.title}.{' '}
                {t(
                  'You can view completed tasks under Completed tasks below.',
                  'Du hittar den under Klara uppgifter nedan.'
                )}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {doneTasks.length > 0 && (
                <button
                  type="button"
                  data-testid="bw-jump-completed-btn"
                  onClick={openCompletedTasksSection}
                  className="min-h-[36px] rounded-lg border border-emerald-700/30 bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-emerald-900 dark:text-emerald-200 hover:bg-emerald-600/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 transition-colors cursor-pointer"
                >
                  {t('Show completed', 'Visa klara uppgifter')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setCompletedNoticeState(null)}
                className="min-h-[36px] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-emerald-900/80 hover:text-emerald-950 dark:text-emerald-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 shrink-0 cursor-pointer"
              >
                {t('Dismiss', 'Stäng')}
              </button>
            </div>
          </div>
        )}

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
          {myOpenTasks.length === 0 && openPulseCards.length === 0 ? (
            <div className="px-6 py-10 text-center space-y-1.5" data-testid="basic-work-empty">
              <CheckCircle2 className="w-7 h-7 mx-auto text-emerald-600 dark:text-emerald-400" />
              <p className="text-sm font-medium text-[var(--ink)]">
                {t('You have no open tasks right now', 'Du har inga egna öppna uppgifter just nu')}
              </p>
              {doneTasks.length > 0 && (
                <p className="text-xs text-[var(--muted)]">
                  {t(
                    'Completed tasks are listed under Completed tasks below.',
                    'Klara uppgifter finns samlade under Klara uppgifter nedan.'
                  )}
                </p>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border)]" data-testid="basic-work-todo-list">
              {myOpenTasks.map((tk) => {
                const crumb = getUnitBreadcrumb(index, tk.unitId);
                const isSaving = busyTaskId === tk.id;
                const hasFailed = Boolean(failedTaskIds[tk.id]);

                return (
                  <li
                    key={`task-${tk.id}`}
                    data-testid={`bw-task-row-${tk.id}`}
                    className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="text-sm font-semibold text-[var(--ink)] leading-snug">
                        {tk.title}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--muted)]">
                        <span>{t('Your task', 'Din uppgift')} · {crumb}</span>
                        <span aria-hidden="true">·</span>
                        <span>{t('Status', 'Status')}: {tStatus(tk.status)}</span>
                      </div>
                      {hasFailed && (
                        <p role="alert" className="text-xs text-rose-700 dark:text-rose-400 pt-0.5">
                          {t('Could not save right now. Please try again.', 'Kunde inte spara just nu. Försök igen.')}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        data-testid={`bw-complete-task-${tk.id}`}
                        disabled={Boolean(busyTaskId)}
                        onClick={() => void handleCompleteTask(tk.id, tk.title)}
                        className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-55 dark:bg-teal-600 dark:hover:bg-teal-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                        <span>{isSaving ? t('Saving...', 'Sparar...') : t('Mark as done', 'Klarmarkera')}</span>
                      </button>
                    </div>
                  </li>
                );
              })}

              {openPulseCards.map((pc) => {
                const crumb = getUnitBreadcrumb(index, pc.unitId);
                const isPulseOpen = openedPulseCard?.id === pc.id;
                return (
                  <li
                    key={`pulse-${pc.id}`}
                    data-testid={`bw-pulse-row-${pc.id}`}
                    className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="text-sm font-semibold text-[var(--ink)] leading-snug">
                        {pc.title}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--muted)]">
                        <span>{t('Pulse card', 'Pulskort')} · {crumb}</span>
                        <span aria-hidden="true">·</span>
                        <span>{t('Status', 'Status')}: {tStatus(pc.status)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        data-testid={`bw-open-pulse-${pc.id}`}
                        aria-expanded={isPulseOpen}
                        onClick={() => {
                          if (isPulseOpen) {
                            setOpenedPulseState(null);
                            return;
                          }
                          setOpenedPulseState({ uid: data.memberUid, card: pc });
                          navigate('daily', pc.id);
                        }}
                        className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <span>
                          {isPulseOpen
                            ? t('Close pulse card', 'Stäng pulskort')
                            : t('Open pulse card', 'Öppna pulskort')}
                        </span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-[var(--muted)]" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {openedPulseCard && (
          <div
            ref={pulseDetailRef}
            role="region"
            aria-label={t('Pulse card detail', 'Detaljvy · Pulskort')}
            data-testid="bw-pulse-detail"
            className="rounded-xl border border-teal-300 bg-teal-50/50 dark:border-teal-500/40 dark:bg-teal-950/20 px-5 py-4 flex flex-wrap items-center justify-between gap-4"
          >
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-teal-800 dark:text-teal-300">
                {t('Pulse card detail', 'Detaljvy · Pulskort')}
              </div>
              <div className="text-sm font-semibold text-[var(--ink)]">{openedPulseCard.title}</div>
              <div className="text-xs text-[var(--muted)]">
                {getUnitBreadcrumb(index, openedPulseCard.unitId)} · {t('Status', 'Status')}: {tStatus(openedPulseCard.status)}
              </div>
            </div>
            <button
              type="button"
              data-testid="bw-pulse-detail-close"
              onClick={() => setOpenedPulseState(null)}
              className="min-h-[44px] rounded-lg border border-teal-700/25 bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer"
            >
              {t('Close', 'Stäng')}
            </button>
          </div>
        )}

        {/* Secondary collapsible lists outside "Att göra nu": completed tasks & colleagues' read-only tasks */}
        {(doneTasks.length > 0 || colleagueOpenTasks.length > 0) && (
          <div className="space-y-2.5 pt-1">
            {doneTasks.length > 0 && (
              <details
                ref={completedDetailsRef}
                data-testid="bw-completed-tasks-section"
                className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/40 overflow-hidden"
              >
                <summary className="min-h-[44px] px-4 py-3 text-xs font-semibold text-[var(--ink)] cursor-pointer select-none flex items-center justify-between gap-2 list-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600">
                  <span className="inline-flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="tabular-nums">
                      {t('Completed tasks', 'Klara uppgifter')} ({doneTasks.length})
                    </span>
                  </span>
                  <span className="text-[11px] font-normal text-[var(--muted)]">
                    {t('Show / hide', 'Visa / dölj')}
                  </span>
                </summary>
                <ul
                  data-testid="bw-completed-tasks-list"
                  className="divide-y divide-[var(--border)] border-t border-[var(--border)] bg-[var(--surface)]"
                >
                  {doneTasks.map((tk) => (
                    <li
                      key={`done-${tk.id}`}
                      data-testid={`bw-done-task-row-${tk.id}`}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-medium text-[var(--muted)] line-through">
                          {tk.title}
                        </div>
                        <div className="text-[11px] text-[var(--muted)]">
                          {getUnitBreadcrumb(index, tk.unitId)}
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                        {tStatus('Done')}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {colleagueOpenTasks.length > 0 && (
              <details
                data-testid="bw-colleague-tasks-section"
                className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/40 overflow-hidden"
              >
                <summary className="min-h-[44px] px-4 py-3 text-xs font-semibold text-[var(--muted)] cursor-pointer select-none flex items-center justify-between gap-2 list-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600">
                  <span className="tabular-nums">
                    {activeRole === 'Auditor'
                      ? `${t('Open department tasks (read-only)', 'Öppna uppgifter i avdelningen (endast läsning)')} (${colleagueOpenTasks.length})`
                      : `${t('Colleagues’ open tasks in your department (read-only)', 'Kollegors öppna uppgifter i din avdelning (endast läsning)')} (${colleagueOpenTasks.length})`}
                  </span>
                  <span className="text-[11px] font-normal text-[var(--muted)]">
                    {t('Show / hide', 'Visa / dölj')}
                  </span>
                </summary>
                <ul
                  data-testid="bw-colleague-tasks-list"
                  className="divide-y divide-[var(--border)] border-t border-[var(--border)] bg-[var(--surface)]"
                >
                  {colleagueOpenTasks.map((tk) => (
                    <li
                      key={`colleague-${tk.id}`}
                      data-testid={`bw-task-row-${tk.id}`}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-medium text-[var(--ink)]">{tk.title}</div>
                        <div className="text-[11px] text-[var(--muted)]">
                          {getUnitBreadcrumb(index, tk.unitId)} · {t('Status', 'Status')}: {tStatus(tk.status)}
                        </div>
                      </div>
                      <span
                        data-testid={`bw-readonly-task-${tk.id}`}
                        className="text-[11px] text-[var(--muted)] shrink-0"
                      >
                        {activeRole === 'Auditor'
                          ? t('Read-only mode', 'Endast läsning')
                          : t('Assigned to colleague', 'Tilldelad kollega')}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </section>

      {/* Section 2: Mål för din avdelning — separated from parent goals */}
      <section aria-labelledby="basic-direct-goals-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 id="basic-direct-goals-heading" className="text-base font-semibold tracking-tight text-[var(--ink)]">
              {t('Goals for your department', 'Mål för din avdelning')}
            </h2>
            <p className="text-xs text-[var(--muted)]">
              {t('Approved goals that apply directly to your department.', 'Godkända mål som gäller för din avdelning.')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('goalskpis')}
            className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1 rounded-lg px-2 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer"
          >
            <span>{t('View all goals', 'Visa alla mål')}</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
          {data.directGoals.length === 0 ? (
            <div className="px-5 py-6 text-xs text-[var(--muted)]">
              {t('No approved department goals right now.', 'Inga godkända mål för din avdelning just nu.')}
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border)]" data-testid="bw-direct-goals">
              {data.directGoals.map((g) => (
                <li
                  key={g.id}
                  data-testid={`bw-direct-goal-${g.id}`}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="space-y-0.5">
                    <div className="text-sm font-medium text-[var(--ink)]">{g.title}</div>
                    <div className="text-xs text-[var(--muted)]">{getUnitBreadcrumb(index, g.unitId)}</div>
                  </div>
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    {t('Department goal', 'Avdelningens mål')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section aria-labelledby="basic-parent-goals-heading" className="space-y-3">
        <div>
          <h2 id="basic-parent-goals-heading" className="text-base font-semibold tracking-tight text-[var(--ink)]">
            {t('Parent goals', 'Överordnade mål')}
          </h2>
          <p className="text-xs text-[var(--muted)]">
            {t(
              'Plant and group goals that show direction and are never counted twice.',
              'Anläggnings- och koncernmål som visar riktningen och aldrig räknas två gånger.'
            )}
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
          {data.parentContextGoals.length === 0 ? (
            <div className="px-5 py-6 text-xs text-[var(--muted)]">
              {t('No parent goals.', 'Inga överordnade mål.')}
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border)]" data-testid="bw-parent-goals">
              {data.parentContextGoals.map((g) => (
                <li
                  key={g.id}
                  data-testid={`bw-parent-goal-${g.id}`}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="space-y-0.5">
                    <div className="text-sm font-medium text-[var(--ink)]">{g.title}</div>
                    <div className="text-xs text-[var(--muted)]">{getUnitBreadcrumb(index, g.unitId)}</div>
                  </div>
                  <span className="text-xs text-[var(--muted)]">
                    {t('Parent goal', 'Överordnat mål')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
};

export const BasicWorkPage: React.FC = () => {
  const { hierarchyData } = useWorkspace();
  if (isInjectedHierarchyDataActive(hierarchyData) && hierarchyData) {
    return <HierarchyBasicWorkView data={hierarchyData} />;
  }
  return <LegacyBasicWorkView />;
};

const LegacyBasicWorkView: React.FC = () => {
  const { lang, t, tScope } = useLanguage();
  const {
    activeRole,
    enabledModules,
    year,
    reportingMonth,
    goals,
    kpis,
    initiatives,
    projects,
    tasks,
    pulseCards,
    navigate,
    toggleTaskStatus,
  } = useWorkspace();

  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [failedTaskIds, setFailedTaskIds] = useState<Record<string, boolean>>({});

  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const fallbackMonthIdx = useMemo(() => new Date().getMonth(), []);
  const currentMonthIdx = reportingMonth ?? fallbackMonthIdx;
  const activePeriodLabel = useMemo(
    () => formatPeriodLabel(year || String(new Date().getFullYear()), currentMonthIdx, lang, false),
    [year, currentMonthIdx, lang]
  );

  const canCreatePulseCard = enabledModules.dailyBoard && activeRole !== 'Auditor';

  const workItems = useMemo(
    () =>
      buildBasicWorkItems({
        tasks,
        pulseCards,
        projects,
        goals,
        initiatives,
        dailyBoardEnabled: enabledModules.dailyBoard,
        today,
        lang,
      }),
    [tasks, pulseCards, projects, goals, initiatives, enabledModules.dailyBoard, today, lang]
  );

  const overdueCount = useMemo(
    () => workItems.filter((item) => item.isOverdue).length,
    [workItems]
  );

  const goalItems = useMemo(
    () =>
      buildBasicGoalContext({
        goals,
        kpis,
        initiatives,
        currentMonthIdx,
        activePlanYear: year,
        lang,
      }),
    [goals, kpis, initiatives, currentMonthIdx, year, lang]
  );

  const handleCompleteTask = async (taskId: string) => {
    if (busyTaskId) return;
    setBusyTaskId(taskId);
    setFailedTaskIds((prev) => {
      if (!prev[taskId]) return prev;
      const next = { ...prev };
      delete next[taskId];
      return next;
    });
    try {
      const ok = await toggleTaskStatus(taskId, 'Done');
      if (!ok) {
        setFailedTaskIds((prev) => ({ ...prev, [taskId]: true }));
      }
    } finally {
      setBusyTaskId(null);
    }
  };

  return (
    <div className="max-w-4xl space-y-8">
      {/* Header: plain title, honest legacy scope context, contextual New Pulse Card only when module & permissions allow */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div className="space-y-1 min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)]">
            {t('My Work', 'Mitt arbete')}
          </h1>
          <p className="text-sm text-[var(--muted)]" data-testid="basic-work-legacy-subtitle">
            {t('Shared workspace · Role-filtered view', 'Delad arbetsyta · Rollfiltrerad vy')}
          </p>
        </div>

        {canCreatePulseCard && (
          <button
            type="button"
            onClick={() => navigate('daily', 'new')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
            <span>{t('New pulse card', 'Nytt pulskort')}</span>
          </button>
        )}
      </div>

      <div
        data-testid="basicwork-unverified-scope-notice"
        className="rounded-xl border border-amber-500/35 bg-amber-500/8 px-4 py-3 text-xs text-[var(--ink)] flex items-start gap-2.5"
      >
        <Info className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="font-semibold">
            {t('Unit scope note:', 'Enhetsavgränsning:')}
          </strong>{' '}
          {t(
            'This legacy shared workspace does not yet verify individual member unit IDs. Shown items follow the workspace’s role filter rather than a verified personal department assignment.',
            'Denna delade legacy-arbetsyta saknar ännu verifierad enhets-ID-koppling per medlem. Visade poster följer arbetsytans rollfilter och utgör inte en verifierad personlig avdelningstilldelning.'
          )}
        </p>
      </div>

      {/* Section 1: Att göra nu */}
      <section aria-labelledby="basic-todo-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="basic-todo-heading" className="text-base font-semibold tracking-tight text-[var(--ink)]">
            {t('To do now', 'Att göra nu')}
          </h2>
          {workItems.length > 0 && (
            <p className="text-xs text-[var(--muted)] tabular-nums">
              {overdueCount > 0 ? (
                <>
                  <span className="font-semibold text-rose-700 dark:text-rose-400">
                    {overdueCount} {t('overdue', overdueCount === 1 ? 'försenad' : 'försenade')}
                  </span>
                  {' · '}
                </>
              ) : null}
              <span>
                {workItems.length}{' '}
                {t(
                  workItems.length === 1 ? 'open item' : 'open items',
                  workItems.length === 1 ? 'öppen punkt' : 'öppna punkter'
                )}
              </span>
            </p>
          )}
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
          {workItems.length === 0 ? (
            <div className="px-6 py-12 text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 mx-auto text-emerald-600 dark:text-emerald-400" />
              <p className="text-sm font-medium text-[var(--ink)]">
                {t('You have no open tasks right now', 'Du har inga öppna uppgifter just nu')}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {workItems.map((item) => {
                const isSaving = busyTaskId === item.id;
                const hasFailed = Boolean(failedTaskIds[item.id]);

                return (
                  <li
                    key={`${item.kind}-${item.id}`}
                    className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[var(--surface-subtle)]/50 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="text-sm font-semibold text-[var(--ink)] leading-snug">
                        {item.title}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--muted)]">
                        <span>
                          {item.kind === 'task'
                            ? `${t('Task', 'Uppgift')} · ${item.contextLabel}`
                            : item.contextLabel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {item.due
                            ? item.isOverdue
                              ? `${t('Due', 'Skulle varit klar')} ${item.due}`
                              : `${t('Due', 'Klar senast')} ${item.due}`
                            : t('No due date', 'Inget slutdatum')}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={statusTextClass(item.statusTone)}>
                          {t('Status', 'Status')}: {item.statusText}
                        </span>
                      </div>
                      {hasFailed && (
                        <p role="alert" className="text-xs text-rose-700 dark:text-rose-400 pt-0.5">
                          {t(
                            'Could not save right now. Please try again.',
                            'Kunde inte spara just nu. Försök igen.'
                          )}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {item.actionKind === 'completeTask' ? (
                        <>
                          <button
                            type="button"
                            disabled={Boolean(busyTaskId)}
                            onClick={() => handleCompleteTask(item.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-55 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            {isSaving ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {isSaving
                                ? t('Saving...', 'Sparar...')
                                : t('Mark as done', 'Klarmarkera')}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => navigate('project', item.targetId)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs font-medium text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <span>{t('Open task', 'Öppna uppgift')}</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => navigate('daily', item.targetId)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <span>{t('Open pulse card', 'Öppna pulskort')}</span>
                          <ArrowUpRight className="w-3.5 h-3.5 text-[var(--muted)]" />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      {/* Section 2: Mina mål (short context for the work above) */}
      <section aria-labelledby="basic-goals-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 id="basic-goals-heading" className="text-base font-semibold tracking-tight text-[var(--ink)]">
              {t('My goals', 'Mina mål')}
            </h2>
            <p className="text-xs text-[var(--muted)]">
              {t(
                'Approved goals that your tasks contribute to.',
                'Godkända mål som ditt arbete bidrar till.'
              )}{' '}
              <span className="font-semibold text-[var(--ink)]" data-testid="basic-goals-period">
                · {t('Period', 'Period')}: {activePeriodLabel}
              </span>
            </p>
          </div>
          {goalItems.length > 0 && (
            <button
              type="button"
              onClick={() => navigate('goalskpis')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              <span>{t('View all goals', 'Visa alla mål')}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
          {goalItems.length === 0 ? (
            <div className="px-5 py-6 text-xs text-[var(--muted)]">
              {t('No approved goals assigned right now.', 'Inga godkända mål tilldelade just nu.')}
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {goalItems.map((g) => (
                <li
                  key={g.id}
                  data-testid={`basic-goal-row-${g.id}`}
                  className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-sm font-medium text-[var(--ink)] leading-snug break-words">
                      {g.title}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--muted)]">
                      <span>{tScope(g.level)}</span>
                      {g.kpiName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{g.kpiName}</span>
                        </>
                      )}
                    </div>
                    {g.comparisonDetail && (
                      <div className="text-[11px] text-amber-700 dark:text-amber-300 leading-snug">
                        {g.comparisonDetail}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 min-w-0 text-xs">
                    {!g.comparable && g.comparisonIssue && g.comparisonIssue !== 'no_kpi' ? (
                      g.target !== null && (
                        <span className="tabular-nums text-[var(--muted)]">
                          {t('Target', 'Mål')} {g.target}
                          {g.unit ? ` ${g.unit}` : ''}
                        </span>
                      )
                    ) : !g.kpiId ? (
                      g.target !== null && (
                        <span className="tabular-nums text-[var(--muted)]">
                          {t('Target', 'Mål')} {g.target}
                          {g.unit ? ` ${g.unit}` : ''}
                        </span>
                      )
                    ) : (
                      (g.actual !== null || g.target !== null) && (
                        <span className="tabular-nums text-[var(--muted)]" data-testid={`basic-goal-metrics-${g.id}`}>
                          {g.actual !== null
                            ? `${t('Actual', 'Utfall')} ${g.actual}${g.unit ? ` ${g.unit}` : ''}`
                            : t('Not measured', 'Ej mätt')}
                          {g.target !== null
                            ? ` / ${t('Target', 'Mål')} ${g.target}${g.unit ? ` ${g.unit}` : ''}`
                            : ''}
                          {g.periodLabel ? ` (${g.periodLabel})` : ''}
                        </span>
                      )
                    )}
                    <span data-testid={`basic-goal-status-${g.id}`} className={goalToneClass(g.statusTone)}>
                      {g.statusText}
                    </span>
                    {g.canReportKpi && g.reportActionLabel && (
                      <button
                        type="button"
                        onClick={() => navigate('goalskpis')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
                      >
                        <span>{g.reportActionLabel}</span>
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
};

export const BackToBasicWorkLink: React.FC = () => {
  const { t } = useLanguage();
  const { navigate } = useWorkspace();
  return (
    <button
      type="button"
      onClick={() => navigate('myfocus')}
      className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 rounded-lg px-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer"
    >
      <ArrowLeft className="w-3.5 h-3.5" />
      <span>{t('Back to My Work', 'Tillbaka till Mitt arbete')}</span>
    </button>
  );
};
