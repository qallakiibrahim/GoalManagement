// Isolated Hierarchy Test Preview UI.
// Reuses real domain logic from src/domain/orgHierarchy.ts, src/domain/syncEngine.ts,
// src/domain/basicWorkView.ts, and src/context/LanguageContext.tsx, backed strictly by
// real local Firestore Emulator reads & writes (demo-safeqms-hierarchy).
// NEVER imported by src/main.tsx or src/App.tsx.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Eye,
  Lock,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  buildExecutiveOrgSummary,
  buildOrgHierarchyIndex,
  canWriteUnitTask,
  getUnitBreadcrumb,
  isOrgWideRole,
  selectSeparatedUnitGoals,
} from '../../src/domain/orgHierarchy';
import { computeKpiStatus } from '../../src/domain/syncEngine';
import { formatGoalPerformanceText } from '../../src/domain/basicWorkView';
import { useLanguage } from '../../src/context/LanguageContext';
import type { KpiMetric } from '../../src/types/safeqms';
import {
  ALLOWED_EMULATOR_PROJECT_ID,
  EmulatorKpiDefinition,
  EmulatorKpiSeries,
  EmulatorPulseCardRecord,
  EmulatorWorkspaceSnapshot,
  FirestoreSdkOps,
  completeOwnTaskInEmulator,
  loadScopedWorkspaceFromEmulator,
  saveUnitKpiActualInEmulator,
} from './emulatorDataClient';

export interface HierarchyPreviewViewProps {
  db: any;
  ops: FirestoreSdkOps;
  workspaceId: string;
  uid: string;
  projectId?: string;
  host?: string;
}

function toMetricForStatus(def: EmulatorKpiDefinition, ser: EmulatorKpiSeries): KpiMetric {
  return {
    id: ser.id,
    workspaceId: ser.workspaceId,
    ownerUid: '',
    memberUids: [],
    name: def.name,
    unit: def.unit,
    direction: def.direction,
    tolerance: def.tolerance,
    targets: ser.targets,
    values: ser.values,
  };
}

export const HierarchyPreviewView: React.FC<HierarchyPreviewViewProps> = ({
  db,
  ops,
  workspaceId,
  uid,
  projectId = ALLOWED_EMULATOR_PROJECT_ID,
  host = '127.0.0.1',
}) => {
  const { lang } = useLanguage();
  const [snapshot, setSnapshot] = useState<EmulatorWorkspaceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [openedPulseCard, setOpenedPulseCard] = useState<EmulatorPulseCardRecord | null>(null);
  const [kpiDrafts, setKpiDrafts] = useState<Record<string, string>>({});
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [selectedUnitId, setSelectedUnitId] = useState<string>('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await loadScopedWorkspaceFromEmulator({
        db,
        ops,
        projectId,
        host,
        workspaceId,
        uid,
      });
      setSnapshot(next);
      setSelectedUnitId((prev) => {
        if (prev && next.orgUnits.some((u) => u.id === prev)) return prev;
        if (next.member.assignedUnitIds.length > 0) return next.member.assignedUnitIds[0];
        const orgUnit = next.orgUnits.find((u) => u.kind === 'organization');
        return orgUnit ? orgUnit.id : '';
      });
    } catch (err: any) {
      setError(err?.message || String(err));
      setSnapshot(null);
    } finally {
      setLoading(false);
    }
  }, [db, ops, projectId, host, workspaceId, uid]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const hierarchyIndex = useMemo(
    () => buildOrgHierarchyIndex(snapshot?.orgUnits || []),
    [snapshot?.orgUnits]
  );

  const principal = useMemo(
    () =>
      snapshot
        ? {
            uid: snapshot.member.uid,
            role: snapshot.member.safeqmsRole,
            assignedUnitIds: snapshot.member.assignedUnitIds,
          }
        : null,
    [snapshot]
  );

  const defMap = useMemo(() => {
    const map = new Map<string, EmulatorKpiDefinition>();
    for (const d of snapshot?.kpiDefinitions || []) map.set(d.id, d);
    return map;
  }, [snapshot?.kpiDefinitions]);

  const assignedBreadcrumbs = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.member.assignedUnitIds
      .map((id) => ({ id, label: getUnitBreadcrumb(hierarchyIndex, id) }))
      .filter((x) => Boolean(x.label));
  }, [snapshot, hierarchyIndex]);

  const executiveSummary = useMemo(() => {
    if (!snapshot || !principal || !isOrgWideRole(principal.role)) return null;
    return buildExecutiveOrgSummary({
      index: hierarchyIndex,
      principal,
      goals: snapshot.allGoals,
    });
  }, [snapshot, principal, hierarchyIndex]);

  const directorSeparatedGoals = useMemo(() => {
    if (!snapshot || !principal || !selectedUnitId) return null;
    return selectSeparatedUnitGoals({
      index: hierarchyIndex,
      principal,
      selectedUnitId,
      goals: snapshot.allGoals,
    });
  }, [snapshot, principal, selectedUnitId, hierarchyIndex]);

  const handleCompleteTask = async (taskId: string) => {
    if (busyId) return;
    setBusyId(taskId);
    setSaveMessage(null);
    setError(null);
    try {
      await completeOwnTaskInEmulator({
        db,
        ops,
        projectId,
        host,
        workspaceId,
        taskId,
        updatedAt: '2027-02-05',
      });
      await loadData();
      setSaveMessage(`Uppgift ${taskId} sparad som klar i lokal emulator.`);
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveKpiActual = async (series: EmulatorKpiSeries) => {
    if (busyId) return;
    const raw = (kpiDrafts[series.id] || '').trim();
    const numeric = Number(raw);
    if (!raw || !Number.isFinite(numeric)) {
      setError('Ange ett giltigt numeriskt utfall innan sparning.');
      return;
    }
    setBusyId(series.id);
    setSaveMessage(null);
    setError(null);
    try {
      const nextValues = [...series.values];
      // Write into first empty slot (month index 2 = March in synthetic fixtures), or index 0
      const targetIdx = nextValues.findIndex((v) => v === null || v === undefined);
      const writeIdx = targetIdx >= 0 ? targetIdx : nextValues.length - 1;
      nextValues[writeIdx] = numeric;

      await saveUnitKpiActualInEmulator({
        db,
        ops,
        projectId,
        host,
        workspaceId,
        seriesId: series.id,
        values: nextValues,
      });
      await loadData();
      setSaveMessage(`KPI-utfall sparat för ${getUnitBreadcrumb(hierarchyIndex, series.unitId)}.`);
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <div data-testid="preview-loading" className="p-6 text-sm text-[var(--muted)]">
        Läser syntetisk arbetsyta från lokal Firestore-emulator ({projectId})...
      </div>
    );
  }

  if (error && !snapshot) {
    return (
      <div
        role="alert"
        data-testid="preview-error"
        className="max-w-3xl mx-auto p-6 rounded-xl border border-rose-300 bg-rose-50 text-rose-900 space-y-2"
      >
        <h2 className="font-semibold">Kunde inte läsa från lokal Firestore-emulator</h2>
        <p className="text-xs font-mono">{error}</p>
      </div>
    );
  }

  if (!snapshot || !principal) return null;

  const role = snapshot.member.safeqmsRole;
  const isAuditor = role === 'Auditor';
  const isBasic = role === 'Basic user';
  const isDirector = role === 'Department director';
  const isExecutive = isOrgWideRole(role);
  const hasZeroAssignment = !isExecutive && snapshot.member.assignedUnitIds.length === 0;

  const openTasks = snapshot.tasks.filter((tk) => tk.status !== 'Done');
  const openPulseCards = snapshot.pulseCards.filter((pc) => pc.status !== 'Done');

  return (
    <div data-testid="hierarchy-preview-root" className="max-w-5xl mx-auto p-6 space-y-6">
      {/* Explicit Test Sandbox Banner */}
      <header className="rounded-xl border border-amber-300/80 bg-amber-50/70 px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">
            Isolerad testförhandsvisning · Lokal emulator ({projectId} · {host})
          </div>
          <div className="text-base font-bold text-slate-900" data-testid="principal-identity">
            {snapshot.member.displayName} ({role}) · <span className="font-mono text-xs">{snapshot.member.uid}</span>
          </div>
          <div className="text-xs text-slate-700" data-testid="assigned-breadcrumbs">
            {isExecutive
              ? 'Koncernåtkomst: Hela koncernen'
              : assignedBreadcrumbs.length > 0
                ? assignedBreadcrumbs.map((b) => b.label).join(' | ')
                : 'Ingen tilldelad enhet'}
          </div>
        </div>
        <button
          type="button"
          data-testid="reload-from-emulator-btn"
          onClick={() => void loadData()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Läs om från emulator</span>
        </button>
      </header>

      {error && (
        <div role="alert" data-testid="action-error" className="rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          {error}
        </div>
      )}

      {saveMessage && (
        <div role="status" data-testid="save-status" className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          {saveMessage}
        </div>
      )}

      {/* Zero assignment state */}
      {hasZeroAssignment ? (
        <section
          data-testid="zero-assignment-state"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center space-y-2"
        >
          <ShieldAlert className="w-7 h-7 mx-auto text-amber-600" />
          <h1 className="text-lg font-bold text-[var(--ink)]">Ingen tilldelad enhet</h1>
          <p className="text-sm text-[var(--muted)]">
            Du saknar enhetstilldelning och har därför ingen åtkomst till mål, uppgifter, pulskort eller KPI:er (aldrig koncernåtkomst som reserv).
          </p>
        </section>
      ) : null}

      {/* BASIC USER: Mitt arbete */}
      {isBasic && !hasZeroAssignment ? (
        <div data-testid="basic-work-preview" className="space-y-8">
          <div className="border-b border-[var(--border)] pb-4 space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)]">Mitt arbete</h1>
            <p className="text-sm text-[var(--muted)]">
              {assignedBreadcrumbs.map((b) => b.label).join(' · ')}
            </p>
          </div>

          <section aria-labelledby="preview-todo-heading" className="space-y-3">
            <h2 id="preview-todo-heading" className="text-base font-semibold text-[var(--ink)]">
              Att göra nu
            </h2>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
              {openTasks.length === 0 && openPulseCards.length === 0 ? (
                <div data-testid="empty-todo" className="px-6 py-10 text-center space-y-2">
                  <CheckCircle2 className="w-6 h-6 mx-auto text-emerald-600" />
                  <p className="text-sm text-[var(--ink)]">Du har inga öppna uppgifter just nu</p>
                </div>
              ) : (
                <ul className="divide-y divide-[var(--border)]" data-testid="todo-list">
                  {openTasks.map((tk) => {
                    const canComplete = canWriteUnitTask(hierarchyIndex, principal, tk);
                    const crumb = getUnitBreadcrumb(hierarchyIndex, tk.unitId);
                    return (
                      <li
                        key={tk.id}
                        data-testid={`task-row-${tk.id}`}
                        className="px-5 py-4 flex flex-wrap items-center justify-between gap-4"
                      >
                        <div className="space-y-0.5">
                          <div className="text-sm font-semibold text-[var(--ink)]">{tk.title}</div>
                          <div className="text-xs text-[var(--muted)]">
                            Uppgift · {crumb} · Status: {tk.status}
                          </div>
                        </div>
                        {canComplete ? (
                          <button
                            type="button"
                            data-testid={`complete-task-${tk.id}`}
                            disabled={Boolean(busyId)}
                            onClick={() => void handleCompleteTask(tk.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Klarmarkera</span>
                          </button>
                        ) : (
                          <span data-testid={`readonly-task-${tk.id}`} className="text-xs text-[var(--muted)]">
                            Tilldelad kollega
                          </span>
                        )}
                      </li>
                    );
                  })}

                  {openPulseCards.map((pc) => {
                    const crumb = getUnitBreadcrumb(hierarchyIndex, pc.unitId);
                    return (
                      <li
                        key={pc.id}
                        data-testid={`pulse-row-${pc.id}`}
                        className="px-5 py-4 flex flex-wrap items-center justify-between gap-4"
                      >
                        <div className="space-y-0.5">
                          <div className="text-sm font-semibold text-[var(--ink)]">{pc.title}</div>
                          <div className="text-xs text-[var(--muted)]">
                            Pulskort · {crumb} · Status: {pc.status}
                          </div>
                        </div>
                        <button
                          type="button"
                          data-testid={`open-pulse-${pc.id}`}
                          onClick={() => setOpenedPulseCard(pc)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                        >
                          <span>Öppna pulskort</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>

          {openedPulseCard && (
            <section
              data-testid="pulse-detail-panel"
              className="rounded-xl border border-teal-300 bg-teal-50/50 p-4 flex items-center justify-between gap-4"
            >
              <div>
                <div className="text-xs font-semibold text-teal-800">Detaljvy · Pulskort</div>
                <div className="text-sm font-bold text-slate-900">{openedPulseCard.title}</div>
                <div className="text-xs text-slate-600">
                  {getUnitBreadcrumb(hierarchyIndex, openedPulseCard.unitId)} · Status: {openedPulseCard.status}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpenedPulseCard(null)}
                className="text-xs font-semibold text-slate-700 hover:underline cursor-pointer"
              >
                Stäng förhandsvisning
              </button>
            </section>
          )}

          <section aria-labelledby="preview-direct-goals" className="space-y-3">
            <h2 id="preview-direct-goals" className="text-base font-semibold text-[var(--ink)]">
              Mina mål (egna tilldelade enheter)
            </h2>
            <ul
              data-testid="basic-direct-goals"
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]"
            >
              {snapshot.directGoals.map((g) => (
                <li key={g.id} data-testid={`direct-goal-${g.id}`} className="px-5 py-3.5 flex flex-wrap justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium text-[var(--ink)]">{g.title}</div>
                    <div className="text-xs text-[var(--muted)]">{getUnitBreadcrumb(hierarchyIndex, g.unitId)}</div>
                  </div>
                  <span className="text-xs text-emerald-700 font-semibold">{g.approval}</span>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="preview-parent-goals" className="space-y-3">
            <h2 id="preview-parent-goals" className="text-base font-semibold text-[var(--ink)]">
              Överordnade mål (sammanhang)
            </h2>
            <ul
              data-testid="basic-parent-goals"
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]"
            >
              {snapshot.parentContextGoals.map((g) => (
                <li key={g.id} data-testid={`parent-goal-${g.id}`} className="px-5 py-3.5 flex flex-wrap justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium text-[var(--ink)]">{g.title}</div>
                    <div className="text-xs text-[var(--muted)]">{getUnitBreadcrumb(hierarchyIndex, g.unitId)}</div>
                  </div>
                  <span className="text-xs text-[var(--muted)]">Överordnat sammanhang</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : null}

      {/* DEPARTMENT DIRECTOR: Min avdelning */}
      {isDirector && !hasZeroAssignment ? (
        <div data-testid="director-dept-preview" className="space-y-8">
          <div className="border-b border-[var(--border)] pb-4 space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)]">Min avdelning</h1>
            <p className="text-sm text-[var(--muted)]" data-testid="director-breadcrumb">
              {getUnitBreadcrumb(hierarchyIndex, selectedUnitId)}
            </p>
          </div>

          <section className="space-y-3">
            <h2 className="text-base font-semibold text-[var(--ink)]">Rapportera KPI-utfall (egen enhet)</h2>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]" data-testid="director-kpi-list">
              {snapshot.kpiSeries
                .filter((s) => snapshot.member.assignedUnitIds.includes(s.unitId))
                .map((ser) => {
                  const def = defMap.get(ser.definitionId);
                  if (!def) return null;
                  const status = computeKpiStatus(toMetricForStatus(def, ser));
                  const perfText = formatGoalPerformanceText(status.label, lang);
                  return (
                    <div key={ser.id} data-testid={`kpi-series-${ser.id}`} className="p-5 flex flex-wrap items-center justify-between gap-4">
                      <div className="space-y-0.5">
                        <div className="text-sm font-semibold text-[var(--ink)]">
                          {def.code} · {def.name}
                        </div>
                        <div className="text-xs text-[var(--muted)]">
                          {getUnitBreadcrumb(hierarchyIndex, ser.unitId)} · Senaste utfall:{' '}
                          <span data-testid={`kpi-actual-${ser.id}`}>{status.actual ?? '-'} {def.unit}</span> · Mål:{' '}
                          <span data-testid={`kpi-target-${ser.id}`}>{status.target ?? '-'} {def.unit}</span> · {perfText.text}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          aria-label={`Nytt utfall ${def.code}`}
                          data-testid={`kpi-input-${ser.id}`}
                          value={kpiDrafts[ser.id] ?? ''}
                          onChange={(e) => setKpiDrafts((prev) => ({ ...prev, [ser.id]: e.target.value }))}
                          placeholder="Nytt utfall"
                          className="w-28 rounded-lg border border-[var(--border-strong)] px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          data-testid={`kpi-save-${ser.id}`}
                          disabled={Boolean(busyId)}
                          onClick={() => void handleSaveKpiActual(ser)}
                          className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                        >
                          Spara utfall
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          </section>

          {directorSeparatedGoals && (
            <section className="grid md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2">
                <h2 className="text-sm font-semibold text-[var(--ink)]">
                  Avdelningens egna mål ({directorSeparatedGoals.directGoals.length})
                </h2>
                <ul data-testid="director-direct-goals" className="divide-y divide-[var(--border)] text-xs">
                  {directorSeparatedGoals.directGoals.map((g) => (
                    <li key={g.id} data-testid={`dir-direct-goal-${g.id}`} className="py-2 flex justify-between gap-2">
                      <span>{g.title}</span>
                      <span className="font-mono text-[var(--muted)]">{g.approval}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2">
                <h2 className="text-sm font-semibold text-[var(--ink)]">
                  Överordnade mål som sammanhang ({directorSeparatedGoals.parentContextGoals.length})
                </h2>
                <ul data-testid="director-parent-goals" className="divide-y divide-[var(--border)] text-xs">
                  {directorSeparatedGoals.parentContextGoals.map((g) => (
                    <li key={g.id} data-testid={`dir-parent-goal-${g.id}`} className="py-2 flex justify-between gap-2">
                      <span>{g.title}</span>
                      <span className="text-[var(--muted)]">{getUnitBreadcrumb(hierarchyIndex, g.unitId)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}
        </div>
      ) : null}

      {/* AUDITOR: Strictly Read-Only */}
      {isAuditor && !hasZeroAssignment ? (
        <div data-testid="auditor-readonly-preview" className="space-y-6">
          <div className="border-b border-[var(--border)] pb-4 flex items-center justify-between gap-4">
            <div className="space-y-1">
              <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)]">Revisionsöversikt</h1>
              <p className="text-sm text-[var(--muted)]">
                {assignedBreadcrumbs.map((b) => b.label).join(' · ')}
              </p>
            </div>
            <div
              data-testid="auditor-readonly-badge"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Strikt läsläge · Inga ändringsknappar</span>
            </div>
          </div>

          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[var(--ink)] flex items-center gap-1.5">
              <Eye className="w-4 h-4" />
              <span>Granskningsbara mål i tilldelad enhet ({snapshot.directGoals.length})</span>
            </h2>
            <ul data-testid="auditor-direct-goals" className="divide-y divide-[var(--border)] text-xs">
              {snapshot.directGoals.map((g) => (
                <li key={g.id} data-testid={`auditor-goal-${g.id}`} className="py-2 flex justify-between">
                  <span>{g.title} ({getUnitBreadcrumb(hierarchyIndex, g.unitId)})</span>
                  <span className="font-mono">{g.approval}</span>
                </li>
              ))}
            </ul>
            <h3 className="text-xs font-semibold text-[var(--muted)] pt-2">
              Uppgifter i tilldelad enhet ({snapshot.tasks.length}) · Pulskort ({snapshot.pulseCards.length})
            </h3>
            <ul data-testid="auditor-tasks" className="divide-y divide-[var(--border)] text-xs">
              {snapshot.tasks.map((tk) => (
                <li key={tk.id} className="py-1.5">
                  {tk.title} — {tk.status} ({getUnitBreadcrumb(hierarchyIndex, tk.unitId)})
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : null}

      {/* GENERAL DIRECTOR / EXECUTIVE: Koncernöversikt without double-counting */}
      {isExecutive && executiveSummary ? (
        <div data-testid="executive-org-preview" className="space-y-6">
          <div className="border-b border-[var(--border)] pb-4 space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-[var(--ink)]">Koncernöversikt</h1>
            <p className="text-sm text-[var(--muted)]">
              Egna mål och överordnade mål hålls isär — varje mål räknas exakt en gång.
            </p>
          </div>

          <div className="grid sm:grid-cols-3 gap-4" data-testid="executive-rollup-cards">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="text-xs text-[var(--muted)]">Totalt unika mål i koncernen</div>
              <div className="text-2xl font-bold text-[var(--ink)]" data-testid="exec-total-unique">
                {executiveSummary.totalUniqueGoals}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="text-xs text-[var(--muted)]">Egna koncernmål ({executiveSummary.breadcrumb})</div>
              <div className="text-2xl font-bold text-[var(--ink)]" data-testid="exec-org-direct">
                {executiveSummary.orgDirectGoalCount}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="text-xs text-[var(--muted)]">Anläggningar</div>
              <div className="text-2xl font-bold text-[var(--ink)]">{executiveSummary.sites.length}</div>
            </div>
          </div>

          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
            <div className="px-5 py-3 border-b border-[var(--border)] text-sm font-semibold text-[var(--ink)]">
              Mål per anläggning (utan dubbelräkning av koncernmål)
            </div>
            <ul className="divide-y divide-[var(--border)]" data-testid="exec-site-rows">
              {executiveSummary.sites.map((row) => (
                <li key={row.siteId} data-testid={`exec-site-${row.siteId}`} className="px-5 py-3.5 flex flex-wrap justify-between gap-2 text-xs">
                  <span className="font-semibold text-[var(--ink)]">{row.breadcrumb}</span>
                  <span className="tabular-nums text-[var(--muted)]">
                    Egna mål: <strong data-testid={`exec-site-own-${row.siteId}`}>{row.siteOwnTotalCount}</strong> (site: {row.siteDirectGoalCount}, avdelningar: {row.departmentDirectGoalCount}) · Gemensamma koncernmål (sammanhang, räknas ej in):{' '}
                    <strong data-testid={`exec-site-shared-${row.siteId}`}>{row.sharedOrgContextCount}</strong>
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
            <div className="px-5 py-3 border-b border-[var(--border)] text-sm font-semibold text-[var(--ink)]">
              Delad KPI-definition med separata mätserier per enhet
            </div>
            <ul className="divide-y divide-[var(--border)]" data-testid="exec-kpi-series">
              {snapshot.kpiSeries.map((ser) => {
                const def = defMap.get(ser.definitionId);
                if (!def) return null;
                const status = computeKpiStatus(toMetricForStatus(def, ser));
                const yearEndTarget = ser.targets[ser.targets.length - 1];
                const crumb = getUnitBreadcrumb(hierarchyIndex, ser.unitId);
                return (
                  <li key={ser.id} data-testid={`exec-kpi-${ser.id}`} className="px-5 py-3.5 flex flex-wrap justify-between gap-2 text-xs">
                    <span className="font-semibold text-[var(--ink)]">
                      {def.code} · {crumb}
                    </span>
                    <span className="tabular-nums text-[var(--muted)]">
                      Utfall: <strong>{status.actual ?? '-'} {def.unit}</strong> · Periodmål: <strong>{status.target ?? '-'} {def.unit}</strong> · Årsmål: <strong>{yearEndTarget ?? '-'} {def.unit}</strong>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      ) : null}
    </div>
  );
};
