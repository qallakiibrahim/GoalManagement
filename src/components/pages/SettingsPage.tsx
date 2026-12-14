import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  FileText,
  Lock,
  Plus,
  RefreshCw,
  Rocket,
  RotateCcw,
  Save,
  Shield,
  SlidersHorizontal,
  Trash2,
  Users,
} from 'lucide-react';
import {
  ALL_SCOPES,
  ASSIGNED_DEPARTMENT,
  ASSIGNED_SITE,
  EnabledModules,
  OptionalModuleKey,
  SAFEQMS_ROLES,
  SafeQmsRole,
} from '../../types/safeqms';
import {
  OPTIONAL_MODULE_META,
  PACKAGE_PRESETS,
  PACKAGE_TIER_META,
  inferTierFromModules,
  resolvePackageTier,
} from '../../domain/moduleConfig';
import { downloadSystemDocumentation } from '../../domain/systemDocumentation';
import {
  auditWorkspaceHierarchyMapping,
  buildDefaultPrototypeUnits,
  formatWorkspaceHierarchyAuditMarkdown,
} from '../../domain/orgHierarchy';
import { useWorkspace } from '../../context/WorkspaceContext';
import { useLanguage } from '../../context/LanguageContext';
import { Card, SectionHeader, StatusBadge } from '../ui/Badge';
import { WorkspaceStarterModal } from '../ui/WorkspaceStarterModal';

export const SettingsPage: React.FC = () => {
  const {
    user,
    activeWorkspace,
    workspaces,
    enabledModules,
    packageTier,
    scope,
    year,
    updateWorkspaceModules,
    members,
    isActualAdmin,
    plans,
    goals,
    kpis,
    initiatives,
    projects,
    tasks,
    pulseCards,
    safetyCross,
    blockers,
    reviews,
    catchballs,
    approvals,
    addTeamMember,
    updateTeamMember,
    removeTeamMember,
    createWorkspace,
    switchWorkspace,
    seedOrResetWorkspace,
    toast,
  } = useWorkspace();
  const { lang, t, tRole, tScope } = useLanguage();

  const [newUid, setNewUid] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<SafeQmsRole>('Department director');
  const [newSite, setNewSite] = useState(ASSIGNED_SITE);
  const [newDept, setNewDept] = useState(ASSIGNED_DEPARTMENT);
  const [newWsName, setNewWsName] = useState('');
  const [starterOpen, setStarterOpen] = useState(false);

  const [draftModules, setDraftModules] = useState<EnabledModules>(() => ({ ...enabledModules }));
  const [savingModules, setSavingModules] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const persistedSignature = useMemo(
    () =>
      [
        activeWorkspace?.id || '',
        enabledModules.dailyBoard,
        enabledModules.pdca,
        enabledModules.xMatrix,
        enabledModules.strategyA3,
        enabledModules.catchball,
        enabledModules.approvals,
        enabledModules.iso,
      ].join('|'),
    [activeWorkspace?.id, enabledModules]
  );

  useEffect(() => {
    setDraftModules({ ...enabledModules });
    setSaveError(null);
  }, [persistedSignature]); // eslint-disable-line react-hooks/exhaustive-deps

  const draftTier = useMemo(() => inferTierFromModules(draftModules), [draftModules]);

  const changedModuleKeys = useMemo(
    () =>
      OPTIONAL_MODULE_META.map((m) => m.key).filter(
        (key) => draftModules[key] !== enabledModules[key]
      ),
    [draftModules, enabledModules]
  );

  const isLegacyUnpersisted = Boolean(activeWorkspace && !activeWorkspace.enabledModules);
  const hasUnsavedModuleChanges = changedModuleKeys.length > 0 || isLegacyUnpersisted;

  if (!isActualAdmin) {
    return (
      <Card className="p-6 text-xs text-[var(--muted)]">
        {t('Workspace administration and team role management require the', 'Administration av arbetsytor och teamroller kräver rollen')}{' '}
        <strong>{tRole('Administratör')}</strong>.
      </Card>
    );
  }

  const handleTierSelect = (tier: 'base' | 'hoshin' | 'enterprise') => {
    setDraftModules({ ...PACKAGE_PRESETS[tier] });
    setSaveError(null);
  };

  const handleToggleModule = (key: OptionalModuleKey) => {
    setDraftModules((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
    setSaveError(null);
  };

  const handleToggleAllOptional = (enabled: boolean) => {
    setDraftModules({
      dailyBoard: enabled,
      pdca: enabled,
      xMatrix: enabled,
      strategyA3: enabled,
      catchball: enabled,
      approvals: enabled,
      iso: enabled,
    });
    setSaveError(null);
  };

  const handleResetModules = () => {
    setDraftModules({ ...enabledModules });
    setSaveError(null);
  };

  const formatSaveError = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err || '');
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.error === 'string') {
        return parsed.error;
      }
    } catch {
      // plain string error
    }
    return raw || t('Could not save module settings to the database.', 'Kunde inte spara modulinställningarna i databasen.');
  };

  const handleSaveModules = async () => {
    if (savingModules || !hasUnsavedModuleChanges) return;
    setSavingModules(true);
    setSaveError(null);
    try {
      await updateWorkspaceModules(draftModules, draftTier);
      const now = new Date();
      setSavedAt(
        now.toLocaleTimeString(lang === 'sv' ? 'sv-SE' : 'en-GB', {
          hour: '2-digit',
          minute: '2-digit',
        })
      );
    } catch (err) {
      setSaveError(formatSaveError(err));
    } finally {
      setSavingModules(false);
    }
  };

  const tierLabel = (tier: string) => {
    if (tier === 'base') return lang === 'sv' ? 'Bas' : 'Base';
    if (tier === 'hoshin') return 'Hoshin';
    if (tier === 'enterprise') return 'Enterprise ISO';
    return lang === 'sv' ? 'Anpassad' : 'Custom';
  };

  const copyMyUid = async () => {
    if (!user?.uid) return;
    try {
      await navigator.clipboard.writeText(user.uid);
      toast(t('Copied your Firebase UID to clipboard', 'Kopierade ditt användar-UID till urklipp'), 'success');
    } catch {
      toast(t('Could not copy UID automatically', 'Kunde inte kopiera UID automatiskt'), 'error');
    }
  };

  const exportFullWorkspace = () => {
    const bundle = {
      exportedAt: new Date().toISOString(),
      workspace: activeWorkspace,
      members,
      goals,
      kpis,
      initiatives,
      projects,
      tasks,
      pulseCards,
      blockers,
      reviews,
      catchballs,
      approvals,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `safeqms-workspace-${activeWorkspace?.id || 'backup'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={t('Team Access & Workspace Administration', 'Teamåtkomst & Arbetshantering')}
        subtitle={t(
          'Control active package modules per workspace, manage team roles, launch new customer workspaces, and export snapshots.',
          'Styr paketnivå och aktiva moduler per arbetsyta, hantera teamroller, starta nya arbetsytor och exportera säkerhetskopior.'
        )}
      />

      {/* Package Tiers & Active Modules per Workspace */}
      <Card className="p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <h2 className="text-sm font-bold text-[var(--ink)]">
                {t('Package Tier & Active Modules', 'Paketnivå & Aktiva moduler')}
              </h2>
              <span className="text-[11px] font-mono font-semibold text-teal-700 dark:text-teal-300">
                · {tierLabel(draftTier)}
              </span>
              {hasUnsavedModuleChanges && (
                <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  · {t('Unsaved changes', 'Osparade ändringar')}
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--muted)]">
              {t(
                'Choose a preset package for this workspace or toggle individual modules on and off, then click Save changes. Disabling a module only hides it — all saved data remains safely stored in the database.',
                'Välj en färdig paketnivå eller styr enskilda moduler av och på och klicka sedan på Spara ändringar. Avstängda moduler döljs bara i gränssnittet — all sparad data ligger kvar tryggt i databasen.'
              )}
            </p>
          </div>
          {activeWorkspace && (
            <div className="text-[11px] font-mono text-[var(--muted)]">
              {activeWorkspace.name}
            </div>
          )}
        </div>

        {/* 3 Preset Tier Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {PACKAGE_TIER_META.map((tier) => {
            const isSelected = draftTier === tier.id;
            const highlights = lang === 'sv' ? tier.highlightsSv : tier.highlightsEn;
            return (
              <button
                key={tier.id}
                type="button"
                disabled={savingModules}
                onClick={() => handleTierSelect(tier.id)}
                className={`text-left rounded-xl border p-4 space-y-2.5 transition-colors cursor-pointer disabled:opacity-60 ${
                  isSelected
                    ? 'border-teal-700 bg-teal-600/8 ring-1 ring-inset ring-teal-700/20 dark:border-teal-400 dark:bg-teal-400/10'
                    : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-[var(--ink)]">
                    {lang === 'sv' ? tier.nameSv : tier.nameEn}
                  </span>
                  {isSelected ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                      <Check className="w-3.5 h-3.5" />
                      {t('Selected', 'Vald')}
                    </span>
                  ) : (
                    <span className="text-[11px] font-medium text-[var(--muted)]">
                      {t('Select', 'Välj')}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[var(--muted)] leading-relaxed">
                  {lang === 'sv' ? tier.taglineSv : tier.taglineEn}
                </p>
                <ul className="space-y-1 pt-2 border-t border-[var(--border)] text-[11px] text-[var(--ink)]/90">
                  {highlights.map((h) => (
                    <li key={h} className="flex items-start gap-1.5">
                      <Check className="w-3 h-3 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </button>
            );
          })}
        </div>

        {/* Granular Module Switches */}
        <div className="border-t border-[var(--border)] pt-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-bold text-[var(--ink)]">
                {t('Individual Module Controls', 'Enskilda modulreglage')}
              </span>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  disabled={savingModules}
                  onClick={() => handleToggleAllOptional(false)}
                  className="font-semibold text-[var(--muted)] hover:text-[var(--ink)] underline cursor-pointer disabled:opacity-50"
                >
                  {t('Disable all optional', 'Stäng av alla valfria')}
                </button>
                <span className="text-[var(--border-strong)]">·</span>
                <button
                  type="button"
                  disabled={savingModules}
                  onClick={() => handleToggleAllOptional(true)}
                  className="font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer disabled:opacity-50"
                >
                  {t('Enable all', 'Aktivera alla')}
                </button>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--muted)]">
              <Lock className="w-3 h-3" />
              {t(
                'Core always active: My Focus, Goals & KPIs, Initiatives',
                'Kärna alltid aktiv: Mitt fokus, Mål & KPI, Initiativ'
              )}
            </span>
          </div>

          <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--bg)]">
            {OPTIONAL_MODULE_META.map((mod) => {
              const checked = draftModules[mod.key];
              const isDirty = draftModules[mod.key] !== enabledModules[mod.key];
              return (
                <div
                  key={mod.key}
                  className="px-4 py-3 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--ink)]">
                      <span>{lang === 'sv' ? mod.labelSv : mod.labelEn}</span>
                      <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--muted)]">
                        {tierLabel(mod.minTier)}
                      </span>
                      {isDirty && (
                        <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                          · {checked ? t('Will enable', 'Aktiveras') : t('Will disable', 'Stängs av')}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--muted)] mt-0.5">
                      {lang === 'sv' ? mod.descSv : mod.descEn}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="text-[11px] font-medium text-[var(--muted)] w-8 text-right">
                      {checked ? t('On', 'På') : t('Off', 'Av')}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={checked}
                      aria-label={lang === 'sv' ? mod.labelSv : mod.labelEn}
                      disabled={savingModules}
                      onClick={() => handleToggleModule(mod.key)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
                        checked
                          ? 'bg-teal-700 border-teal-700 dark:bg-teal-600 dark:border-teal-600'
                          : 'bg-[var(--surface-subtle)] border-[var(--border-strong)]'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                          checked ? 'translate-x-5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Save Error Banner */}
        {saveError && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-semibold">
                {t('Could not save module settings', 'Kunde inte spara modulinställningarna')}
              </div>
              <div className="text-[11px] opacity-90">{saveError}</div>
            </div>
          </div>
        )}

        {/* Explicit Save / Reset Action Bar */}
        <div
          className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 transition-colors ${
            hasUnsavedModuleChanges
              ? 'border-amber-500/40 bg-amber-500/8'
              : 'border-[var(--border)] bg-[var(--surface-subtle)]/50'
          }`}
        >
          <div className="text-xs">
            {changedModuleKeys.length > 0 ? (
              <span className="font-semibold text-amber-800 dark:text-amber-200">
                {lang === 'sv'
                  ? `${changedModuleKeys.length} ${changedModuleKeys.length === 1 ? 'modul ändrad' : 'moduler ändrade'} — klicka på Spara ändringar för att aktivera för hela arbetsytan.`
                  : `${changedModuleKeys.length} ${changedModuleKeys.length === 1 ? 'module changed' : 'modules changed'} — click Save changes to apply across this workspace.`}
              </span>
            ) : isLegacyUnpersisted ? (
              <span className="font-semibold text-amber-800 dark:text-amber-200">
                {t(
                  'Module profile is using defaults — click Save changes to lock it to the database.',
                  'Arbetsytan använder standardprofil — klicka på Spara ändringar för att spara den i databasen.'
                )}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[var(--muted)]">
                <Check className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                {savedAt
                  ? t(`Saved to database at ${savedAt}.`, `Sparat i databasen kl. ${savedAt}.`)
                  : t(
                      'All module settings are saved in the database for this workspace.',
                      'Alla modulinställningar är sparade i databasen för den här arbetsytan.'
                    )}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {changedModuleKeys.length > 0 && (
              <button
                type="button"
                disabled={savingModules}
                onClick={handleResetModules}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t('Reset', 'Återställ')}
              </button>
            )}
            <button
              type="button"
              disabled={savingModules || !hasUnsavedModuleChanges}
              onClick={handleSaveModules}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white px-4 py-1.5 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Save className="w-3.5 h-3.5" />
              {savingModules
                ? t('Saving...', 'Sparar...')
                : t('Save changes', 'Spara ändringar')}
            </button>
          </div>
        </div>
      </Card>

      {/* Current User Identity Card */}
      <Card className="p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-bold text-[var(--ink)]">
            <Shield className="w-4 h-4 text-teal-600" />
            <span>
              {t(
                'Your Account Identity (Share UID with another Admin to join their workspace)',
                'Din kontoidentitet (dela ditt UID med en administratör för att gå med i deras arbetsyta)'
              )}
            </span>
          </div>
          <div className="text-xs text-[var(--muted)] font-mono">
            UID: <strong className="text-[var(--ink)]">{user?.uid}</strong> · {user?.email}
          </div>
        </div>
        <button
          type="button"
          onClick={copyMyUid}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
        >
          <Copy className="w-3.5 h-3.5" />
          {t('Copy My UID', 'Kopiera mitt UID')}
        </button>
      </Card>

      {/* Team Members & Roles Manager */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-teal-600" />
            <h2 className="text-sm font-bold text-[var(--ink)]">
              {t('Shared Workspace Team', 'Delat arbetsyteteam')} ({members.length}/50)
            </h2>
          </div>
          <span className="text-xs text-[var(--muted)]">
            {t('Changes propagate atomically to all 16 workspace collections', 'Ändringar synkroniseras direkt över hela arbetsytan')}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--surface-subtle)] text-[var(--muted)] border-b border-[var(--border)]">
              <tr>
                <th className="px-3 py-2 font-semibold">{t('Member', 'Medlem')}</th>
                <th className="px-3 py-2 font-semibold">{t('SafeQMS Role', 'SafeQMS-roll')}</th>
                <th className="px-3 py-2 font-semibold">{t('Assigned Site', 'Tilldelad anläggning')}</th>
                <th className="px-3 py-2 font-semibold">{t('Assigned Department', 'Tilldelad avdelning')}</th>
                <th className="px-3 py-2 font-semibold text-right">{t('Actions', 'Åtgärder')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {members.map((m) => {
                const isOwner = m.uid === activeWorkspace?.ownerUid;
                return (
                  <tr key={m.uid}>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-[var(--ink)]">
                        {m.displayName} {isOwner && <StatusBadge label="Owner" tone="teal" className="ml-1" />}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--muted)]">{m.uid}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <select
                        disabled={isOwner}
                        value={m.safeqmsRole}
                        onChange={(e) =>
                          updateTeamMember(m.uid, {
                            displayName: m.displayName,
                            safeqmsRole: e.target.value as SafeQmsRole,
                            assignedSite: m.assignedSite || ASSIGNED_SITE,
                            assignedDepartment: m.assignedDepartment || ASSIGNED_DEPARTMENT,
                          })
                        }
                        className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2 py-1 text-xs"
                      >
                        {SAFEQMS_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {tRole(r)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2.5">
                      <select
                        value={m.assignedSite || ASSIGNED_SITE}
                        onChange={(e) =>
                          updateTeamMember(m.uid, {
                            displayName: m.displayName,
                            safeqmsRole: m.safeqmsRole,
                            assignedSite: e.target.value,
                            assignedDepartment: m.assignedDepartment || ASSIGNED_DEPARTMENT,
                          })
                        }
                        className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2 py-1 text-xs"
                      >
                        {ALL_SCOPES.filter((s) => s.startsWith('Site:') || s === 'Organization').map((s) => (
                          <option key={s} value={s}>
                            {tScope(s)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2.5">
                      <select
                        value={m.assignedDepartment || ASSIGNED_DEPARTMENT}
                        onChange={(e) =>
                          updateTeamMember(m.uid, {
                            displayName: m.displayName,
                            safeqmsRole: m.safeqmsRole,
                            assignedSite: m.assignedSite || ASSIGNED_SITE,
                            assignedDepartment: e.target.value,
                          })
                        }
                        className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2 py-1 text-xs"
                      >
                        {ALL_SCOPES.filter((s) => s.startsWith('Department:')).map((s) => (
                          <option key={s} value={s}>
                            {tScope(s)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {!isOwner && (
                        <button
                          type="button"
                          onClick={() => removeTeamMember(m.uid)}
                          className="inline-flex items-center gap-1 rounded border border-rose-300 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          {t('Remove', 'Ta bort')}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Add Member Form */}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newUid.trim() || !newName.trim()) return;
            await addTeamMember(newUid, newName, newRole, newSite, newDept);
            setNewUid('');
            setNewName('');
          }}
          className="grid grid-cols-1 md:grid-cols-12 gap-2 pt-3 border-t border-[var(--border)] text-xs"
        >
          <input
            type="text"
            value={newUid}
            onChange={(e) => setNewUid(e.target.value)}
            placeholder={t('Colleague UID...', 'Kollegas UID...')}
            className="md:col-span-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-2 font-mono"
          />
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t('Display Name', 'Visningsnamn')}
            className="md:col-span-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2.5 py-2"
          />
          <select
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as SafeQmsRole)}
            className="md:col-span-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2 py-2"
          >
            {SAFEQMS_ROLES.map((r) => (
              <option key={r} value={r}>
                {tRole(r)}
              </option>
            ))}
          </select>
          <select
            value={newSite}
            onChange={(e) => setNewSite(e.target.value)}
            className="md:col-span-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2 py-2"
          >
            {ALL_SCOPES.filter((s) => s.startsWith('Site:') || s === 'Organization').map((s) => (
              <option key={s} value={s}>
                {tScope(s)}
              </option>
            ))}
          </select>
          <select
            value={newDept}
            onChange={(e) => setNewDept(e.target.value)}
            className="md:col-span-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2 py-2"
          >
            {ALL_SCOPES.filter((s) => s.startsWith('Department:')).map((s) => (
              <option key={s} value={s}>
                {tScope(s)}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="md:col-span-1 inline-flex items-center justify-center gap-1 rounded-lg bg-teal-700 px-3 py-2 font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {t('Add', 'Lägg till')}
          </button>
        </form>
      </Card>

      {/* Workspaces Switcher & Creator + Data Maintenance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--ink)]">
              {t('Workspaces', 'Arbetsytor')} ({workspaces.length})
            </h2>
            <button
              type="button"
              onClick={() => setStarterOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Rocket className="w-3.5 h-3.5" />
              <span>{t('New Workspace (30s Setup)', 'Ny arbetsyta (30s startval)')}</span>
            </button>
          </div>
          <div className="space-y-2">
            {workspaces.map((w) => {
              const wTier = resolvePackageTier(w);
              return (
                <div
                  key={w.id}
                  className={`rounded-lg border p-3 flex items-center justify-between gap-2 text-xs ${
                    w.id === activeWorkspace?.id
                      ? 'border-teal-600/35 bg-teal-600/8 dark:border-teal-400/30 dark:bg-teal-400/10'
                      : 'border-[var(--border)]'
                  }`}
                >
                  <div>
                    <div className="font-bold text-[var(--ink)]">{w.name}</div>
                    <div className="text-[11px] font-mono text-[var(--muted)]">
                      {tierLabel(wTier)} · {w.memberUids.length} {t('members', 'medlemmar')} · {w.year}
                    </div>
                  </div>
                  {w.id === activeWorkspace?.id ? (
                    <StatusBadge label="Active" tone="teal" />
                  ) : (
                    <button
                      type="button"
                      onClick={() => switchWorkspace(w.id)}
                      className="rounded-lg border border-[var(--border-strong)] px-3 py-1 font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
                    >
                      {t('Switch', 'Byt')}
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newWsName.trim()) {
                setStarterOpen(true);
                return;
              }
              await createWorkspace(newWsName);
              setNewWsName('');
            }}
            className="space-y-2.5 pt-2 border-t border-[var(--border)] text-xs"
          >
            <input
              type="text"
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              placeholder={t(
                'New workspace name (e.g. Nordiska Verkstad AB 2027)...',
                'Namn på ny arbetsyta (t.ex. Nordiska Verkstad AB 2027)...'
              )}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setStarterOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer"
              >
                <Rocket className="w-3.5 h-3.5" />
                {t('Launch 30s Setup Wizard', 'Starta 30-sekunders startval')}
              </button>
              <button
                type="submit"
                className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
              >
                {t('Create Full Demo Workspace', 'Skapa demo-arbetsyta')}
              </button>
            </div>
          </form>
        </Card>

        <Card className="p-5 space-y-4">
          <h2 className="text-sm font-bold text-[var(--ink)]">
            {t('Dataset, Backup & Documentation', 'Data, säkerhetskopiering & systemdokumentation')}
          </h2>
          <p className="text-xs text-[var(--muted)]">
            {t(
              'Download complete system documentation for this workspace (HTML for browser/PDF/Word or Markdown), export a JSON snapshot, or restore baseline demo data.',
              'Ladda ner komplett systemdokumentation för det vi byggt (HTML för webbläsare/PDF/Word eller Markdown), exportera JSON-backup eller återställ demodata.'
            )}
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => {
                const file = downloadSystemDocumentation('html', {
                  workspace: activeWorkspace,
                  packageTier,
                  enabledModules,
                  scope,
                  year,
                  counts: {
                    goals: goals.length,
                    kpis: kpis.length,
                    initiatives: initiatives.length,
                    projects: projects.length,
                    tasks: tasks.length,
                    pulseCards: pulseCards.length,
                    blockers: blockers.length,
                    reviews: reviews.length,
                    catchballs: catchballs.length,
                    approvals: approvals.length,
                    members: members.length,
                  },
                });
                toast(
                  t(`Downloaded ${file}`, `Laddade ner ${file}`),
                  'success'
                );
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {t('Download Documentation (.html / PDF)', 'Ladda ner dokumentation (.html / PDF)')}
            </button>
            <button
              type="button"
              onClick={() => {
                const file = downloadSystemDocumentation('md', {
                  workspace: activeWorkspace,
                  packageTier,
                  enabledModules,
                  scope,
                  year,
                  counts: {
                    goals: goals.length,
                    kpis: kpis.length,
                    initiatives: initiatives.length,
                    projects: projects.length,
                    tasks: tasks.length,
                    pulseCards: pulseCards.length,
                    blockers: blockers.length,
                    reviews: reviews.length,
                    catchballs: catchballs.length,
                    approvals: approvals.length,
                    members: members.length,
                  },
                });
                toast(
                  t(`Downloaded ${file}`, `Laddade ner ${file}`),
                  'success'
                );
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              {t('Download Documentation (.md)', 'Ladda ner dokumentation (.md)')}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!isActualAdmin || !activeWorkspace) return;
                const report = auditWorkspaceHierarchyMapping(
                  {
                    plans,
                    goals,
                    kpis,
                    initiatives,
                    projects,
                    tasks,
                    pulseCards,
                    safetyCross,
                    blockers,
                    reviews,
                    catchballs,
                    approvals,
                    members,
                  },
                  buildDefaultPrototypeUnits(true)
                );
                const md = formatWorkspaceHierarchyAuditMarkdown({
                  workspaceName: activeWorkspace.name,
                  workspaceId: activeWorkspace.id,
                  generatedBy: user?.email || user?.displayName || 'Administratör',
                  report,
                });
                const dateStamp = new Date().toISOString().slice(0, 10);
                const safeSlug = activeWorkspace.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'workspace';
                const filename = `SafeQMS-Hierarkirapport-${safeSlug}-${dateStamp}.md`;
                const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = filename;
                a.click();
                URL.revokeObjectURL(url);
                try {
                  navigator.clipboard?.writeText(md);
                } catch {
                  // clipboard optional
                }
                toast(
                  t(
                    `Read-only report downloaded (${report.totalRecords} records: ${report.unambiguousCount} clear, ${report.ambiguousCount} manual decision, ${report.unlinkedCount} unlinked)`,
                    `Skrivskyddad engångsrapport nedladdad (${report.totalRecords} poster: ${report.unambiguousCount} entydiga, ${report.ambiguousCount} manuellt beslut, ${report.unlinkedCount} saknar koppling)`
                  ),
                  'success'
                );
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              {t('Run One-Time Hierarchy Report (.md)', 'Kör skrivskyddad hierarkirapport (.md)')}
            </button>
            <button
              type="button"
              onClick={exportFullWorkspace}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {t('Export Full JSON Backup', 'Exportera komplett JSON-backup')}
            </button>
            <button
              type="button"
              onClick={seedOrResetWorkspace}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-600/25 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-500/15 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-300 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {t('Reset & Load Synced SafeQMS Data', 'Återställ & ladda SafeQMS-demodata')}
            </button>
          </div>
        </Card>
      </div>

      <WorkspaceStarterModal
        open={starterOpen}
        initialName={newWsName}
        onClose={() => {
          setStarterOpen(false);
          setNewWsName('');
        }}
      />
    </div>
  );
};
