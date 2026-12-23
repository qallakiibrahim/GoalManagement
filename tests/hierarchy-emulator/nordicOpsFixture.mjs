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
