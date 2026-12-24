import './setupJsdom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { createSeedDataset } from '../../src/domain/seedData';
import {
  buildCatchballThreadViewModel,
  groupCatchballThreadsForOverview,
} from '../../src/domain/catchballViewModel';
import { LanguageProvider } from '../../src/context/LanguageContext';
import { WalkthroughProvider } from '../../src/context/WalkthroughContext';
import { WorkspaceContext, type WorkspaceContextValue } from '../../src/context/WorkspaceDataContext';
import { CatchballDetailPage, CatchballListPage } from '../../src/components/pages/AlignmentPages';
import type {
  CatchballThread,
  GoalApproval,
  SafeQmsRole,
  StrategicGoal,
} from '../../src/types/safeqms';

function setNativeInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    input instanceof window.HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function createCatchballHarness(options: {
  view: 'list' | 'detail';
  routeId?: string;
  activeRole: SafeQmsRole;
  scope?: string;
  lang?: 'sv' | 'en';
  catchballs: CatchballThread[];
  extraGoals?: StrategicGoal[];
  approvals?: GoalApproval[];
}) {
  const uid = 'uid_cb_test';
  const workspaceId = 'ws_cb_test';
  const seed = createSeedDataset(workspaceId, uid, 'cb@safeqms.local');
  const goals = options.extraGoals ? [...seed.goals, ...options.extraGoals] : seed.goals;
  const approvals = options.approvals ?? seed.approvals;
  const calls: Array<{ name: string; args: unknown[] }> = [];

  window.localStorage.setItem('safeqms_lang', options.lang || 'sv');

  let triggerSetScope: ((s: string) => void) | null = null;

  const Wrapper: React.FC = () => {
    const [scope, setScopeState] = useState<string>(options.scope || 'Organization');
    triggerSetScope = setScopeState;

    const modules = {
      strategyA3: true,
      daily: true,
      kpis: true,
      pdca: true,
      iso: true,
      xmatrix: true,
      catchball: true,
      approvals: true,
    };
    const wsDoc = {
      id: workspaceId,
      name: 'Catchball Test WS',
      ownerUid: uid,
      memberUids: [uid],
      scope: 'Organization',
      year: '2027',
      packageTier: 'hoshin' as const,
      enabledModules: modules,
    };

    const ctx = {
      user: { uid, email: 'cb@safeqms.local', displayName: 'Test User' },
      authReady: true,
      workspaces: [wsDoc],
      activeWorkspaceId: workspaceId,
      activeWorkspace: wsDoc,
      members: [],
      invites: [],
      pendingInvitesForMe: [],
      myRole: options.activeRole,
      activeRole: options.activeRole,
      actualRole: options.activeRole,
      rolePreview: null,
      setRolePreview: () => {},
      isActualAdmin: options.activeRole === 'Administratör',
      canEditWorkspace: options.activeRole !== 'Auditor',
      goals,
      initiatives: seed.initiatives,
      projects: seed.projects,
      tasks: seed.tasks,
      kpis: seed.kpis,
      relations: seed.relations,
      kpiOwners: seed.kpiOwners,
      pulseCards: seed.pulseCards,
      safetyCross: seed.safetyCross,
      blockers: seed.blockers,
      reviews: seed.reviews,
      catchballs: options.catchballs,
      approvals,
      activities: seed.activities,
      loadingData: false,
      scope,
      setScope: async (next: string) => setScopeState(next),
      planningYear: '2027',
      year: '2027',
      setPlanningYear: async () => {},
      reportingMonth: 6,
      setReportingMonth: () => {},
      dailyTier: 'tier1' as const,
      setDailyTier: () => {},
      safetyMonth: '2027-07',
      setSafetyMonth: () => {},
      theme: 'light' as const,
      toggleTheme: () => {},
      route: options.view === 'list' ? ('catchball' as const) : ('catchballitem' as const),
      routeId: options.routeId || '',
      navigate: (route: string, id?: string) => {
        calls.push({ name: 'navigate', args: [route, id] });
      },
      today: '2027-07-12',
      enabledModules: modules,
      domainSnapshot: {
        scope,
        year: '2027',
        activeRole: options.activeRole,
        goals,
        initiatives: seed.initiatives,
        projects: seed.projects,
        tasks: seed.tasks,
        kpis: seed.kpis,
        relations: seed.relations,
        kpiOwners: seed.kpiOwners,
        blockers: seed.blockers,
        reviews: seed.reviews,
        catchballs: options.catchballs,
        approvals,
        activities: seed.activities,
      },
      toasts: [],
      toast: () => {},
      modal: { isOpen: false, type: 'alert' as const, title: '', message: '' },
      showModal: async () => false,
      closeModal: () => {},
      commentCatchball: async (id: string, msg: string) => {
        calls.push({ name: 'commentCatchball', args: [id, msg] });
      },
      sendCatchball: async (id: string) => {
        calls.push({ name: 'sendCatchball', args: [id] });
      },
      counterCatchball: async (id: string) => {
        calls.push({ name: 'counterCatchball', args: [id] });
      },
      alignCatchball: async (id: string) => {
        calls.push({ name: 'alignCatchball', args: [id] });
      },
      requestChangesCatchball: async (id: string) => {
        calls.push({ name: 'requestChangesCatchball', args: [id] });
      },
      submitCatchballForApproval: async (id: string) => {
        calls.push({ name: 'submitCatchballForApproval', args: [id] });
      },
    } as unknown as WorkspaceContextValue;

    return (
      <LanguageProvider>
        <WorkspaceContext.Provider value={ctx}>
          <WalkthroughProvider>
            {options.view === 'list' ? <CatchballListPage /> : <CatchballDetailPage />}
          </WalkthroughProvider>
        </WorkspaceContext.Provider>
      </LanguageProvider>
    );
  };

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  return {
    container,
    calls,
    seed,
    async mount() {
      await act(async () => {
        root.render(<Wrapper />);
      });
    },
    async setScope(next: string) {
      await act(async () => {
        triggerSetScope?.(next);
      });
    },
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

test('CBUX-1: Overview separates Aligned (not approved) from Approved, shows clear empty state when nothing awaits you, and never fakes deadlines or says Slutförd on Aligned', async () => {
  const seed = createSeedDataset('ws_cb_test', 'uid_cb_test', 'cb@safeqms.local');
  // Reproduce Jarvis's real workspace state: CB-001 Aligned (no due), CB-002 Approved, CB-003 Aligned (with real due)
  const threads: CatchballThread[] = [
    {
      ...seed.catchballs[0],
      id: 'CB-001',
      status: 'Aligned',
      turn: '',
      proposal: { target: 42, resources: 'Production engineering support' }, // NO due date!
    },
    {
      ...seed.catchballs[1],
      id: 'CB-002',
      status: 'Approved',
      turn: '',
      proposal: { target: 75, resources: 'Site OpEx coordination', due: '2027-12-31' },
    },
    {
      ...seed.catchballs[2],
      id: 'CB-003',
      status: 'Aligned',
      turn: '',
      proposal: { target: 96, resources: 'Vision pilot funding', due: '2027-11-30' },
    },
  ];

  const harness = createCatchballHarness({
    view: 'list',
    activeRole: 'General director',
    catchballs: threads,
  });
  await harness.mount();

  // Exact counters: 0 awaiting you, 0 awaiting counterpart, 2 aligned pending approval, 1 closed/approved
  assert.equal(harness.container.querySelector('[data-testid="catchball-count-awaiting-you"]')?.textContent?.trim(), '0');
  assert.equal(harness.container.querySelector('[data-testid="catchball-count-awaiting-counterpart"]')?.textContent?.trim(), '0');
  assert.equal(harness.container.querySelector('[data-testid="catchball-count-aligned-pending"]')?.textContent?.trim(), '2');
  assert.equal(harness.container.querySelector('[data-testid="catchball-count-closed-approved"]')?.textContent?.trim(), '1');

  // Empty state for "Väntar på ditt svar" is clear and previous dialogues remain accessible below
  assert.ok(harness.container.querySelector('[data-testid="catchball-empty-awaiting_you"]'));
  assert.match(
    harness.container.querySelector('[data-testid="catchball-empty-awaiting_you"]')?.textContent || '',
    /Inget väntar på ditt svar/
  );

  // Aligned cards MUST explicitly state "Ej formellt godkänd" and MUST NOT say "Slutförd"
  const cb1Card = harness.container.querySelector('[data-testid="catchball-card-CB-001"]');
  const cb3Card = harness.container.querySelector('[data-testid="catchball-card-CB-003"]');
  assert.ok(cb1Card);
  assert.ok(cb3Card);
  assert.match(cb1Card!.textContent || '', /Ej formellt godkänd/);
  assert.equal((cb1Card!.textContent || '').includes('Slutförd'), false, 'Aligned thread must never display Slutförd');
  // CB-001 has no proposal.due -> must NOT fabricate a Deadline label
  assert.equal((cb1Card!.textContent || '').includes('Deadline:'), false, 'Missing proposal.due must not show fake Deadline');
  // CB-003 has real proposal.due -> shows exact real date
  assert.match(cb3Card!.textContent || '', /Deadline: 2027-11-30/);

  // CB-002 sits in closed_approved section
  const closedSection = harness.container.querySelector('[data-testid="catchball-section-closed_approved"]');
  assert.ok(closedSection?.querySelector('[data-testid="catchball-card-CB-002"]'));

  await harness.unmount();
});

test('CBUX-2: Role-turn grouping mirrors accurately between General director and Department director', () => {
  const seed = createSeedDataset('ws_cb_test', 'uid_cb_test', 'cb@safeqms.local');
  const ctxBase = {
    scope: 'Organization',
    goals: seed.goals,
    initiatives: seed.initiatives,
    kpis: seed.kpis,
    approvals: seed.approvals,
  };

  // Seed has: CB-001 (Awaiting director), CB-002 (Awaiting department), CB-003 (Aligned, Department: Quality)
  const gdGroups = groupCatchballThreadsForOverview(seed.catchballs, {
    ...ctxBase,
    activeRole: 'General director',
  });
  assert.deepEqual(gdGroups.awaiting_you.map((x) => x.thread.id), ['CB-001']);
  assert.deepEqual(gdGroups.awaiting_counterpart.map((x) => x.thread.id), ['CB-002']);
  assert.deepEqual(gdGroups.aligned_pending_approval.map((x) => x.thread.id), ['CB-003']);

  const ddGroups = groupCatchballThreadsForOverview(seed.catchballs, {
    ...ctxBase,
    activeRole: 'Department director',
  });
  // Department director owns Department: Production -> CB-002 is their turn; CB-001 waits on director;
  // CB-003 is on Site goal G-010 (readable) but scoped to Department: Quality -> read-only in aligned_pending_approval
  assert.deepEqual(ddGroups.awaiting_you.map((x) => x.thread.id), ['CB-002']);
  assert.deepEqual(ddGroups.awaiting_counterpart.map((x) => x.thread.id), ['CB-001']);
  assert.deepEqual(ddGroups.aligned_pending_approval.map((x) => x.thread.id), ['CB-003']);
  assert.equal(ddGroups.aligned_pending_approval[0].permissions.canApproval, false);
  assert.equal(ddGroups.aligned_pending_approval[0].permissions.canAlign, false);
});

test('CBUX-3: Wrong scope & Basic user fail-closed — Maintenance scope excludes Production turns, Department director cannot act on foreign unit, Basic user sees zero Catchball threads', async () => {
  const seed = createSeedDataset('ws_cb_test', 'uid_cb_test', 'cb@safeqms.local');

  // 1. Thread targeted at Department: Maintenance on a site goal visible to Department director
  const foreignUnitThread: CatchballThread = {
    ...seed.catchballs[1],
    id: 'CB-MAINT-9',
    goal: 'G-002', // Site goal visible to Department director
    status: 'Awaiting department',
    recipientScope: 'Department: Maintenance', // Wrong unit for Production director!
    turn: 'Department director',
  };

  const ddVm = buildCatchballThreadViewModel(foreignUnitThread, {
    activeRole: 'Department director',
    scope: 'Organization',
    goals: seed.goals,
    initiatives: seed.initiatives,
    kpis: seed.kpis,
    approvals: seed.approvals,
  });
  assert.equal(ddVm.permissions.canAlign, false, 'Department director (Production) must NOT align Maintenance thread');
  assert.equal(ddVm.permissions.canCounter, false, 'Department director (Production) must NOT counter Maintenance thread');
  assert.equal(ddVm.bucket, 'awaiting_counterpart', 'Wrong-unit thread must NEVER appear in awaiting_you');

  // 2. General director switching scope to Department: Maintenance excludes Production threads from awaiting_you
  const harness = createCatchballHarness({
    view: 'list',
    activeRole: 'General director',
    scope: 'Department: Maintenance',
    catchballs: seed.catchballs,
  });
  await harness.mount();

  assert.equal(harness.container.querySelector('[data-testid="catchball-count-awaiting-you"]')?.textContent?.trim(), '0');
  assert.ok(harness.container.querySelector('[data-testid="catchball-scope-notice"]'));

  // Switching back to Organization restores CB-001 in awaiting_you
  await harness.setScope('Organization');
  assert.equal(harness.container.querySelector('[data-testid="catchball-count-awaiting-you"]')?.textContent?.trim(), '1');
  await harness.unmount();

  // 3. Basic user cannot view Catchball list or deep-linked detail (fail-closed)
  const basicDetail = createCatchballHarness({
    view: 'detail',
    routeId: 'CB-001',
    activeRole: 'Basic user',
    catchballs: seed.catchballs,
  });
  await basicDetail.mount();
  assert.ok(basicDetail.container.querySelector('[data-testid="catchball-detail-notfound"]'));
  assert.equal(basicDetail.container.querySelector('[data-testid="catchball-action-panel"]'), null);
  await basicDetail.unmount();
});

test('CBUX-4: Opened thread detail shows compact hero, 4-step stage rail, two clear primary actions (Acceptera förslag / Föreslå ändring), and comment form wired to exact existing handlers', async () => {
  const seed = createSeedDataset('ws_cb_test', 'uid_cb_test', 'cb@safeqms.local');
  const harness = createCatchballHarness({
    view: 'detail',
    routeId: 'CB-001', // Awaiting director -> General director's turn
    activeRole: 'General director',
    catchballs: seed.catchballs,
  });
  await harness.mount();

  // Hero & 4-step rail visible
  const hero = harness.container.querySelector('[data-testid="catchball-detail-hero"]');
  assert.ok(hero);
  assert.match(hero!.textContent || '', /CB-001/);
  assert.match(hero!.textContent || '', /42 min/);
  assert.match(hero!.textContent || '', /Deadline: 2027-12-31/);

  const rail = harness.container.querySelector('[data-testid="catchball-stage-rail"]');
  assert.equal(rail?.querySelectorAll('li').length, 4);

  // Two clear primary actions in the same response card
  const acceptBtn = harness.container.querySelector('[data-testid="catchball-btn-accept"]') as HTMLButtonElement;
  const counterBtn = harness.container.querySelector('[data-testid="catchball-btn-counter"]') as HTMLButtonElement;
  assert.ok(acceptBtn, 'Accept proposal button must be rendered');
  assert.ok(counterBtn, 'Propose change button must be rendered');
  assert.match(acceptBtn.textContent || '', /Acceptera förslag.*Enas & förankra/);
  assert.match(counterBtn.textContent || '', /Föreslå ändring/);

  await act(async () => {
    acceptBtn.click();
    counterBtn.click();
  });
  assert.equal(harness.calls.some((c) => c.name === 'alignCatchball' && c.args[0] === 'CB-001'), true);
  assert.equal(harness.calls.some((c) => c.name === 'counterCatchball' && c.args[0] === 'CB-001'), true);

  // Existing comment form works
  const commentInput = harness.container.querySelector('[data-testid="catchball-comment-input"]') as HTMLInputElement;
  const commentSubmit = harness.container.querySelector('[data-testid="catchball-comment-submit"]') as HTMLButtonElement;
  await act(async () => {
    setNativeInputValue(commentInput, 'Bekräftar resursbehovet för SMED-stöd.');
  });
  await act(async () => {
    commentSubmit.click();
  });
  assert.equal(
    harness.calls.some(
      (c) => c.name === 'commentCatchball' && c.args[0] === 'CB-001' && c.args[1] === 'Bekräftar resursbehovet för SMED-stöd.'
    ),
    true
  );

  await harness.unmount();
});

test('CBUX-5: Aligned thread offers honest formal approval submission (no fake auto-approve), and Pending approval renders existing 17-field ApprovalSnapshotDiff + Approvals link', async () => {
  const seed = createSeedDataset('ws_cb_test', 'uid_cb_test', 'cb@safeqms.local');

  // Part A: Aligned (not yet formally approved)
  const alignedThread: CatchballThread = {
    ...seed.catchballs[0],
    id: 'CB-ALN-1',
    status: 'Aligned',
    turn: '',
  };
  const alignedHarness = createCatchballHarness({
    view: 'detail',
    routeId: 'CB-ALN-1',
    activeRole: 'General director',
    catchballs: [alignedThread],
  });
  await alignedHarness.mount();

  assert.ok(alignedHarness.container.querySelector('[data-testid="catchball-aligned-handoff"]'));
  assert.match(alignedHarness.container.textContent || '', /Förankrad — ännu inte formellt godkänd/);
  const submitApprovalBtn = alignedHarness.container.querySelector(
    '[data-testid="catchball-btn-submit-approval"]'
  ) as HTMLButtonElement;
  assert.ok(submitApprovalBtn, 'Aligned thread must expose existing submitCatchballForApproval button');
  await act(async () => {
    submitApprovalBtn.click();
  });
  assert.equal(
    alignedHarness.calls.some((c) => c.name === 'submitCatchballForApproval' && c.args[0] === 'CB-ALN-1'),
    true
  );
  await alignedHarness.unmount();

  // Part B: Pending approval with linked GoalApproval snapshot diff -> honest link to Formal Approvals
  const pendingThread: CatchballThread = {
    ...seed.catchballs[0],
    id: 'CB-PEND-1',
    status: 'Pending approval',
    turn: '',
    proposal: { target: 38, resources: 'Extra SMED technician 4h/week' },
  };
  const linkedApproval: GoalApproval = {
    workspaceId: 'ws_cb_test',
    ownerUid: 'uid_cb_test',
    memberUids: ['uid_cb_test'],
    id: 'AP-CB-99',
    goal: 'G-003',
    catchballId: 'CB-PEND-1',
    source: 'catchball',
    requester: 'Department director',
    approver: 'General director / QMS auditor',
    status: 'Pending',
    date: '2027-07-12',
    proposedTarget: 38,
    proposedResources: 'Extra SMED technician 4h/week',
    currentSnapshot: { title: 'Reduce Line 1 changeover time', target: 42, unit: 'min', resources: 'Production engineering support · 2 hours/week per team' },
    proposedSnapshot: { title: 'Reduce Line 1 changeover time', target: 38, unit: 'min', resources: 'Extra SMED technician 4h/week' },
  };

  const pendingHarness = createCatchballHarness({
    view: 'detail',
    routeId: 'CB-PEND-1',
    activeRole: 'General director',
    catchballs: [pendingThread],
    approvals: [...seed.approvals, linkedApproval],
  });
  await pendingHarness.mount();

  assert.ok(pendingHarness.container.querySelector('[data-testid="catchball-pending-approval-panel"]'));
  assert.match(pendingHarness.container.textContent || '', /AP-CB-99/);
  assert.match(pendingHarness.container.textContent || '', /Extra SMED technician 4h\/week/);
  // Must NOT show a fake "Approve" button inside Catchball — only honest navigation to Approvals
  const approvalsLink = pendingHarness.container.querySelector(
    '[data-testid="catchball-link-approvals"]'
  ) as HTMLButtonElement;
  assert.ok(approvalsLink);
  await act(async () => {
    approvalsLink.click();
  });
  assert.equal(pendingHarness.calls.some((c) => c.name === 'navigate' && c.args[0] === 'approvals'), true);
  await pendingHarness.unmount();
});

test('CBUX-6: Read-only Auditor has zero items in awaiting_you, zero write/comment controls, and EN localization works cleanly', async () => {
  const seed = createSeedDataset('ws_cb_test', 'uid_cb_test', 'cb@safeqms.local');

  // List view as Auditor in English
  const listHarness = createCatchballHarness({
    view: 'list',
    activeRole: 'Auditor',
    lang: 'en',
    catchballs: seed.catchballs,
  });
  await listHarness.mount();

  assert.ok(listHarness.container.querySelector('[data-testid="catchball-list-readonly"]'));
  assert.equal(listHarness.container.querySelector('[data-testid="catchball-count-awaiting-you"]')?.textContent?.trim(), '0');
  assert.match(listHarness.container.textContent || '', /Awaiting your response/);
  await listHarness.unmount();

  // Detail view as Auditor in English
  const detailHarness = createCatchballHarness({
    view: 'detail',
    routeId: 'CB-001',
    activeRole: 'Auditor',
    lang: 'en',
    catchballs: seed.catchballs,
  });
  await detailHarness.mount();

  assert.ok(detailHarness.container.querySelector('[data-testid="catchball-detail-readonly"]'));
  assert.equal(detailHarness.container.querySelector('[data-testid="catchball-btn-accept"]'), null);
  assert.equal(detailHarness.container.querySelector('[data-testid="catchball-btn-counter"]'), null);
  assert.equal(detailHarness.container.querySelector('[data-testid="catchball-btn-send"]'), null);
  assert.equal(detailHarness.container.querySelector('[data-testid="catchball-comment-input"]'), null);
  await detailHarness.unmount();
});
