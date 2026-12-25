import React from 'react';
import { ArrowUpRight, CheckCircle2, Flag, RotateCcw } from 'lucide-react';
import { EscalatedBlocker } from '../../types/safeqms';
import { useWorkspace } from '../../context/WorkspaceDataContext';
import { useLanguage } from '../../context/LanguageContext';
import { blockerTargetInfo, canEscalateTarget, roleCan } from '../../domain/syncEngine';
import { StatusBadge } from './Badge';

const BlockerActionButtons: React.FC<{
  blocker: EscalatedBlocker;
  info: ReturnType<typeof blockerTargetInfo>;
  fixedReviewId?: string;
  align?: 'start' | 'end';
}> = ({ blocker, info, fixedReviewId, align = 'start' }) => {
  const { goals, initiatives, activeRole, navigate, convertToPdcaDecision, resolveBlocker, reopenBlocker } =
    useWorkspace();
  const { t } = useLanguage();
  const canReviewWrite = roleCan(activeRole, 'reviewWrite', null, { goals, initiatives });
  const targetIdEscaped = blocker.targetId;

  return (
    <div
      className={`flex flex-wrap items-center gap-1.5 shrink-0 no-print ${
        align === 'end' ? 'lg:justify-end' : ''
      }`}
    >
      <button
        type="button"
        data-testid={`blocker-action-open-${blocker.id}`}
        onClick={() => navigate(info.route, info.routeId)}
        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
      >
        {t('Open', 'Öppna')} {info.code}
        <ArrowUpRight className="w-3.5 h-3.5" />
      </button>

      {canReviewWrite && blocker.status !== 'Resolved' && !blocker.reviewId && (
        <button
          type="button"
          data-testid={`blocker-action-pdca-${blocker.id}`}
          onClick={async () => {
            const revId = await convertToPdcaDecision(
              blocker.isAuto ? '' : blocker.id,
              blocker.targetType,
              targetIdEscaped,
              fixedReviewId
            );
            if (revId) navigate('review', revId);
          }}
          className="rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
        >
          {t('Log PDCA Decision', 'Logga PDCA-beslut')}
        </button>
      )}

      {blocker.reviewId && (
        <button
          type="button"
          data-testid={`blocker-action-review-${blocker.id}`}
          onClick={() => navigate('review', blocker.reviewId)}
          className="rounded-lg border border-teal-600/25 bg-teal-600/10 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-600/15 dark:border-teal-400/25 dark:bg-teal-400/10 dark:text-teal-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
        >
          {t('Review', 'Genomgång')} {blocker.reviewId}
        </button>
      )}

      {!blocker.isAuto && canReviewWrite && blocker.status !== 'Resolved' && (
        <button
          type="button"
          data-testid={`blocker-action-resolve-${blocker.id}`}
          onClick={() => resolveBlocker(blocker.id)}
          className="inline-flex items-center gap-1 rounded-lg border border-emerald-600/25 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-500/15 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 cursor-pointer whitespace-nowrap"
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          {t('Resolve', 'Lös')}
        </button>
      )}

      {!blocker.isAuto && canReviewWrite && blocker.status === 'Resolved' && (
        <button
          type="button"
          data-testid={`blocker-action-reopen-${blocker.id}`}
          onClick={() => reopenBlocker(blocker.id)}
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] px-2.5 py-1 text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {t('Reopen', 'Återöppna')}
        </button>
      )}
    </div>
  );
};

export const BlockerBox: React.FC<{
  blocker: EscalatedBlocker;
  fixedReviewId?: string;
  compact?: boolean;
}> = ({ blocker, fixedReviewId, compact = false }) => {
  const { goals, kpis, initiatives, projects } = useWorkspace();
  const { t, tScope } = useLanguage();
  const info = blockerTargetInfo(blocker.targetType, blocker.targetId, { goals, kpis, initiatives, projects });

  return (
    <div
      data-testid={`exception-card-${blocker.id}`}
      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--card-shadow)] p-4 space-y-2.5 min-w-0"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-mono font-bold tabular-nums text-[var(--ink)]">{blocker.id}</span>
            <StatusBadge label={blocker.severity} />
            <StatusBadge label={blocker.category} tone="slate" />
            <StatusBadge label={blocker.status} />
            {blocker.isAuto && <StatusBadge label="Auto signal" tone="blue" />}
          </div>
          <div className="text-sm font-semibold text-[var(--ink)] break-words">
            {info.typeLabel} {info.code} · {info.title}
          </div>
          <div className="text-xs text-[var(--muted)]">
            {tScope(blocker.scope)} · {t('Owner', 'Ägare')}:{' '}
            <span className="font-medium text-[var(--ink)]">
              {blocker.owner?.trim() || t('Not specified', 'Ej angivet')}
            </span>
            {blocker.sourcePeriod ? ` · ${t('Period', 'Period')}: ${blocker.sourcePeriod}` : ''}
            {blocker.raisedAt ? ` · ${t('Raised', 'Rapporterad')} ${blocker.raisedAt}` : ''}
          </div>
        </div>

        <BlockerActionButtons blocker={blocker} info={info} fixedReviewId={fixedReviewId} />
      </div>

      {!compact && (
        <div className="grid sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--border)] text-xs">
          <div className="min-w-0 break-words">
            <span className="font-semibold text-[var(--muted)]">{t('Obstacle', 'Hinder')}: </span>
            <span className="text-[var(--ink)]">{blocker.summary}</span>
          </div>
          <div className="min-w-0 break-words">
            <span className="font-semibold text-[var(--muted)]">{t('Decision / Support Needed', 'Beslut / stöd som krävs')}: </span>
            <span className="text-[var(--ink)]">{blocker.neededAction}</span>
          </div>
        </div>
      )}

      {blocker.status === 'Resolved' && blocker.resolutionNote && (
        <div className="rounded-lg bg-emerald-50/70 px-3 py-1.5 text-xs text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
          {t('Resolution', 'Lösning')} ({blocker.resolvedAt}): {blocker.resolutionNote}
        </div>
      )}
    </div>
  );
};

export const BlockerExceptionList: React.FC<{
  items: EscalatedBlocker[];
  viewMode: 'cards' | 'rows';
  emptyMessage: string;
  fixedReviewId?: string;
}> = ({ items, viewMode, emptyMessage, fixedReviewId }) => {
  const { goals, kpis, initiatives, projects, navigate } = useWorkspace();
  const { t, tScope } = useLanguage();

  if (items.length === 0) {
    return <p className="text-xs text-[var(--muted)] py-2">{emptyMessage}</p>;
  }

  if (viewMode === 'cards') {
    return (
      <div data-testid="tier-exceptions-cards" className="space-y-3 min-w-0">
        {items.map((b) => (
          <BlockerBox key={b.id} blocker={b} fixedReviewId={fixedReviewId} />
        ))}
      </div>
    );
  }

  return (
    <div
      data-testid="tier-exceptions-rows"
      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden min-w-0 max-w-full"
    >
      <div className="hidden lg:grid lg:grid-cols-12 gap-3 px-4 py-2.5 bg-[var(--surface-subtle)] border-b border-[var(--border)] text-[11px] font-semibold text-[var(--muted)]">
        <div className="lg:col-span-4">{t('ID & Exception', 'ID & Avvikelse')}</div>
        <div className="lg:col-span-2">{t('Priority & Status', 'Prioritet & Status')}</div>
        <div className="lg:col-span-2">{t('Owner & Unit', 'Ansvarig & Enhet')}</div>
        <div className="lg:col-span-1">{t('Raised', 'Datum')}</div>
        <div className="lg:col-span-3 text-right">{t('Next Action', 'Nästa åtgärd')}</div>
      </div>
      <div className="divide-y divide-[var(--border)]">
        {items.map((b) => {
          const info = blockerTargetInfo(b.targetType, b.targetId, { goals, kpis, initiatives, projects });
          return (
            <div
              key={b.id}
              data-testid={`exception-row-${b.id}`}
              className="px-3.5 sm:px-4 py-3 grid grid-cols-1 lg:grid-cols-12 gap-2 lg:gap-3 items-start lg:items-center hover:bg-[var(--surface-subtle)]/40 transition-colors min-w-0"
            >
              {/* ID, Type/Category & Target Title (opens existing target route, never PulseCard modal) */}
              <div className="lg:col-span-4 min-w-0 space-y-1">
                <button
                  type="button"
                  data-testid={`exception-row-open-${b.id}`}
                  onClick={() => navigate(info.route, info.routeId)}
                  className="text-left w-full min-w-0 cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded"
                >
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-mono font-bold tabular-nums text-[var(--ink)] group-hover:text-teal-600 dark:group-hover:text-teal-400">
                      {b.id}
                    </span>
                    <StatusBadge label={b.category} tone="slate" />
                    {b.isAuto && <StatusBadge label="Auto signal" tone="blue" />}
                  </div>
                  <div className="mt-0.5 text-xs font-semibold text-[var(--ink)] group-hover:text-teal-600 dark:group-hover:text-teal-400 break-words">
                    {info.typeLabel} {info.code} · {info.title}
                  </div>
                </button>
                {b.summary && (
                  <div className="text-[11px] text-[var(--muted)] line-clamp-2 break-words">{b.summary}</div>
                )}
              </div>

              {/* Priority & Status */}
              <div className="lg:col-span-2 flex flex-wrap items-center gap-1.5 min-w-0">
                <StatusBadge label={b.severity} />
                <StatusBadge label={b.status} />
              </div>

              {/* Owner & Scope */}
              <div className="lg:col-span-2 min-w-0 text-xs">
                <div className="font-medium text-[var(--ink)] truncate">
                  {b.owner?.trim() || t('Not specified', 'Ej angivet')}
                </div>
                <div className="text-[11px] text-[var(--muted)] truncate">{tScope(b.scope)}</div>
              </div>

              {/* Raised Date or Verified Source Period */}
              <div className="lg:col-span-1 text-[11px] font-mono tabular-nums text-[var(--muted)]">
                <span className="lg:hidden font-sans font-semibold mr-1">{t('Raised', 'Datum')}:</span>
                {b.raisedAt || b.sourcePeriod || '—'}
              </div>

              {/* Existing Actions (identical handlers & role guards as BlockerBox) */}
              <div className="lg:col-span-3 min-w-0">
                <BlockerActionButtons blocker={b} info={info} fixedReviewId={fixedReviewId} align="end" />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const BlockerSection: React.FC<{
  targetType: EscalatedBlocker['targetType'];
  targetId: string;
  title?: string;
}> = ({ targetType, targetId, title }) => {
  const { blockers, goals, initiatives, projects, activeRole, escalateBlocker } = useWorkspace();
  const { t } = useLanguage();
  const canEsc = canEscalateTarget(targetType, targetId, { activeRole, goals, initiatives, projects });
  const related = blockers.filter((b) => b.targetType === targetType && b.targetId === targetId);
  const openCount = related.filter((b) => b.status !== 'Resolved').length;
  const displayTitle = title || t('Escalated Blockers & PDCA Support', 'Eskalerade hinder & PDCA-stöd');

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--card-shadow)] p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-[var(--ink)]">{displayTitle}</h3>
          <p className="text-xs text-[var(--muted)]">
            {openCount} {t('open', 'öppna')} · {related.length - openCount} {t('resolved', 'lösta')}
          </p>
        </div>
        {canEsc && (
          <button
            type="button"
            onClick={() => escalateBlocker(targetType, targetId)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-600/25 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-500/15 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-300 no-print cursor-pointer"
          >
            <Flag className="w-3.5 h-3.5" />
            {t('Escalate Blocker', 'Eskalera hinder')}
          </button>
        )}
      </div>

      {related.length === 0 ? (
        <p className="text-xs text-[var(--muted)] py-2">
          {t(
            `No escalated blockers logged for ${targetId}. Escalate an obstacle whenever management support or cross-functional decision is required.`,
            `Inga eskalerade hinder är loggade för ${targetId}. Eskalera ett hinder när ledningsstöd eller tvärfunktionellt beslut behövs.`
          )}
        </p>
      ) : (
        <div className="space-y-3">
          {related.map((b) => (
            <BlockerBox key={b.id} blocker={b} />
          ))}
        </div>
      )}
    </div>
  );
};
