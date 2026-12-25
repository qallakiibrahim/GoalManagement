import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  MessageSquareMore,
  PencilLine,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { ASSIGNED_DEPARTMENT } from '../../types/safeqms';
import { useWorkspace } from '../../context/WorkspaceDataContext';
import {
  cbCanAct,
  cbCanRead,
  cbTurn,
  detectHistoricalKpiSignals,
  goalById,
  isoShort,
  pdcaExceptionQueue,
  roleCan,
  roleVisibleGoals,
} from '../../domain/syncEngine';
import {
  buildCatchballThreadViewModel,
  CatchballOverviewBucket,
  CatchballThreadViewModel,
  groupCatchballThreadsForOverview,
} from '../../domain/catchballViewModel';
import { Card, SectionHeader, StatusBadge } from '../ui/Badge';
import { ScopeBar } from '../ui/ScopeBar';
import { BlockerBox } from '../ui/BlockerPanel';
import { HelpTip } from '../ui/HelpTip';
import { ApprovalSnapshotDiff, HistoricalApprovalMeta } from '../ui/XMatrixEditorPanel';
import { useLanguage } from '../../context/LanguageContext';

function describeCatchballNextStep(
  vm: CatchballThreadViewModel,
  t: (en: string, sv?: string) => string,
  tScope: (s: string) => string
): string {
  const { thread: c, turnRole, permissions } = vm;
  const unitLabel = tScope(c.recipientScope || vm.goal?.level || 'Department');

  if (c.status === 'Approved') {
    return t('Formally approved — goal target is authoritative.', 'Formellt godkänd — målet är fastställt.');
  }
  if (c.status === 'Rejected') {
    return t('Rejected — dialogue closed without formal approval.', 'Avslagen — dialogen är avslutad utan godkännande.');
  }
  if (c.status === 'Cancelled') {
    return t('Cancelled — dialogue closed.', 'Avbruten — dialogen är avslutad.');
  }
  if (c.status === 'Pending approval') {
    return t(
      'Submitted — awaiting formal decision in Formal Approvals (General director / QMS auditor).',
      'Inskickad — inväntar formellt beslut i Formella godkännanden (VD / Kvalitetsrevisor).'
    );
  }
  if (c.status === 'Aligned') {
    if (permissions.canApproval) {
      return t(
        'Aligned (not yet formally approved) — next step: submit for formal approval.',
        'Förankrad (ej formellt godkänd) — nästa steg: skicka för formellt godkännande.'
      );
    }
    return t(
      'Aligned (not yet formally approved) — awaiting formal approval submission.',
      'Förankrad (ej formellt godkänd) — inväntar inskickning till formellt godkännande.'
    );
  }
  if (c.status === 'Draft') {
    if (permissions.canSend) {
      return t('Your draft — review details and send proposal to counterpart.', 'Ditt utkast — granska och skicka förslaget till motpart.');
    }
    return t(`Draft — awaiting submission from ${c.origin}.`, `Utkast — väntar på att skickas av ${c.origin}.`);
  }
  if (c.status === 'Changes requested') {
    if (permissions.canSend) {
      return t('Changes requested — your turn to update and re-submit proposal.', 'Ändring begärd — din tur att uppdatera och skicka förslaget igen.');
    }
    return t(
      `Changes requested — awaiting update from ${turnRole || c.origin}.`,
      `Ändring begärd — väntar på uppdatering från ${turnRole || c.origin}.`
    );
  }
  if (c.status === 'Awaiting department') {
    if (permissions.hasPrimaryResponseTurn) {
      return t(
        `Your turn (${unitLabel}) — accept proposal to align or propose a change.`,
        `Din tur (${unitLabel}) — acceptera förslaget för förankring eller föreslå en ändring.`
      );
    }
    return t(
      `Awaiting response from Department director (${unitLabel}).`,
      `Väntar på svar från Avdelningschef (${unitLabel}).`
    );
  }
  if (c.status === 'Awaiting director') {
    if (permissions.hasPrimaryResponseTurn) {
      return t(
        'Your turn (Leadership) — accept proposal to align or propose a change.',
        'Din tur (Ledning) — acceptera förslaget för förankring eller föreslå en ändring.'
      );
    }
    return t(
      'Awaiting response from Leadership (General director / QMS auditor).',
      'Väntar på svar från ledning (VD / Kvalitetsrevisor).'
    );
  }
  return turnRole
    ? t(`Awaiting ${turnRole}.`, `Inväntar ${turnRole}.`)
    : t('Open dialogue.', 'Pågående dialog.');
}

type CatchballBucketFilter = 'all' | CatchballOverviewBucket;

export const CatchballListPage: React.FC = () => {
  const {
    catchballs,
    goals,
    initiatives,
    kpis,
    approvals,
    activeRole,
    scope,
    setScope,
    navigate,
  } = useWorkspace();
  const { t, tScope, tStatus } = useLanguage();
  const [bucketFilter, setBucketFilter] = useState<CatchballBucketFilter>('all');

  const grouped = useMemo(
    () =>
      groupCatchballThreadsForOverview(catchballs, {
        activeRole,
        scope,
        goals,
        initiatives,
        kpis,
        approvals,
      }),
    [catchballs, activeRole, scope, goals, initiatives, kpis, approvals]
  );

  const isAuditor = activeRole === 'Auditor';
  const isBasic = activeRole === 'Basic user';

  const sections: Array<{
    key: CatchballOverviewBucket;
    title: string;
    subtitle: string;
    items: CatchballThreadViewModel[];
  }> = [
    {
      key: 'awaiting_you',
      title: t('Awaiting your response', 'Väntar på ditt svar'),
      subtitle: t(
        'Threads where your current role and unit scope have the active turn.',
        'Dialoger där din nuvarande roll och enhet har aktiv tur att svara.'
      ),
      items: grouped.awaiting_you,
    },
    {
      key: 'awaiting_counterpart',
      title: t('Awaiting counterpart', 'Väntar på motpart'),
      subtitle: t(
        'Open negotiations currently waiting on the other party.',
        'Pågående förhandlingar som just nu väntar på motparten.'
      ),
      items: grouped.awaiting_counterpart,
    },
    {
      key: 'aligned_pending_approval',
      title: t('Aligned – awaiting formal approval', 'Förankrat – inväntar formellt godkännande'),
      subtitle: t(
        'Aligned ≠ Approved: operational agreement is reached, but the recorded goal does not change until formal sign-off in Approvals.',
        'Förankrad ≠ Godkänd: överenskommelse är nådd i dialog, men det officiella målet ändras först efter formellt beslut i Godkännanden.'
      ),
      items: grouped.aligned_pending_approval,
    },
    {
      key: 'closed_approved',
      title: t('Closed / approved', 'Avslutat / godkänt'),
      subtitle: t(
        'Formally approved, rejected, or cancelled Catchball dialogues.',
        'Formellt godkända, avslagna eller avbrutna Catchball-dialoger.'
      ),
      items: grouped.closed_approved,
    },
  ];

  const visibleSections =
    bucketFilter === 'all' ? sections : sections.filter((s) => s.key === bucketFilter);

  return (
    <div className="space-y-5" data-testid="catchball-list-page">
      <SectionHeader
        title={t('Catchball Bidirectional Alignment', 'Catchball – Tvåvägsförankring')}
        subtitle={t(
          'Align target levels and resources between Leadership and departments before formal ISO approval.',
          'Förankra målnivåer och resurser mellan ledning och avdelningar före formellt ISO-godkännande.'
        )}
        actions={
          roleCan(activeRole, 'goalEdit', { level: ASSIGNED_DEPARTMENT }, { goals, initiatives: [] }) && (
            <button
              type="button"
              onClick={() => navigate('catchballnew')}
              className="inline-flex items-center gap-1.5 min-h-[40px] rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('New Catchball Thread', 'Ny Catchball-tråd')}
            </button>
          )
        }
      />

      <div className="space-y-2">
        <ScopeBar />
        {grouped.excludedByScopeCount > 0 && scope !== 'Organization' && (
          <div
            data-testid="catchball-scope-notice"
            className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)] px-1"
          >
            <span>
              {t(
                `Showing ${grouped.counts.totalVisible} dialogue(s) in ${tScope(scope)} · ${grouped.excludedByScopeCount} in other units.`,
                `Visar ${grouped.counts.totalVisible} dialog(er) inom ${tScope(scope)} · ${grouped.excludedByScopeCount} i andra enheter.`
              )}
            </span>
            <button
              type="button"
              onClick={() => setScope('Organization')}
              className="font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              {t('Show all organization units', 'Visa hela organisationen')}
            </button>
          </div>
        )}
      </div>

      {isAuditor && (
        <div
          data-testid="catchball-list-readonly"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/60 px-4 py-2.5 text-xs text-[var(--muted)]"
        >
          {t(
            'Read-only Auditor mode — you can inspect all visible Catchball dialogues, statuses, and approval links without making changes.',
            'Skrivskyddat revisorsläge — du kan granska alla synliga Catchball-dialoger, statusar och godkännandekopplingar utan att ändra.'
          )}
        </div>
      )}

      {isBasic ? (
        <Card className="p-6 text-xs text-[var(--muted)]" data-testid="catchball-basic-empty">
          {t(
            'Catchball alignment dialogues are handled by Department Directors and Leadership. Approved goals are visible in Goals & KPIs.',
            'Catchball-dialoger hanteras av avdelningschefer och ledning. Godkända mål visas under Mål & KPI.'
          )}
        </Card>
      ) : (
        <>
          {/* Compact Interactive Group Filter Bar with Exact Counts */}
          <div
            data-testid="catchball-bucket-tabs"
            role="tablist"
            aria-label={t('Catchball status groups', 'Catchball-grupper')}
            className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1.5"
          >
            {(
              [
                {
                  id: 'all' as const,
                  label: t('All', 'Alla'),
                  count: grouped.counts.totalVisible,
                  testId: 'catchball-count-all',
                },
                {
                  id: 'awaiting_you' as const,
                  label: t('Awaiting your response', 'Väntar på ditt svar'),
                  count: grouped.counts.awaiting_you,
                  testId: 'catchball-count-awaiting-you',
                },
                {
                  id: 'awaiting_counterpart' as const,
                  label: t('Awaiting counterpart', 'Väntar på motpart'),
                  count: grouped.counts.awaiting_counterpart,
                  testId: 'catchball-count-awaiting-counterpart',
                },
                {
                  id: 'aligned_pending_approval' as const,
                  label: t('Aligned – pending approval', 'Förankrat – ej godkänt'),
                  count: grouped.counts.aligned_pending_approval,
                  testId: 'catchball-count-aligned-pending',
                },
                {
                  id: 'closed_approved' as const,
                  label: t('Closed / approved', 'Avslutat / godkänt'),
                  count: grouped.counts.closed_approved,
                  testId: 'catchball-count-closed-approved',
                },
              ] as const
            ).map((tab) => {
              const active = bucketFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setBucketFilter(tab.id)}
                  className={`inline-flex items-center gap-2 min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-teal-700 text-white dark:bg-teal-600'
                      : 'text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    data-testid={tab.testId}
                    className={`font-mono tabular-nums text-[11px] ${
                      active ? 'text-white/90' : 'text-[var(--muted)]'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div data-tour="catchball-list" className="space-y-6">
            {visibleSections.map((section) => {
              // In 'all' view, always show 'awaiting_you' (with clear empty state), and show other sections if populated or when explicitly filtered
              if (
                bucketFilter === 'all' &&
                section.key !== 'awaiting_you' &&
                section.items.length === 0
              ) {
                return null;
              }

              return (
                <section
                  key={section.key}
                  data-testid={`catchball-section-${section.key}`}
                  className="space-y-2.5"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2 px-0.5">
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-[var(--ink)] flex items-center gap-2">
                        <span>{section.title}</span>
                        <span className="font-mono text-xs font-semibold tabular-nums text-[var(--muted)]">
                          ({section.items.length})
                        </span>
                      </h2>
                      <p className="text-xs text-[var(--muted)] mt-0.5">{section.subtitle}</p>
                    </div>
                  </div>

                  {section.items.length === 0 ? (
                    <Card
                      className="p-4 text-xs text-[var(--muted)] flex flex-wrap items-center justify-between gap-2"
                      data-testid={`catchball-empty-${section.key}`}
                    >
                      <span>
                        {section.key === 'awaiting_you'
                          ? grouped.counts.totalVisible > 0
                            ? t(
                                'Nothing is awaiting your response right now. Existing aligned, counterpart, and closed dialogues remain accessible below.',
                                'Inget väntar på ditt svar just nu. Befintliga förankrade, pågående och avslutade dialoger finns direkt nedan.'
                              )
                            : t(
                                'No Catchball dialogues in this scope right now.',
                                'Inga Catchball-dialoger inom detta scope just nu.'
                              )
                          : t('No dialogues in this group.', 'Inga dialoger i denna grupp.')}
                      </span>
                    </Card>
                  ) : (
                    <Card className="overflow-hidden divide-y divide-[var(--border)]">
                      {section.items.map((vm) => {
                        const c = vm.thread;
                        const g = vm.goal;
                        const kpi = vm.kpi;
                        const nextStep = describeCatchballNextStep(vm, t, tScope);
                        const unitText = tScope(c.recipientScope || g?.level || 'Department');

                        return (
                          <button
                            key={c.id}
                            type="button"
                            data-testid={`catchball-card-${c.id}`}
                            onClick={() => navigate('catchballitem', c.id)}
                            className="w-full text-left px-4 sm:px-5 py-4 hover:bg-[var(--surface-subtle)]/55 transition-colors cursor-pointer space-y-2 min-w-0"
                          >
                            {/* Top metadata row: IDs + Status */}
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)] min-w-0">
                                <span className="font-mono font-bold text-[var(--ink)]">{c.id}</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">{c.goal}</span>
                                {kpi && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono truncate">
                                      KPI {kpi.id} ({kpi.name})
                                    </span>
                                  </>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <StatusBadge label={c.status} />
                                {vm.isAlignedNotApproved && (
                                  <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap">
                                    {t('Not formally approved', 'Ej formellt godkänd')}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Primary Goal Title */}
                            <div className="text-sm font-bold text-[var(--ink)] leading-snug break-words">
                              {g?.title || c.goal}
                            </div>

                            {/* Quantitative Target + Actors + Optional Real Deadline */}
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--muted)]">
                              <span>
                                {t('Proposal:', 'Förslag:')}{' '}
                                <strong className="font-mono tabular-nums text-[var(--ink)]">
                                  {c.proposal.target} {g?.unit || ''}
                                </strong>
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {t('Current goal:', 'Nuvarande mål:')}{' '}
                                <span className="font-mono tabular-nums text-[var(--ink)]">
                                  {g?.target ?? '—'} {g?.unit || ''}
                                </span>{' '}
                                {g?.approval ? `(${tStatus(g.approval)})` : ''}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {t('From:', 'Avsändare:')} {c.origin}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {t('To:', 'Mottagare:')} {unitText}
                              </span>
                              {vm.realDeadline && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">
                                    {t('Due:', 'Deadline:')} {vm.realDeadline}
                                  </span>
                                </>
                              )}
                            </div>

                            {/* Next step & open action */}
                            <div className="pt-2 border-t border-[var(--border)]/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="text-[var(--ink)] font-medium min-w-0">
                                <span className="text-[var(--muted)] font-normal mr-1">
                                  {t('Next step:', 'Nästa steg:')}
                                </span>
                                {nextStep}
                              </span>
                              <div className="flex items-center gap-3 shrink-0 text-[11px] text-[var(--muted)]">
                                <span className="font-mono tabular-nums">
                                  {c.messages.length} {t('messages', 'meddelanden')}
                                </span>
                                <span className="inline-flex items-center gap-1 font-semibold text-teal-700 dark:text-teal-400 whitespace-nowrap">
                                  {vm.permissions.hasPrimaryResponseTurn
                                    ? t('Respond', 'Svara')
                                    : t('Open', 'Öppna')}
                                  <ArrowRight className="w-3.5 h-3.5" />
                                </span>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </Card>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};

export const CatchballCreatePage: React.FC = () => {
  const { scope, goals, initiatives, activeRole, createCatchball, navigate } = useWorkspace();
  const { t, tScope } = useLanguage();
  const candidates = roleVisibleGoals(goals, scope, activeRole).filter((g) =>
    roleCan(activeRole, 'goalEdit', g, { goals, initiatives })
  );

  const [goalId, setGoalId] = useState(candidates[0]?.id || '');
  const [target, setTarget] = useState(String(candidates[0]?.target ?? 0));
  const [resources, setResources] = useState(candidates[0]?.resources || '');
  const [due, setDue] = useState(candidates[0]?.planDue || '');
  const [recipientScope, setRecipientScope] = useState(ASSIGNED_DEPARTMENT);
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!candidates.length) {
      if (goalId) setGoalId('');
      return;
    }
    if (!candidates.some((g) => g.id === goalId)) {
      const next = candidates[0];
      setGoalId(next.id);
      setTarget(String(next.target ?? 0));
      setResources(next.resources || '');
      setDue(next.planDue || '');
    }
  }, [candidates, goalId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalId || !reason.trim()) return;
    const id = await createCatchball({
      goalId,
      target: Number(target),
      resources,
      due,
      reason,
      recipientScope,
    });
    if (id) navigate('catchballitem', id);
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <SectionHeader
        title={t('New Catchball Thread', 'Ny Catchball-tråd')}
        subtitle={t(
          'Initiate target and resource negotiation for a deployed objective.',
          'Starta en mål- och resursförhandling för ett utlagt mål.'
        )}
      />
      <Card className="p-6">
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-[var(--muted)] mb-1">
              {t('Strategic Goal', 'Strategiskt mål')}
            </label>
            <select
              value={goalId}
              onChange={(e) => {
                setGoalId(e.target.value);
                const found = goalById(goals, e.target.value);
                if (found) {
                  setTarget(String(found.target ?? 0));
                  setResources(found.resources || '');
                }
              }}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2"
            >
              {candidates.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.id} · {g.title} ({tScope(g.level)})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-[var(--muted)] mb-1">
                {t('Proposed Target', 'Föreslaget målvärde')}
              </label>
              <input
                type="number"
                step="any"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-[var(--muted)] mb-1">
                {t('Due Date', 'Förfallodatum')}
              </label>
              <input
                type="date"
                value={due}
                onChange={(e) => setDue(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-[var(--muted)] mb-1">
              {t('Recipient Department', 'Mottagande avdelning')}
            </label>
            <input
              type="text"
              value={recipientScope}
              onChange={(e) => setRecipientScope(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-semibold text-[var(--muted)] mb-1">
              {t('Resource Allocation Proposal', 'Förslag på resurstilldelning')}
            </label>
            <input
              type="text"
              value={resources}
              onChange={(e) => setResources(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-semibold text-[var(--muted)] mb-1">
              {t('Opening Proposal Rationale', 'Motivering till inledande förslag')}
            </label>
            <textarea
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => navigate('catchball')} className="rounded-lg border border-[var(--border-strong)] px-3.5 py-2 font-semibold">
              {t('Cancel', 'Avbryt')}
            </button>
            <button type="submit" className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700 cursor-pointer">
              {t('Create Catchball Draft', 'Skapa Catchball-utkast')}
            </button>
          </div>
        </form>
      </Card>
    </div>
  );
};

export const CatchballDetailPage: React.FC = () => {
  const {
    routeId,
    catchballs,
    goals,
    initiatives,
    kpis,
    approvals,
    scope,
    activeRole,
    commentCatchball,
    sendCatchball,
    counterCatchball,
    alignCatchball,
    requestChangesCatchball,
    submitCatchballForApproval,
    navigate,
  } = useWorkspace();

  const { t, tScope, tStatus } = useLanguage();
  const [comment, setComment] = useState('');
  const c = catchballs.find((x) => x.id === routeId);

  const vm = useMemo(
    () =>
      c
        ? buildCatchballThreadViewModel(c, {
            activeRole,
            scope,
            goals,
            initiatives,
            kpis,
            approvals,
          })
        : null,
    [c, activeRole, scope, goals, initiatives, kpis, approvals]
  );

  if (!c || !vm || !vm.permissions.canRead) {
    return (
      <Card className="p-6 text-xs text-[var(--muted)] space-y-2" data-testid="catchball-detail-notfound">
        <p>
          {t(
            'Catchball thread not found or not accessible for the selected role.',
            'Catchball-tråden hittades inte eller är inte tillgänglig för vald roll.'
          )}
        </p>
        <button
          type="button"
          onClick={() => navigate('catchball')}
          className="inline-flex items-center gap-1 font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          {t('Back to Catchball', 'Tillbaka till Catchball')}
        </button>
      </Card>
    );
  }

  const g = vm.goal;
  const kpi = vm.kpi;
  const linkedApproval = vm.linkedApproval;
  const isAuditor = activeRole === 'Auditor';
  const { canSend, canCounter, canAlign, canChanges, canApproval, canComment } = vm.permissions;
  const nextStepText = describeCatchballNextStep(vm, t, tScope);
  const unitLabel = tScope(c.recipientScope || g?.level || 'Department');

  // Stage progress for clear visual distinction: Proposal -> Alignment -> Formal approval -> Approved goal
  const stageOrder: Array<{
    id: 'proposal' | 'alignment' | 'formal_approval' | 'approved';
    num: string;
    label: string;
    state: 'done' | 'current' | 'upcoming';
  }> = (() => {
    const isRejectedOrCancelled = c.status === 'Rejected' || c.status === 'Cancelled';
    const currentIdx =
      c.status === 'Approved'
        ? 3
        : c.status === 'Pending approval'
          ? 2
          : c.status === 'Aligned'
            ? 1
            : c.status === 'Draft'
              ? 0
              : 1;
    const defs = [
      { id: 'proposal' as const, num: '1', label: t('Proposal', 'Förslag') },
      { id: 'alignment' as const, num: '2', label: t('Alignment', 'Förankring') },
      { id: 'formal_approval' as const, num: '3', label: t('Formal approval', 'Formellt godkännande') },
      { id: 'approved' as const, num: '4', label: t('Approved goal', 'Godkänt mål') },
    ];
    return defs.map((d, idx) => {
      if (isRejectedOrCancelled) {
        return { ...d, state: idx === 0 ? 'done' : 'upcoming' };
      }
      if (c.status === 'Approved') {
        return { ...d, state: 'done' };
      }
      if (c.status === 'Aligned') {
        // Proposal + Alignment reached, Formal approval is next (NOT yet approved!)
        if (idx <= 1) return { ...d, state: 'done' };
        if (idx === 2) return { ...d, state: 'current' };
        return { ...d, state: 'upcoming' };
      }
      if (idx < currentIdx) return { ...d, state: 'done' };
      if (idx === currentIdx) return { ...d, state: 'current' };
      return { ...d, state: 'upcoming' };
    });
  })();

  const goalTitlesById = Object.fromEntries(goals.map((item) => [item.id, item.title]));
  const hasApprovalDiff = Boolean(
    linkedApproval &&
      (linkedApproval.currentSnapshot ||
        linkedApproval.proposedSnapshot ||
        linkedApproval.proposedTarget !== undefined ||
        linkedApproval.proposedResources !== undefined)
  );
  const fallbackCurrSnap = g
    ? {
        title: g.title,
        horizon: g.horizon,
        year: g.year,
        endYear: g.endYear,
        parentGoalId: g.parent || undefined,
        alignedStrategyGoalId: g.alignedStrategyGoalId,
        baseline: g.baseline,
        target: g.target,
        unit: g.unit,
        ownerName: g.owner,
        kpiSeriesId: g.kpi || undefined,
        planWhat: g.planWhat,
        resources: g.resources,
        planDue: g.planDue,
        evaluation: g.evaluation,
      }
    : undefined;
  const proposedSnap = linkedApproval
    ? linkedApproval.proposedSnapshot ||
      (linkedApproval.proposedTarget !== undefined || linkedApproval.proposedResources !== undefined
        ? {
            ...(linkedApproval.proposedTarget !== undefined ? { target: linkedApproval.proposedTarget } : {}),
            ...(linkedApproval.proposedResources !== undefined ? { resources: linkedApproval.proposedResources } : {}),
          }
        : undefined)
    : undefined;

  return (
    <div className="space-y-5 max-w-4xl min-w-0" data-testid="catchball-detail-page">
      {/* Top back & linked goal bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <button
          type="button"
          onClick={() => navigate('catchball')}
          className="inline-flex items-center gap-1.5 font-semibold text-[var(--muted)] hover:text-[var(--ink)] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          {t('Back to Catchball', 'Tillbaka till Catchball')}
        </button>
        {g && (
          <button
            type="button"
            onClick={() => navigate('goal', g.id)}
            className="inline-flex items-center gap-1 font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
          >
            <span>
              {t('Open goal', 'Öppna mål')} {g.id}
            </span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Compact Decision Hero Card */}
      <Card className="p-5 space-y-5" data-testid="catchball-detail-hero">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
              <span className="font-mono font-bold text-[var(--ink)]">{c.id}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{c.goal}</span>
              {kpi && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">
                    KPI {kpi.id} · {kpi.name}
                  </span>
                </>
              )}
            </div>
            <h1 className="text-lg sm:text-xl font-bold tracking-[-0.015em] text-[var(--ink)] leading-snug break-words">
              {g?.title || c.goal}
            </h1>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--muted)]">
              <span>
                {t('Sender:', 'Avsändare:')} <strong className="text-[var(--ink)] font-semibold">{c.origin}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {t('Recipient:', 'Mottagare:')} <strong className="text-[var(--ink)] font-semibold">{unitLabel}</strong>
              </span>
              {g?.owner && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {t('Goal owner:', 'Målägare:')} <strong className="text-[var(--ink)] font-semibold">{g.owner}</strong>
                  </span>
                </>
              )}
              {vm.realDeadline && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {t('Due:', 'Deadline:')} {vm.realDeadline}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <StatusBadge label={c.status} />
            <HelpTip
              title={t('Catchball: Aligned ≠ Approved', 'Catchball: Förankrad ≠ Godkänd')}
              body={t(
                "Catchball is the two-way dialogue where leadership and department negotiate target levels and resources. Pressing 'Accept proposal (Agree & Align)' sets status to Aligned — an operational agreement, not a formal ISO approval.",
                "Catchball är den tvåvägsdialog där ledning och avdelning förhandlar målnivå och resurser. När parterna accepterar förslaget blir status Förankrad — det är en överenskommelse, inte ett formellt ISO-godkännande."
              )}
              note={t(
                'To make the goal authoritative and visible to Basic user, submit it to Approvals for sign-off by General director or QMS auditor.',
                'För att målet ska bli officiellt fastställt och synligt för Basanvändare måste det skickas till Godkännanden och godkännas av VD eller Kvalitetsrevisor.'
              )}
              chapterId={5}
              align="right"
            />
          </div>
        </div>

        {/* 4-Step Governance Stage Rail (Proposal -> Alignment -> Formal Approval -> Approved Goal) */}
        <ol
          data-testid="catchball-stage-rail"
          className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-[var(--border)] text-xs"
        >
          {stageOrder.map((step) => (
            <li
              key={step.id}
              data-stage-state={step.state}
              className={`rounded-lg border px-3 py-2 flex items-center gap-2 min-w-0 ${
                step.state === 'done'
                  ? 'border-emerald-600/25 bg-emerald-500/8 text-emerald-900 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200'
                  : step.state === 'current'
                    ? 'border-teal-600/40 bg-teal-600/10 text-teal-950 dark:border-teal-400/40 dark:bg-teal-400/15 dark:text-teal-100 font-semibold'
                    : 'border-[var(--border)] bg-[var(--bg)]/50 text-[var(--muted)]'
              }`}
            >
              <span className="font-mono text-[11px] font-bold tabular-nums shrink-0">
                {step.state === 'done' ? '✓' : step.num}
              </span>
              <span className="truncate">{step.label}</span>
            </li>
          ))}
        </ol>

        {/* Proposal vs Current Approved Target + Resources */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-[var(--border)] text-xs">
          <div className="space-y-1">
            <div className="text-[11px] font-semibold text-[var(--muted)]">
              {t('Proposed Target', 'Föreslaget mål')}
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-[var(--ink)]">
              {c.proposal.target} {g?.unit || ''}
            </div>
            {g && Number.isFinite(g.target) && Number(c.proposal.target) !== Number(g.target) && (
              <div className="text-[11px] font-mono tabular-nums text-teal-700 dark:text-teal-400">
                {t('Diff from current:', 'Ändring mot nuvarande:')} {g.target} → {c.proposal.target} {g.unit || ''}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <div className="text-[11px] font-semibold text-[var(--muted)]">
              {t('Current Recorded Goal', 'Nuvarande registrerat mål')}
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-[var(--ink)]">
              {g?.target ?? '—'} {g?.unit || ''}
            </div>
            <div className="text-[11px] text-[var(--muted)]">
              {t('Goal approval status:', 'Målets godkännandestatus:')}{' '}
              <strong className="text-[var(--ink)] font-semibold">
                {g?.approval ? tStatus(g.approval) : '—'}
              </strong>
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-[11px] font-semibold text-[var(--muted)]">
              {t('Resources & Conditions', 'Resurser & villkor')}
            </div>
            <div className="font-medium text-[var(--ink)] leading-relaxed break-words">
              {c.proposal.resources || '—'}
            </div>
            {c.proposal.reason && (
              <div className="text-[11px] text-[var(--muted)] leading-relaxed break-words">
                {c.proposal.reason}
              </div>
            )}
          </div>
        </div>

        {/* Exact Next Step Bar */}
        <div
          data-testid="catchball-next-step"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/60 px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-start gap-2 min-w-0">
            {vm.isFormallyApproved ? (
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <Clock className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <span className="font-semibold text-[var(--ink)] mr-1.5">
                {t('Next step:', 'Nästa steg:')}
              </span>
              <span className="text-[var(--ink)]">{nextStepText}</span>
            </div>
          </div>
        </div>
      </Card>

      {/* Action / Decision Card (strictly gated by existing cbCanAct) */}
      <Card className="p-5 space-y-4" data-testid="catchball-action-panel">
        {isAuditor ? (
          <div data-testid="catchball-detail-readonly" className="text-xs text-[var(--muted)]">
            {t(
              'Read-only Auditor mode — you cannot send proposals, counterproposals, alignments, or comments.',
              'Skrivskyddat revisorsläge — du kan inte skicka förslag, motförslag, förankring eller kommentarer.'
            )}
          </div>
        ) : canAlign || canCounter || canChanges || canSend ? (
          <div className="space-y-3">
            <div>
              <h2 className="text-sm font-bold text-[var(--ink)]">
                {canAlign || canCounter
                  ? t('Your response to this proposal', 'Ditt svar på förslaget')
                  : t('Submit proposal', 'Skicka förslag')}
              </h2>
              <p className="text-xs text-[var(--muted)] mt-0.5">
                {canAlign
                  ? t(
                      'Accepting marks this dialogue as Aligned (operational agreement). Formal approval is handled separately in Formal Approvals.',
                      'Att acceptera förslaget markerar dialogen som Förankrad (överenskommelse). Formellt godkännande hanteras därefter separat i Godkännanden.'
                    )
                  : t(
                      'Send your proposal to the counterpart to start or continue the Catchball dialogue.',
                      'Skicka förslaget till motparten för att starta eller fortsätta Catchball-dialogen.'
                    )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {canSend && (
                <button
                  type="button"
                  data-testid="catchball-btn-send"
                  onClick={() => sendCatchball(c.id)}
                  className="inline-flex items-center gap-1.5 min-h-[40px] rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  {t('Send Proposal', 'Skicka förslag')}
                </button>
              )}

              {canAlign && (
                <button
                  type="button"
                  data-testid="catchball-btn-accept"
                  onClick={() => alignCatchball(c.id)}
                  className="inline-flex items-center gap-1.5 min-h-[40px] rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {t('Accept proposal (Agree & Align)', 'Acceptera förslag (Enas & förankra)')}
                </button>
              )}

              {canCounter && (
                <button
                  type="button"
                  data-testid="catchball-btn-counter"
                  onClick={() => counterCatchball(c.id)}
                  className="inline-flex items-center gap-1.5 min-h-[40px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <PencilLine className="w-3.5 h-3.5" />
                  {t('Propose change', 'Föreslå ändring')}
                </button>
              )}

              {canChanges && (
                <button
                  type="button"
                  data-testid="catchball-btn-changes"
                  onClick={() => requestChangesCatchball(c.id)}
                  className="inline-flex items-center gap-1.5 min-h-[40px] rounded-lg border border-rose-600/30 bg-rose-500/8 px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-500/15 dark:border-rose-400/30 dark:bg-rose-400/10 dark:text-rose-300 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {t('Request Changes', 'Begär ändringar')}
                </button>
              )}
            </div>
          </div>
        ) : c.status === 'Aligned' ? (
          <div className="space-y-3" data-testid="catchball-aligned-handoff">
            <div>
              <h2 className="text-sm font-bold text-[var(--ink)]">
                {t('Aligned — not yet formally approved', 'Förankrad — ännu inte formellt godkänd')}
              </h2>
              <p className="text-xs text-[var(--muted)] mt-0.5">
                {t(
                  'Both parties have agreed on the proposed target and resources. Formal approval by General director or QMS auditor is required before the approved goal changes.',
                  'Parterna är överens om föreslaget mål och resurser. Formellt godkännande av VD eller Kvalitetsrevisor krävs innan det godkända målet ändras.'
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {canApproval && (
                <button
                  type="button"
                  data-testid="catchball-btn-submit-approval"
                  onClick={() => submitCatchballForApproval(c.id)}
                  className="inline-flex items-center gap-1.5 min-h-[40px] rounded-lg bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800 dark:bg-sky-600 dark:hover:bg-sky-500 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {t('Submit for Formal Approval', 'Skicka för formellt godkännande')}
                </button>
              )}
              {linkedApproval && (
                <button
                  type="button"
                  data-testid="catchball-link-approvals"
                  onClick={() => navigate('approvals')}
                  className="inline-flex items-center gap-1.5 min-h-[40px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>{t('Open Formal Approvals', 'Öppna formella godkännanden')}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        ) : c.status === 'Pending approval' ? (
          <div className="space-y-3" data-testid="catchball-pending-approval-panel">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[var(--ink)]">
                  {t('Submitted for Formal Approval', 'Inskickad för formellt godkännande')}
                </h2>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  {linkedApproval
                    ? t(
                        `Approval request ${linkedApproval.id} is pending sign-off in Formal Approvals (${linkedApproval.requester}${linkedApproval.date ? ` · ${linkedApproval.date}` : ''}).`,
                        `Godkännandebegäran ${linkedApproval.id} väntar på beslut i Formella godkännanden (${linkedApproval.requester}${linkedApproval.date ? ` · ${linkedApproval.date}` : ''}).`
                      )
                    : t(
                        'Waiting for formal decision in Formal Approvals by General director or QMS auditor.',
                        'Väntar på formellt beslut i Formella godkännanden av VD eller Kvalitetsrevisor.'
                      )}
                </p>
              </div>
              <button
                type="button"
                data-testid="catchball-link-approvals"
                onClick={() => navigate('approvals')}
                className="inline-flex items-center gap-1.5 min-h-[40px] rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>{t('Open Formal Approvals', 'Öppna formella godkännanden')}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {hasApprovalDiff && linkedApproval && (
              <ApprovalSnapshotDiff
                current={linkedApproval.currentSnapshot || fallbackCurrSnap}
                proposed={proposedSnap}
                isCurrentComplete={Boolean(linkedApproval.currentSnapshot || fallbackCurrSnap)}
                isProposedComplete={Boolean(linkedApproval.proposedSnapshot)}
                fallbackUnit={g?.unit}
                goalTitlesById={goalTitlesById}
              />
            )}
          </div>
        ) : c.status === 'Approved' ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs" data-testid="catchball-approved-panel">
            <div>
              <div className="font-bold text-[var(--ink)]">
                {t('Formally approved', 'Formellt godkänd')}
              </div>
              <div className="text-[var(--muted)] mt-0.5">
                {linkedApproval
                  ? t(
                      `Recorded in Formal Approvals (${linkedApproval.id}${linkedApproval.approvedBy ? ` · ${linkedApproval.approvedBy}` : ''}${linkedApproval.date ? ` · ${linkedApproval.date}` : ''}).`,
                      `Registrerat i Formella godkännanden (${linkedApproval.id}${linkedApproval.approvedBy ? ` · ${linkedApproval.approvedBy}` : ''}${linkedApproval.date ? ` · ${linkedApproval.date}` : ''}).`
                    )
                  : t(
                      'This Catchball outcome has been formally approved.',
                      'Denna Catchball-överenskommelse är formellt godkänd.'
                    )}
              </div>
            </div>
            <button
              type="button"
              data-testid="catchball-link-approvals"
              onClick={() => navigate('approvals')}
              className="inline-flex items-center gap-1 font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              <span>{t('View audit trail in Approvals', 'Visa historik i Godkännanden')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="text-xs text-[var(--muted)]" data-testid="catchball-waiting-notice">
            {nextStepText}
          </div>
        )}
      </Card>

      {/* Compact Dialogue History & Existing Comment Field */}
      <Card className="p-5 space-y-4" data-testid="catchball-dialogue">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
            <MessageSquareMore className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <span>{t('Dialogue & History', 'Dialog & historik')}</span>
          </div>
          <span className="font-mono text-xs font-semibold tabular-nums text-[var(--muted)]">
            {c.messages.length} {t('messages', 'meddelanden')}
          </span>
        </div>

        <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
          {c.messages.length === 0 ? (
            <div className="py-4 text-xs text-[var(--muted)]">
              {t('No dialogue messages recorded yet.', 'Inga meddelanden registrerade ännu.')}
            </div>
          ) : (
            c.messages.map((m) => (
              <div key={m.id} className="py-3 text-xs space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-bold text-[var(--ink)]">{m.by}</span>
                    <StatusBadge label={m.kind} />
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--muted)]">{m.at}</span>
                </div>
                <p className="text-[var(--ink)] leading-relaxed break-words">{m.text}</p>
                {m.target !== null && m.target !== undefined && (
                  <div className="text-[11px] font-mono tabular-nums text-[var(--muted)]">
                    {t('Target:', 'Mål:')} {m.target} {g?.unit || ''}
                    {m.resources ? ` · ${t('Resources:', 'Resurser:')} ${m.resources}` : ''}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {canComment && !isAuditor && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!comment.trim()) return;
              await commentCatchball(c.id, comment);
              setComment('');
            }}
            className="flex flex-col sm:flex-row gap-2 pt-3 border-t border-[var(--border)]"
          >
            <input
              type="text"
              data-testid="catchball-comment-input"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              aria-label={t('Add Catchball discussion note', 'Lägg till kommentar i Catchball-dialogen')}
              placeholder={t(
                'Add a comment or clarifying question...',
                'Lägg till kommentar eller förtydligande...'
              )}
              className="flex-1 min-h-[40px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)]"
            />
            <button
              type="submit"
              disabled={!comment.trim()}
              data-testid="catchball-comment-submit"
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              {t('Comment', 'Kommentera')}
            </button>
          </form>
        )}
      </Card>
    </div>
  );
};

export const ReviewsPage: React.FC = () => {
  const { scope, year, reviews, blockers, domainSnapshot, activeRole, goals, initiatives, navigate } = useWorkspace();
  const { lang, t, tScope } = useLanguage();
  const [filter, setFilter] = useState<'active' | 'manual' | 'auto' | 'resolved'>('active');

  const activeQueue = pdcaExceptionQueue(domainSnapshot, scope, true);
  const historicalKpiSignals = detectHistoricalKpiSignals(domainSnapshot, scope, true, lang);
  const manualOpen = activeQueue.filter((b) => !b.isAuto);
  const autoOpen = activeQueue.filter((b) => b.isAuto);
  const resolved = blockers.filter((b) => b.status === 'Resolved');
  const shownList = filter === 'active' ? activeQueue : filter === 'manual' ? manualOpen : filter === 'auto' ? autoOpen : resolved;

  return (
    <div className="space-y-6">
      <SectionHeader
        title={t('PDCA Reviews & Management by Exception', 'PDCA-genomgångar & avvikelsestyrning')}
        subtitle={t(
          'Track escalated blockers, red KPI auto-signals, and formal PDCA review decisions.',
          'Följ upp eskalerade hinder, röda KPI-signaler och formella PDCA-beslut.'
        )}
        actions={
          roleCan(activeRole, 'reviewWrite', null, { goals, initiatives }) && (
            <button
              type="button"
              onClick={() => navigate('newreview')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('New PDCA Review', 'Ny PDCA-genomgång')}
            </button>
          )
        }
      />

      <ScopeBar />

      {/* Exception Queue */}
      <div data-tour="pdca-queue" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-bold text-[var(--ink)]">
              {t('Exception Queue', 'Avvikelsekö')} ({tScope(scope)})
            </h2>
            <HelpTip
              title={t('KPI Signal ≠ Formal PDCA Review', 'KPI-signal ≠ Formell PDCA-genomgång')}
              body={t(
                'Exception Queue gathers both automatic deviation signals (red KPI or two consecutive amber months) and manually escalated blockers from Daily Board or projects.',
                'Avvikelsekön samlar både automatiska avvikelsesignaler (röd KPI eller två gula månader i rad) och manuellt eskalerade hinder från Daily Board eller projekt.'
              )}
              note={t(
                'A signal in the queue is an alarm bell — for traceable ISO compliance it must be turned into a documented PDCA Review with concrete decisions, owners, and due dates.',
                'En signal i kön är en larmklocka — för spårbar ISO-efterlevnad behöver den omvandlas till en dokumenterad PDCA-genomgång med konkreta beslut, ägare och slutdatum.'
              )}
              chapterId={9}
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'active', label: `${t('Active', 'Aktiva')} (${activeQueue.length})` },
                { id: 'manual', label: `${t('Manual Blockers', 'Manuella hinder')} (${manualOpen.length})` },
                { id: 'auto', label: `${t('KPI/Init Signals', 'KPI-/initiativsignaler')} (${autoOpen.length})` },
                { id: 'resolved', label: `${t('Resolved', 'Lösta')} (${resolved.length})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                  filter === f.id
                    ? 'border-teal-600 bg-teal-600 text-white'
                    : 'border-[var(--border-strong)] bg-[var(--surface)] text-[var(--ink)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {shownList.length === 0 ? (
          <Card className="p-5 text-xs text-[var(--muted)]">
            {t('No exceptions in this view.', 'Inga avvikelser i denna vy.')}
          </Card>
        ) : (
          <div className="space-y-3">
            {shownList.map((b) => (
              <BlockerBox key={b.id} blocker={b} />
            ))}
          </div>
        )}

        {historicalKpiSignals.length > 0 && (
          <Card
            data-testid="reviews-historical-kpi-signals"
            className="p-4 border-dashed border-[var(--border-strong)] bg-[var(--surface-subtle)]/40 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[var(--ink)]">
                {t(
                  `Historical / Undated KPI Series (${historicalKpiSignals.length}) — not active ${year} exceptions`,
                  `Historiska / odaterade KPI-serier (${historicalKpiSignals.length}) — ej aktiva periodavvikelser för ${year}`
                )}
              </div>
              <StatusBadge
                label={t('Historical / Undated', 'Historisk / Odaterad')}
                tone="slate"
              />
            </div>
            <p className="text-[11px] text-[var(--muted)] leading-relaxed">
              {t(
                `Only KPI series with a verified source year matching ${year} generate active period auto-signals. The preserved series below are listed for transparency only.`,
                `Endast KPI-serier med verifierat källår som matchar ${year} skapar aktiva automatiska periodavvikelser. Nedanstående bevarade serier visas enbart som historisk/odaterad referens.`
              )}
            </p>
            <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
              {historicalKpiSignals.map((sig) => (
                <div
                  key={sig.id}
                  data-testid={`historical-kpi-signal-${sig.kpiId}`}
                  className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-semibold text-[var(--ink)]">
                      <span className="font-mono text-[var(--muted)] mr-1.5">{sig.kpiId}</span>
                      {sig.kpiName}
                    </div>
                    <div className="text-[11px] text-[var(--muted)]">
                      {sig.measuredPeriodLabel} · {sig.actual} {sig.unit} / {t('Target', 'Mål')}{' '}
                      {sig.target} {sig.unit} · {t('Owner', 'Ägare')}:{' '}
                      {sig.owner?.trim() || t('Not specified', 'Ej angivet')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('kpis', sig.kpiId)}
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer shrink-0"
                  >
                    {t('Inspect', 'Granska')} {sig.kpiId}
                  </button>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      {/* Review Meetings */}
      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border)]">
          <h2 className="text-sm font-bold text-[var(--ink)]">
            {t('PDCA Review Records', 'PDCA-genomgångsprotokoll')} ({reviews.length})
          </h2>
        </div>
        <div className="divide-y divide-[var(--border)]">
          {reviews.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => navigate('review', r.id)}
              className="w-full text-left px-5 py-3.5 hover:bg-[var(--surface-subtle)]/50 flex flex-wrap items-center justify-between gap-3 cursor-pointer"
            >
              <div>
                <div className="text-xs font-bold text-[var(--ink)]">
                  <span className="font-mono text-[var(--muted)] mr-2">{r.id}</span>
                  {r.title}
                </div>
                <div className="text-[11px] text-[var(--muted)]">
                  {tScope(r.scope)} · {r.date}
                </div>
              </div>
              <div className="text-xs font-mono">
                <span className="font-bold">
                  {r.decisions.filter((d) => d.status === 'Open').length} {t('open', 'öppna')}
                </span>{' '}
                / {r.decisions.length} {t('decisions', 'beslut')}
              </div>
            </button>
          ))}
        </div>
      </Card>
    </div>
  );
};

export const NewReviewPage: React.FC = () => {
  const { scope, createReview, navigate } = useWorkspace();
  const { t, tScope } = useLanguage();
  const [title, setTitle] = useState(`${t('PDCA Strategy Review', 'PDCA-strategigenomgång')} · ${tScope(scope)}`);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [revScope, setRevScope] = useState(scope);
  const [notes, setNotes] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const id = await createReview({ title, date, scope: revScope, notes });
    if (id) navigate('review', id);
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <SectionHeader
        title={t('New PDCA Review', 'Ny PDCA-genomgång')}
        subtitle={t(
          'Record management strategy review notes and tracked corrective decisions.',
          'Dokumentera anteckningar från ledningsgenomgång och spårbara korrigerande beslut.'
        )}
      />
      <Card className="p-6">
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-[var(--muted)] mb-1">
              {t('Review Title', 'Rubrik för genomgång')}
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-[var(--muted)] mb-1">
                {t('Date', 'Datum')}
              </label>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-[var(--muted)] mb-1">
                {t('Scope', 'Omfattning')}
              </label>
              <input type="text" value={revScope} onChange={(e) => setRevScope(e.target.value)} className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2" />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-[var(--muted)] mb-1">
              {t('Meeting Notes', 'Mötesanteckningar')}
            </label>
            <textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => navigate('reviews')} className="rounded-lg border border-[var(--border-strong)] px-3.5 py-2 font-semibold">
              {t('Cancel', 'Avbryt')}
            </button>
            <button type="submit" className="rounded-lg bg-teal-600 px-4 py-2 font-semibold text-white hover:bg-teal-700 cursor-pointer">
              {t('Create Review', 'Skapa genomgång')}
            </button>
          </div>
        </form>
      </Card>
    </div>
  );
};

export const ReviewDetailPage: React.FC = () => {
  const { user, routeId, reviews, activeRole, goals, initiatives, toggleDecision, addDecision, navigate } = useWorkspace();
  const { t, tScope } = useLanguage();
  const rev = reviews.find((r) => r.id === routeId);
  const [text, setText] = useState('');
  const [owner, setOwner] = useState(user?.displayName || '');
  const [due, setDue] = useState(new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10));

  if (!rev) {
    return (
      <Card className="p-6 text-xs text-[var(--muted)]">
        {t('PDCA Review not found.', 'PDCA-genomgången hittades inte.')}{' '}
        <button type="button" onClick={() => navigate('reviews')} className="text-teal-600 underline cursor-pointer">
          {t('Back to Reviews', 'Tillbaka till PDCA-genomgångar')}
        </button>
      </Card>
    );
  }

  const canWrite = roleCan(activeRole, 'reviewWrite', null, { goals, initiatives });

  return (
    <div className="space-y-6 max-w-4xl">
      <SectionHeader
        title={`${rev.id} · ${rev.title}`}
        subtitle={`${tScope(rev.scope)} · ${t('Date', 'Datum')} ${rev.date}${rev.source ? ` · ${t('Source:', 'Källa:')} ${rev.source}` : ''}`}
      />

      <Card className="p-5 space-y-2">
        <div className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
          {t('Review Summary Notes', 'Sammanfattande anteckningar')}
        </div>
        <pre className="whitespace-pre-wrap font-sans text-xs text-[var(--ink)]">
          {rev.notes || t('No notes recorded.', 'Inga anteckningar registrerade.')}
        </pre>
      </Card>

      <Card className="p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
          <RefreshCw className="w-4 h-4 text-teal-600" />
          <span>
            {t('PDCA Decisions & Carry-Forward Actions', 'PDCA-beslut & åtgärder att följa upp')} ({rev.decisions.length})
          </span>
        </div>
        <p className="text-xs text-[var(--muted)]">
          {t(
            'Completing a decision linked to an escalated blocker automatically resolves the blocker and closes its Daily Board Kanban card.',
            'När ett beslut kopplat till ett eskalerat hinder klarmarkeras löses hindret automatiskt och dess Kanban-kort på Daily Board stängs.'
          )}
        </p>

        <div className="space-y-2">
          {rev.decisions.map((d, idx) => (
            <div key={idx} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <div className="font-semibold text-[var(--ink)]">{d.text}</div>
                <div className="text-[11px] text-[var(--muted)]">
                  {t('Owner:', 'Ansvarig:')} {d.owner} · {t('Due', 'Förfaller')} {d.due}
                  {d.blockerId ? ` · ${t('Linked Blocker', 'Kopplat hinder')} ${d.blockerId}` : ''}
                </div>
              </div>
              <button
                type="button"
                disabled={!canWrite}
                onClick={() => toggleDecision(rev.id, idx)}
                className="cursor-pointer shrink-0"
              >
                <StatusBadge label={d.status} />
              </button>
            </div>
          ))}
        </div>

        {canWrite && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!text.trim()) return;
              await addDecision(rev.id, { text: text.trim(), owner: owner.trim(), due });
              setText('');
            }}
            className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-3 border-t border-[var(--border)] text-xs"
          >
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t('New PDCA management decision...', 'Nytt PDCA-ledningsbeslut...')}
              className="sm:col-span-6 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-2"
            />
            <input
              type="text"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              placeholder={t('Owner', 'Ansvarig')}
              className="sm:col-span-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-2"
            />
            <input
              type="date"
              value={due}
              onChange={(e) => setDue(e.target.value)}
              className="sm:col-span-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2 py-2"
            />
            <button type="submit" className="sm:col-span-1 rounded-lg bg-teal-600 px-3 py-2 font-semibold text-white hover:bg-teal-700 cursor-pointer">
              {t('Add', 'Lägg till')}
            </button>
          </form>
        )}
      </Card>
    </div>
  );
};

export const ApprovalsPage: React.FC = () => {
  const {
    approvals,
    plans,
    goals,
    initiatives,
    activities,
    isoStandards,
    activeRole,
    decideApproval,
    revisePlan,
    navigate,
  } = useWorkspace();

  const { t, tScope } = useLanguage();
  const canApprove = roleCan(activeRole, 'approve', null, { goals, initiatives });
  const canConfig = roleCan(activeRole, 'config', null, { goals, initiatives });
  const pending = approvals.filter((a) => a.status === 'Pending');
  const history = activities.filter((a) => a.kind === 'history');
  const revisions = activities.filter((a) => a.kind === 'goalRevision');

  return (
    <div className="space-y-6">
      <SectionHeader
        title={t('Formal Approvals, Revisions & Audit Trail', 'Formella godkännanden, revisioner & ändringslogg')}
        subtitle={t(
          'ISO 9001/14001/45001 governance gate for strategic goals, strategy plans, and archived approved snapshots.',
          'ISO 9001/14001/45001-styrningsgrind för strategiska mål, strategiplaner och arkiverade godkända revisioner.'
        )}
      />

      <div data-tour="approvals-list">
      <Card className="p-5 space-y-3">
        <div className="flex items-center gap-1.5">
          <h2 className="text-sm font-bold text-[var(--ink)]">
            {t('Pending Approval Queue', 'Kö för väntande godkännanden')} ({pending.length})
          </h2>
          <HelpTip
            title={t('Formal Approval & Revision Lock (v1 → v2)', 'Formellt godkännande & revisionslås (v1 → v2)')}
            body={t(
              "Only General director or QMS auditor can press 'Approve'. Approved goals become authoritative and visible to the Basic user role.",
              "Endast VD eller Kvalitetsrevisor kan trycka 'Godkänn'. Godkända mål blir officiella och synliga för rollen Basanvändare."
            )}
            note={t(
              'If an approved goal is edited later, the previous version is archived automatically as a snapshot in the revision log, the revision increments (e.g. v1 → v2), and approval status resets to Draft.',
              'Om ett redan godkänt mål redigeras senare arkiveras den gamla versionen automatiskt som en snapshot i revisionsloggen, revisionsnumret räknas upp (t.ex. v1 → v2) och godkännandestatus återställs till Utkast.'
            )}
            chapterId={5}
          />
        </div>
        {pending.length === 0 ? (
          <p className="text-xs text-[var(--muted)]">
            {t('No pending goal approvals.', 'Inga väntande målgodkännanden.')}
          </p>
        ) : (
          <div className="space-y-2.5">
            {pending.map((a) => {
              const g = goalById(goals, a.goal);
              const goalTitlesById = Object.fromEntries(goals.map((item) => [item.id, item.title]));
              const fallbackCurr = g
                ? {
                    title: g.title,
                    horizon: g.horizon,
                    year: g.year,
                    endYear: g.endYear,
                    parentGoalId: g.parent || undefined,
                    alignedStrategyGoalId: g.alignedStrategyGoalId,
                    baseline: g.baseline,
                    target: g.target,
                    unit: g.unit,
                    ownerName: g.owner,
                    kpiSeriesId: g.kpi || undefined,
                    planWhat: g.planWhat,
                    resources: g.resources,
                    planDue: g.planDue,
                    evaluation: g.evaluation,
                  }
                : undefined;
              const propSnap =
                a.proposedSnapshot ||
                (a.proposedTarget !== undefined || a.proposedResources !== undefined
                  ? {
                      ...(a.proposedTarget !== undefined ? { target: a.proposedTarget } : {}),
                      ...(a.proposedResources !== undefined ? { resources: a.proposedResources } : {}),
                    }
                  : undefined);
              return (
                <div key={a.id} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-[var(--muted)]">{a.id}</span>
                        <StatusBadge label={a.status} />
                        {a.source === 'catchball' && <StatusBadge label="Catchball" tone="teal" />}
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate('goal', a.goal)}
                        className="mt-1 text-sm font-bold text-[var(--ink)] hover:underline text-left cursor-pointer"
                      >
                        {g?.title || a.goal}
                      </button>
                      <div className="text-[11px] text-[var(--muted)]">
                        {t('Requester:', 'Begärd av:')} {a.requester} · {a.date} · {isoShort(isoStandards, g)}
                        {a.revision !== undefined ? ` · Rev ${a.revision}` : ''}
                      </div>
                      {a.comment && <div className="text-[var(--muted)] mt-1">{a.comment}</div>}
                    </div>
                    {canApprove && (
                      <div className="flex flex-wrap gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => decideApproval(a.id, 'Approved')}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                        >
                          {t('Approve', 'Godkänn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => decideApproval(a.id, 'Changes requested')}
                          className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 font-semibold text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300 cursor-pointer"
                        >
                          {t('Request Changes', 'Begär ändringar')}
                        </button>
                      </div>
                    )}
                  </div>
                  <ApprovalSnapshotDiff
                    current={a.currentSnapshot || fallbackCurr}
                    proposed={propSnap}
                    isCurrentComplete={Boolean(a.currentSnapshot || fallbackCurr)}
                    isProposedComplete={Boolean(a.proposedSnapshot)}
                    fallbackUnit={g?.unit}
                    goalTitlesById={goalTitlesById}
                  />
                </div>
              );
            })}
          </div>
        )}
      </Card>
      </div>

      {/* Strategy Plans */}
      <Card className="p-5 space-y-3">
        <h2 className="text-sm font-bold text-[var(--ink)]">
          {t('Strategy Plans & Revisions', 'Strategiplaner & revisioner')} ({plans.length})
        </h2>
        <div className="space-y-2">
          {plans.map((p) => (
            <div key={p.id} className="rounded-lg border border-[var(--border)] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <div className="font-bold text-[var(--ink)]">
                  <span className="font-mono text-[var(--muted)] mr-1.5">{p.id}</span>
                  {p.name}
                </div>
                <div className="text-[11px] text-[var(--muted)]">
                  {tScope(p.scope)} · {p.period} · Rev v{p.revision} · <StatusBadge label={p.status} />
                </div>
              </div>
              {(canApprove || canConfig) && (
                <button
                  type="button"
                  onClick={() => revisePlan(p.id)}
                  className="rounded-lg border border-[var(--border-strong)] px-3 py-1 font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
                >
                  {t('Create Revision', 'Skapa revision')}
                </button>
              )}
            </div>
          ))}
        </div>
      </Card>

      {/* Audit Log & Archived Revisions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-bold text-[var(--ink)]">
            {t('Governance Audit Trail', 'Styrnings- & ändringslogg')} ({history.length})
          </h2>
          <div className="space-y-1.5 max-h-60 overflow-y-auto text-xs">
            {history.slice().reverse().map((h) => (
              <div key={h.id} className="border-b border-[var(--border)] pb-1.5 last:border-0">
                <span className="font-mono text-[var(--muted)] mr-2">{String(h.payload?.time)}</span>
                <span className="text-[var(--ink)]">{String(h.payload?.text)}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-bold text-[var(--ink)]">
            {t('Archived Approved Goal Revisions', 'Arkiverade godkända målrevisioner')} ({revisions.length})
          </h2>
          {revisions.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">
              {t(
                'Approved goal baselines archive automatically upon revision.',
                'Godkända målversioner arkiveras automatiskt vid ny revision.'
              )}
            </p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto text-xs">
              {revisions.slice().reverse().map((r) => (
                <div key={r.id} className="rounded-lg border border-[var(--border)] p-2.5 space-y-1">
                  <div className="font-semibold">
                    {goalById(goals, String(r.payload?.goalId))?.title || String(r.payload?.goalId)} v{String(r.payload?.revision)} ·{' '}
                    {t('Archived', 'Arkiverad')} {String(r.payload?.at || t('Not recorded', 'Ej dokumenterat'))}
                  </div>
                  {r.payload?.approvedSnapshot && (
                    <HistoricalApprovalMeta snapshot={r.payload.approvedSnapshot} />
                  )}
                  {(r.payload?.reason || r.payload?.summary) && (
                    <div className="text-[var(--muted)]">{String(r.payload?.reason || r.payload?.summary)}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
