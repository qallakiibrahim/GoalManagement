// 100% synthetic, offline test fixtures for the isolated hierarchy test package.
// Never connects to or references any live SafeQMS workspace or Firebase project.

export const EMULATOR_PROJECT_ID = 'demo-safeqms-hierarchy';
export const SYNTH_WORKSPACE_ID = 'ws_synth_hierarchy_01';

export const SYNTH_ORG_UNITS = [
  { id: 'org_koncern', workspaceId: SYNTH_WORKSPACE_ID, kind: 'organization', name: 'Koncern', parentId: null },
  { id: 'site_uppsala', workspaceId: SYNTH_WORKSPACE_ID, kind: 'site', name: 'Uppsala', parentId: 'org_koncern' },
  { id: 'site_falkenberg', workspaceId: SYNTH_WORKSPACE_ID, kind: 'site', name: 'Falkenberg', parentId: 'org_koncern' },
  { id: 'dept_uppsala_prod', workspaceId: SYNTH_WORKSPACE_ID, kind: 'department', name: 'Produktion', parentId: 'site_uppsala' },
  { id: 'dept_uppsala_maint', workspaceId: SYNTH_WORKSPACE_ID, kind: 'department', name: 'Underhåll', parentId: 'site_uppsala' },
  { id: 'dept_falkenberg_prod', workspaceId: SYNTH_WORKSPACE_ID, kind: 'department', name: 'Produktion', parentId: 'site_falkenberg' },
  { id: 'dept_falkenberg_maint', workspaceId: SYNTH_WORKSPACE_ID, kind: 'department', name: 'Underhåll', parentId: 'site_falkenberg' },
];

export const SYNTH_MEMBERS = [
  {
    uid: 'uid_admin',
    workspaceId: SYNTH_WORKSPACE_ID,
    displayName: 'Synth Admin',
    safeqmsRole: 'Administratör',
    assignedUnitIds: [],
    contextAncestorUnitIds: [],
  },
  {
    uid: 'uid_ceo',
    workspaceId: SYNTH_WORKSPACE_ID,
    displayName: 'Synth VD',
    safeqmsRole: 'General director',
    assignedUnitIds: [],
    contextAncestorUnitIds: [],
  },
  {
    uid: 'uid_qms',
    workspaceId: SYNTH_WORKSPACE_ID,
    displayName: 'Synth Kvalitetsrevisor',
    safeqmsRole: 'QMS auditor',
    assignedUnitIds: [],
    contextAncestorUnitIds: [],
  },
  {
    uid: 'uid_upp_dir',
    workspaceId: SYNTH_WORKSPACE_ID,
    displayName: 'Synth Chef Uppsala Prod',
    safeqmsRole: 'Department director',
    assignedUnitIds: ['dept_uppsala_prod'],
    contextAncestorUnitIds: ['site_uppsala', 'org_koncern'],
  },
  {
    uid: 'uid_upp_basic',
    workspaceId: SYNTH_WORKSPACE_ID,
    displayName: 'Synth Medarbetare Uppsala Prod',
    safeqmsRole: 'Basic user',
    assignedUnitIds: ['dept_uppsala_prod'],
    contextAncestorUnitIds: ['site_uppsala', 'org_koncern'],
  },
  {
    uid: 'uid_both_basic',
    workspaceId: SYNTH_WORKSPACE_ID,
    displayName: 'Synth Medarbetare Båda Prod',
    safeqmsRole: 'Basic user',
    assignedUnitIds: ['dept_uppsala_prod', 'dept_falkenberg_prod'],
    contextAncestorUnitIds: ['site_uppsala', 'site_falkenberg', 'org_koncern'],
  },
  {
    uid: 'uid_none_basic',
    workspaceId: SYNTH_WORKSPACE_ID,
    displayName: 'Synth Medarbetare Utan Tilldelning',
    safeqmsRole: 'Basic user',
    assignedUnitIds: [],
    contextAncestorUnitIds: [],
  },
  {
    uid: 'uid_none_dir',
    workspaceId: SYNTH_WORKSPACE_ID,
    displayName: 'Synth Chef Utan Tilldelning',
    safeqmsRole: 'Department director',
    assignedUnitIds: [],
    contextAncestorUnitIds: [],
  },
  {
    uid: 'uid_upp_auditor',
    workspaceId: SYNTH_WORKSPACE_ID,
    displayName: 'Synth Revisor Uppsala Prod',
    safeqmsRole: 'Auditor',
    assignedUnitIds: ['dept_uppsala_prod'],
    contextAncestorUnitIds: ['site_uppsala', 'org_koncern'],
  },
  {
    uid: 'uid_none_auditor',
    workspaceId: SYNTH_WORKSPACE_ID,
    displayName: 'Synth Revisor Utan Tilldelning',
    safeqmsRole: 'Auditor',
    assignedUnitIds: [],
    contextAncestorUnitIds: [],
  },
];

export const SYNTH_GOALS = [
  {
    id: 'G_ORG_01',
    workspaceId: SYNTH_WORKSPACE_ID,
    unitId: 'org_koncern',
    title: 'Koncernmål OEE 80 %',
    approval: 'Approved',
    isPrivate: false,
    kpiDefinitionId: 'kdef_oee',
  },
  {
    id: 'G_ORG_02',
    workspaceId: SYNTH_WORKSPACE_ID,
    unitId: 'org_koncern',
    title: 'Koncernmål Noll arbetsplatsolyckor',
    approval: 'Approved',
    isPrivate: false,
  },
  {
    id: 'G_UPP_SITE',
    workspaceId: SYNTH_WORKSPACE_ID,
    unitId: 'site_uppsala',
    parentGoalId: 'G_ORG_01',
    title: 'Uppsala site-mål OEE 75 %',
    approval: 'Approved',
    isPrivate: false,
  },
  {
    id: 'G_UPP_PROD_APP',
    workspaceId: SYNTH_WORKSPACE_ID,
    unitId: 'dept_uppsala_prod',
    parentGoalId: 'G_UPP_SITE',
    title: 'Uppsala Produktion · Minska ställtid',
    approval: 'Approved',
    isPrivate: false,
    kpiDefinitionId: 'kdef_oee',
  },
  {
    id: 'G_UPP_PROD_DRAFT',
    workspaceId: SYNTH_WORKSPACE_ID,
    unitId: 'dept_uppsala_prod',
    parentGoalId: 'G_UPP_SITE',
    title: 'Uppsala Produktion · Internt utkast',
    approval: 'Draft',
    isPrivate: true,
  },
  {
    id: 'G_UPP_MAINT',
    workspaceId: SYNTH_WORKSPACE_ID,
    unitId: 'dept_uppsala_maint',
    parentGoalId: 'G_UPP_SITE',
    title: 'Uppsala Underhåll · Förebyggande tillsyn',
    approval: 'Approved',
    isPrivate: false,
  },
  {
    id: 'G_FAL_SITE',
    workspaceId: SYNTH_WORKSPACE_ID,
    unitId: 'site_falkenberg',
    parentGoalId: 'G_ORG_01',
    title: 'Falkenberg site-mål OEE 74 %',
    approval: 'Approved',
    isPrivate: false,
  },
  {
    id: 'G_FAL_PROD_PRIV',
    workspaceId: SYNTH_WORKSPACE_ID,
    unitId: 'dept_falkenberg_prod',
    parentGoalId: 'G_FAL_SITE',
    title: 'Falkenberg Produktion · Privat effektiviseringsmål',
    approval: 'Approved',
    isPrivate: true,
    kpiDefinitionId: 'kdef_oee',
  },
  {
    id: 'G_FAL_MAINT',
    workspaceId: SYNTH_WORKSPACE_ID,
    unitId: 'dept_falkenberg_maint',
    parentGoalId: 'G_FAL_SITE',
    title: 'Falkenberg Underhåll · Maskintillgänglighet',
    approval: 'Approved',
    isPrivate: false,
  },
];

export const SYNTH_TASKS = [
  {
    id: 'T_UPP_OWN',
    workspaceId: SYNTH_WORKSPACE_ID,
    unitId: 'dept_uppsala_prod',
    assigneeUid: 'uid_upp_basic',
    title: 'Kalibrera verktygsvagn Linje 1 (Uppsala)',
    status: 'Open',
    updatedAt: '2027-02-01',
  },
  {
    id: 'T_UPP_OTHER',
    workspaceId: SYNTH_WORKSPACE_ID,
    unitId: 'dept_uppsala_prod',
    assigneeUid: 'uid_colleague_upp',
    title: 'Kollegas uppgift i Uppsala Produktion',
    status: 'Open',
    updatedAt: '2027-02-01',
  },
  {
    id: 'T_FAL_BOTH',
    workspaceId: SYNTH_WORKSPACE_ID,
    unitId: 'dept_falkenberg_prod',
    assigneeUid: 'uid_both_basic',
    title: 'Kontrollera ställchecklista (Falkenberg)',
    status: 'In progress',
    updatedAt: '2027-02-01',
  },
  {
    id: 'T_FAL_PRIV',
    workspaceId: SYNTH_WORKSPACE_ID,
    unitId: 'dept_falkenberg_prod',
    assigneeUid: 'uid_fal_other',
    title: 'Intern åtgärd Falkenberg Produktion',
    status: 'Open',
    updatedAt: '2027-02-01',
  },
];

export const SYNTH_PULSE_CARDS = [
  {
    id: 'PC_UPP_01',
    workspaceId: SYNTH_WORKSPACE_ID,
    unitId: 'dept_uppsala_prod',
    title: 'Mikrostopp etikettering Uppsala',
    status: 'Team action',
  },
  {
    id: 'PC_FAL_01',
    workspaceId: SYNTH_WORKSPACE_ID,
    unitId: 'dept_falkenberg_prod',
    title: 'Värmerelä stopp Falkenberg',
    status: 'Team action',
  },
];

// Shared KPI definition (single definition across organization)
export const SYNTH_KPI_DEFINITIONS = [
  {
    id: 'kdef_oee',
    workspaceId: SYNTH_WORKSPACE_ID,
    code: 'KPI-OEE',
    name: 'Overall Equipment Effectiveness (OEE)',
    unit: '%',
    direction: 'higher',
    tolerance: 2,
    aggregationRule: 'manual_only',
  },
];

// Separate per-unit targets & actuals pointing to the SAME shared kdef_oee definition
export const SYNTH_KPI_SERIES = [
  {
    id: 'kser_oee_koncern_2027',
    workspaceId: SYNTH_WORKSPACE_ID,
    definitionId: 'kdef_oee',
    unitId: 'org_koncern',
    year: '2027',
    isPrivate: false,
    targets: [76, 77, 78, 79, 80, 80, 80, 80, 80, 80, 80, 80],
    values: [74, 75, null, null, null, null, null, null, null, null, null, null],
  },
  {
    id: 'kser_oee_uppsala_prod_2027',
    workspaceId: SYNTH_WORKSPACE_ID,
    definitionId: 'kdef_oee',
    unitId: 'dept_uppsala_prod',
    year: '2027',
    isPrivate: false,
    targets: [70, 71, 72, 73, 74, 75, 75, 75, 75, 75, 75, 75],
    values: [69, 71, null, null, null, null, null, null, null, null, null, null],
  },
  {
    id: 'kser_oee_falkenberg_prod_2027',
    workspaceId: SYNTH_WORKSPACE_ID,
    definitionId: 'kdef_oee',
    unitId: 'dept_falkenberg_prod',
    year: '2027',
    isPrivate: true,
    targets: [72, 72, 73, 73, 74, 74, 74, 74, 74, 74, 74, 74],
    values: [75, 76, null, null, null, null, null, null, null, null, null, null],
  },
];

/**
 * Pure hierarchy helpers for org rollup without double-counting and full breadcrumb paths.
 */
export function buildBreadcrumb(units, unitId) {
  const byId = new Map(units.map((u) => [u.id, u]));
  const parts = [];
  const seen = new Set();
  let curr = byId.get(unitId);
  while (curr && !seen.has(curr.id)) {
    seen.add(curr.id);
    parts.unshift(curr.name);
    curr = curr.parentId ? byId.get(curr.parentId) : null;
  }
  return parts.join(' › ');
}

export function summarizeOrgGoalsWithoutDoubleCounting(units, goals) {
  const uniqueGoals = [...new Map(goals.map((g) => [g.id, g])).values()];
  const orgUnit = units.find((u) => u.kind === 'organization');
  const orgDirect = uniqueGoals.filter((g) => g.unitId === orgUnit.id);
  const sharedOrgContextCount = orgDirect.filter((g) => !g.isPrivate).length;

  const sites = units
    .filter((u) => u.kind === 'site' && u.parentId === orgUnit.id)
    .map((site) => {
      const deptIds = new Set(units.filter((d) => d.kind === 'department' && d.parentId === site.id).map((d) => d.id));
      const siteDirect = uniqueGoals.filter((g) => g.unitId === site.id);
      const deptDirect = uniqueGoals.filter((g) => deptIds.has(g.unitId));
      return {
        siteId: site.id,
        breadcrumb: buildBreadcrumb(units, site.id),
        siteDirectCount: siteDirect.length,
        departmentDirectCount: deptDirect.length,
        siteOwnTotal: siteDirect.length + deptDirect.length,
        sharedOrgContextCount,
      };
    });

  return {
    orgUnitId: orgUnit.id,
    orgDirectCount: orgDirect.length,
    sites,
    totalUniqueGoals: uniqueGoals.length,
  };
}
