// FAS 9E — Strictly synthetic multi-tenant new-customer pilot fixtures.
// Contains ZERO real users, ZERO real workspace IDs, and ZERO Nordic/Uppsala/Falkenberg/Production strings.

import {
  type CustomerPilotMember,
  type CustomerPilotTenantState,
  type PilotResult,
  addCustomerOrgUnit,
  approvePilotGoal,
  assignCustomerMember,
  createBlankCustomerTenant,
  createPilotGoal,
  createPilotKpiDefinition,
  createPilotKpiSeries,
  createPilotTask,
  proposePilotCatchball,
  recordPilotKpiActual,
  respondPilotCatchball,
  submitPilotGoalForApproval,
} from '../../src/domain/customerOrgPilot';

function unwrap<T>(res: PilotResult<T>, label: string): T {
  if (!res.ok) {
    throw new Error(`Fixture step "${label}" failed (${res.code}): ${res.message}`);
  }
  return res.data;
}

export function getMemberOrThrow(state: CustomerPilotTenantState, uid: string): CustomerPilotMember {
  const found = state.members.find((m) => m.uid === uid);
  if (!found) {
    throw new Error(`Synthetic member "${uid}" not found in tenant "${state.workspaceId}".`);
  }
  return found;
}

/**
 * Builds Tenant A ("Skåne Precision AB") from a completely blank workspace:
 * - Org root: Skåne Precision Koncern
 * - Sites: Malmö, Lund
 * - Same department name ("Produktion") in BOTH Malmö and Lund with distinct stable unit IDs,
 *   plus "Logistik" in Malmö.
 * - All 6 SafeQMS roles + multi-unit director + unassigned fail-closed users.
 */
export function buildBlankTenantASkaneStructure(): CustomerPilotTenantState {
  let state = unwrap(
    createBlankCustomerTenant({
      workspaceId: 'ws_pilot_skane',
      workspaceName: 'Skåne Precision AB',
      rootUnitId: 'ou_skane_org',
      rootName: 'Skåne Precision Koncern',
      planningYear: '2027',
    }),
    'create tenant A'
  );

  state = unwrap(
    addCustomerOrgUnit(state, {
      id: 'ou_skane_malmo',
      name: 'Malmö',
      kind: 'site',
      parentId: 'ou_skane_org',
    }),
    'add Malmö site'
  );
  state = unwrap(
    addCustomerOrgUnit(state, {
      id: 'ou_skane_lund',
      name: 'Lund',
      kind: 'site',
      parentId: 'ou_skane_org',
    }),
    'add Lund site'
  );
  state = unwrap(
    addCustomerOrgUnit(state, {
      id: 'ou_skane_malmo_prod',
      name: 'Produktion',
      kind: 'department',
      parentId: 'ou_skane_malmo',
    }),
    'add Malmö Produktion'
  );
  state = unwrap(
    addCustomerOrgUnit(state, {
      id: 'ou_skane_malmo_log',
      name: 'Logistik',
      kind: 'department',
      parentId: 'ou_skane_malmo',
    }),
    'add Malmö Logistik'
  );
  state = unwrap(
    addCustomerOrgUnit(state, {
      id: 'ou_skane_lund_prod',
      name: 'Produktion',
      kind: 'department',
      parentId: 'ou_skane_lund',
    }),
    'add Lund Produktion (identical dept name under different site)'
  );

  const roster: Array<{
    uid: string;
    displayName: string;
    safeqmsRole: CustomerPilotMember['safeqmsRole'];
    assignedUnitIds: string[];
  }> = [
    { uid: 'uid_skane_admin', displayName: 'Test Admin Skåne', safeqmsRole: 'Administratör', assignedUnitIds: ['ou_skane_org'] },
    { uid: 'uid_skane_vd', displayName: 'Test VD Skåne', safeqmsRole: 'General director', assignedUnitIds: ['ou_skane_org'] },
    { uid: 'uid_skane_qms', displayName: 'Test Kvalitetschef Skåne', safeqmsRole: 'QMS auditor', assignedUnitIds: ['ou_skane_org'] },
    { uid: 'uid_skane_dir_malmo', displayName: 'Test Avdelningschef Malmö', safeqmsRole: 'Department director', assignedUnitIds: ['ou_skane_malmo_prod'] },
    { uid: 'uid_skane_dir_lund', displayName: 'Test Avdelningschef Lund', safeqmsRole: 'Department director', assignedUnitIds: ['ou_skane_lund_prod'] },
    {
      uid: 'uid_skane_dir_multi',
      displayName: 'Test Chef Malmö Multi',
      safeqmsRole: 'Department director',
      assignedUnitIds: ['ou_skane_malmo_prod', 'ou_skane_malmo_log'],
    },
    { uid: 'uid_skane_basic_malmo', displayName: 'Test Operatör Malmö', safeqmsRole: 'Basic user', assignedUnitIds: ['ou_skane_malmo_prod'] },
    { uid: 'uid_skane_basic_lund', displayName: 'Test Operatör Lund', safeqmsRole: 'Basic user', assignedUnitIds: ['ou_skane_lund_prod'] },
    { uid: 'uid_skane_basic_unassigned', displayName: 'Test Otilldelad Användare', safeqmsRole: 'Basic user', assignedUnitIds: [] },
    { uid: 'uid_skane_auditor_malmo', displayName: 'Test Revisor Malmö', safeqmsRole: 'Auditor', assignedUnitIds: ['ou_skane_malmo_prod'] },
    { uid: 'uid_skane_auditor_unassigned', displayName: 'Test Revisor Utan Enhet', safeqmsRole: 'Auditor', assignedUnitIds: [] },
  ];

  for (const m of roster) {
    state = unwrap(assignCustomerMember(state, m), `assign ${m.uid}`);
  }

  return state;
}

/**
 * Runs a complete blank-to-active Hoshin planning cycle on Tenant A:
 * 1. Creates unit-independent KPI definitions (OEE %, Tillbud st)
 * 2. Creates SEPARATE unit-bound KPI series for Malmö › Produktion and Lund › Produktion (all 12 months null!)
 * 3. Creates 1 strategic multi-year goal (2027–2029) + 2 annual department goals (Malmö & Lund) + 1 safety goal
 * 4. Runs Catchball proposal + response between VD and Department directors
 * 5. Submits & formally approves goals via VD (verifying zero fabricated KPI actuals)
 * 6. Creates department tasks & pulse cards
 * 7. Optionally records distinct actuals (incl. null in Jan and genuine 0 on safety KPI)
 */
export function buildActiveTenantASkane(options?: { recordSampleActuals?: boolean }): CustomerPilotTenantState {
  let state = buildBlankTenantASkaneStructure();
  const vd = getMemberOrThrow(state, 'uid_skane_vd');
  const dirMalmo = getMemberOrThrow(state, 'uid_skane_dir_malmo');
  const dirLund = getMemberOrThrow(state, 'uid_skane_dir_lund');

  // KPI definitions
  state = unwrap(
    createPilotKpiDefinition(state, vd, {
      id: 'KD_SKANE_OEE',
      name: 'Maskinutnyttjande (OEE)',
      unit: '%',
      direction: 'higher',
      tolerance: 2,
    }),
    'create OEE def'
  );
  state = unwrap(
    createPilotKpiDefinition(state, vd, {
      id: 'KD_SKANE_SAFETY',
      name: 'Arbetsplatstillbud',
      unit: 'st',
      direction: 'lower',
      tolerance: 0,
    }),
    'create Safety def'
  );

  // Separate unit-bound KPI series — ALL 12 actuals strictly null on creation!
  state = unwrap(
    createPilotKpiSeries(state, dirMalmo, {
      id: 'KS_MALMO_PROD_OEE_2027',
      kpiDefId: 'KD_SKANE_OEE',
      unitId: 'ou_skane_malmo_prod',
      year: '2027',
      targets: [70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 80],
      owner: 'Test Avdelningschef Malmö',
    }),
    'create Malmö OEE series'
  );
  state = unwrap(
    createPilotKpiSeries(state, dirLund, {
      id: 'KS_LUND_PROD_OEE_2027',
      kpiDefId: 'KD_SKANE_OEE',
      unitId: 'ou_skane_lund_prod',
      year: '2027',
      targets: [65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 74, 74],
      owner: 'Test Avdelningschef Lund',
    }),
    'create Lund OEE series'
  );
  state = unwrap(
    createPilotKpiSeries(state, dirLund, {
      id: 'KS_LUND_PROD_SAFETY_2027',
      kpiDefId: 'KD_SKANE_SAFETY',
      unitId: 'ou_skane_lund_prod',
      year: '2027',
      targets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      owner: 'Test Avdelningschef Lund',
    }),
    'create Lund Safety series'
  );

  // 1 strategic multi-year goal (2027–2029) at koncern root
  state = unwrap(
    createPilotGoal(state, vd, {
      id: 'GS_SKANE_01',
      title: 'Ledande produktionsstabilitet i Skåne',
      pillar: 'Kvalitet',
      horizon: 'strategic',
      year: '2027',
      endYear: '2029',
      unitId: 'ou_skane_org',
      owner: 'Test VD Skåne',
      target: 85,
      unit: '%',
      description: 'Treårigt koncernmål för stabil leverans och utrustningseffektivitet.',
    }),
    'create strategic goal'
  );

  // 2 annual department goals under identical department name "Produktion" on two different sites
  state = unwrap(
    createPilotGoal(state, dirMalmo, {
      id: 'GA_MALMO_PROD_01',
      title: 'Höja OEE i Malmö Produktion till 80 %',
      pillar: 'Kvalitet',
      horizon: 'annual',
      year: '2027',
      unitId: 'ou_skane_malmo_prod',
      parentGoalId: 'GS_SKANE_01',
      kpiSeriesId: 'KS_MALMO_PROD_OEE_2027',
      owner: 'Test Avdelningschef Malmö',
      target: 80,
      unit: '%',
    }),
    'create Malmö annual goal'
  );

  state = unwrap(
    createPilotGoal(state, dirLund, {
      id: 'GA_LUND_PROD_01',
      title: 'Höja OEE i Lund Produktion till 74 %',
      pillar: 'Kvalitet',
      horizon: 'annual',
      year: '2027',
      unitId: 'ou_skane_lund_prod',
      parentGoalId: 'GS_SKANE_01',
      kpiSeriesId: 'KS_LUND_PROD_OEE_2027',
      owner: 'Test Avdelningschef Lund',
      target: 74,
      unit: '%',
    }),
    'create Lund annual goal'
  );

  state = unwrap(
    createPilotGoal(state, dirLund, {
      id: 'GA_LUND_SAFETY_01',
      title: 'Noll arbetsplatstillbud i Lund Produktion',
      pillar: 'Säkerhet',
      horizon: 'annual',
      year: '2027',
      unitId: 'ou_skane_lund_prod',
      parentGoalId: 'GS_SKANE_01',
      kpiSeriesId: 'KS_LUND_PROD_SAFETY_2027',
      owner: 'Test Avdelningschef Lund',
      target: 0,
      unit: 'st',
    }),
    'create Lund safety goal'
  );

  // Catchball dialogue for Malmö and Lund
  state = unwrap(
    proposePilotCatchball(state, vd, {
      id: 'CB_SKANE_MALMO_01',
      goalId: 'GA_MALMO_PROD_01',
      message: 'Förslag: sikta på 80 % OEE i december via stegvis månadsplan.',
      proposedTarget: 80,
    }),
    'propose Malmö catchball'
  );
  state = unwrap(
    respondPilotCatchball(state, dirMalmo, 'CB_SKANE_MALMO_01', {
      status: 'Aligned',
      message: 'Bekräftat för Malmö Produktion: 70–80 % stegvis månadsplan är realistisk.',
      proposedTarget: 80,
    }),
    'respond Malmö catchball'
  );

  state = unwrap(
    proposePilotCatchball(state, vd, {
      id: 'CB_SKANE_LUND_01',
      goalId: 'GA_LUND_PROD_01',
      message: 'Förslag: 74 % OEE i december för Lund Produktion.',
      proposedTarget: 74,
    }),
    'propose Lund catchball'
  );
  state = unwrap(
    respondPilotCatchball(state, dirLund, 'CB_SKANE_LUND_01', {
      status: 'Aligned',
      message: 'Överenskommet för Lund Produktion: 65–74 % månadsplan.',
      proposedTarget: 74,
    }),
    'respond Lund catchball'
  );

  // Submit & approve all goals via VD (still ZERO fabricated KPI actuals!)
  state = unwrap(submitPilotGoalForApproval(state, vd, 'GS_SKANE_01'), 'submit strategic');
  state = unwrap(submitPilotGoalForApproval(state, dirMalmo, 'GA_MALMO_PROD_01'), 'submit Malmö');
  state = unwrap(submitPilotGoalForApproval(state, dirLund, 'GA_LUND_PROD_01'), 'submit Lund OEE');
  state = unwrap(submitPilotGoalForApproval(state, dirLund, 'GA_LUND_SAFETY_01'), 'submit Lund safety');

  state = unwrap(
    approvePilotGoal(state, vd, 'GS_SKANE_01', { decision: 'Approved', comment: 'Koncernmål godkänt av VD.' }),
    'approve strategic'
  );
  state = unwrap(
    approvePilotGoal(state, vd, 'GA_MALMO_PROD_01', { decision: 'Approved', comment: 'Årsmål Malmö godkänt.' }),
    'approve Malmö'
  );
  state = unwrap(
    approvePilotGoal(state, vd, 'GA_LUND_PROD_01', { decision: 'Approved', comment: 'Årsmål Lund godkänt.' }),
    'approve Lund OEE'
  );
  state = unwrap(
    approvePilotGoal(state, vd, 'GA_LUND_SAFETY_01', { decision: 'Approved', comment: 'Säkerhetsmål Lund godkänt.' }),
    'approve Lund safety'
  );

  // Department tasks & pulse cards
  state = unwrap(
    createPilotTask(state, dirMalmo, {
      id: 'TSK_MALMO_01',
      title: 'Ställtidskartläggning linje M1',
      unitId: 'ou_skane_malmo_prod',
      goalId: 'GA_MALMO_PROD_01',
      assigneeUid: 'uid_skane_basic_malmo',
      dueDate: '2027-02-20',
    }),
    'create Malmö task'
  );
  state = unwrap(
    createPilotTask(state, dirLund, {
      id: 'TSK_LUND_01',
      title: 'Skyddsrond presshall L2',
      unitId: 'ou_skane_lund_prod',
      goalId: 'GA_LUND_SAFETY_01',
      assigneeUid: 'uid_skane_basic_lund',
      dueDate: '2027-02-22',
    }),
    'create Lund task'
  );

  state = {
    ...state,
    initiatives: [
      {
        id: 'INI_MALMO_01',
        workspaceId: state.workspaceId,
        title: 'SMED-omställning Malmö linje M1',
        goalId: 'GA_MALMO_PROD_01',
        unitId: 'ou_skane_malmo_prod',
        kpiSeriesId: 'KS_MALMO_PROD_OEE_2027',
        owner: 'Test Avdelningschef Malmö',
        status: 'On track',
        progress: 40,
      },
      {
        id: 'INI_LUND_01',
        workspaceId: state.workspaceId,
        title: 'Förebyggande underhåll Lund presshall',
        goalId: 'GA_LUND_PROD_01',
        unitId: 'ou_skane_lund_prod',
        kpiSeriesId: 'KS_LUND_PROD_OEE_2027',
        owner: 'Test Avdelningschef Lund',
        status: 'On track',
        progress: 35,
      },
    ],
    pulseCards: [
      {
        id: 'PC_MALMO_01',
        workspaceId: state.workspaceId,
        title: 'Kontrollera verktygsbyte skift 2',
        unitId: 'ou_skane_malmo_prod',
        status: 'Team action',
      },
      {
        id: 'PC_LUND_01',
        workspaceId: state.workspaceId,
        title: 'Lås rutin för morgonrunda Lund',
        unitId: 'ou_skane_lund_prod',
        status: 'Team action',
      },
    ],
  };

  if (options?.recordSampleActuals) {
    // Explicit distinct actuals across same-named departments:
    // Malmö Produktion OEE: Jan = 73 %, Feb = 78 % (ahead of target 71 %)
    // Lund Produktion OEE:  Jan = null (Ej mätt!), Feb = 62 % (off track vs target 66 %)
    // Lund Produktion Safety: Jan = null, Feb = 0 (genuine 0, NOT missing!)
    state = unwrap(
      recordPilotKpiActual(state, dirMalmo, 'KS_MALMO_PROD_OEE_2027', 0, 73),
      'Malmö OEE Jan'
    );
    state = unwrap(
      recordPilotKpiActual(state, dirMalmo, 'KS_MALMO_PROD_OEE_2027', 1, 78),
      'Malmö OEE Feb'
    );
    state = unwrap(
      recordPilotKpiActual(state, dirLund, 'KS_LUND_PROD_OEE_2027', 1, 62),
      'Lund OEE Feb'
    );
    state = unwrap(
      recordPilotKpiActual(state, dirLund, 'KS_LUND_PROD_SAFETY_2027', 1, 0),
      'Lund Safety Feb genuine zero'
    );
  }

  return state;
}

/**
 * Builds Tenant B ("Mellansverige Teknik AB") completely isolated from Tenant A:
 * - Sites: Örebro & Västerås
 * - Same department name "Produktion" in both sites with Tenant B's own stable unit IDs.
 */
export function buildActiveTenantBMellan(): CustomerPilotTenantState {
  let state = unwrap(
    createBlankCustomerTenant({
      workspaceId: 'ws_pilot_mellan',
      workspaceName: 'Mellansverige Teknik AB',
      rootUnitId: 'ou_mellan_org',
      rootName: 'Mellansverige Koncern',
      planningYear: '2027',
    }),
    'create tenant B'
  );

  state = unwrap(
    addCustomerOrgUnit(state, {
      id: 'ou_mellan_orebro',
      name: 'Örebro',
      kind: 'site',
      parentId: 'ou_mellan_org',
    }),
    'add Örebro'
  );
  state = unwrap(
    addCustomerOrgUnit(state, {
      id: 'ou_mellan_vasteras',
      name: 'Västerås',
      kind: 'site',
      parentId: 'ou_mellan_org',
    }),
    'add Västerås'
  );
  state = unwrap(
    addCustomerOrgUnit(state, {
      id: 'ou_mellan_orebro_prod',
      name: 'Produktion',
      kind: 'department',
      parentId: 'ou_mellan_orebro',
    }),
    'add Örebro Produktion'
  );
  state = unwrap(
    addCustomerOrgUnit(state, {
      id: 'ou_mellan_vasteras_prod',
      name: 'Produktion',
      kind: 'department',
      parentId: 'ou_mellan_vasteras',
    }),
    'add Västerås Produktion'
  );

  state = unwrap(
    assignCustomerMember(state, {
      uid: 'uid_mellan_admin',
      displayName: 'Test Admin Mellansverige',
      safeqmsRole: 'Administratör',
      assignedUnitIds: ['ou_mellan_org'],
    }),
    'assign B admin'
  );
  state = unwrap(
    assignCustomerMember(state, {
      uid: 'uid_mellan_vd',
      displayName: 'Test VD Mellansverige',
      safeqmsRole: 'General director',
      assignedUnitIds: ['ou_mellan_org'],
    }),
    'assign B vd'
  );
  state = unwrap(
    assignCustomerMember(state, {
      uid: 'uid_mellan_dir_orebro',
      displayName: 'Test Chef Örebro',
      safeqmsRole: 'Department director',
      assignedUnitIds: ['ou_mellan_orebro_prod'],
    }),
    'assign B director'
  );
  state = unwrap(
    assignCustomerMember(state, {
      uid: 'uid_mellan_basic_orebro',
      displayName: 'Test Operatör Örebro',
      safeqmsRole: 'Basic user',
      assignedUnitIds: ['ou_mellan_orebro_prod'],
    }),
    'assign B basic'
  );

  const vdB = getMemberOrThrow(state, 'uid_mellan_vd');
  const dirOrebro = getMemberOrThrow(state, 'uid_mellan_dir_orebro');

  state = unwrap(
    createPilotKpiDefinition(state, vdB, {
      id: 'KD_MELLAN_LEVERANS',
      name: 'Leveransprecision',
      unit: '%',
      direction: 'higher',
      tolerance: 1,
    }),
    'create B KPI def'
  );
  state = unwrap(
    createPilotKpiSeries(state, dirOrebro, {
      id: 'KS_OREBRO_LEV_2027',
      kpiDefId: 'KD_MELLAN_LEVERANS',
      unitId: 'ou_mellan_orebro_prod',
      year: '2027',
      targets: [95, 95, 96, 96, 97, 97, 98, 98, 98, 99, 99, 99],
      owner: 'Test Chef Örebro',
    }),
    'create B KPI series'
  );
  state = unwrap(
    createPilotGoal(state, dirOrebro, {
      id: 'GA_OREBRO_01',
      title: 'Leveransprecision 99 % i Örebro Produktion',
      pillar: 'Leverans',
      horizon: 'annual',
      year: '2027',
      unitId: 'ou_mellan_orebro_prod',
      kpiSeriesId: 'KS_OREBRO_LEV_2027',
      owner: 'Test Chef Örebro',
      target: 99,
      unit: '%',
    }),
    'create B goal'
  );
  state = unwrap(submitPilotGoalForApproval(state, dirOrebro, 'GA_OREBRO_01'), 'submit B goal');
  state = unwrap(
    approvePilotGoal(state, vdB, 'GA_OREBRO_01', { decision: 'Approved', comment: 'Godkänt av VD Mellansverige.' }),
    'approve B goal'
  );
  state = unwrap(
    recordPilotKpiActual(state, dirOrebro, 'KS_OREBRO_LEV_2027', 1, 97.5),
    'record B actual'
  );
  state = unwrap(
    createPilotTask(state, dirOrebro, {
      id: 'TSK_OREBRO_01',
      title: 'Trimma packflöde Örebro',
      unitId: 'ou_mellan_orebro_prod',
      goalId: 'GA_OREBRO_01',
      assigneeUid: 'uid_mellan_basic_orebro',
      dueDate: '2027-02-28',
    }),
    'create B task'
  );

  return state;
}

/**
 * Builds Tenant C ("Liten Verkstad AB") — small company with NO sites (single org + optional direct department).
 */
export function buildSmallBusinessTenantC(): CustomerPilotTenantState {
  let state = unwrap(
    createBlankCustomerTenant({
      workspaceId: 'ws_pilot_liten',
      workspaceName: 'Liten Verkstad AB',
      rootUnitId: 'ou_liten_org',
      rootName: 'Liten Verkstad AB',
      planningYear: '2027',
    }),
    'create small company'
  );

  // Optional direct department under organization (no site required)
  state = unwrap(
    addCustomerOrgUnit(state, {
      id: 'ou_liten_verkstad',
      name: 'Verkstad',
      kind: 'department',
      parentId: 'ou_liten_org',
    }),
    'add direct department under org'
  );

  state = unwrap(
    assignCustomerMember(state, {
      uid: 'uid_liten_vd',
      displayName: 'Test Ägare Liten Verkstad',
      safeqmsRole: 'General director',
      assignedUnitIds: ['ou_liten_org'],
    }),
    'assign small company vd'
  );

  return state;
}
