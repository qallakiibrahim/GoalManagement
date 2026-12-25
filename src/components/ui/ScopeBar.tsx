import React from 'react';
import { buildAvailableYears } from '../../domain/reportingPeriod';
import { buildNavigationScopeOptions } from '../../domain/scopeNavigation';
import { useWorkspace } from '../../context/WorkspaceDataContext';
import { useLanguage } from '../../context/LanguageContext';

const CUSTOM_YEAR_OPTION = '__custom_year__';

export const ScopeBar: React.FC<{
  showYear?: boolean;
  rightContent?: React.ReactNode;
}> = ({ showYear = true, rightContent }) => {
  const {
    scope,
    setScope,
    year,
    setYear,
    activeRole,
    activeWorkspace,
    goals,
    kpis,
    plans,
    safetyCross,
    hierarchyData,
    kpiAnnualSeries,
  } = useWorkspace();
  const { t, tScope } = useLanguage();
  const [editingCustomYear, setEditingCustomYear] = React.useState(false);
  const [customYearDraft, setCustomYearDraft] = React.useState('');

  const scopeOptions = React.useMemo(
    () =>
      buildNavigationScopeOptions({
        activeRole,
        hierarchyUnits: hierarchyData?.units,
        goals,
        kpis,
        plans,
        kpiAnnualSeries,
        tScope,
      }),
    [activeRole, hierarchyData?.units, goals, kpis, plans, kpiAnnualSeries, tScope]
  );
  const yearOptions = React.useMemo(
    () =>
      buildAvailableYears({
        selectedYear: year,
        workspaceYear: activeWorkspace?.year,
        goals,
        kpis,
        plans,
        safetyCross,
      }),
    [year, activeWorkspace?.year, goals, kpis, plans, safetyCross]
  );

  const commitCustomYear = () => {
    const clean = customYearDraft.trim();
    if (/^\d{4}$/.test(clean)) {
      const num = Number(clean);
      if (num >= 1900 && num <= 2200) {
        setYear(clean);
      }
    }
    setEditingCustomYear(false);
    setCustomYearDraft('');
  };

  return (
    <div
      data-tour="scope-bar"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--card-shadow)] px-3.5 py-2.5 no-print"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
            {t('Scope', 'Omfattning')}
          </span>
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            aria-label={t('Organizational scope', 'Organisationsnivå')}
            className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-teal-600/25 focus:border-teal-700 dark:focus:ring-teal-400/25 dark:focus:border-teal-400"
          >
            {scopeOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {showYear && (
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              {t('Horizon', 'Horisont')}
            </span>
            {editingCustomYear ? (
              <form
                className="flex items-center gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  commitCustomYear();
                }}
              >
                <input
                  type="number"
                  min={1900}
                  max={2200}
                  autoFocus
                  value={customYearDraft}
                  onChange={(e) => setCustomYearDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setEditingCustomYear(false);
                      setCustomYearDraft('');
                    }
                  }}
                  placeholder={String(new Date().getFullYear() + 1)}
                  aria-label={t('Custom strategy year', 'Valfritt strategiår')}
                  className="w-20 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2 py-1 text-xs font-semibold text-[var(--ink)] tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/25 focus:border-teal-700"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-teal-700 px-2 py-1 text-[11px] font-semibold text-white cursor-pointer"
                >
                  OK
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingCustomYear(false);
                    setCustomYearDraft('');
                  }}
                  className="rounded-lg border border-[var(--border-strong)] px-1.5 py-1 text-[11px] text-[var(--muted)] cursor-pointer"
                >
                  ✕
                </button>
              </form>
            ) : (
              <select
                value={year}
                onChange={(e) => {
                  if (e.target.value === CUSTOM_YEAR_OPTION) {
                    setCustomYearDraft(year);
                    setEditingCustomYear(true);
                    return;
                  }
                  setYear(e.target.value);
                }}
                aria-label={t('Strategy year', 'Strategiår')}
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/25 focus:border-teal-700 dark:focus:ring-teal-400/25 dark:focus:border-teal-400"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
                <option value={CUSTOM_YEAR_OPTION}>
                  {t('+ Choose year…', '+ Välj år…')}
                </option>
              </select>
            )}
          </div>
        )}
      </div>

      {rightContent && <div className="flex flex-wrap items-center gap-2">{rightContent}</div>}
    </div>
  );
};
