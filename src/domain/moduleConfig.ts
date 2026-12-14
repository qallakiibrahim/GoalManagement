import {
  AppRoute,
  EnabledModules,
  OptionalModuleKey,
  PackageTier,
  WorkspaceDoc,
  WorkspaceModuleKey,
} from '../types/safeqms';

export const PACKAGE_PRESETS: Record<Exclude<PackageTier, 'custom'>, EnabledModules> = {
  base: {
    dailyBoard: true,
    pdca: true,
    xMatrix: false,
    strategyA3: false,
    catchball: false,
    approvals: false,
    iso: false,
  },
  hoshin: {
    dailyBoard: true,
    pdca: true,
    xMatrix: true,
    strategyA3: true,
    catchball: true,
    approvals: false,
    iso: false,
  },
  enterprise: {
    dailyBoard: true,
    pdca: true,
    xMatrix: true,
    strategyA3: true,
    catchball: true,
    approvals: true,
    iso: true,
  },
};

export interface PackageTierMeta {
  id: Exclude<PackageTier, 'custom'>;
  nameSv: string;
  nameEn: string;
  taglineSv: string;
  taglineEn: string;
  highlightsSv: string[];
  highlightsEn: string[];
}

export const PACKAGE_TIER_META: PackageTierMeta[] = [
  {
    id: 'base',
    nameSv: 'Bas',
    nameEn: 'Base',
    taglineSv: 'Snabb målstyrning & daglig puls för agila team',
    taglineEn: 'Fast goal tracking & daily pulse for agile teams',
    highlightsSv: [
      'Mitt fokus, Mål & KPI, Initiativ',
      'Daily Board & Safety Cross',
      'PDCA-genomgångar & avvikelser',
    ],
    highlightsEn: [
      'My Focus, Goals & KPIs, Initiatives',
      'Daily Board & Safety Cross',
      'PDCA Reviews & exceptions',
    ],
  },
  {
    id: 'hoshin',
    nameSv: 'Hoshin',
    nameEn: 'Hoshin',
    taglineSv: 'Strategisk nedbrytning & tvärfunktionell förankring',
    taglineEn: 'Strategic deployment & cross-functional alignment',
    highlightsSv: [
      'Allt i Bas-paketet',
      'X-Matrix & Strategi-A3',
      'Catchball-förankring mellan nivåer',
    ],
    highlightsEn: [
      'Everything in Base',
      'X-Matrix & Strategy A3',
      'Cross-level Catchball alignment',
    ],
  },
  {
    id: 'enterprise',
    nameSv: 'Enterprise ISO',
    nameEn: 'Enterprise ISO',
    taglineSv: 'Full ledningsstyrning, godkännanden & ISO-revision',
    taglineEn: 'Full governance, formal approvals & ISO audit readiness',
    highlightsSv: [
      'Allt i Hoshin-paketet',
      'Formella godkännanden & revisionsspår',
      'ISO-efterlevnad, Bevispaket & Ledningens genomgång',
    ],
    highlightsEn: [
      'Everything in Hoshin',
      'Formal approvals & revision trail',
      'ISO Compliance, Audit Evidence & Management Review',
    ],
  },
];

export interface OptionalModuleMeta {
  key: OptionalModuleKey;
  labelSv: string;
  labelEn: string;
  descSv: string;
  descEn: string;
  minTier: Exclude<PackageTier, 'custom'>;
  category: 'daily' | 'hoshin' | 'governance';
}

export const OPTIONAL_MODULE_META: OptionalModuleMeta[] = [
  {
    key: 'dailyBoard',
    labelSv: 'Daily Board & Safety Cross',
    labelEn: 'Daily Board & Safety Cross',
    descSv: 'Dagliga pulskort, eskalering och månadsöversikt för säkerhet och kvalitet.',
    descEn: 'Daily pulse cards, escalation, and monthly safety/quality cross.',
    minTier: 'base',
    category: 'daily',
  },
  {
    key: 'pdca',
    labelSv: 'PDCA-genomgångar & Avvikelsekö',
    labelEn: 'PDCA Reviews & Exception Queue',
    descSv: 'Strukturerade uppföljningsmöten, beslut och hantering av röda signaler.',
    descEn: 'Structured review meetings, carried decisions, and red exception triage.',
    minTier: 'base',
    category: 'daily',
  },
  {
    key: 'xMatrix',
    labelSv: 'X-Matrix (Hoshin-kopplingar)',
    labelEn: 'X-Matrix (Hoshin Linkages)',
    descSv: '360° orsak-verkan-matris mellan långsiktiga mål, årsmål, initiativ, KPI:er och ägare.',
    descEn: '360° cause-and-effect matrix connecting goals, initiatives, KPIs, and owners.',
    minTier: 'hoshin',
    category: 'hoshin',
  },
  {
    key: 'strategyA3',
    labelSv: 'Strategi-A3',
    labelEn: 'Strategy A3',
    descSv: 'Sammanfattande strategiblad per omfattning med mål, risker och genomförandeplan.',
    descEn: 'One-page strategy sheet per scope summarizing targets, risks, and rollout.',
    minTier: 'hoshin',
    category: 'hoshin',
  },
  {
    key: 'catchball',
    labelSv: 'Catchball-förankring',
    labelEn: 'Catchball Alignment',
    descSv: 'Tvåvägsdialog mellan ledning och avdelningar kring målnivåer och resurser.',
    descEn: 'Bidirectional negotiation between leadership and departments on targets and resources.',
    minTier: 'hoshin',
    category: 'hoshin',
  },
  {
    key: 'approvals',
    labelSv: 'Formella godkännanden',
    labelEn: 'Formal Approvals',
    descSv: 'Godkännandekö, versionslåsning och signering av mål och revideringar.',
    descEn: 'Approval queue, revision locking, and formal sign-off of strategic goals.',
    minTier: 'enterprise',
    category: 'governance',
  },
  {
    key: 'iso',
    labelSv: 'ISO-efterlevnad, Revisionsbevis & Ledningens genomgång',
    labelEn: 'ISO Compliance, Audit Evidence & Management Review',
    descSv: 'ISO 9001/14001/45001-kravkoppling, exportklara revisionsbevis och ledningsrapport.',
    descEn: 'ISO 9001/14001/45001 clause mapping, audit evidence pack, and management review.',
    minTier: 'enterprise',
    category: 'governance',
  },
];

export function normalizeEnabledModules(raw?: Partial<EnabledModules> | null): EnabledModules {
  if (!raw || typeof raw !== 'object') {
    return { ...PACKAGE_PRESETS.enterprise };
  }
  return {
    dailyBoard: Boolean(raw.dailyBoard),
    pdca: Boolean(raw.pdca),
    xMatrix: Boolean(raw.xMatrix),
    strategyA3: Boolean(raw.strategyA3),
    catchball: Boolean(raw.catchball),
    approvals: Boolean(raw.approvals),
    iso: Boolean(raw.iso),
  };
}

export function inferTierFromModules(m: EnabledModules): PackageTier {
  const keys: OptionalModuleKey[] = [
    'dailyBoard',
    'pdca',
    'xMatrix',
    'strategyA3',
    'catchball',
    'approvals',
    'iso',
  ];
  for (const tier of ['base', 'hoshin', 'enterprise'] as const) {
    const preset = PACKAGE_PRESETS[tier];
    if (keys.every((k) => m[k] === preset[k])) {
      return tier;
    }
  }
  return 'custom';
}

export function resolveEnabledModules(ws?: WorkspaceDoc | null): EnabledModules {
  if (ws?.enabledModules) {
    return normalizeEnabledModules(ws.enabledModules);
  }
  if (ws?.packageTier && ws.packageTier !== 'custom') {
    return { ...PACKAGE_PRESETS[ws.packageTier] };
  }
  return { ...PACKAGE_PRESETS.enterprise };
}

export function resolvePackageTier(ws?: WorkspaceDoc | null): PackageTier {
  const modules = resolveEnabledModules(ws);
  return inferTierFromModules(modules);
}

export function hasAnyGovernanceModule(m: EnabledModules): boolean {
  return m.xMatrix || m.strategyA3 || m.catchball || m.approvals || m.iso;
}

export function isModuleEnabled(key: WorkspaceModuleKey, m: EnabledModules): boolean {
  if (key === 'core') return true;
  return Boolean(m[key]);
}

export function isRouteEnabled(route: AppRoute, m: EnabledModules): boolean {
  switch (route) {
    case 'daily':
      return m.dailyBoard;
    case 'reviews':
    case 'newreview':
    case 'review':
      return m.pdca;
    case 'matrix':
      return m.xMatrix;
    case 'a3':
      return m.strategyA3;
    case 'catchball':
    case 'catchballnew':
    case 'catchballitem':
      return m.catchball;
    case 'approvals':
      return m.approvals;
    case 'iso':
    case 'evidence':
    case 'management':
      return m.iso;
    case 'governance':
      return hasAnyGovernanceModule(m);
    default:
      return true;
  }
}

export function moduleLabel(key: WorkspaceModuleKey, lang: 'sv' | 'en'): string {
  if (key === 'core') return lang === 'sv' ? 'Kärna (alltid aktiv)' : 'Core (always active)';
  const found = OPTIONAL_MODULE_META.find((m) => m.key === key);
  if (!found) return key;
  return lang === 'sv' ? found.labelSv : found.labelEn;
}
