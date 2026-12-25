import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Briefcase,
  Check,
  Factory,
  FilePlus2,
  Loader2,
  Rocket,
  X,
} from 'lucide-react';
import { IndustryTemplateId, PackageTier } from '../../types/safeqms';
import { PACKAGE_PRESETS, PACKAGE_TIER_META } from '../../domain/moduleConfig';
import { INDUSTRY_TEMPLATES } from '../../domain/industryTemplates';
import { useLanguage } from '../../context/LanguageContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import {
  buildAvailableYears,
  getCurrentCalendarYear,
  resolveFourDigitYearOrCurrent,
} from '../../domain/reportingPeriod';

const CUSTOM_STARTER_YEAR = '__custom_starter_year__';

interface WorkspaceStarterModalProps {
  open: boolean;
  initialName?: string;
  onClose: () => void;
}

const TEMPLATE_ICONS: Record<IndustryTemplateId, React.ComponentType<{ className?: string }>> = {
  manufacturing: Factory,
  service: Briefcase,
  quality_iso: Award,
  blank: FilePlus2,
};

export const WorkspaceStarterModal: React.FC<WorkspaceStarterModalProps> = ({
  open,
  initialName = '',
  onClose,
}) => {
  const { lang, t } = useLanguage();
  const { year, createWorkspaceFromWizard } = useWorkspace();
  const defaultYear = resolveFourDigitYearOrCurrent(year, getCurrentCalendarYear());

  const [step, setStep] = useState<1 | 2>(1);
  const [wsName, setWsName] = useState(initialName);
  const [wsYear, setWsYear] = useState(defaultYear);
  const [editingCustomYear, setEditingCustomYear] = useState(false);
  const [customYearDraft, setCustomYearDraft] = useState('');
  const [selectedTier, setSelectedTier] = useState<Exclude<PackageTier, 'custom'>>('base');
  const [selectedTemplate, setSelectedTemplate] = useState<IndustryTemplateId>('manufacturing');
  const [submitting, setSubmitting] = useState(false);

  const starterYears = buildAvailableYears({
    selectedYear: wsYear,
    workspaceYear: defaultYear,
    futureHorizonYears: 3,
  });

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setWsName(initialName);
    setWsYear(defaultYear);
    setEditingCustomYear(false);
    setCustomYearDraft('');
    setSelectedTier('base');
    setSelectedTemplate('manufacturing');
    setSubmitting(false);
  }, [open, initialName, defaultYear]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const canProceedStep1 = wsName.trim().length > 0;

  const handleCreate = async () => {
    if (submitting || !canProceedStep1) return;
    setSubmitting(true);
    try {
      const createdId = await createWorkspaceFromWizard({
        name: wsName.trim(),
        year: wsYear,
        packageTier: selectedTier,
        enabledModules: { ...PACKAGE_PRESETS[selectedTier] },
        templateId: selectedTemplate,
        lang,
      });
      if (createdId) {
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ws-starter-title"
    >
      <div
        className="fixed inset-0 bg-slate-950/55 backdrop-blur-[1px]"
        onClick={() => !submitting && onClose()}
      />

      <div className="relative z-10 w-full max-w-2xl rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="ws-starter-title"
              className="text-base font-bold tracking-tight text-[var(--ink)] flex items-center gap-2"
            >
              <Rocket className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <span>{t('30-Second Workspace Setup', '30-sekunders snabbstart · Ny arbetsyta')}</span>
            </h2>
            <p className="text-xs text-[var(--muted)] mt-0.5">
              {step === 1
                ? t(
                    'Step 1 of 2 · Name the workspace and choose the package level that fits today.',
                    'Steg 1 av 2 · Namnge arbetsytan och välj den paketnivå som passar idag.'
                  )
                : t(
                    'Step 2 of 2 · Pick a starter template or begin with a completely blank workspace.',
                    'Steg 2 av 2 · Välj en branschmall med färdiga startmål eller börja helt tomt.'
                  )}
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label={t('Close', 'Stäng')}
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Indicator Bar */}
        <div className="px-6 py-2.5 border-b border-[var(--border)] bg-[var(--surface-subtle)]/50 flex items-center gap-4 text-xs">
          <button
            type="button"
            disabled={submitting}
            onClick={() => setStep(1)}
            className={`inline-flex items-center gap-2 font-semibold cursor-pointer ${
              step === 1 ? 'text-teal-700 dark:text-teal-300' : 'text-[var(--muted)]'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-md inline-flex items-center justify-center font-mono text-[11px] font-bold ${
                step === 1
                  ? 'bg-teal-700 text-white dark:bg-teal-600'
                  : 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {step > 1 ? <Check className="w-3 h-3" /> : '1'}
            </span>
            <span>{t('Basics & Package', 'Grund & Paketnivå')}</span>
          </button>
          <span className="text-[var(--border-strong)]">/</span>
          <button
            type="button"
            disabled={submitting || !canProceedStep1}
            onClick={() => canProceedStep1 && setStep(2)}
            className={`inline-flex items-center gap-2 font-semibold cursor-pointer disabled:opacity-50 ${
              step === 2 ? 'text-teal-700 dark:text-teal-300' : 'text-[var(--muted)]'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-md inline-flex items-center justify-center font-mono text-[11px] font-bold ${
                step === 2
                  ? 'bg-teal-700 text-white dark:bg-teal-600'
                  : 'border border-[var(--border-strong)] text-[var(--muted)]'
              }`}
            >
              2
            </span>
            <span>{t('Industry Template', 'Branschmall')}</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 text-xs">
          {step === 1 ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-9">
                  <label className="block font-semibold text-[var(--muted)] mb-1">
                    {t('Organization / Workspace Name', 'Organisation / Arbetsytenamn')} *
                  </label>
                  <input
                    type="text"
                    autoFocus
                    value={wsName}
                    onChange={(e) => setWsName(e.target.value)}
                    placeholder={t(
                      'Example: Your Company Name',
                      'Exempel: Ert företagsnamn'
                    )}
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block font-semibold text-[var(--muted)] mb-1">
                    {t('Planning Year', 'Planeringsår')}
                  </label>
                  {editingCustomYear ? (
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={1900}
                        max={2200}
                        autoFocus
                        value={customYearDraft}
                        onChange={(e) => setCustomYearDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const clean = customYearDraft.trim();
                            if (/^\d{4}$/.test(clean) && Number(clean) >= 1900 && Number(clean) <= 2200) {
                              setWsYear(clean);
                            }
                            setEditingCustomYear(false);
                            setCustomYearDraft('');
                          } else if (e.key === 'Escape') {
                            setEditingCustomYear(false);
                            setCustomYearDraft('');
                          }
                        }}
                        placeholder={defaultYear}
                        className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-2 py-2 text-sm font-mono text-[var(--ink)]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const clean = customYearDraft.trim();
                          if (/^\d{4}$/.test(clean) && Number(clean) >= 1900 && Number(clean) <= 2200) {
                            setWsYear(clean);
                          }
                          setEditingCustomYear(false);
                          setCustomYearDraft('');
                        }}
                        className="rounded-lg bg-teal-700 px-2 py-2 text-xs font-semibold text-white cursor-pointer"
                      >
                        OK
                      </button>
                    </div>
                  ) : (
                    <select
                      value={wsYear}
                      onChange={(e) => {
                        if (e.target.value === CUSTOM_STARTER_YEAR) {
                          setCustomYearDraft(wsYear);
                          setEditingCustomYear(true);
                          return;
                        }
                        setWsYear(e.target.value);
                      }}
                      className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg)] px-3 py-2 text-sm font-mono text-[var(--ink)]"
                    >
                      {starterYears.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                      <option value={CUSTOM_STARTER_YEAR}>
                        {t('+ Choose year…', '+ Välj år…')}
                      </option>
                    </select>
                  )}
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--ink)]">
                    {t('Choose Package Level', 'Välj paketnivå')}
                  </span>
                  <span className="text-[11px] text-[var(--muted)]">
                    {t('Can be adjusted anytime in Settings', 'Kan ändras när som helst i Inställningar')}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {PACKAGE_TIER_META.map((tier) => {
                    const active = selectedTier === tier.id;
                    const highlights = lang === 'sv' ? tier.highlightsSv : tier.highlightsEn;
                    return (
                      <button
                        key={tier.id}
                        type="button"
                        onClick={() => setSelectedTier(tier.id)}
                        className={`text-left rounded-xl border p-4 space-y-2.5 transition-colors cursor-pointer flex flex-col ${
                          active
                            ? 'border-teal-700 bg-teal-600/8 ring-1 ring-inset ring-teal-700/20 dark:border-teal-400 dark:bg-teal-400/10'
                            : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-[var(--ink)]">
                            {lang === 'sv' ? tier.nameSv : tier.nameEn}
                          </span>
                          {active && (
                            <span className="w-5 h-5 rounded-md bg-teal-700 dark:bg-teal-600 text-white inline-flex items-center justify-center shrink-0">
                              <Check className="w-3 h-3" />
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--muted)] leading-relaxed">
                          {lang === 'sv' ? tier.taglineSv : tier.taglineEn}
                        </p>
                        <ul className="space-y-1 pt-1 border-t border-[var(--border)] text-[11px] text-[var(--ink)]/90">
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
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--ink)]">
                  {t('Choose Starter Content', 'Välj branschmall eller tom arbetsyta')}
                </span>
                <span className="text-[11px] text-[var(--muted)]">
                  {t('All records can be edited immediately', 'Alla poster kan redigeras direkt')}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {INDUSTRY_TEMPLATES.map((tpl) => {
                  const Icon = TEMPLATE_ICONS[tpl.id];
                  const active = selectedTemplate === tpl.id;
                  const previews = lang === 'sv' ? tpl.previewItemsSv : tpl.previewItemsEn;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setSelectedTemplate(tpl.id)}
                      className={`text-left rounded-xl border p-4 space-y-2.5 transition-colors cursor-pointer ${
                        active
                          ? 'border-teal-700 bg-teal-600/8 ring-1 ring-inset ring-teal-700/20 dark:border-teal-400 dark:bg-teal-400/10'
                          : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Icon className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                          <span className="text-sm font-bold text-[var(--ink)]">
                            {lang === 'sv' ? tpl.nameSv : tpl.nameEn}
                          </span>
                        </div>
                        {active && (
                          <span className="w-5 h-5 rounded-md bg-teal-700 dark:bg-teal-600 text-white inline-flex items-center justify-center shrink-0">
                            <Check className="w-3 h-3" />
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--muted)] leading-relaxed">
                        {lang === 'sv' ? tpl.descSv : tpl.descEn}
                      </p>
                      <div className="pt-2 border-t border-[var(--border)] space-y-1 text-[11px] text-[var(--ink)]/85">
                        {previews.map((item) => (
                          <div key={item} className="flex items-center gap-1.5">
                            <span className="w-1 h-1 rounded-full bg-teal-600 shrink-0" />
                            <span>{item}</span>
                          </div>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[var(--border)] bg-[var(--surface)] flex items-center justify-between gap-3">
          {step === 1 ? (
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-lg border border-[var(--border-strong)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              {t('Cancel', 'Avbryt')}
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t('Back', 'Tillbaka')}</span>
            </button>
          )}

          {step === 1 ? (
            <button
              type="button"
              disabled={!canProceedStep1}
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer"
            >
              <span>{t('Next: Choose Template', 'Nästa: Välj branschmall')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting || !canProceedStep1}
              onClick={handleCreate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-500 transition-colors cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Rocket className="w-3.5 h-3.5" />
              )}
              <span>{t('Create & Start Working', 'Skapa & börja arbeta')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
