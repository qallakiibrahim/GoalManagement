import React, { useEffect } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { AppRoute, EscalatedBlocker, PulseCard } from '../../types/safeqms';
import { useLanguage } from '../../context/LanguageContext';
import {
  BOARD_MEETING_PAGE_SIZE,
  paginateMeetingItems,
  type BoardMeetingStep,
  type BoardMeetingViewModel,
  type PaginatedSlice,
} from '../../domain/boardMeetingViewModel';
import { Card, StatusBadge } from './Badge';

export interface BoardMeetingPanelProps {
  viewModel: BoardMeetingViewModel;
  step: BoardMeetingStep;
  pages: Record<BoardMeetingStep, number>;
  canReviewWrite: boolean;
  isModalOpen: boolean;
  contextNotice?: string | null;
  onSelectStep: (step: BoardMeetingStep) => void;
  onChangePage: (step: BoardMeetingStep, nextPage: number) => void;
  onExit: () => void;
  onOpenPulseCard: (card: PulseCard) => void;
  onTogglePulseCardDone: (cardId: string) => Promise<unknown> | void;
  onEscalatePulseCard: (cardId: string) => Promise<unknown> | void;
  onToggleTaskStatus: (taskId: string) => Promise<unknown> | void;
  onConvertToPdcaDecision: (
    blockerId: string,
    targetType: EscalatedBlocker['targetType'],
    targetId: string
  ) => Promise<string | null> | void;
  onResolveBlocker: (blockerId: string) => Promise<unknown> | void;
  onReopenBlocker: (blockerId: string) => Promise<unknown> | void;
  onNavigateExternal: (route: AppRoute, id?: string) => void;
}

export const BoardMeetingPanel: React.FC<BoardMeetingPanelProps> = ({
  viewModel,
  step,
  pages,
  canReviewWrite,
  isModalOpen,
  contextNotice,
  onSelectStep,
  onChangePage,
  onExit,
  onOpenPulseCard,
  onTogglePulseCardDone,
  onEscalatePulseCard,
  onToggleTaskStatus,
  onConvertToPdcaDecision,
  onResolveBlocker,
  onReopenBlocker,
  onNavigateExternal,
}) => {
  const { t, tScope } = useLanguage();
  const {
    tier,
    scope,
    readOnly,
    year,
    kpiProvenance,
    kpis,
    safetyCross,
    tier2Units,
    tier1Actions,
    tier23Exceptions,
    priorities,
  } = viewModel;

  // Keyboard support: ArrowLeft / ArrowRight switch steps, Escape exits (when no detail modal is open)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isModalOpen) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onExit();
      } else if (e.key === 'ArrowRight' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (step < 3) {
          e.preventDefault();
          onSelectStep((step + 1) as BoardMeetingStep);
        }
      } else if (e.key === 'ArrowLeft' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (step > 1) {
          e.preventDefault();
          onSelectStep((step - 1) as BoardMeetingStep);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen, step, onSelectStep, onExit]);

  const tierLabel =
    tier === 'tier1'
      ? t('Tier 1 · Team Pulse', 'Nivå 1 · Teampuls')
      : tier === 'tier2'
        ? t('Tier 2 · Site Scorecard', 'Nivå 2 · Anläggning')
        : t('Tier 3 · Obeya', 'Nivå 3 · Obeya');

  const step2Count = tier === 'tier1' ? tier1Actions.length : tier23Exceptions.length;

  const kpiSlice = paginateMeetingItems(kpis, pages[1], BOARD_MEETING_PAGE_SIZE);
  const tier1Slice = paginateMeetingItems(tier1Actions, pages[2], BOARD_MEETING_PAGE_SIZE);
  const exceptionSlice = paginateMeetingItems(tier23Exceptions, pages[2], BOARD_MEETING_PAGE_SIZE);
  const prioritySlice = paginateMeetingItems(priorities, pages[3], BOARD_MEETING_PAGE_SIZE);

  const renderPagination = <T,>(slice: PaginatedSlice<T>, stepNum: BoardMeetingStep, testIdPrefix: string) => {
    if (slice.totalItems === 0) return null;
    return (
      <div
        data-testid={`${testIdPrefix}-pagination`}
        className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border)] text-xs text-[var(--muted)]"
      >
        <div className="font-mono tabular-nums" data-testid={`${testIdPrefix}-count`}>
          {t('Showing', 'Visar')} {slice.startItem}–{slice.endItem} {t('of', 'av')} {slice.totalItems}
        </div>
        {slice.totalPages > 1 && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid={`${testIdPrefix}-prev-page`}
              disabled={!slice.hasPrev}
              onClick={() => onChangePage(stepNum, slice.page - 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>{t('Previous', 'Föregående')}</span>
            </button>
            <span
              data-testid={`${testIdPrefix}-page-indicator`}
              className="px-2 font-mono tabular-nums text-[var(--ink)] font-semibold whitespace-nowrap"
            >
              {t('Page', 'Sida')} {slice.page} / {slice.totalPages}
            </span>
            <button
              type="button"
              data-testid={`${testIdPrefix}-next-page`}
              disabled={!slice.hasNext}
              onClick={() => onChangePage(stepNum, slice.page + 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
            >
              <span>{t('Next', 'Nästa')}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  };

  const stepsMeta: Array<{ num: BoardMeetingStep; label: string; count: number }> = [
    { num: 1, label: t('1. Status', '1. Läget'), count: kpis.length },
    { num: 2, label: t('2. Obstacles & Actions', '2. Hinder & åtgärder'), count: step2Count },
    { num: 3, label: t('3. Next Priorities', '3. Nästa prioriteringar'), count: priorities.length },
  ];

  return (
    <section
      data-testid="board-meeting-panel"
      data-tier={tier}
      data-step={step}
      aria-label={t('Guided board meeting', 'Guidat tavelmöte')}
      className="min-w-0 max-w-full"
    >
      <Card className="p-4 sm:p-5 space-y-5 min-w-0 max-w-full">
        {/* Compact Header: Always shows active tier, scope, read-only state, and Exit control */}
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[var(--border)]">
          <div className="min-w-0 space-y-1 flex-1 basis-60">
            <div
              data-testid="board-meeting-context"
              className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--muted)]"
            >
              <span className="font-semibold text-teal-700 dark:text-teal-400">{tierLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-[var(--ink)]">{tScope(scope)}</span>
              {readOnly && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    data-testid="board-meeting-readonly-label"
                    className="inline-flex items-center gap-1 font-semibold text-[var(--ink)]"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                    {t('Auditor · Read-only', 'Revisor · Läsläge')}
                  </span>
                </>
              )}
            </div>
            <h2 className="text-base sm:text-lg font-bold text-[var(--ink)] tracking-tight break-words">
              {t('Guided Board Meeting', 'Guidat tavelmöte')}
            </h2>
            <p className="text-xs text-[var(--muted)] leading-relaxed break-words">
              {t(
                'Walk through live board data in three focused steps. Use Left/Right arrows to switch steps or Esc to exit.',
                'Gå igenom tavlans verkliga läge i tre korta steg. Använd vänster-/högerpil för att byta steg eller Esc för att avsluta.'
              )}
            </p>
          </div>

          <button
            type="button"
            data-testid="board-meeting-exit"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            <span>{t('Exit board meeting', 'Avsluta tavelmöte')}</span>
          </button>
        </div>

        {contextNotice && (
          <div
            data-testid="board-meeting-context-notice"
            role="status"
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs text-[var(--ink)]"
          >
            {contextNotice}
          </div>
        )}

        {/* 3-Step Segmented Stepper */}
        <div
          role="tablist"
          aria-label={t('Board meeting steps', 'Steg i tavelmötet')}
          className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/60 p-1"
        >
          {stepsMeta.map((s) => {
            const active = step === s.num;
            return (
              <button
                key={s.num}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`board-meeting-step-tab-${s.num}`}
                onClick={() => onSelectStep(s.num)}
                className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer min-w-0 ${
                  active
                    ? 'bg-teal-700 text-white dark:bg-teal-600'
                    : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface)]/70'
                }`}
              >
                <span className="truncate">{s.label}</span>
                <span
                  className={`font-mono tabular-nums shrink-0 ${
                    active ? 'text-white/90' : 'text-[var(--muted)]'
                  }`}
                >
                  {s.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* STEP 1: LÄGET (Status — Monthly KPIs + Safety Cross + Tier 2 Unit Summary) */}
        {step === 1 && (
          <div data-testid="board-meeting-step-1" className="space-y-5 min-w-0">
            <div className="space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-bold text-[var(--ink)]">
                  {t('Step 1 · Current Status', 'Steg 1 · Läget')}
                </h3>
                <div className="text-xs font-mono tabular-nums text-[var(--muted)]">
                  {kpis.length} KPI · {viewModel.deviatingKpiCount} {t('deviating', 'avvikande')} ·{' '}
                  {viewModel.notMeasuredKpiCount} {t('not measured', 'ej mätta')}
                </div>
              </div>
              <p
                data-testid="board-meeting-period-disclaimer"
                className="text-xs text-[var(--muted)]"
              >
                {kpiProvenance.allExplicitMatch && year
                  ? t(
                      `KPI values come from monthly series (${year}) and show each KPI's latest measured month — no daily or weekly outcomes are fabricated. Missing readings remain neutral; 0 is treated as a real measurement.`,
                      `KPI-värden bygger på månadsserier (${year}) och visar senaste uppmätta månad per KPI – inga dygns- eller veckoutfall skapas. Saknad mätning visas neutralt och 0 räknas som mätt värde.`
                    )
                  : kpiProvenance.hasUnrecorded && kpiProvenance.explicitYears.length === 0
                    ? t(
                        `KPI values come from preserved legacy monthly series (Year not recorded) and are not attributed to strategy year ${year} (Not measured for ${year}) — no daily or weekly outcomes are fabricated. Missing readings remain neutral; 0 is treated as a real measurement.`,
                        `KPI-värden bygger på bevarade månadsserier utan dokumenterat källår (År ej dokumenterat) och tillskrivs inte strategiår ${year} (Ej mätt för ${year}) – inga dygns- eller veckoutfall skapas. Saknad mätning visas neutralt och 0 räknas som mätt värde.`
                      )
                    : kpiProvenance.hasOtherYear && !kpiProvenance.hasUnrecorded
                      ? t(
                          `Selected strategy year is ${year}, while KPI values come from ${kpiProvenance.explicitYears.join(', ')} monthly series — period tracking for ${year} is Not measured and historical readings retain their authentic year. Missing readings remain neutral; 0 is treated as a real measurement.`,
                          `Valt strategiår är ${year}, men KPI-värdena bygger på månadsserier för ${kpiProvenance.explicitYears.join(', ')} – perioduppföljning för ${year} är Ej mätt och historiska utfall behåller sitt faktiska år. Saknad mätning visas neutralt och 0 räknas som mätt värde.`
                        )
                      : t(
                          `KPI values come from monthly series and each KPI displays its documented year or "Year not recorded" — never attributed to ${year} without a matching source year. Missing readings remain neutral; 0 is treated as a real measurement.`,
                          `KPI-värden bygger på månadsserier och varje KPI visar sitt faktiska år eller "År ej dokumenterat" – tillskrivs aldrig strategiår ${year} utan matchande källår. Saknad mätning visas neutralt och 0 räknas som mätt värde.`
                        )}
              </p>
            </div>

            {/* Safety Cross summary (when on Tier 1 or when data exists for active scope) */}
            {(tier === 'tier1' || safetyCross.hasData) && (
              <div
                data-testid="board-meeting-safety-cross"
                className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/40 px-4 py-3 space-y-1.5 min-w-0"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="text-xs font-bold text-[var(--ink)]">
                    {t('Safety & Quality Cross', 'Säkerhets- & Kvalitetskors')}{' '}
                    <span className="font-normal text-[var(--muted)]">
                      · {safetyCross.monthLabel} ({safetyCross.month})
                    </span>
                  </div>
                  <div className="text-xs font-mono tabular-nums text-[var(--muted)]">
                    {t('YTD', 'Ack.')} {safetyCross.ytdYear} ({safetyCross.ytdMonthsLogged} {t('mo', 'mån')}):{' '}
                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                      {safetyCross.ytdGreen} OK
                    </span>{' '}
                    ·{' '}
                    <span className="text-amber-700 dark:text-amber-400 font-semibold">
                      {safetyCross.ytdAmber} {t('NM', 'Tillb')}
                    </span>{' '}
                    ·{' '}
                    <span className="text-rose-700 dark:text-rose-400 font-semibold">
                      {safetyCross.ytdRed} {t('Inc', 'Inc')}
                    </span>
                  </div>
                </div>
                {safetyCross.loggedDays === 0 ? (
                  <p className="text-xs text-[var(--muted)]">
                    {t(
                      `No Safety Cross days logged for ${tScope(scope)} in ${safetyCross.monthLabel}.`,
                      `Inga dagar loggade i säkerhetskorset för ${tScope(scope)} under ${safetyCross.monthLabel}.`
                    )}
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums">
                    <span className="text-[var(--muted)]">
                      {safetyCross.loggedDays} {t('logged days', 'loggade dagar')}:
                    </span>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {safetyCross.green} OK
                    </span>
                    <span className="font-semibold text-amber-700 dark:text-amber-400">
                      {safetyCross.amber} {t('Near-miss', 'Tillbud')}
                    </span>
                    <span className="font-semibold text-rose-700 dark:text-rose-400">
                      {safetyCross.red} {t('Incident', 'Incident')}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Tier 2 Unit Risk Snapshot (compact read-only breakdown per authorized unit in scope) */}
            {tier === 'tier2' && tier2Units.length > 0 && (
              <div
                data-testid="board-meeting-tier2-units"
                className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/30 px-4 py-3 space-y-2 min-w-0"
              >
                <div className="text-xs font-bold text-[var(--ink)]">
                  {t('Units in active scope', 'Enheter i aktivt scope')}{' '}
                  <span className="font-mono tabular-nums text-[var(--muted)]">({tier2Units.length})</span>
                </div>
                <div className="divide-y divide-[var(--border)]">
                  {tier2Units.map((u) => (
                    <div
                      key={u.scope}
                      className="py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-semibold text-[var(--ink)]">{tScope(u.scope)}</span>
                      <span className="font-mono tabular-nums text-[var(--muted)]">
                        {u.riskKpiCount} {t('risk KPIs', 'risk-KPI')} · {u.openBlockerCount}{' '}
                        {t('open blockers', 'öppna hinder')} · {u.openPulseCount}{' '}
                        {t('open cards', 'öppna kort')} · {u.redSafetyDays}{' '}
                        {t('red safety days', 'röda dagar')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Scoped KPI List (max 5 per page, explicit period & neutral missing handling) */}
            {kpiSlice.totalItems === 0 ? (
              <div
                data-testid="board-meeting-kpis-empty"
                className="rounded-xl border border-dashed border-[var(--border-strong)] p-5 text-center text-xs text-[var(--muted)]"
              >
                {t(
                  `No KPIs are linked to ${tScope(scope)}.`,
                  `Inga KPI:er är kopplade till ${tScope(scope)}.`
                )}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)] border-t border-b border-[var(--border)]">
                {kpiSlice.items.map((item) => {
                  const hasActual = item.status.actual !== undefined;
                  const isOtherExplicitYear = item.provenance === 'explicit_other_year';
                  const isUnrecordedLegacy = item.provenance === 'unrecorded';
                  const isNotCurrentYear = item.provenance !== 'explicit_match';
                  const targetDisplay =
                    item.plannedTarget !== null ? `${item.plannedTarget} ${item.kpi.unit}`.trim() : '—';
                  const actualDisplay = hasActual
                    ? `${item.status.actual} ${item.kpi.unit}`.trim()
                    : t('Not measured', 'Ej mätt');
                  return (
                    <div
                      key={item.kpi.id}
                      data-testid={`meeting-kpi-${item.kpi.id}`}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0"
                    >
                      <div className="min-w-0 space-y-1 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-bold tabular-nums text-[var(--muted)]">
                            {item.kpi.id}
                          </span>
                          {item.kpi.isSharedAcrossScopes && (
                            <span
                              data-testid={`meeting-kpi-shared-${item.kpi.id}`}
                              className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
                            >
                              {t('Shared KPI', 'Gemensam KPI')}
                            </span>
                          )}
                          {!item.kpi.isSharedAcrossScopes && item.kpi.ownerUnitId && (
                            <span className="font-mono text-[10px] text-[var(--muted)]">
                              {item.kpi.ownerUnitId}
                            </span>
                          )}
                          <StatusBadge label={isNotCurrentYear ? 'Not measured' : item.status.label} />
                          <span
                            data-testid={`meeting-kpi-period-${item.kpi.id}`}
                            className="text-[11px] text-[var(--muted)]"
                          >
                            {isOtherExplicitYear
                              ? item.measuredPeriodLabel
                                ? `${t('Not measured', 'Ej mätt')} (${year}) · ${t('Historical', 'Historisk')}: ${item.measuredPeriodLabel}`
                                : `${t('Not measured', 'Ej mätt')} (${year})`
                              : isUnrecordedLegacy
                                ? item.measuredPeriodLabel
                                  ? `${t('Not measured', 'Ej mätt')} (${year}) · ${t('Preserved', 'Bevarat')}: ${item.measuredPeriodLabel}`
                                  : `${t('Not measured', 'Ej mätt')} (${year}) · ${t('Monthly series · No measured month', 'Månadsserie · Ingen uppmätt månad')}`
                                : item.measuredPeriodLabel
                                  ? `${t('Monthly series', 'Månadsserie')} · ${item.measuredPeriodLabel}`
                                  : t('Monthly series · No measured month', 'Månadsserie · Ingen uppmätt månad')}
                          </span>
                        </div>
                        <div className="text-sm font-semibold text-[var(--ink)] break-words">
                          {item.kpi.name}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 shrink-0">
                        <div
                          data-testid={`meeting-kpi-values-${item.kpi.id}`}
                          className="text-left sm:text-right font-mono tabular-nums"
                        >
                          {isNotCurrentYear ? (
                            <>
                              <div className="text-sm font-bold text-[var(--muted)]">
                                {t('Not measured', 'Ej mätt')} ({year})
                              </div>
                              {hasActual && (
                                <div className="text-[11px] text-[var(--muted)]">
                                  {isOtherExplicitYear
                                    ? `${t('Historical', 'Historisk')} (${item.sourceYear})`
                                    : t('Preserved (Year not recorded)', 'Bevarat (År ej dokumenterat)')}
                                  : {actualDisplay} / {t('Target', 'Mål')}: {targetDisplay}
                                </div>
                              )}
                            </>
                          ) : (
                            <>
                              <div
                                className={`text-sm font-bold ${
                                  hasActual ? 'text-[var(--ink)]' : 'text-[var(--muted)]'
                                }`}
                              >
                                {actualDisplay}
                              </div>
                              <div className="text-[11px] text-[var(--muted)]">
                                {t('Target', 'Mål')}: {targetDisplay}
                              </div>
                            </>
                          )}
                        </div>
                        <button
                          type="button"
                          data-testid={`meeting-kpi-open-${item.kpi.id}`}
                          onClick={() => onNavigateExternal('kpis', item.kpi.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
                        >
                          <span>{t('Open KPI', 'Öppna KPI')}</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {renderPagination(kpiSlice, 1, 'meeting-step1')}
          </div>
        )}

        {/* STEP 2: HINDER & ÅTGÄRDER (Tier 1 = PulseCards only; Tier 2/3 = Blockers/Auto Signals only) */}
        {step === 2 && (
          <div data-testid="board-meeting-step-2" className="space-y-4 min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <h3 className="text-sm font-bold text-[var(--ink)]">
                  {tier === 'tier1'
                    ? t('Step 2 · Team Pulse Cards & Actions', 'Steg 2 · Hinder & åtgärder (Pulskort)')
                    : t(
                        'Step 2 · Escalated Blockers & Auto Signals',
                        'Steg 2 · Eskalerade hinder & autosignaler'
                      )}
                </h3>
                <p className="text-xs text-[var(--muted)]">
                  {tier === 'tier1'
                    ? t(
                        'Prioritized with escalated, overdue, and open team cards first. Click any card to inspect details and return here.',
                        'Prioriterad med eskalerade, försenade och öppna teamkort först. Klicka på ett kort för detaljer och återgå hit.'
                      )
                    : t(
                        'Shows exact escalated blockers and auto signals for this scope, prioritized by severity.',
                        'Visar faktiska eskalerade hinder och autosignaler i valt scope, prioriterade efter allvarlighetsgrad.'
                      )}
                </p>
              </div>
              {tier === 'tier3' && (
                <button
                  type="button"
                  data-testid="meeting-tier3-open-pdca"
                  onClick={() => onNavigateExternal('reviews')}
                  className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded cursor-pointer whitespace-nowrap shrink-0"
                >
                  {t('Open PDCA Reviews →', 'Öppna PDCA-genomgångar →')}
                </button>
              )}
            </div>

            {tier === 'tier1' ? (
              tier1Slice.totalItems === 0 ? (
                <div
                  data-testid="board-meeting-step2-empty"
                  className="rounded-xl border border-dashed border-[var(--border-strong)] p-5 text-center text-xs text-[var(--muted)]"
                >
                  {t(
                    `No PulseCards found in ${tScope(scope)}.`,
                    `Inga pulskort finns i ${tScope(scope)}.`
                  )}
                </div>
              ) : (
                <>
                  <div className="divide-y divide-[var(--border)] border-t border-b border-[var(--border)]">
                    {tier1Slice.items.map((item) => {
                      const c = item.card;
                      return (
                        <div
                          key={c.id}
                          data-testid={`meeting-action-card-${c.id}`}
                          className="py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 min-w-0"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <button
                              type="button"
                              data-testid={`meeting-open-card-${c.id}`}
                              onClick={() => onOpenPulseCard(c)}
                              className="text-left w-full min-w-0 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded cursor-pointer"
                            >
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-mono font-bold tabular-nums text-[var(--ink)] group-hover:text-teal-700 dark:group-hover:text-teal-400">
                                  {c.id}
                                </span>
                                <StatusBadge label={c.status} />
                                <StatusBadge label={c.routeType} />
                                {item.isOverdue && (
                                  <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                                    {t('Overdue', 'Försenad')}
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 text-sm font-semibold text-[var(--ink)] group-hover:text-teal-700 dark:group-hover:text-teal-400 break-words">
                                {c.title}
                              </div>
                            </button>
                            <div className="text-xs text-[var(--muted)] break-words">
                              {c.owner} <span aria-hidden="true">·</span> {tScope(c.scope)}
                              {c.due ? (
                                <>
                                  {' '}
                                  <span aria-hidden="true">·</span>{' '}
                                  <span className="font-mono tabular-nums">
                                    {t('Due', 'Slutdatum')} {c.due}
                                  </span>
                                </>
                              ) : null}
                              {c.kpi ? (
                                <>
                                  {' '}
                                  <span aria-hidden="true">·</span>{' '}
                                  <span className="font-mono">{c.kpi}</span>
                                </>
                              ) : null}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              data-testid={`meeting-inspect-card-${c.id}`}
                              onClick={() => onOpenPulseCard(c)}
                              className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
                            >
                              {t('Details', 'Öppna kort')}
                            </button>
                            {!readOnly && (
                              <>
                                <button
                                  type="button"
                                  data-testid={`meeting-card-done-${c.id}`}
                                  onClick={() => onTogglePulseCardDone(c.id)}
                                  className="rounded-lg border border-[var(--border-strong)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
                                >
                                  {c.status === 'Done' ? t('Reopen', 'Återöppna') : t('✓ Done', '✓ Klar')}
                                </button>
                                {c.status !== 'Escalated' && c.status !== 'Done' && (
                                  <button
                                    type="button"
                                    data-testid={`meeting-card-escalate-${c.id}`}
                                    onClick={() => onEscalatePulseCard(c.id)}
                                    className="rounded-lg border border-rose-600/25 bg-rose-500/10 px-2.5 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-500/15 dark:border-rose-400/25 dark:bg-rose-400/10 dark:text-rose-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 cursor-pointer whitespace-nowrap"
                                  >
                                    {t('↑ Escalate', '↑ Eskalera')}
                                  </button>
                                )}
                              </>
                            )}
                            {c.project && (
                              <button
                                type="button"
                                data-testid={`meeting-card-a3-${c.id}`}
                                onClick={() => onNavigateExternal('project', c.project)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] px-2.5 py-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
                              >
                                <span>A3 {c.project}</span>
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {renderPagination(tier1Slice, 2, 'meeting-step2')}
                </>
              )
            ) : exceptionSlice.totalItems === 0 ? (
              <div
                data-testid="board-meeting-step2-empty"
                className="rounded-xl border border-dashed border-[var(--border-strong)] p-5 text-center text-xs text-[var(--muted)]"
              >
                {t(
                  `No open escalated blockers or auto signals in ${tScope(scope)}.`,
                  `Inga öppna eskalerade hinder eller autosignaler i ${tScope(scope)}.`
                )}
              </div>
            ) : (
              <>
                <div className="divide-y divide-[var(--border)] border-t border-b border-[var(--border)]">
                  {exceptionSlice.items.map((item) => {
                    const b = item.blocker;
                    const info = item.targetInfo;
                    return (
                      <div
                        key={b.id}
                        data-testid={`meeting-exception-row-${b.id}`}
                        className="py-3 flex flex-col lg:flex-row lg:items-start justify-between gap-3 min-w-0"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono font-bold tabular-nums text-[var(--ink)]">{b.id}</span>
                            <StatusBadge label={b.severity} />
                            <StatusBadge label={b.status} />
                            <span className="text-[11px] text-[var(--muted)]">
                              {b.isAuto ? t('Auto signal', 'Autosignal') : b.category}
                            </span>
                          </div>
                          <button
                            type="button"
                            data-testid={`meeting-exception-open-${b.id}`}
                            onClick={() => onNavigateExternal(info.route, info.routeId)}
                            className="text-left text-sm font-semibold text-[var(--ink)] hover:text-teal-700 dark:hover:text-teal-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded cursor-pointer break-words"
                          >
                            {info.typeLabel} {info.code} · {info.title}
                          </button>
                          <div className="text-xs text-[var(--muted)] break-words">
                            {b.owner?.trim() || t('Not specified', 'Ej angivet')}{' '}
                            <span aria-hidden="true">·</span> {tScope(b.scope)}
                            {b.sourcePeriod ? (
                              <>
                                {' '}
                                <span aria-hidden="true">·</span>{' '}
                                <span className="font-mono tabular-nums">
                                  {t('Period', 'Period')} {b.sourcePeriod}
                                </span>
                              </>
                            ) : null}
                            {b.raisedAt ? (
                              <>
                                {' '}
                                <span aria-hidden="true">·</span>{' '}
                                <span className="font-mono tabular-nums">
                                  {t('Raised', 'Rapporterad')} {b.raisedAt}
                                </span>
                              </>
                            ) : null}
                          </div>
                          {b.summary && (
                            <p className="text-xs text-[var(--muted)] break-words">{b.summary}</p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            data-testid={`meeting-exception-target-${b.id}`}
                            onClick={() => onNavigateExternal(info.route, info.routeId)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
                          >
                            <span>
                              {t('Open', 'Öppna')} {info.code}
                            </span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                          {b.reviewId && (
                            <button
                              type="button"
                              data-testid={`meeting-exception-review-${b.id}`}
                              onClick={() => onNavigateExternal('review', b.reviewId)}
                              className="rounded-lg border border-teal-600/25 bg-teal-600/10 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-600/15 dark:border-teal-400/25 dark:bg-teal-400/10 dark:text-teal-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
                            >
                              {t('Review', 'Genomgång')} {b.reviewId}
                            </button>
                          )}
                          {!readOnly && canReviewWrite && b.status !== 'Resolved' && !b.reviewId && (
                            <button
                              type="button"
                              data-testid={`meeting-exception-pdca-${b.id}`}
                              onClick={async () => {
                                const revId = await onConvertToPdcaDecision(
                                  b.isAuto ? '' : b.id,
                                  b.targetType,
                                  b.targetId
                                );
                                if (revId) onNavigateExternal('review', revId);
                              }}
                              className="rounded-lg bg-teal-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
                            >
                              {t('Log PDCA Decision', 'Logga PDCA-beslut')}
                            </button>
                          )}
                          {!readOnly && !b.isAuto && canReviewWrite && b.status !== 'Resolved' && (
                            <button
                              type="button"
                              data-testid={`meeting-exception-resolve-${b.id}`}
                              onClick={() => onResolveBlocker(b.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-600/25 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-500/15 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 cursor-pointer whitespace-nowrap"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{t('Resolve', 'Lös')}</span>
                            </button>
                          )}
                          {!readOnly && !b.isAuto && canReviewWrite && b.status === 'Resolved' && (
                            <button
                              type="button"
                              data-testid={`meeting-exception-reopen-${b.id}`}
                              onClick={() => onReopenBlocker(b.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] px-2.5 py-1.5 text-xs font-semibold text-[var(--muted)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{t('Reopen', 'Återöppna')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {renderPagination(exceptionSlice, 2, 'meeting-step2')}
              </>
            )}
          </div>
        )}

        {/* STEP 3: NÄSTA PRIORITERINGAR (Real accountability & real deadlines only — NO fake saved report) */}
        {step === 3 && (
          <div data-testid="board-meeting-step-3" className="space-y-4 min-w-0">
            <div className="space-y-0.5">
              <h3 className="text-sm font-bold text-[var(--ink)]">
                {t('Step 3 · Next Priorities & Ownership', 'Steg 3 · Nästa prioriteringar')}
              </h3>
              <p className="text-xs text-[var(--muted)]">
                {t(
                  'Open commitments with real owners and actual due dates from existing board records.',
                  'Öppna prioriteringar med verklig ansvarig och faktiskt slutdatum direkt från befintliga poster.'
                )}
              </p>
            </div>

            {prioritySlice.totalItems === 0 ? (
              <div
                data-testid="board-meeting-step3-empty"
                className="rounded-xl border border-dashed border-[var(--border-strong)] p-5 text-center text-xs text-[var(--muted)]"
              >
                {t(
                  `No open priorities recorded for ${tScope(scope)}.`,
                  `Inga öppna prioriteringar finns för ${tScope(scope)}.`
                )}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)] border-t border-b border-[var(--border)]">
                {prioritySlice.items.map((item) => {
                  const kindLabel =
                    item.kind === 'pulse_card'
                      ? t('Pulse Card', 'Pulskort')
                      : item.kind === 'task'
                        ? t('Team Task', 'Teamuppgift')
                        : item.kind === 'pdca_decision'
                          ? t('PDCA Decision', 'PDCA-beslut')
                          : item.blocker?.isAuto
                            ? t('Auto signal', 'Autosignal')
                            : t('Blocker', 'Hinder');

                  const handleOpen = () => {
                    if (item.card) {
                      onOpenPulseCard(item.card);
                    } else if (item.targetRoute) {
                      onNavigateExternal(item.targetRoute.route, item.targetRoute.routeId);
                    }
                  };

                  return (
                    <div
                      key={item.key}
                      data-testid={`meeting-priority-${item.id}`}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-bold tabular-nums text-[var(--ink)]">{item.id}</span>
                          <span className="text-[11px] text-[var(--muted)]">{kindLabel}</span>
                          <StatusBadge label={item.status} />
                          {item.isOverdue && (
                            <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                              {t('Overdue', 'Försenad')}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          data-testid={`meeting-priority-open-${item.id}`}
                          onClick={handleOpen}
                          className="text-left text-sm font-semibold text-[var(--ink)] hover:text-teal-700 dark:hover:text-teal-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded cursor-pointer break-words"
                        >
                          {item.title}
                        </button>
                        <div className="text-xs text-[var(--muted)] break-words">
                          {t('Owner', 'Ansvarig')}:{' '}
                          <span className="font-medium text-[var(--ink)]">
                            {item.owner?.trim() || t('Not specified', 'Ej angivet')}
                          </span>{' '}
                          <span aria-hidden="true">·</span> {tScope(item.scope)}{' '}
                          <span aria-hidden="true">·</span>{' '}
                          {item.due ? (
                            <span className="font-mono tabular-nums text-[var(--ink)]">
                              {t('Due', 'Slutdatum')}: {item.due}
                            </span>
                          ) : item.raisedAt ? (
                            <span className="font-mono tabular-nums">
                              {t('Raised', 'Rapporterad')}: {item.raisedAt} ·{' '}
                              {t('No due date', 'Inget slutdatum')}
                            </span>
                          ) : (
                            <span>{t('No due date set', 'Inget slutdatum angivet')}</span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {item.task && !readOnly && (
                          <button
                            type="button"
                            data-testid={`meeting-priority-task-toggle-${item.task.id}`}
                            onClick={() => onToggleTaskStatus(item.task!.id)}
                            className="rounded-lg border border-[var(--border-strong)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
                          >
                            {t('Cycle status', 'Byt status')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleOpen}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
                        >
                          <span>
                            {item.card
                              ? t('Open card', 'Öppna kort')
                              : item.targetRoute
                                ? `${t('Open', 'Öppna')} ${item.targetRoute.code}`
                                : t('Open', 'Öppna')}
                          </span>
                          {!item.card && <ArrowUpRight className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {renderPagination(prioritySlice, 3, 'meeting-step3')}

            <p
              data-testid="board-meeting-no-report-note"
              className="text-[11px] text-[var(--muted)] pt-1"
            >
              {t(
                'Board meeting mode reads live board items directly — no separate meeting report or saved reflection is created.',
                'Tavelmötet visar befintliga poster direkt från tavlan – ingen separat mötesrapport eller sparad reflektion skapas.'
              )}
            </p>
          </div>
        )}

        {/* Stepper Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border)]">
          <button
            type="button"
            data-testid="board-meeting-prev-step"
            disabled={step === 1}
            onClick={() => step > 1 && onSelectStep((step - 1) as BoardMeetingStep)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{t('Previous step', 'Föregående steg')}</span>
          </button>

          <div className="text-xs font-mono tabular-nums text-[var(--muted)]">
            {t('Step', 'Steg')} {step} / 3
          </div>

          {step < 3 ? (
            <button
              type="button"
              data-testid="board-meeting-next-step"
              onClick={() => onSelectStep((step + 1) as BoardMeetingStep)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
            >
              <span>{t('Next step', 'Nästa steg')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              data-testid="board-meeting-finish"
              onClick={onExit}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 cursor-pointer whitespace-nowrap"
            >
              <span>{t('Exit board meeting', 'Avsluta tavelmöte')}</span>
            </button>
          )}
        </div>
      </Card>
    </section>
  );
};
