// Isolated synthetic fixture mimicking SafeQMS · Nordic Operations structure
// for demo-safeqms-hierarchy emulator & Phase 9 integration testing ONLY.
// Zero real user emails, zero production IDs or credentials.

export const NORDIC_OPS_DEMO_WORKSPACE_ID = 'ws_demo_nordic_ops_synth';

export const NORDIC_OPS_SYNTH_ORG_UNITS = [
  { id: 'org_koncern', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, kind: 'organization', name: 'Nordic Operations', parentId: null, legacyScopeKey: 'Organization' },
  { id: 'site_uppsala', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, kind: 'site', name: 'Uppsala', parentId: 'org_koncern', legacyScopeKey: 'Site: Uppsala' },
  { id: 'site_falkenberg', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, kind: 'site', name: 'Falkenberg', parentId: 'org_koncern', legacyScopeKey: 'Site: Falkenberg' },
  { id: 'dept_uppsala_prod', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, kind: 'department', name: 'Production', parentId: 'site_uppsala', legacyScopeKey: 'Department: Production' },
  { id: 'dept_uppsala_maint', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, kind: 'department', name: 'Maintenance', parentId: 'site_uppsala', legacyScopeKey: 'Department: Maintenance' },
  { id: 'dept_uppsala_qual', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, kind: 'department', name: 'Quality', parentId: 'site_uppsala', legacyScopeKey: 'Department: Quality' },
  { id: 'dept_falkenberg_prod', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, kind: 'department', name: 'Production', parentId: 'site_falkenberg', legacyScopeKey: 'Department: Production' },
  { id: 'dept_falkenberg_maint', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, kind: 'department', name: 'Maintenance', parentId: 'site_falkenberg', legacyScopeKey: 'Department: Maintenance' },
  { id: 'dept_falkenberg_qual', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, kind: 'department', name: 'Quality', parentId: 'site_falkenberg', legacyScopeKey: 'Department: Quality' },
];

// All 6 existing roles with explicit ID-based unit assignments
export const NORDIC_OPS_SYNTH_MEMBERS = [
  { uid: 'uid_no_admin', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, displayName: 'Synth Admin', safeqmsRole: 'Administratör', assignedUnitIds: ['org_koncern'], contextAncestorUnitIds: [] },
  { uid: 'uid_no_gd', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, displayName: 'Synth General Director', safeqmsRole: 'General director', assignedUnitIds: ['org_koncern'], contextAncestorUnitIds: [] },
  { uid: 'uid_no_qms', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, displayName: 'Synth QMS Auditor', safeqmsRole: 'QMS auditor', assignedUnitIds: ['org_koncern'], contextAncestorUnitIds: [] },
  { uid: 'uid_no_upp_dir', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, displayName: 'Synth Uppsala Prod Director', safeqmsRole: 'Department director', assignedUnitIds: ['dept_uppsala_prod'], contextAncestorUnitIds: ['site_uppsala', 'org_koncern'] },
  { uid: 'uid_no_fal_dir', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, displayName: 'Synth Falkenberg Prod Director', safeqmsRole: 'Department director', assignedUnitIds: ['dept_falkenberg_prod'], contextAncestorUnitIds: ['site_falkenberg', 'org_koncern'] },
  { uid: 'uid_no_auditor', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, displayName: 'Synth Auditor', safeqmsRole: 'Auditor', assignedUnitIds: ['dept_uppsala_prod'], contextAncestorUnitIds: ['site_uppsala', 'org_koncern'] },
  { uid: 'uid_no_basic', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, displayName: 'Synth Basic User', safeqmsRole: 'Basic user', assignedUnitIds: ['dept_uppsala_prod'], contextAncestorUnitIds: ['site_uppsala', 'org_koncern'] },
];

export const NORDIC_OPS_SYNTH_INITIATIVES = [
  { id: 'I-001', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, unitId: 'dept_uppsala_prod', goal: 'G-003', title: 'SMED Programme & Setup Reduction', status: 'At risk' },
  { id: 'I-002', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, unitId: 'dept_uppsala_maint', goal: 'G-004', title: 'TPM Autonomous Maintenance Rollout', status: 'On track' },
];

export const NORDIC_OPS_SYNTH_PROJECTS = [
  { id: 'P-001', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, unitId: 'dept_uppsala_prod', initiative: 'I-001', title: 'Line 3 Changeover Reduction', status: 'At risk' },
];

export const NORDIC_OPS_SYNTH_CATCHBALLS = [
  {
    id: 'CB-001',
    workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID,
    goal: 'G-003',
    originUnitId: 'dept_uppsala_prod',
    recipientUnitId: 'org_koncern',
    status: 'Awaiting director',
    revision: 1,
    proposal: { target: 42, resources: '2h/week engineering support' },
  },
];

export const NORDIC_OPS_SYNTH_APPROVALS = [
  {
    id: 'AP-SYNTH-001',
    workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID,
    goal: 'G-003',
    unitId: 'dept_uppsala_prod',
    requesterUid: 'uid_no_upp_dir',
    status: 'Pending',
    expectedRevision: 1,
    currentSnapshot: { title: 'Reduce changeover losses by 30%', target: 42, unit: 'min' },
    proposedSnapshot: { title: 'Reduce changeover losses by 30%', target: 44, unit: 'min' },
  },
];

export const NORDIC_OPS_SYNTH_ACTIVITIES = [
  {
    id: 'ACT-SYNTH-001',
    workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID,
    unitId: 'dept_uppsala_prod',
    kind: 'history',
    payload: { time: '2027-01-10', text: 'Initial synthetic strategy baseline recorded' },
  },
];

// Phase 9C isolated synthetic pilot members (strictly fictional test identities — zero real users)
export const NORDIC_OPS_PILOT_SYNTH_MEMBERS = [
  { uid: 'uid_no_admin', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, displayName: 'Synth Admin', safeqmsRole: 'Administratör', assignedSite: 'Organization', assignedDepartment: '' },
  { uid: 'uid_no_gd', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, displayName: 'Synth General Director', safeqmsRole: 'General director', assignedSite: 'Organization', assignedDepartment: '' },
  { uid: 'uid_no_qms', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, displayName: 'Synth QMS Auditor', safeqmsRole: 'QMS auditor', assignedSite: 'Organization', assignedDepartment: '' },
  { uid: 'uid_no_upp_dir', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, displayName: 'Synth Uppsala Prod Director', safeqmsRole: 'Department director', assignedSite: 'Site: Uppsala', assignedDepartment: 'Department: Production' },
  { uid: 'uid_no_upp_maint', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, displayName: 'Synth Uppsala Maint Director', safeqmsRole: 'Department director', assignedSite: 'Site: Uppsala', assignedDepartment: 'Department: Maintenance' },
  { uid: 'uid_no_upp_qual', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, displayName: 'Synth Uppsala Quality Director', safeqmsRole: 'Department director', assignedSite: 'Site: Uppsala', assignedDepartment: 'Department: Quality' },
  { uid: 'uid_no_fal_dir', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, displayName: 'Synth Falkenberg Prod Director', safeqmsRole: 'Department director', assignedSite: 'Site: Falkenberg', assignedDepartment: 'Department: Production' },
  { uid: 'uid_no_auditor', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, displayName: 'Synth Auditor', safeqmsRole: 'Auditor', assignedSite: 'Site: Uppsala', assignedDepartment: 'Department: Production' },
  { uid: 'uid_no_basic', workspaceId: NORDIC_OPS_DEMO_WORKSPACE_ID, displayName: 'Synth Basic Operator', safeqmsRole: 'Basic user', assignedSite: 'Site: Uppsala', assignedDepartment: 'Department: Production' },
];

/**
 * Complete explicit 7-decision synthetic pilot configuration for FAS 9C isolated verification.
 * Uses ONLY fictional test identities and never modifies real Nordic Operations data.
 */
export function buildNordicPilotSyntheticDecisions() {
  return {
    // Decision 1 (K-003 h for G-004 vs separate stops/wk micro-stop KPI for G-012)
    // Decision 2 (K-001 OEE, K-006 safety closure, K-007 FTR split per org level/unit & year)
    // Decision 3 (K-005 energy unit standardization without numeric conversion)
    kpiSplitDecisions: {
      // K-003 -> G-012 gets separate micro-stops KPI in stops/wk (starts with 12 null actuals, zero copied hours)
      'G-012': {
        newDefinitionId: 'kdef_microstops_line2',
        newSeriesId: 'K-003-MICRO',
        name: 'Line 2 Micro-stop frequency',
        unit: 'stops/wk',
        direction: 'lower',
        tolerance: 2,
        primaryOwner: 'Production Manager',
      },
      // K-001 (OEE %) -> separate series per level/unit & year, all starting null
      'G-001': {
        newDefinitionId: 'kdef_oee_group',
        newSeriesId: 'K-001-ORG-2027-2029',
        name: 'Overall Equipment Effectiveness (Group 2027–2029)',
        unit: '%',
        direction: 'higher',
        tolerance: 2,
        primaryOwner: 'Executive Management',
      },
      'G-002': {
        newDefinitionId: 'kdef_oee_group',
        newSeriesId: 'K-001-UPP-2027',
        name: 'Overall Equipment Effectiveness (Uppsala 2027)',
        unit: '%',
        direction: 'higher',
        tolerance: 2,
        primaryOwner: 'Site Manager',
      },
      'G-011': {
        newDefinitionId: 'kdef_oee_group',
        newSeriesId: 'K-001-FAL-2027',
        name: 'Overall Equipment Effectiveness (Falkenberg 2027)',
        unit: '%',
        direction: 'higher',
        tolerance: 2,
        primaryOwner: 'Site Manager',
      },
      // K-006 (Safety action closure %) -> separate series per level/unit & year, all starting null
      'G-008': {
        newDefinitionId: 'kdef_safety_closure',
        newSeriesId: 'K-006-ORG-2027-2029',
        name: 'Safety action closure on time (Group 2027–2029)',
        unit: '%',
        direction: 'higher',
        tolerance: 3,
        primaryOwner: 'Executive Management',
      },
      'G-007': {
        newDefinitionId: 'kdef_safety_closure',
        newSeriesId: 'K-006-UPP-2027',
        name: 'Safety action closure on time (Uppsala 2027)',
        unit: '%',
        direction: 'higher',
        tolerance: 3,
        primaryOwner: 'EHS Manager',
      },
      // K-007 (First-Time-Right Yield %) -> separate series per unit & year, all starting null
      'G-010': {
        newDefinitionId: 'kdef_ftr_yield',
        newSeriesId: 'K-007-UPP-2027',
        name: 'First-Time-Right Yield (Uppsala 2027)',
        unit: '%',
        direction: 'higher',
        tolerance: 2,
        primaryOwner: 'Quality Manager',
      },
      'G-013': {
        newDefinitionId: 'kdef_ftr_yield',
        newSeriesId: 'K-007-UPP-QUAL-2027',
        name: 'First-Time-Right Yield (Uppsala Quality 2027)',
        unit: '%',
        direction: 'higher',
        tolerance: 2,
        primaryOwner: 'Quality Manager',
      },
      // K-005 (Energy intensity, explicitly standardized to "kWh/unit index" without numeric conversion)
      'G-009': {
        newDefinitionId: 'kdef_energy_intensity',
        newSeriesId: 'K-005-ORG-2027-2029',
        name: 'Energy intensity index (Group 2027–2029)',
        unit: 'kWh/unit index',
        direction: 'lower',
        tolerance: 4,
        primaryOwner: 'Executive Management',
      },
      'G-006': {
        newDefinitionId: 'kdef_energy_intensity',
        newSeriesId: 'K-005-FAL-2027',
        name: 'Energy intensity index (Falkenberg 2027)',
        unit: 'kWh/unit index',
        direction: 'lower',
        tolerance: 4,
        primaryOwner: 'Site Manager',
      },
    },
    sharedKpiHistoricalDispositions: {
      'K-003': {
        action: 'retain_series_for_matching_unit_goal',
        retainedGoalId: 'G-004',
        provenanceNote: 'K-003 (h) retained strictly for G-004 unplanned downtime; G-012 extracted to K-003-MICRO (stops/wk) starting null.',
      },
      'K-001': {
        action: 'preserve_shared_archive_unknown_split',
        provenanceNote: 'Synthetic pilot: shared historical K-001 OEE series has unknown per-site split; preserved separately in archive.',
      },
      'K-006': {
        action: 'preserve_shared_archive_unknown_split',
        provenanceNote: 'Synthetic pilot: shared historical K-006 safety closure series has unknown org/site split; preserved separately in archive.',
      },
      'K-007': {
        action: 'preserve_shared_archive_unknown_split',
        provenanceNote: 'Synthetic pilot: shared historical K-007 FTR series has unknown site/department split; preserved separately in archive.',
      },
      'K-005': {
        action: 'preserve_shared_archive_unknown_split',
        provenanceNote: 'Synthetic pilot: shared historical K-005 energy series has unknown org/Falkenberg split; preserved separately in archive.',
      },
    },
    unitStandardizationDecisions: {
      'K-005': {
        standardizedUnit: 'kWh/unit index',
        confirmedNoNumericConversion: true,
        provenanceNote: 'Synthetic pilot: standardized unit label to "kWh/unit index" with zero numeric conversion; source unit "index" preserved.',
      },
    },
    // Decision 4 (Safety Cross explicit site/department assignment)
    unitOverrides: {
      'safetyCross:Department_Production__2027-07': 'dept_uppsala_prod',
      'safetyCross:Department_Production__2027-06': 'dept_uppsala_prod',
    },
    // Decision 5 (T-001..T-016 synthetic test assignees — fictional UIDs only)
    taskAssigneeOverrides: {
      'T-001': { assigneeUid: 'uid_no_upp_dir' },
      'T-002': { assigneeUid: 'uid_no_upp_dir' },
      'T-003': { assigneeUid: 'uid_no_basic' },
      'T-004': { assigneeUid: 'uid_no_gd' },
      'T-005': { assigneeUid: 'uid_no_upp_maint' },
      'T-006': { assigneeUid: 'uid_no_upp_maint' },
      'T-007': { assigneeUid: 'uid_no_upp_maint' },
      'T-008': { assigneeUid: 'uid_no_upp_maint' },
      'T-009': { assigneeUid: 'uid_no_upp_qual' },
      'T-010': { assigneeUid: 'uid_no_upp_qual' },
      'T-011': { assigneeUid: 'uid_no_upp_qual' },
      'T-012': { assigneeUid: 'uid_no_upp_qual' },
      'T-013': { assigneeUid: 'uid_no_upp_maint' },
      'T-014': { assigneeUid: 'uid_no_upp_maint' },
      'T-015': { assigneeUid: 'uid_no_upp_maint' },
      'T-016': { assigneeUid: 'uid_no_upp_maint' },
    },
    // Decision 6 (Member explicit ID-based unit assignments)
    memberUnitAssignments: {
      uid_no_admin: { assignedUnitIds: ['org_koncern'], contextAncestorUnitIds: [] },
      uid_no_gd: { assignedUnitIds: ['org_koncern'], contextAncestorUnitIds: [] },
      uid_no_qms: { assignedUnitIds: ['org_koncern'], contextAncestorUnitIds: [] },
      uid_no_upp_dir: { assignedUnitIds: ['dept_uppsala_prod'], contextAncestorUnitIds: ['site_uppsala', 'org_koncern'] },
      uid_no_upp_maint: { assignedUnitIds: ['dept_uppsala_maint'], contextAncestorUnitIds: ['site_uppsala', 'org_koncern'] },
      uid_no_upp_qual: { assignedUnitIds: ['dept_uppsala_qual'], contextAncestorUnitIds: ['site_uppsala', 'org_koncern'] },
      uid_no_fal_dir: { assignedUnitIds: ['dept_falkenberg_prod'], contextAncestorUnitIds: ['site_falkenberg', 'org_koncern'] },
      uid_no_auditor: { assignedUnitIds: ['dept_uppsala_prod'], contextAncestorUnitIds: ['site_uppsala', 'org_koncern'] },
      uid_no_basic: { assignedUnitIds: ['dept_uppsala_prod'], contextAncestorUnitIds: ['site_uppsala', 'org_koncern'] },
    },
    // Decision 7 (Explicit strategic multi-year horizons 2027-2029)
    goalHorizonOverrides: {
      'G-001': { horizon: 'strategic', year: '2027', endYear: '2029' },
      'G-005': { horizon: 'strategic', year: '2027', endYear: '2029' },
      'G-008': { horizon: 'strategic', year: '2027', endYear: '2029' },
      'G-009': { horizon: 'strategic', year: '2027', endYear: '2029' },
    },
  };
}

