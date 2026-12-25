import './setupJsdom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { createSeedDataset } from '../../src/domain/seedData';
import { LanguageProvider } from '../../src/context/LanguageContext';
import { WalkthroughProvider } from '../../src/context/WalkthroughContext';
import { WorkspaceContext, type WorkspaceContextValue } from '../../src/context/WorkspaceDataContext';
import { DailyBoardPage } from '../../src/components/pages/DailyBoardPage';
import {
  clearBoardMeetingResume,
  getBoardMeetingResumeKey,
  paginateMeetingItems,
  readBoardMeetingResume,
} from '../../src/domain/boardMeetingViewModel';
import type {
  EscalatedBlocker,
  KpiMetric,
  PulseCard,
  SafeQmsRole,
} from '../../src/types/safeqms';

function createBoardMeetingHarness(options?: {
  activeRole?: SafeQmsRole;
  lang?: 'sv' | 'en';
  uid?: string;
  workspaceId?: string;
  initialScope?: string;
  initialTier?: 'tier1' | 'tier2' | 'tier3';
  extraPulseCards?: PulseCard[];
  extraKpis?: KpiMetric[];
  extraBlockers?: EscalatedBlocker[];
  preserveSessionResume?: boolean;
  meetingReferenceDate?: string;
}) {
  const uid = options?.uid || 'uid_meeting_test';
  const workspaceId = options?.workspaceId || 'ws_meeting_test';
  const seed = createSeedDataset(workspaceId, uid, 'meeting@safeqms.local');
  const initialPulseCards = options?.extraPulseCards
    ? [...seed.pulseCards, ...options.extraPulseCards]
    : seed.pulseCards;
  const initialKpis = options?.extraKpis ? [...seed.kpis, ...options.extraKpis] : seed.kpis;
  const initialBlockers = options?.extraBlockers
    ? [...seed.blockers, ...options.extraBlockers]
    : seed.blockers;

  const calls: Array<{ name: string; args: unknown[] }> = [];
  const activeRoleInitial: SafeQmsRole = options?.activeRole || 'General director';
  const lang = options?.lang || 'sv';

  window.localStorage.setItem('safeqms_lang', lang);
  if (!options?.preserveSessionResume) {
    clearBoardMeetingResume(uid, workspaceId);
  }

  let controls: {
    setScope: (next: string) => void;
    setTier: (next: 'tier1' | 'tier2' | 'tier3') => void;
    setRole: (next: SafeQmsRole) => void;
  } = {
    setScope: () => {},
    setTier: () => {},
    setRole: () => {},
  };

  const Wrapper: React.FC = () => {
    const [pulseCards, setPulseCards] = useState<PulseCard[]>(initialPulseCards);
    const [blockers, setBlockers] = useState<EscalatedBlocker[]>(initialBlockers);
    const [tasks, setTasks] = useState(seed.tasks);
    const [dailyTier, setDailyTier] = useState<'tier1' | 'tier2' | 'tier3'>(
      options?.initialTier || 'tier1'
    );
    const [scope, setScopeState] = useState<string>(options?.initialScope || 'Organization');
    const [activeRole, setActiveRole] = useState<SafeQmsRole>(activeRoleInitial);
    const [safetyMonth, setSafetyMonth] = useState<string>('2027-07');

    controls = {
      setScope: (next: string) => setScopeState(next),
      setTier: (next: 'tier1' | 'tier2' | 'tier3') => setDailyTier(next),
      setRole: (next: SafeQmsRole) => setActiveRole(next),
    };

    const wsDoc = {
      id: workspaceId,
      name: 'SafeQMS Meeting Test',
      ownerUid: uid,
      memberUids: [uid],
      scope: 'Organization',
      year: '2027',
      packageTier: 'hoshin' as const,
      enabledModules: {
        dailyBoard: true,
        pdca: true,
        xMatrix: true,
        strategyA3: true,
        catchball: true,
        approvals: true,
        iso: true,
      },
    };

    const ctx = {
      user: { uid, email: 'meeting@safeqms.local', displayName: 'Meeting User' },
      authReady: true,
      isLocalExampleMode: true,
      localExampleScenario: 'default_9',
      switchLocalExampleScenario: async () => {},
      hasSharedWorkspaces: false,
      loading: false,
      error: null,
      workspaces: [wsDoc],
      activeWorkspace: wsDoc,
      selectWorkspace: async () => {},
      createWorkspace: async () => null,
      createBlankWorkspace: async () => null,
      resetWorkspaceToSample: async () => {},
      updateWorkspaceModules: async () => {},
      updateWorkspaceMetadata: async () => {},
      deleteWorkspace: async () => {},
      inviteMember: async () => {},
      updateMemberRole: async () => {},
      removeMember: async () => {},
      theme: 'light' as const,
      toggleTheme: () => {},
      uiMode: 'full' as const,
      setUiMode: () => {},
      quickCreateOpen: false,
      openQuickCreate: () => {},
      closeQuickCreate: () => {},
      route: 'daily' as const,
      routeId: '',
      routeGroup: 'daily' as const,
      navigate: (route: string, id?: string) => {
        calls.push({ name: 'navigate', args: [route, id] });
      },
      scope,
      year: '2027',
      setScope: async (nextScope: string) => {
        calls.push({ name: 'setScope', args: [nextScope] });
        setScopeState(nextScope);
      },
      setYear: async () => {},
      actualRole: activeRole,
      activeRole,
      isActualAdmin: activeRole === 'Administratör',
      setPreviewRole: (r: SafeQmsRole) => setActiveRole(r),
      myFocusOwner: 'Team Leader',
      setMyFocusOwner: () => {},
      members: [],
      plans: seed.plans,
      goals: seed.goals,
      kpis: initialKpis,
      initiatives: seed.initiatives,
      projects: seed.projects,
      tasks,
      relations: seed.relations,
      kpiOwners: seed.kpiOwners,
      pulseCards,
      safetyCross: seed.safetyCross,
      blockers,
      reviews: seed.reviews,
      catchballs: seed.catchballs,
      approvals: seed.approvals,
      activities: seed.activities,
      isoStandards: seed.workspace.isoStandards || [],
      isoCatalogSource: 'default',
      domainSnapshot: {
        activeRole,
        scope,
        year: '2027',
        plans: seed.plans,
        goals: seed.goals,
        kpis: initialKpis,
        initiatives: seed.initiatives,
        projects: seed.projects,
        tasks,
        relations: seed.relations,
        kpiOwners: seed.kpiOwners,
        pulseCards,
        safetyCross: seed.safetyCross,
        blockers,
        reviews: seed.reviews,
        catchballs: seed.catchballs,
        approvals: seed.approvals,
        isoStandards: seed.workspace.isoStandards || [],
      },
      dailyTier,
      setDailyTier: (t: 'tier1' | 'tier2' | 'tier3') => {
        calls.push({ name: 'setDailyTier', args: [t] });
        setDailyTier(t);
      },
      safetyMonth,
      setSafetyMonth,
      toasts: [],
      toast: () => {},
      modal: { isOpen: false, title: '', body: '', confirmLabel: 'OK', resolve: () => {} },
      showModal: async () => true,
      closeModal: () => {},
      toggleSafetyDay: async () => {},
      createPulseCard: async () => null,
      savePulseCardDetails: async () => {},
      movePulseCardStatus: async () => {},
      togglePulseCardDone: async (cardId: string) => {
        calls.push({ name: 'togglePulseCardDone', args: [cardId] });
        setPulseCards((prev) =>
          prev.map((c) =>
            c.id === cardId ? { ...c, status: c.status === 'Done' ? 'Team action' : 'Done' } : c
          )
        );
      },
      escalatePulseCard: async (cardId: string) => {
        calls.push({ name: 'escalatePulseCard', args: [cardId] });
        setPulseCards((prev) =>
          prev.map((c) => (c.id === cardId ? { ...c, status: 'Escalated' } : c))
        );
      },
      delegatePulseCard: async () => {},
      addPulseCardComment: async () => {},
      toggleTaskStatus: async (taskId: string) => {
        calls.push({ name: 'toggleTaskStatus', args: [taskId] });
        setTasks((prev) =>
          prev.map((tk) =>
            tk.id === taskId
              ? { ...tk, status: tk.status === 'Open' ? 'In progress' : tk.status === 'In progress' ? 'Done' : 'Open' }
              : tk
          )
        );
      },
      convertToPdcaDecision: async (blockerId: string, targetType: string, targetId: string) => {
        calls.push({ name: 'convertToPdcaDecision', args: [blockerId, targetType, targetId] });
        return 'R-001';
      },
      resolveBlocker: async (blockerId: string) => {
        calls.push({ name: 'resolveBlocker', args: [blockerId] });
        setBlockers((prev) =>
          prev.map((b) => (b.id === blockerId ? { ...b, status: 'Resolved' } : b))
        );
      },
      reopenBlocker: async (blockerId: string) => {
        calls.push({ name: 'reopenBlocker', args: [blockerId] });
        setBlockers((prev) =>
          prev.map((b) => (b.id === blockerId ? { ...b, status: 'Open' } : b))
        );
      },
    } as unknown as WorkspaceContextValue;

    return (
      <LanguageProvider forcedLang={lang}>
        <WorkspaceContext.Provider value={ctx}>
          <WalkthroughProvider>
            <DailyBoardPage meetingReferenceDate={options?.meetingReferenceDate || '2027-07-15'} />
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
    uid,
    workspaceId,
    getControls: () => controls,
    mount: async () => {
      await act(async () => {
        root.render(<Wrapper />);
      });
    },
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

test('BM-1: voluntary Starta tavelmöte opens 3-step Tier 1 view with honest monthly KPI periods, 0 as measured, null as neutral Not measured, and no fake report', async () => {
  const baseDoc = {
    workspaceId: 'ws_meeting_test',
    ownerUid: 'uid_meeting_test',
    memberUids: ['uid_meeting_test'],
  };
  const zeroMeasuredKpi: KpiMetric = {
    ...baseDoc,
    id: 'K-ZERO',
    name: 'Recordable Safety Incidents',
    unit: 'inc',
    direction: 'lower',
    tolerance: 0,
    year: '2027',
    values: [0, 0, null, null, null, null, null, null, null, null, null, null],
    targets: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
  const unmeasuredKpi: KpiMetric = {
    ...baseDoc,
    id: 'K-NULL',
    name: 'Unmeasured Pilot Metric',
    unit: '%',
    direction: 'higher',
    tolerance: 2,
    values: [null, null, null, null, null, null, null, null, null, null, null, null],
    targets: [90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90, 90],
  };

  const h = createBoardMeetingHarness({
    lang: 'sv',
    activeRole: 'General director',
    initialScope: 'Organization',
    initialTier: 'tier1',
    extraKpis: [zeroMeasuredKpi, unmeasuredKpi],
  });
  await h.mount();

  // Normal Daily Board is shown by default; meeting panel is NOT open until clicked
  assert.equal(h.container.querySelector('[data-testid="board-meeting-panel"]'), null);
  assert.ok(h.container.querySelector('[data-testid="daily-tier1-view"]'));

  const startBtn = h.container.querySelector(
    '[data-testid="daily-start-meeting-btn"]'
  ) as HTMLButtonElement;
  assert.ok(startBtn);
  assert.match(startBtn.textContent || '', /Starta tavelmöte/);

  await act(async () => {
    startBtn.click();
  });

  // Guided meeting panel is now active on Step 1 with visible tier & scope
  const panel = h.container.querySelector('[data-testid="board-meeting-panel"]');
  assert.ok(panel);
  assert.equal(panel.getAttribute('data-step'), '1');
  const ctxText = h.container.querySelector('[data-testid="board-meeting-context"]')?.textContent || '';
  assert.match(ctxText, /Nivå 1 · Teampuls/);
  assert.match(ctxText, /Organisation/);

  // Explicit monthly series disclaimer (no fabricated 24h/weekly figures)
  const disclaimer =
    h.container.querySelector('[data-testid="board-meeting-period-disclaimer"]')?.textContent || '';
  assert.match(disclaimer, /månadsserier/i);
  assert.match(disclaimer, /0 räknas som mätt/i);

  // Safety Cross is shown with explicit month 2027-07
  const scEl = h.container.querySelector('[data-testid="board-meeting-safety-cross"]');
  assert.ok(scEl);
  assert.match(scEl.textContent || '', /2027-07/);

  // Paginate through Step 1 to find both K-ZERO and K-NULL (since total KPIs > 5)
  const seenIds = new Set<string>();
  let kZeroText = '';
  let kZeroPeriod = '';
  let kNullText = '';
  let kNullPeriod = '';

  const scanCurrentPage = () => {
    h.container.querySelectorAll('[data-testid^="meeting-kpi-K-"]').forEach((el) => {
      const tid = el.getAttribute('data-testid') || '';
      if (tid.startsWith('meeting-kpi-period-') || tid.startsWith('meeting-kpi-values-') || tid.startsWith('meeting-kpi-open-')) {
        return;
      }
      const kpiId = tid.replace('meeting-kpi-', '');
      seenIds.add(kpiId);
      if (kpiId === 'K-ZERO') {
        kZeroText = el.textContent || '';
        kZeroPeriod =
          h.container.querySelector('[data-testid="meeting-kpi-period-K-ZERO"]')?.textContent || '';
      }
      if (kpiId === 'K-NULL') {
        kNullText = el.textContent || '';
        kNullPeriod =
          h.container.querySelector('[data-testid="meeting-kpi-period-K-NULL"]')?.textContent || '';
      }
    });
  };

  scanCurrentPage();
  for (let guard = 0; guard < 5; guard++) {
    const nextBtn = h.container.querySelector(
      '[data-testid="meeting-step1-next-page"]'
    ) as HTMLButtonElement | null;
    if (!nextBtn || nextBtn.disabled) break;
    await act(async () => {
      nextBtn.click();
    });
    scanCurrentPage();
  }

  // K-ZERO: 0 is treated as a real measurement (On track / I fas, Feb 2027, "0 inc")
  assert.ok(seenIds.has('K-ZERO'), 'K-ZERO must appear across pagination without silent truncation');
  assert.match(kZeroText, /0 inc/);
  assert.match(kZeroText, /I fas/);
  assert.match(kZeroPeriod, /Feb 2027/);

  // K-NULL: missing is strictly neutral (Ej mätt, Ingen uppmätt månad, NOT 0)
  assert.ok(seenIds.has('K-NULL'), 'K-NULL must appear across pagination');
  assert.match(kNullText, /Ej mätt/);
  assert.match(kNullPeriod, /Ingen uppmätt månad/);

  // Advance to Step 3 and verify honest no-report note & zero fake reflection inputs
  const step3Tab = h.container.querySelector(
    '[data-testid="board-meeting-step-tab-3"]'
  ) as HTMLButtonElement;
  await act(async () => {
    step3Tab.click();
  });
  assert.ok(h.container.querySelector('[data-testid="board-meeting-step-3"]'));
  assert.equal(h.container.querySelector('[data-testid="board-meeting-step-3"] textarea'), null);
  assert.match(
    h.container.querySelector('[data-testid="board-meeting-no-report-note"]')?.textContent || '',
    /ingen separat mötesrapport/i
  );

  // Exit meeting restores normal Daily Board
  const exitBtn = h.container.querySelector(
    '[data-testid="board-meeting-exit"]'
  ) as HTMLButtonElement;
  await act(async () => {
    exitBtn.click();
  });
  assert.equal(h.container.querySelector('[data-testid="board-meeting-panel"]'), null);
  assert.ok(h.container.querySelector('[data-testid="daily-tier1-view"]'));

  await h.unmount();
});

test('BM-2: Tier 1 Step 2 paginates >5 PulseCards (max 5/page, no truncation), prioritizes overdue/escalated, and returns to exact Step 2 Page 2 after closing PulseCardDetailModal', async () => {
  const baseDoc = {
    workspaceId: 'ws_meeting_test',
    ownerUid: 'uid_meeting_test',
    memberUids: ['uid_meeting_test'],
  };
  const extraCards: PulseCard[] = [
    {
      ...baseDoc,
      id: 'PC-101',
      title: 'Overdue packaging sensor drift',
      due: '2027-07-01', // overdue relative to 2027-07-15
      scope: 'Department: Production',
      routeType: 'Direct fix',
      owner: 'Team Leader',
      status: 'Team action',
      comments: [],
    },
    {
      ...baseDoc,
      id: 'PC-102',
      title: 'Conveyor belt tension check',
      due: '2027-07-22',
      scope: 'Department: Production',
      routeType: 'Direct fix',
      owner: 'Team Leader',
      status: 'Team action',
      comments: [],
    },
    {
      ...baseDoc,
      id: 'PC-103',
      title: 'Torque wrench calibration tag',
      due: '2027-07-24',
      scope: 'Department: Production',
      routeType: 'Direct fix',
      owner: 'Team Leader',
      status: 'Team action',
      comments: [],
    },
    {
      ...baseDoc,
      id: 'PC-104',
      title: 'Shift handover checklist update',
      due: '2027-07-26',
      scope: 'Department: Production',
      routeType: 'Direct fix',
      owner: 'Team Leader',
      status: 'Team action',
      comments: [],
    },
    {
      ...baseDoc,
      id: 'PC-105',
      title: 'Backup feeder guide inspection',
      due: '2027-07-28',
      scope: 'Department: Production',
      routeType: 'A3',
      owner: 'Team Leader',
      status: 'Team action',
      comments: [],
    },
    {
      ...baseDoc,
      id: 'PC-106',
      title: 'Closed lubrication verification',
      due: '2027-07-05',
      scope: 'Department: Production',
      routeType: 'Direct fix',
      owner: 'Team Leader',
      status: 'Done',
      comments: [],
    },
  ];
  // Seed has 2 Production cards (PC-001 Escalated, PC-002 Team action) + 6 extra = 8 Production cards total
  const h = createBoardMeetingHarness({
    lang: 'sv',
    activeRole: 'Department director',
    initialScope: 'Department: Production',
    initialTier: 'tier1',
    extraPulseCards: extraCards,
    meetingReferenceDate: '2027-07-15',
  });
  await h.mount();

  await act(async () => {
    (h.container.querySelector('[data-testid="daily-start-meeting-btn"]') as HTMLButtonElement).click();
  });
  await act(async () => {
    (h.container.querySelector('[data-testid="board-meeting-step-tab-2"]') as HTMLButtonElement).click();
  });

  // Page 1 shows strictly 5 items of 8, with PC-001 (Escalated) and PC-101 (Overdue) prioritized before PC-106 (Done)
  const page1Cards = Array.from(
    h.container.querySelectorAll('[data-testid^="meeting-action-card-"]')
  ).map((el) => el.getAttribute('data-testid')?.replace('meeting-action-card-', ''));
  assert.equal(page1Cards.length, 5);
  assert.equal(page1Cards[0], 'PC-001');
  assert.equal(page1Cards[1], 'PC-101');
  assert.ok(!page1Cards.includes('PC-003'), 'Wrong-unit Quality card must never appear in Production');
  assert.ok(!page1Cards.includes('PC-004'), 'Wrong-unit Maintenance card must never appear in Production');
  assert.match(
    h.container.querySelector('[data-testid="meeting-step2-count"]')?.textContent || '',
    /Visar 1–5 av 8/
  );
  assert.match(
    h.container.querySelector('[data-testid="meeting-step2-page-indicator"]')?.textContent || '',
    /Sida 1 \/ 2/
  );

  // Navigate to Page 2 -> shows remaining 3 items (6–8 of 8), including Done card PC-106 last
  await act(async () => {
    (h.container.querySelector('[data-testid="meeting-step2-next-page"]') as HTMLButtonElement).click();
  });
  const page2Cards = Array.from(
    h.container.querySelectorAll('[data-testid^="meeting-action-card-"]')
  ).map((el) => el.getAttribute('data-testid')?.replace('meeting-action-card-', ''));
  assert.equal(page2Cards.length, 3);
  assert.equal(page2Cards[page2Cards.length - 1], 'PC-106');
  assert.match(
    h.container.querySelector('[data-testid="meeting-step2-count"]')?.textContent || '',
    /Visar 6–8 av 8/
  );

  // Open existing PulseCardDetailModal from Page 2 (PC-105) and close it -> returns to exact Step 2 Page 2!
  await act(async () => {
    (h.container.querySelector('[data-testid="meeting-open-card-PC-105"]') as HTMLButtonElement).click();
  });
  const modal = h.container.querySelector('[data-testid="pulse-card-detail-modal"]');
  assert.ok(modal, 'Real PulseCardDetailModal must open for PC-105');
  assert.match(modal.textContent || '', /PC-105/);

  // Close modal via its close button
  const closeBtn = modal.querySelector('button[aria-label]') as HTMLButtonElement;
  assert.ok(closeBtn);
  await act(async () => {
    closeBtn.click();
  });
  assert.equal(h.container.querySelector('[data-testid="pulse-card-detail-modal"]'), null);
  assert.equal(
    h.container.querySelector('[data-testid="board-meeting-panel"]')?.getAttribute('data-step'),
    '2'
  );
  assert.match(
    h.container.querySelector('[data-testid="meeting-step2-page-indicator"]')?.textContent || '',
    /Sida 2 \/ 2/
  );

  await h.unmount();
});

test('BM-3: Tier 2 & Tier 3 show strictly escalated blockers/auto signals (never mixed PulseCards) and real PDCA decisions without fabricating blocker due dates', async () => {
  const h = createBoardMeetingHarness({
    lang: 'sv',
    activeRole: 'General director',
    initialScope: 'Organization',
    initialTier: 'tier2',
  });
  await h.mount();

  await act(async () => {
    (h.container.querySelector('[data-testid="daily-start-meeting-btn"]') as HTMLButtonElement).click();
  });

  // Tier 2 Step 1 shows units in active scope
  assert.ok(h.container.querySelector('[data-testid="board-meeting-tier2-units"]'));

  // Tier 2 Step 2 shows blockers / auto signals, ZERO PulseCards
  await act(async () => {
    (h.container.querySelector('[data-testid="board-meeting-step-tab-2"]') as HTMLButtonElement).click();
  });
  assert.equal(h.container.querySelectorAll('[data-testid^="meeting-action-card-"]').length, 0);
  const exceptionsPage1 = h.container.querySelectorAll('[data-testid^="meeting-exception-row-"]');
  assert.ok(exceptionsPage1.length >= 1 && exceptionsPage1.length <= 5);
  assert.ok(h.container.querySelector('[data-testid="meeting-exception-row-BL-002"]'));

  // Tier 2 Step 3 shows real PDCA decisions (with real due dates) and blockers (with Raised + Inget slutdatum, never fabricated due)
  await act(async () => {
    (h.container.querySelector('[data-testid="board-meeting-step-tab-3"]') as HTMLButtonElement).click();
  });
  const step3Text = h.container.querySelector('[data-testid="board-meeting-step-3"]')?.textContent || '';
  assert.match(step3Text, /PDCA-beslut/);
  assert.match(step3Text, /Slutdatum:\s*2027-07-20/);

  // Switch to Tier 3 -> Step 2 exposes PDCA Reviews link and still shows strictly exceptions (no PulseCards)
  await act(async () => {
    (h.container.querySelector('[data-testid="daily-tier-tab-tier3"]') as HTMLButtonElement).click();
  });
  await act(async () => {
    (h.container.querySelector('[data-testid="board-meeting-step-tab-2"]') as HTMLButtonElement).click();
  });
  assert.ok(h.container.querySelector('[data-testid="meeting-tier3-open-pdca"]'));
  assert.equal(h.container.querySelectorAll('[data-testid^="meeting-action-card-"]').length, 0);

  await h.unmount();
});

test('BM-4: navigating to an external route from Step 2 Page 2 restores the exact Step & Page on return, but refuses restore if scope or role changed', async () => {
  const uid = 'uid_resume_test';
  const wsId = 'ws_resume_test';
  const baseDoc = { workspaceId: wsId, ownerUid: uid, memberUids: [uid] };
  const extraCards: PulseCard[] = Array.from({ length: 6 }, (_, i) => ({
    ...baseDoc,
    id: `PC-20${i + 1}`,
    title: `Production card ${i + 1}`,
    due: `2027-07-2${i}`,
    scope: 'Department: Production',
    routeType: 'Direct fix' as const,
    owner: 'Team Leader',
    project: 'P-001',
    status: 'Team action' as const,
    comments: [],
  }));

  // 1) Start meeting, go to Step 2 Page 2, click A3 P-001 external link
  const h1 = createBoardMeetingHarness({
    uid,
    workspaceId: wsId,
    activeRole: 'Department director',
    initialScope: 'Department: Production',
    initialTier: 'tier1',
    extraPulseCards: extraCards,
  });
  await h1.mount();
  await act(async () => {
    (h1.container.querySelector('[data-testid="daily-start-meeting-btn"]') as HTMLButtonElement).click();
  });
  await act(async () => {
    (h1.container.querySelector('[data-testid="board-meeting-step-tab-2"]') as HTMLButtonElement).click();
  });
  await act(async () => {
    (h1.container.querySelector('[data-testid="meeting-step2-next-page"]') as HTMLButtonElement).click();
  });
  const a3Btn = h1.container.querySelector('[data-testid^="meeting-card-a3-"]') as HTMLButtonElement;
  assert.ok(a3Btn);
  await act(async () => {
    a3Btn.click();
  });

  // Verify external navigation fired & resume token saved
  assert.ok(h1.calls.some((c) => c.name === 'navigate' && c.args[0] === 'project' && c.args[1] === 'P-001'));
  const saved = readBoardMeetingResume({
    uid,
    workspaceId: wsId,
    expectedScope: 'Department: Production',
    expectedRole: 'Department director',
    expectedTier: 'tier1',
  });
  assert.ok(saved);
  assert.equal(saved.step, 2);
  assert.equal(saved.pages[2], 2);
  await h1.unmount();

  // 2) Return to DailyBoardPage with SAME scope/role/tier -> automatically restores Step 2 Page 2!
  const h2 = createBoardMeetingHarness({
    uid,
    workspaceId: wsId,
    activeRole: 'Department director',
    initialScope: 'Department: Production',
    initialTier: 'tier1',
    extraPulseCards: extraCards,
    preserveSessionResume: true,
  });
  await h2.mount();
  const restoredPanel = h2.container.querySelector('[data-testid="board-meeting-panel"]');
  assert.ok(restoredPanel, 'Meeting must resume automatically on return in same scope/role/tier');
  assert.equal(restoredPanel.getAttribute('data-step'), '2');
  assert.match(
    h2.container.querySelector('[data-testid="meeting-step2-page-indicator"]')?.textContent || '',
    /Sida 2 \/ 2/
  );
  await h2.unmount();

  // 3) Return with DIFFERENT scope (Department: Quality) -> MUST NOT restore stale Production meeting!
  assert.ok(window.sessionStorage.getItem(getBoardMeetingResumeKey(uid, wsId)));
  const h3 = createBoardMeetingHarness({
    uid,
    workspaceId: wsId,
    activeRole: 'General director',
    initialScope: 'Department: Quality',
    initialTier: 'tier1',
    extraPulseCards: extraCards,
    preserveSessionResume: true,
  });
  await h3.mount();
  assert.equal(
    h3.container.querySelector('[data-testid="board-meeting-panel"]'),
    null,
    'Cross-scope/cross-role resume must fail closed'
  );
  await h3.unmount();
});

test('BM-5: live scope change closes open PulseCardDetailModal, resets pagination to page 1, and isolates units cleanly', async () => {
  const h = createBoardMeetingHarness({
    lang: 'sv',
    activeRole: 'General director',
    initialScope: 'Department: Production',
    initialTier: 'tier1',
  });
  await h.mount();

  await act(async () => {
    (h.container.querySelector('[data-testid="daily-start-meeting-btn"]') as HTMLButtonElement).click();
  });
  await act(async () => {
    (h.container.querySelector('[data-testid="board-meeting-step-tab-2"]') as HTMLButtonElement).click();
  });
  // Open PC-001 (Production)
  await act(async () => {
    (h.container.querySelector('[data-testid="meeting-open-card-PC-001"]') as HTMLButtonElement).click();
  });
  assert.ok(h.container.querySelector('[data-testid="pulse-card-detail-modal"]'));

  // Switch scope live to Department: Quality
  await act(async () => {
    h.getControls().setScope('Department: Quality');
  });

  // Modal MUST close immediately and Step 2 must now show only Quality card PC-003 (no PC-001)
  assert.equal(h.container.querySelector('[data-testid="pulse-card-detail-modal"]'), null);
  assert.equal(h.container.querySelector('[data-testid="meeting-action-card-PC-001"]'), null);
  assert.ok(h.container.querySelector('[data-testid="meeting-action-card-PC-003"]'));
  assert.ok(h.container.querySelector('[data-testid="board-meeting-context-notice"]'));

  await h.unmount();
});

test('BM-6: Auditor read-only hides all write buttons across all steps/tiers, EN localization works, and keyboard ArrowRight/ArrowLeft/Escape navigate cleanly', async () => {
  const h = createBoardMeetingHarness({
    lang: 'en',
    activeRole: 'Auditor',
    initialScope: 'Organization',
    initialTier: 'tier1',
  });
  await h.mount();

  const startBtn = h.container.querySelector(
    '[data-testid="daily-start-meeting-btn"]'
  ) as HTMLButtonElement;
  assert.match(startBtn.textContent || '', /Start board meeting/);

  await act(async () => {
    startBtn.click();
  });

  // Auditor read-only label visible
  assert.match(
    h.container.querySelector('[data-testid="board-meeting-readonly-label"]')?.textContent || '',
    /Auditor · Read-only/
  );

  // Keyboard ArrowRight moves Step 1 -> Step 2
  await act(async () => {
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  });
  assert.equal(
    h.container.querySelector('[data-testid="board-meeting-panel"]')?.getAttribute('data-step'),
    '2'
  );

  // Zero write buttons in Tier 1 Step 2 (no Done / Escalate buttons)
  assert.equal(h.container.querySelectorAll('[data-testid^="meeting-card-done-"]').length, 0);
  assert.equal(h.container.querySelectorAll('[data-testid^="meeting-card-escalate-"]').length, 0);

  // Keyboard ArrowRight moves Step 2 -> Step 3; zero task cycle buttons
  await act(async () => {
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  });
  assert.equal(
    h.container.querySelector('[data-testid="board-meeting-panel"]')?.getAttribute('data-step'),
    '3'
  );
  assert.equal(h.container.querySelectorAll('[data-testid^="meeting-priority-task-toggle-"]').length, 0);

  // Switch to Tier 2 & Step 2 -> zero PDCA decision / resolve / reopen write buttons for Auditor
  await act(async () => {
    h.getControls().setTier('tier2');
  });
  await act(async () => {
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  });
  assert.equal(
    h.container.querySelector('[data-testid="board-meeting-panel"]')?.getAttribute('data-step'),
    '2'
  );
  assert.equal(h.container.querySelectorAll('[data-testid^="meeting-exception-pdca-"]').length, 0);
  assert.equal(h.container.querySelectorAll('[data-testid^="meeting-exception-resolve-"]').length, 0);
  assert.equal(h.container.querySelectorAll('[data-testid^="meeting-exception-reopen-"]').length, 0);

  // Keyboard Escape exits board meeting cleanly
  await act(async () => {
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  assert.equal(h.container.querySelector('[data-testid="board-meeting-panel"]'), null);

  // Pure helper pagination boundary sanity check
  const slice = paginateMeetingItems([1, 2, 3, 4, 5, 6, 7], 99, 5);
  assert.equal(slice.page, 2);
  assert.equal(slice.totalPages, 2);
  assert.deepEqual(slice.items, [6, 7]);
  assert.equal(slice.startItem, 6);
  assert.equal(slice.endItem, 7);

  await h.unmount();
});
