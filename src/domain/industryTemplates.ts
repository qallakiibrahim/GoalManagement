import {
  EnabledModules,
  IndustryTemplateId,
  Initiative,
  KpiMetric,
  KpiOwnerLink,
  MatrixRelation,
  PackageTier,
  PdcaReview,
  ProjectA3,
  ProjectTask,
  PulseCard,
  StrategicGoal,
} from '../types/safeqms';

export interface IndustryTemplateMeta {
  id: IndustryTemplateId;
  nameSv: string;
  nameEn: string;
  descSv: string;
  descEn: string;
  recommendedTier: Exclude<PackageTier, 'custom'>;
  previewItemsSv: string[];
  previewItemsEn: string[];
}

export const INDUSTRY_TEMPLATES: IndustryTemplateMeta[] = [
  {
    id: 'manufacturing',
    nameSv: 'Tillverkning & OEE',
    nameEn: 'Manufacturing & OEE',
    descSv: 'Färdiga mål för OEE, kassationsgrad och leveransprecision med SMED-initiativ och dagliga pulskort.',
    descEn: 'Ready-made goals for OEE, scrap rate, and on-time delivery with SMED initiatives and daily pulse cards.',
    recommendedTier: 'hoshin',
    previewItemsSv: ['3 mål (OEE, Kassation, OTD)', '3 KPI:er med årsbanor', '2 initiativ + 2 startkort'],
    previewItemsEn: ['3 goals (OEE, Scrap, OTD)', '3 KPIs with monthly targets', '2 initiatives + 2 pulse cards'],
  },
  {
    id: 'service',
    nameSv: 'Tjänst & Leverans',
    nameEn: 'Service & Delivery',
    descSv: 'Fokus på kundnöjdhet (CSAT), SLA-uppfyllnad och ledtid — perfekt för snabbrörliga leveransteam.',
    descEn: 'Focused on customer satisfaction (CSAT), SLA attainment, and cycle time — ideal for agile delivery teams.',
    recommendedTier: 'base',
    previewItemsSv: ['3 mål (CSAT, SLA, Ledtid)', '3 KPI:er med årsbanor', '2 initiativ + 2 startkort'],
    previewItemsEn: ['3 goals (CSAT, SLA, Lead time)', '3 KPIs with monthly targets', '2 initiatives + 2 pulse cards'],
  },
  {
    id: 'quality_iso',
    nameSv: 'Kvalitet & ISO 9001',
    nameEn: 'Quality & ISO 9001',
    descSv: 'ISO 6.2-redo kvalitetsmål med reklamationsgrad, avvikelsehantering och förberedd PDCA-genomgång.',
    descEn: 'ISO 6.2-ready quality objectives with complaint rate, CAPA closure, and an initial PDCA review.',
    recommendedTier: 'enterprise',
    previewItemsSv: ['3 ISO 6.2-redo mål', '3 kvalitets-KPI:er', '2 initiativ + 1 PDCA-genomgång'],
    previewItemsEn: ['3 ISO 6.2-ready goals', '3 quality KPIs', '2 initiatives + 1 PDCA review'],
  },
  {
    id: 'blank',
    nameSv: 'Helt tom arbetsyta',
    nameEn: 'Blank Workspace',
    descSv: 'Starta med 0 förifyllda mål och KPI:er och bygg din egen struktur direkt med Snabbskapa.',
    descEn: 'Start with zero pre-filled goals and KPIs and build your own structure with Quick Create.',
    recommendedTier: 'base',
    previewItemsSv: ['0 demoposter', 'Klar strategiram (PL-001)', 'Redo för + Snabbskapa'],
    previewItemsEn: ['0 demo records', 'Clean strategy plan (PL-001)', 'Ready for + Quick Create'],
  },
];

export interface StarterDataset {
  goals: Array<Omit<StrategicGoal, 'workspaceId' | 'ownerUid' | 'memberUids' | 'createdAt' | 'updatedAt'>>;
  kpis: Array<Omit<KpiMetric, 'workspaceId' | 'ownerUid' | 'memberUids' | 'createdAt' | 'updatedAt'>>;
  initiatives: Array<Omit<Initiative, 'workspaceId' | 'ownerUid' | 'memberUids' | 'createdAt' | 'updatedAt'>>;
  projects: Array<Omit<ProjectA3, 'workspaceId' | 'ownerUid' | 'memberUids' | 'createdAt' | 'updatedAt'>>;
  tasks: Array<Omit<ProjectTask, 'workspaceId' | 'ownerUid' | 'memberUids' | 'createdAt' | 'updatedAt'>>;
  relations: Array<Omit<MatrixRelation, 'workspaceId' | 'ownerUid' | 'memberUids' | 'createdAt' | 'updatedAt'>>;
  kpiOwners: Array<Omit<KpiOwnerLink, 'workspaceId' | 'ownerUid' | 'memberUids' | 'createdAt' | 'updatedAt'>>;
  pulseCards: Array<Omit<PulseCard, 'workspaceId' | 'ownerUid' | 'memberUids' | 'createdAt' | 'updatedAt'>>;
  reviews: Array<Omit<PdcaReview, 'workspaceId' | 'ownerUid' | 'memberUids' | 'createdAt' | 'updatedAt'>>;
}

function rampTargets(start: number, end: number): number[] {
  return Array.from({ length: 12 }, (_, idx) => {
    const val = start + ((end - start) * idx) / 11;
    return Math.round(val * 10) / 10;
  });
}

function twoMonthActuals(m0: number, m1: number): Array<number | null> {
  return [m0, m1, null, null, null, null, null, null, null, null, null, null];
}

export function buildIndustryTemplateDataset(
  templateId: IndustryTemplateId,
  opts: {
    ownerName: string;
    year: string;
    lang: 'sv' | 'en';
    enabledModules: EnabledModules;
  }
): StarterDataset {
  const empty: StarterDataset = {
    goals: [],
    kpis: [],
    initiatives: [],
    projects: [],
    tasks: [],
    relations: [],
    kpiOwners: [],
    pulseCards: [],
    reviews: [],
  };

  if (templateId === 'blank') {
    return empty;
  }

  const sv = opts.lang === 'sv';
  const owner = opts.ownerName.trim().slice(0, 120) || 'Administrator';
  const yr = opts.year.trim().slice(0, 20) || '2027';
  const today = new Date().toISOString().slice(0, 10);
  const dueYearEnd = `${yr.slice(0, 4)}-12-31`;

  if (templateId === 'manufacturing') {
    const goals: StarterDataset['goals'] = [
      {
        id: 'G-001',
        title: sv ? 'Öka OEE i produktion till 78 %' : 'Increase Production OEE to 78%',
        level: 'Organization',
        owner,
        year: yr,
        kpi: 'K-001',
        baseline: 68,
        target: 78,
        unit: '%',
        status: 'Active',
        approval: 'Approved',
        performance: 'At risk',
        planWhat: sv ? 'Minska oplanerade stopp och ställtider på flaskhalslinjer.' : 'Reduce unplanned stops and changeover times on bottleneck lines.',
        resources: sv ? 'Produktionsteknik + Underhållsteam' : 'Production Engineering + Maintenance Team',
        planDue: dueYearEnd,
        evaluation: sv ? 'Månatlig OEE-uppföljning i KPI-tavla.' : 'Monthly OEE tracking in KPI board.',
        revision: 1,
      },
      {
        id: 'G-002',
        title: sv ? 'Minska kassation och omarbete under 1,2 %' : 'Reduce Scrap & Rework Below 1.2%',
        level: 'Department: Production',
        parent: 'G-001',
        owner,
        year: yr,
        kpi: 'K-002',
        baseline: 2.1,
        target: 1.2,
        unit: '%',
        status: 'Active',
        approval: 'Approved',
        performance: 'On track',
        planWhat: sv ? 'Standardiserad uppstartskontroll och förstastyckesprov.' : 'Standardized startup verification and first-article checks.',
        resources: sv ? 'Skiftledare + Kvalitetstekniker' : 'Shift Leads + Quality Engineer',
        planDue: dueYearEnd,
        evaluation: sv ? 'Veckovis kassationslogg per linje.' : 'Weekly scrap log per production line.',
        revision: 1,
      },
      {
        id: 'G-003',
        title: sv ? 'Leveransprecision (OTD) minst 97 %' : 'On-Time Delivery (OTD) at Least 97%',
        level: 'Site: Uppsala',
        parent: 'G-001',
        owner,
        year: yr,
        kpi: 'K-003',
        baseline: 93,
        target: 97,
        unit: '%',
        status: 'Active',
        approval: 'Approved',
        performance: 'On track',
        planWhat: sv ? 'Utjämnad planering och daglig flaskhalsstyrning.' : 'Level-loaded scheduling and daily bottleneck control.',
        resources: sv ? 'Planering & Logistik' : 'Planning & Logistics',
        planDue: dueYearEnd,
        evaluation: sv ? 'Månatlig leveransrapport mot kundlöfte.' : 'Monthly delivery report against customer promise.',
        revision: 1,
      },
    ];

    const kpis: StarterDataset['kpis'] = [
      {
        id: 'K-001',
        name: sv ? 'OEE Total produktion' : 'Overall Equipment Effectiveness (OEE)',
        unit: '%',
        direction: 'higher',
        tolerance: 2,
        values: twoMonthActuals(69.5, 70.2),
        targets: rampTargets(70, 78),
        source: 'MES',
        sourceUpdated: today,
      },
      {
        id: 'K-002',
        name: sv ? 'Kassationsgrad' : 'Scrap Rate',
        unit: '%',
        direction: 'lower',
        tolerance: 0.2,
        values: twoMonthActuals(1.9, 1.7),
        targets: rampTargets(2.0, 1.2),
        source: 'QMS',
        sourceUpdated: today,
      },
      {
        id: 'K-003',
        name: sv ? 'Leveransprecision (OTD)' : 'On-Time Delivery (OTD)',
        unit: '%',
        direction: 'higher',
        tolerance: 1,
        values: twoMonthActuals(94.2, 95.1),
        targets: rampTargets(94, 97),
        source: 'ERP',
        sourceUpdated: today,
      },
    ];

    const initiatives: StarterDataset['initiatives'] = [
      {
        id: 'I-001',
        title: sv ? 'SMED ställtidsprogram på flaskhalslinje' : 'SMED Changeover Reduction on Bottleneck Line',
        owner,
        goal: 'G-001',
        status: 'On track',
        progress: 35,
        sqdc: { S: 1, Q: 1, D: 2, C: 2 },
        valueStream: sv ? 'Huvudflöde Produktion' : 'Core Production Stream',
        isBottleneck: true,
      },
      {
        id: 'I-002',
        title: sv ? 'Standardiserad förstastyckeskontroll' : 'Standardized First-Article Inspection',
        owner,
        goal: 'G-002',
        status: 'On track',
        progress: 50,
        sqdc: { S: 0, Q: 2, D: 1, C: 1 },
        valueStream: sv ? 'Kvalitetssäkring' : 'Quality Assurance',
        isBottleneck: false,
      },
    ];

    const projects: StarterDataset['projects'] = [
      {
        id: 'P-001',
        title: sv ? 'Halvera ställtid Linje 1' : 'Halve Changeover Time Line 1',
        initiative: 'I-001',
        owner,
        status: 'On track',
        progress: 50,
        escalationTier: '5-Why',
        problem: sv ? 'Ställtid snittar 48 min och skapar leveranskö.' : 'Changeover averages 48 min, creating delivery backlog.',
        target: sv ? 'Under 24 min per omställning.' : 'Under 24 min per changeover.',
      },
    ];

    const tasks: StarterDataset['tasks'] = [
      {
        id: 'T-001',
        project: 'P-001',
        title: sv ? 'Kartlägg inre och yttre ställmoment' : 'Map internal vs external changeover steps',
        owner,
        due: today,
        status: 'Done',
      },
      {
        id: 'T-002',
        project: 'P-001',
        title: sv ? 'Inför standardiserad verktygsvagn vid linjen' : 'Deploy standardized changeover tool cart at line',
        owner,
        due: dueYearEnd,
        status: 'In progress',
      },
    ];

    const relations: StarterDataset['relations'] = [
      { id: 'MR-001', from: 'G-001', to: 'I-001', strength: 2 },
      { id: 'MR-002', from: 'I-001', to: 'K-001', strength: 2 },
      { id: 'MR-003', from: 'G-002', to: 'I-002', strength: 2 },
      { id: 'MR-004', from: 'I-002', to: 'K-002', strength: 2 },
    ];

    const kpiOwners: StarterDataset['kpiOwners'] = [
      { id: 'KO-001', kpi: 'K-001', owner, strength: 2 },
      { id: 'KO-002', kpi: 'K-002', owner, strength: 2 },
      { id: 'KO-003', kpi: 'K-003', owner, strength: 1 },
    ];

    const pulseCards: StarterDataset['pulseCards'] = opts.enabledModules.dailyBoard
      ? [
          {
            id: 'PC-001',
            title: sv ? 'Mikrostopp vid etiketteringsstation' : 'Micro-stops at labeling station',
            details: sv ? 'Sensor utlöser falsklarm efter rullbyte.' : 'Sensor triggers false alarm after roll change.',
            due: today,
            scope: 'Department: Production',
            routeType: 'Direct fix',
            owner,
            kpi: 'K-001',
            initiative: 'I-001',
            status: 'Team action',
            createdDate: today,
            comments: [],
          },
          {
            id: 'PC-002',
            title: sv ? 'Kalibrera momentnyckel inför kvällsskift' : 'Calibrate torque wrench before evening shift',
            due: today,
            scope: 'Department: Production',
            routeType: 'Direct fix',
            owner,
            kpi: 'K-002',
            status: 'Team action',
            createdDate: today,
            comments: [],
          },
        ]
      : [];

    return { goals, kpis, initiatives, projects, tasks, relations, kpiOwners, pulseCards, reviews: [] };
  }

  if (templateId === 'service') {
    const goals: StarterDataset['goals'] = [
      {
        id: 'G-001',
        title: sv ? 'Kundnöjdhet (CSAT) minst 92 %' : 'Customer Satisfaction (CSAT) at Least 92%',
        level: 'Organization',
        owner,
        year: yr,
        kpi: 'K-001',
        baseline: 86,
        target: 92,
        unit: '%',
        status: 'Active',
        approval: 'Approved',
        performance: 'On track',
        planWhat: sv ? 'Snabbare första svar och tydligare återkoppling i kundärenden.' : 'Faster first response and clearer customer updates.',
        resources: sv ? 'Kundleverans & Support' : 'Customer Delivery & Support',
        planDue: dueYearEnd,
        evaluation: sv ? 'Löpande enkät efter avslutat ärende.' : 'Post-ticket customer survey.',
        revision: 1,
      },
      {
        id: 'G-002',
        title: sv ? 'Lösningsgrad inom SLA minst 95 %' : 'SLA Resolution Attainment at Least 95%',
        level: 'Department: Production',
        parent: 'G-001',
        owner,
        year: yr,
        kpi: 'K-002',
        baseline: 88,
        target: 95,
        unit: '%',
        status: 'Active',
        approval: 'Approved',
        performance: 'At risk',
        planWhat: sv ? 'Daglig prioritering av äldsta ärenden och kunskapsbank.' : 'Daily triage of aging tickets and shared knowledge base.',
        resources: sv ? 'Leveransteam' : 'Delivery Team',
        planDue: dueYearEnd,
        evaluation: sv ? 'Veckovis SLA-rapport.' : 'Weekly SLA compliance report.',
        revision: 1,
      },
      {
        id: 'G-003',
        title: sv ? 'Minska genomsnittlig ledtid till under 4 timmar' : 'Reduce Average Lead Time Under 4 Hours',
        level: 'Site: Uppsala',
        parent: 'G-001',
        owner,
        year: yr,
        kpi: 'K-003',
        baseline: 6.5,
        target: 4,
        unit: 'h',
        status: 'Active',
        approval: 'Approved',
        performance: 'On track',
        planWhat: sv ? 'Ta bort onödiga handoffs mellan första och andra linjen.' : 'Remove unnecessary handoffs between tier 1 and tier 2.',
        resources: sv ? 'Teamledare & Processägare' : 'Team Leads & Process Owner',
        planDue: dueYearEnd,
        evaluation: sv ? 'Månatlig ledtidsmätning i ärendesystem.' : 'Monthly cycle-time report from service desk.',
        revision: 1,
      },
    ];

    const kpis: StarterDataset['kpis'] = [
      {
        id: 'K-001',
        name: sv ? 'Kundnöjdhet (CSAT)' : 'Customer Satisfaction (CSAT)',
        unit: '%',
        direction: 'higher',
        tolerance: 2,
        values: twoMonthActuals(88, 89.5),
        targets: rampTargets(87, 92),
        source: 'Survey',
        sourceUpdated: today,
      },
      {
        id: 'K-002',
        name: sv ? 'SLA-uppfyllnad' : 'SLA Attainment',
        unit: '%',
        direction: 'higher',
        tolerance: 1.5,
        values: twoMonthActuals(89.5, 90.2),
        targets: rampTargets(90, 95),
        source: 'Service Desk',
        sourceUpdated: today,
      },
      {
        id: 'K-003',
        name: sv ? 'Genomsnittlig ledtid' : 'Average Lead Time',
        unit: 'h',
        direction: 'lower',
        tolerance: 0.5,
        values: twoMonthActuals(5.8, 5.2),
        targets: rampTargets(6.0, 4.0),
        source: 'Service Desk',
        sourceUpdated: today,
      },
    ];

    const initiatives: StarterDataset['initiatives'] = [
      {
        id: 'I-001',
        title: sv ? 'Självhjälpsguider för topp 10 kundfrågor' : 'Self-Service Guides for Top 10 Requests',
        owner,
        goal: 'G-002',
        status: 'On track',
        progress: 40,
        sqdc: { S: 0, Q: 2, D: 2, C: 1 },
        valueStream: sv ? 'Kundsupport' : 'Customer Support',
        isBottleneck: true,
      },
      {
        id: 'I-002',
        title: sv ? 'Daglig 10-minuters ärendepuls' : 'Daily 10-Minute Delivery Standup',
        owner,
        goal: 'G-003',
        status: 'On track',
        progress: 60,
        sqdc: { S: 0, Q: 1, D: 2, C: 1 },
        valueStream: sv ? 'Leveransflöde' : 'Delivery Flow',
        isBottleneck: false,
      },
    ];

    const projects: StarterDataset['projects'] = [
      {
        id: 'P-001',
        title: sv ? 'Snabbare eskalering av kundärenden' : 'Faster Customer Ticket Escalation',
        initiative: 'I-001',
        owner,
        status: 'On track',
        progress: 50,
        escalationTier: 'Direct Fix',
      },
    ];

    const tasks: StarterDataset['tasks'] = [
      {
        id: 'T-001',
        project: 'P-001',
        title: sv ? 'Publicera 5 vanligaste felsökningsguiderna' : 'Publish top 5 troubleshooting guides',
        owner,
        due: today,
        status: 'Done',
      },
      {
        id: 'T-002',
        project: 'P-001',
        title: sv ? 'Inför automatisk SLA-varning vid 75 % tid' : 'Enable automated SLA warning at 75% elapsed',
        owner,
        due: dueYearEnd,
        status: 'Open',
      },
    ];

    const relations: StarterDataset['relations'] = [
      { id: 'MR-001', from: 'G-002', to: 'I-001', strength: 2 },
      { id: 'MR-002', from: 'I-001', to: 'K-002', strength: 2 },
      { id: 'MR-003', from: 'G-003', to: 'I-002', strength: 2 },
      { id: 'MR-004', from: 'I-002', to: 'K-003', strength: 2 },
    ];

    const kpiOwners: StarterDataset['kpiOwners'] = [
      { id: 'KO-001', kpi: 'K-001', owner, strength: 2 },
      { id: 'KO-002', kpi: 'K-002', owner, strength: 2 },
      { id: 'KO-003', kpi: 'K-003', owner, strength: 2 },
    ];

    const pulseCards: StarterDataset['pulseCards'] = opts.enabledModules.dailyBoard
      ? [
          {
            id: 'PC-001',
            title: sv ? 'Följ upp 3 prioriterade kundärenden nära SLA' : 'Follow up 3 priority tickets nearing SLA',
            due: today,
            scope: 'Organization',
            routeType: 'Direct fix',
            owner,
            kpi: 'K-002',
            initiative: 'I-001',
            status: 'Team action',
            createdDate: today,
            comments: [],
          },
        ]
      : [];

    return { goals, kpis, initiatives, projects, tasks, relations, kpiOwners, pulseCards, reviews: [] };
  }

  // quality_iso
  const goals: StarterDataset['goals'] = [
    {
      id: 'G-001',
      title: sv ? 'Minska kundreklamationer till under 250 PPM' : 'Reduce Customer Complaints Below 250 PPM',
      level: 'Organization',
      owner,
      year: yr,
      kpi: 'K-001',
      baseline: 420,
      target: 250,
      unit: 'PPM',
      status: 'Active',
      approval: 'Approved',
      performance: 'On track',
      iso: 'ISO 9001 6.2 · 10.2',
      isoRefs: ['ISO9001-6.2', 'ISO9001-10.2'],
      planWhat: sv ? 'Strukturerad grundorsaksanalys (5-Why / A3) på samtliga återkommande reklamationer.' : 'Structured root cause analysis (5-Why / A3) on all repeat complaints.',
      resources: sv ? 'Kvalitetsavdelning + Processägare' : 'Quality Department + Process Owners',
      planDue: dueYearEnd,
      evaluation: sv ? 'Månatlig reklamationsstatistik och kvartalsvis ledningsgenomgång.' : 'Monthly complaint trend and quarterly management review.',
      processRefs: 'CAPA / Claim Handling',
      riskRefs: 'R-01',
      evidenceRefs: 'EV-QMS-01',
      revision: 1,
    },
    {
      id: 'G-002',
      title: sv ? 'Avvikelser och CAPA stängda i tid minst 95 %' : 'Nonconformities & CAPA Closed on Time ≥ 95%',
      level: 'Department: Quality',
      parent: 'G-001',
      owner,
      year: yr,
      kpi: 'K-002',
      baseline: 82,
      target: 95,
      unit: '%',
      status: 'Active',
      approval: 'Approved',
      performance: 'At risk',
      iso: 'ISO 9001 10.2',
      isoRefs: ['ISO9001-10.2'],
      planWhat: sv ? 'Veckovis genomgång av öppna avvikelser i PDCA-möte.' : 'Weekly review of open CAPA records in PDCA meeting.',
      resources: sv ? 'QMS-samordnare' : 'QMS Coordinator',
      planDue: dueYearEnd,
      evaluation: sv ? 'Uppföljning av ledtid och effektsäkerhet i SafeQMS.' : 'Tracking closure rate and effectiveness checks in SafeQMS.',
      revision: 1,
    },
    {
      id: 'G-003',
      title: sv ? '100 % genomförda internrevisioner enligt årsplan' : '100% Internal Audits Completed per Annual Plan',
      level: 'Site: Uppsala',
      parent: 'G-001',
      owner,
      year: yr,
      kpi: 'K-003',
      baseline: 85,
      target: 100,
      unit: '%',
      status: 'Active',
      approval: 'Approved',
      performance: 'On track',
      iso: 'ISO 9001 9.2',
      isoRefs: ['ISO9001-9.2'],
      planWhat: sv ? 'Fastställd revisionsplan per kvartal med utsedda internrevisorer.' : 'Fixed quarterly audit schedule with trained internal auditors.',
      resources: sv ? 'Internrevisorer' : 'Internal Auditors',
      planDue: dueYearEnd,
      evaluation: sv ? 'Revisionsbevis och sammanställning inför Ledningens genomgång.' : 'Audit evidence log and input to Management Review.',
      revision: 1,
    },
  ];

  const kpis: StarterDataset['kpis'] = [
    {
      id: 'K-001',
      name: sv ? 'Kundreklamationer (PPM)' : 'Customer Complaints (PPM)',
      unit: 'PPM',
      direction: 'lower',
      tolerance: 25,
      values: twoMonthActuals(390, 355),
      targets: rampTargets(400, 250),
      source: 'SafeQMS',
      sourceUpdated: today,
    },
    {
      id: 'K-002',
      name: sv ? 'CAPA stängda i tid' : 'CAPA On-Time Closure',
      unit: '%',
      direction: 'higher',
      tolerance: 2,
      values: twoMonthActuals(84, 86),
      targets: rampTargets(85, 95),
      source: 'SafeQMS',
      sourceUpdated: today,
    },
    {
      id: 'K-003',
      name: sv ? 'Genomförda internrevisioner' : 'Internal Audit Completion',
      unit: '%',
      direction: 'higher',
      tolerance: 5,
      values: twoMonthActuals(100, 100),
      targets: rampTargets(100, 100),
      source: 'Audit Plan',
      sourceUpdated: today,
    },
  ];

  const initiatives: StarterDataset['initiatives'] = [
    {
      id: 'I-001',
      title: sv ? 'Inför 5-Why och effektsäkring på alla kundavvikelser' : 'Deploy 5-Why & Effectiveness Verification on Customer Claims',
      owner,
      goal: 'G-001',
      status: 'On track',
      progress: 40,
      sqdc: { S: 0, Q: 2, D: 1, C: 1 },
      valueStream: sv ? 'Kvalitetsprocess' : 'Quality Process',
      isBottleneck: true,
    },
    {
      id: 'I-002',
      title: sv ? 'Digitalisera revisionsbevis inför ISO 9001-revision' : 'Digitize Audit Evidence Pack for ISO 9001 Audit',
      owner,
      goal: 'G-003',
      status: 'On track',
      progress: 50,
      sqdc: { S: 1, Q: 2, D: 0, C: 1 },
      valueStream: sv ? 'Ledningssystem' : 'Management System',
      isBottleneck: false,
    },
  ];

  const projects: StarterDataset['projects'] = [
    {
      id: 'P-001',
      title: sv ? 'Förkorta ledtid i CAPA-processen' : 'Shorten CAPA Closure Lead Time',
      initiative: 'I-001',
      owner,
      status: 'On track',
      progress: 50,
      escalationTier: 'Full A3',
      problem: sv ? 'Korrigerande åtgärder fastnar i väntan på effektsäkring.' : 'Corrective actions stall waiting for effectiveness verification.',
      target: sv ? 'Minst 95 % stängda inom fastställt datum.' : 'At least 95% closed by due date.',
    },
  ];

  const tasks: StarterDataset['tasks'] = [
    {
      id: 'T-001',
      project: 'P-001',
      title: sv ? 'Fastställ standardmall för 5-Why vid avvikelse' : 'Standardize 5-Why template for nonconformities',
      owner,
      due: today,
      status: 'Done',
    },
    {
      id: 'T-002',
      project: 'P-001',
      title: sv ? 'Förbered kvartalets underlag till Ledningens genomgång' : 'Prepare quarterly input for Management Review',
      owner,
      due: dueYearEnd,
      status: 'In progress',
    },
  ];

  const relations: StarterDataset['relations'] = [
    { id: 'MR-001', from: 'G-001', to: 'I-001', strength: 2 },
    { id: 'MR-002', from: 'I-001', to: 'K-001', strength: 2 },
    { id: 'MR-003', from: 'G-003', to: 'I-002', strength: 2 },
    { id: 'MR-004', from: 'I-002', to: 'K-003', strength: 2 },
  ];

  const kpiOwners: StarterDataset['kpiOwners'] = [
    { id: 'KO-001', kpi: 'K-001', owner, strength: 2 },
    { id: 'KO-002', kpi: 'K-002', owner, strength: 2 },
    { id: 'KO-003', kpi: 'K-003', owner, strength: 2 },
  ];

  const reviews: StarterDataset['reviews'] = opts.enabledModules.pdca
    ? [
        {
          id: 'R-001',
          title: sv ? 'Uppstartsgenomgång · Kvalitetsmål & ISO 6.2' : 'Kickoff Review · Quality Objectives & ISO 6.2',
          date: today,
          scope: 'Organization',
          notes: sv ? 'Genomgång av beslutade kvalitetsmål och mätplan.' : 'Review of approved quality objectives and measurement cadence.',
          decisions: [
            {
              text: sv ? 'Verifiera att samtliga processteam har kopplade målvärden.' : 'Verify all process teams have linked KPI targets.',
              owner,
              due: dueYearEnd,
              status: 'Open',
            },
          ],
          source: 'Template',
        },
      ]
    : [];

  return { goals, kpis, initiatives, projects, tasks, relations, kpiOwners, pulseCards: [], reviews };
}
