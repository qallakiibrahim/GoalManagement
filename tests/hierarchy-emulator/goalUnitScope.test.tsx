// Goal Unit-ID Wiring & UI Permission Tests
// Verifies real GoalFormPage UI and shared unit-ID guard (`canActorWriteGoalByUnit` / `resolveGoalUnitOptions`):
// - Department director creates goals strictly inside verified own assigned unitId
// - Department director cannot create Organization, foreign-unit, or unitId-less goals
// - Department director cannot edit Organization, foreign-unit (same label), or ambiguous legacy goals
// - Editing preserves existing unitId and locks level/unitId for Department director
// - Revoked / unassigned directors fail closed
// - Leadership/Admin retains full access and preserves/assigns unitId cleanly

import './setupJsdom.mjs';

import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { LanguageProvider } from '../../src/context/LanguageContext';
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '../../src/context/WorkspaceDataContext';
import { WalkthroughProvider } from '../../src/context/WalkthroughContext';
import {
  IsolatedKpiAnnualSeriesStore,
  createMemorySeriesStorage,
} from '../../src/domain/kpiAnnualSeries';
import {
  buildIsolatedKpiSeriesContext,
  createSyntheticKpiSeriesFixture,
} from '../../src/domain/kpiAnnualSeriesSandboxAdapter';
import {
  canActorWriteGoalByUnit,
  getVerifiedDirectorUnitIds,
  resolveGoalUnitOptions,
} from '../../src/domain/scopeNavigation';
import type { OrgUnit } from '../../src/domain/orgHierarchy';
import type { SafeQmsRole, StrategicGoal, WorkspaceMember } from '../../src/types/safeqms';
import { GoalFormPage } from '../../src/components/pages/StrategyPages';

function mount(ctx: WorkspaceContextValue, element: React.ReactNode) {
  window.localStorage.setItem('safeqms_lang', 'sv');
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => {
    root.render(
      <LanguageProvider>
        <WorkspaceContext.Provider value={ctx}>
          <WalkthroughProvider>{element}</WalkthroughProvider>
        </WorkspaceContext.Provider>
      </LanguageProvider>
    );
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

function setInputValue(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const isSelect = el instanceof window.HTMLSelectElement;
  const proto = isSelect ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  act(() => {
    setter?.call(el, value);
    el.dispatchEvent(new window.Event(isSelect ? 'change' : 'input', { bubbles: true }));
    if (isSelect) {
      el.dispatchEvent(new window.Event('change', { bubbles: true }));
    }
  });
}

function makeFixture() {
  const wsId = 'ws-goal-unit-test';
  const units: OrgUnit[] = [
    { id: 'org-root', kind: 'organization', name: 'Nordic Group', parentId: null },
    { id: 'site-alpha', kind: 'site', name: 'Alpha Site', parentId: 'org-root' },
    { id: 'site-beta', kind: 'site', name: 'Beta Site', parentId: 'org-root' },
    { id: 'unit-alpha', kind: 'department', name: 'Production', parentId: 'site-alpha' },
    { id: 'unit-beta', kind: 'department', name: 'Production', parentId: 'site-beta' },
  ];
  const base = { workspaceId: wsId, ownerUid: 'uid-admin', memberUids: ['uid-admin', 'uid-alpha-dir', 'uid-revoked-dir'] };
  const members: WorkspaceMember[] = [
    { ...base, uid: 'uid-admin', displayName: 'Admin', safeqmsRole: 'Administratör', assignedUnitIds: ['unit-alpha', 'unit-beta'] },
    { ...base, uid: 'uid-alpha-dir', displayName: 'Alpha Dir', safeqmsRole: 'Department director', assignedUnitIds: ['unit-alpha'] },
    { ...base, uid: 'uid-revoked-dir', displayName: 'Revoked Dir', safeqmsRole: 'Department director', assignedUnitIds: ['unit-alpha'], revoked: true },
  ];
  const goals: StrategicGoal[] = [
    {
      ...base,
      id: 'G-001',
      title: 'Group Zero Defects',
      level: 'Organization',
      parent: '',
      owner: 'Admin',
      year: '2027',
      kpi: 'K-001',
      baseline: 10,
      target: 5,
      unit: '%',
      status: 'Active',
      approval: 'Approved',
      performance: 'On track',
      revision: 1,
    },
    {
      ...base,
      id: 'G-SITE-ALPHA',
      title: 'Alpha Site Excellence',
      level: 'Site: Uppsala',
      unitId: 'site-alpha',
      parent: 'G-001',
      owner: 'Site Mgr',
      year: '2027',
      kpi: 'K-001',
      baseline: 80,
      target: 90,
      unit: '%',
      status: 'Active',
      approval: 'Approved',
      performance: 'On track',
      revision: 1,
    },
    {
      ...base,
      id: 'G-ALPHA',
      title: 'Alpha Prod Scrap',
      level: 'Department: Production',
      unitId: 'unit-alpha',
      parent: 'G-SITE-ALPHA',
      owner: 'Alpha Dir',
      year: '2027',
      kpi: 'K-001',
      baseline: 12,
      target: 8,
      unit: '%',
      status: 'Active',
      approval: 'Approved',
      performance: 'On track',
      revision: 1,
    },
    {
      ...base,
      id: 'G-BETA',
      title: 'Beta Prod Scrap',
      level: 'Department: Production',
      unitId: 'unit-beta',
      parent: 'G-SITE-ALPHA',
      owner: 'Beta Dir',
      year: '2027',
      kpi: 'K-001',
      baseline: 11,
      target: 7,
      unit: '%',
      status: 'Active',
      approval: 'Approved',
      performance: 'On track',
      revision: 1,
    },
    {
      ...base,
      id: 'G-LEGACY-AMBIG',
      title: 'Ambiguous Legacy Goal',
      level: 'Department: Production',
      parent: 'G-SITE-ALPHA',
      owner: 'Legacy Mgr',
      year: '2027',
      kpi: 'K-001',
      baseline: 9,
      target: 6,
      unit: '%',
      status: 'Active',
      approval: 'Approved',
      performance: 'On track',
      revision: 1,
    },
  ];
  return { wsId, units, members, goals };
}

function buildCtx(params: {
  uid: string;
  role: SafeQmsRole;
  routeId?: string;
  scope?: string;
  onSaveGoal: (id: string | undefined, data: Partial<StrategicGoal>) => Promise<string | null>;
}) {
  const synth = createSyntheticKpiSeriesFixture();
  const { units, members, goals } = makeFixture();
  const member = members.find((m) => m.uid === params.uid) || members[0];
  const store = new IsolatedKpiAnnualSeriesStore({
    flagEnabled: false,
    storage: createMemorySeriesStorage(),
    workspaceId: synth.workspace.id,
  });
  const baseCtx = buildIsolatedKpiSeriesContext({
    fixture: synth,
    store,
    auth: { uid: member.uid, emailVerified: true, member },
    year: '2027',
    scope: params.scope || 'unit:unit-alpha',
    safetyMonth: '2027-01',
    onYearChange: () => {},
    onScopeChange: () => {},
    onNavigate: () => {},
    onToast: () => {},
    showModalImpl: async () => null,
    onMutated: () => {},
  });
  return {
    ...baseCtx,
    user: { uid: member.uid, displayName: member.displayName, email: `${member.uid}@example.test`, emailVerified: true } as WorkspaceContextValue['user'],
    members,
    activeRole: params.role,
    actualRole: params.role,
    route: params.routeId ? 'goal' : 'newgoal',
    routeId: params.routeId || '',
    scope: params.scope || 'unit:unit-alpha',
    year: '2027',
    goals,
    kpis: [],
    initiatives: [],
    catchballs: [],
    hierarchyData: {
      units,
      kpiDefinitions: [],
      kpiSeries: [],
      allGoals: goals,
      directGoals: goals,
    } as unknown as WorkspaceContextValue['hierarchyData'],
    saveGoal: params.onSaveGoal,
  } as WorkspaceContextValue;
}

test('GOAL-UNIT-01: Department director creates goal from GoalFormPage strictly inside verified own unitId (no Organization or foreign unit)', async () => {
  const calls: Array<{ id: string | undefined; data: Partial<StrategicGoal> }> = [];
  const ctx = buildCtx({
    uid: 'uid-alpha-dir',
    role: 'Department director',
    scope: 'unit:unit-alpha',
    onSaveGoal: async (id, data) => {
      calls.push({ id, data });
      return 'G-NEW-ALPHA';
    },
  });

  const view = mount(ctx, <GoalFormPage isNew />);
  try {
    const levelSel = view.container.querySelector('[data-testid="goal-level-select"]') as HTMLSelectElement;
    const unitSel = view.container.querySelector('[data-testid="goal-unit-select"]') as HTMLSelectElement;
    assert.ok(levelSel && unitSel, 'Level and verified unitId selects must render');

    const levelVals = Array.from(levelSel.options).map((o) => o.value);
    assert.ok(!levelVals.includes('Organization'), 'Department director must never see Organization creation option');

    const unitVals = Array.from(unitSel.options).map((o) => o.value).filter(Boolean);
    assert.deepEqual(unitVals, ['unit-alpha'], 'Department director unit select must list ONLY verified assigned unit-alpha (never unit-beta)');
    assert.equal(unitSel.value, 'unit-alpha', 'Verified active scope unitId must be preselected');

    const titleInput = view.container.querySelector('input[type="text"][required]') as HTMLInputElement;
    setInputValue(titleInput, 'Alpha Own Unit Goal');

    const form = view.container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].id, undefined);
    assert.equal(calls[0].data.unitId, 'unit-alpha');
    assert.equal(calls[0].data.level, 'Department: Production');
    assert.equal(calls[0].data.title, 'Alpha Own Unit Goal');
  } finally {
    view.unmount();
  }
});

test('GOAL-UNIT-02: GoalFormPage denies Organization, foreign-unit (same label), and ambiguous legacy goals for Department director while preserving own unitId on edit', async () => {
  // 1. Organization goal G-001 -> strictly read-only
  const orgView = mount(
    buildCtx({ uid: 'uid-alpha-dir', role: 'Department director', routeId: 'G-001', onSaveGoal: async () => null }),
    <GoalFormPage />
  );
  try {
    assert.ok(orgView.container.querySelector('[data-testid="goal-permission-notice"]'), 'G-001 must show read-only notice');
    assert.equal(orgView.container.querySelector('button[type="submit"]'), null, 'Save button must be hidden for G-001');
  } finally {
    orgView.unmount();
  }

  // 2. Foreign unit goal G-BETA (identical "Department: Production" label!) -> strictly read-only
  const betaView = mount(
    buildCtx({ uid: 'uid-alpha-dir', role: 'Department director', routeId: 'G-BETA', onSaveGoal: async () => null }),
    <GoalFormPage />
  );
  try {
    assert.ok(betaView.container.querySelector('[data-testid="goal-permission-notice"]'), 'G-BETA must show read-only notice');
    assert.equal(betaView.container.querySelector('button[type="submit"]'), null, 'Save button must be hidden for G-BETA');
  } finally {
    betaView.unmount();
  }

  // 3. Ambiguous legacy goal without unitId -> strictly read-only
  const legacyView = mount(
    buildCtx({ uid: 'uid-alpha-dir', role: 'Department director', routeId: 'G-LEGACY-AMBIG', onSaveGoal: async () => null }),
    <GoalFormPage />
  );
  try {
    assert.ok(legacyView.container.querySelector('[data-testid="goal-permission-notice"]'), 'Legacy goal without unitId must show read-only notice');
    assert.equal(legacyView.container.querySelector('button[type="submit"]'), null, 'Save button must be hidden for legacy goal');
  } finally {
    legacyView.unmount();
  }

  // 4. Own verified unit goal G-ALPHA -> editable, level & unitId locked, unitId preserved in saveGoal payload
  const calls: Array<{ id: string | undefined; data: Partial<StrategicGoal> }> = [];
  const alphaView = mount(
    buildCtx({
      uid: 'uid-alpha-dir',
      role: 'Department director',
      routeId: 'G-ALPHA',
      onSaveGoal: async (id, data) => {
        calls.push({ id, data });
        return id || null;
      },
    }),
    <GoalFormPage />
  );
  try {
    assert.equal(alphaView.container.querySelector('[data-testid="goal-permission-notice"]'), null);
    const levelSel = alphaView.container.querySelector('[data-testid="goal-level-select"]') as HTMLSelectElement;
    const unitSel = alphaView.container.querySelector('[data-testid="goal-unit-select"]') as HTMLSelectElement;
    assert.equal(levelSel.disabled, true, 'Department director cannot change level on existing goal');
    assert.equal(unitSel.disabled, true, 'Department director cannot change unitId on existing goal');
    assert.equal(unitSel.value, 'unit-alpha');

    const titleInput = alphaView.container.querySelector('input[type="text"][required]') as HTMLInputElement;
    setInputValue(titleInput, 'Alpha Prod Scrap Revised');

    const form = alphaView.container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].id, 'G-ALPHA');
    assert.equal(calls[0].data.unitId, 'unit-alpha');
    assert.equal(calls[0].data.level, 'Department: Production');
  } finally {
    alphaView.unmount();
  }
});

test('GOAL-UNIT-03: Shared unit-ID permission guard fails closed for forged Organization/foreign/missing/revoked requests and allows Admin preservation', () => {
  const { members, units, goals } = makeFixture();
  const alphaDir = members.find((m) => m.uid === 'uid-alpha-dir')!;
  const revokedDir = members.find((m) => m.uid === 'uid-revoked-dir')!;
  const admin = members.find((m) => m.uid === 'uid-admin')!;

  assert.deepEqual(getVerifiedDirectorUnitIds(revokedDir, 'Department director'), []);
  assert.deepEqual(getVerifiedDirectorUnitIds({ safeqmsRole: 'Department director', assignedUnitIds: [] }, 'Department director'), []);
  assert.deepEqual(
    resolveGoalUnitOptions({ activeRole: 'Department director', member: alphaDir, hierarchyUnits: units }).map((o) => o.id),
    ['unit-alpha']
  );

  // Create denials
  assert.equal(canActorWriteGoalByUnit({ activeRole: 'Department director', member: alphaDir, mode: 'create', level: 'Organization', unitId: 'unit-alpha' }).allowed, false);
  assert.equal(canActorWriteGoalByUnit({ activeRole: 'Department director', member: alphaDir, mode: 'create', level: 'Department: Production', unitId: 'unit-beta' }).allowed, false);
  assert.equal(canActorWriteGoalByUnit({ activeRole: 'Department director', member: alphaDir, mode: 'create', level: 'Department: Production' }).allowed, false);
  assert.equal(canActorWriteGoalByUnit({ activeRole: 'Department director', member: revokedDir, mode: 'create', level: 'Department: Production', unitId: 'unit-alpha' }).allowed, false);
  assert.equal(canActorWriteGoalByUnit({ activeRole: 'Department director', member: alphaDir, mode: 'create', level: 'Department: Production', unitId: 'unit-alpha' }).allowed, true);

  // Edit denials & allows
  assert.equal(canActorWriteGoalByUnit({ activeRole: 'Department director', member: alphaDir, mode: 'edit', existingGoal: goals.find((g) => g.id === 'G-001') }).allowed, false);
  assert.equal(canActorWriteGoalByUnit({ activeRole: 'Department director', member: alphaDir, mode: 'edit', existingGoal: goals.find((g) => g.id === 'G-BETA') }).allowed, false);
  assert.equal(canActorWriteGoalByUnit({ activeRole: 'Department director', member: alphaDir, mode: 'edit', existingGoal: goals.find((g) => g.id === 'G-LEGACY-AMBIG') }).allowed, false);
  assert.equal(canActorWriteGoalByUnit({ activeRole: 'Department director', member: alphaDir, mode: 'edit', existingGoal: goals.find((g) => g.id === 'G-ALPHA') }).allowed, true);
  assert.equal(canActorWriteGoalByUnit({ activeRole: 'Administratör', member: admin, mode: 'edit', existingGoal: goals.find((g) => g.id === 'G-LEGACY-AMBIG') }).allowed, true);
  assert.equal(canActorWriteGoalByUnit({ activeRole: 'Administratör', member: admin, mode: 'edit', existingGoal: goals.find((g) => g.id === 'G-001') }).allowed, true);
});

test('GOAL-UNIT-04: Admin GoalFormPage preserves existing unitId on edit', async () => {
  const calls: Array<{ id: string | undefined; data: Partial<StrategicGoal> }> = [];
  const view = mount(
    buildCtx({
      uid: 'uid-admin',
      role: 'Administratör',
      routeId: 'G-ALPHA',
      scope: 'Organization',
      onSaveGoal: async (id, data) => {
        calls.push({ id, data });
        return id || null;
      },
    }),
    <GoalFormPage />
  );
  try {
    const unitSel = view.container.querySelector('[data-testid="goal-unit-select"]') as HTMLSelectElement;
    assert.equal(unitSel.disabled, false);
    assert.equal(unitSel.value, 'unit-alpha');

    const form = view.container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].id, 'G-ALPHA');
    assert.equal(calls[0].data.unitId, 'unit-alpha');
  } finally {
    view.unmount();
  }
});
