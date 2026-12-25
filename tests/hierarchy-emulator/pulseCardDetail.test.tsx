import './setupJsdom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { createSeedDataset } from '../../src/domain/seedData';
import { LanguageProvider } from '../../src/context/LanguageContext';
import { WalkthroughProvider } from '../../src/context/WalkthroughContext';
import { WorkspaceContext, type WorkspaceContextValue } from '../../src/context/WorkspaceDataContext';
import {
  DailyBoardPage,
  getDailyBoardViewStorageKey,
  readDailyBoardViewPreference,
  writeDailyBoardViewPreference,
} from '../../src/components/pages/DailyBoardPage';
import {
  MAX_LOCAL_PREVIEW_IMAGE_BYTES,
  PulseCardDetailModal,
  validateLocalPreviewImageFile,
} from '../../src/components/ui/PulseCardDetailModal';
import type { PulseCard, SafeQmsRole } from '../../src/types/safeqms';

function setNativeInputValue(input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto =
    input instanceof window.HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : input instanceof window.HTMLSelectElement
        ? window.HTMLSelectElement.prototype
        : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function createDailyBoardHarness(options?: {
  activeRole?: SafeQmsRole;
  lang?: 'sv' | 'en';
  uid?: string;
  workspaceId?: string;
  preserveViewPref?: boolean;
  extraPulseCards?: PulseCard[];
  explicitKpiYear?: string;
}) {
  const uid = options?.uid || 'uid_admin';
  const workspaceId = options?.workspaceId || 'ws_daily_test';
  const seed = createSeedDataset(workspaceId, uid, 'test@safeqms.local');
  const harnessKpis = options?.explicitKpiYear
    ? seed.kpis.map((k) => ({ ...k, year: options.explicitKpiYear }))
    : seed.kpis;
  const initialPulseCards = options?.extraPulseCards
    ? [...seed.pulseCards, ...options.extraPulseCards]
    : seed.pulseCards;
  const calls: Array<{ name: string; args: unknown[] }> = [];
  const activeRole: SafeQmsRole = options?.activeRole || 'Department director';
  const lang = options?.lang || 'sv';

  window.localStorage.setItem('safeqms_lang', lang);
  if (!options?.preserveViewPref) {
    window.localStorage.removeItem(getDailyBoardViewStorageKey(uid, workspaceId));
  }

  const Wrapper: React.FC = () => {
    const [pulseCards, setPulseCards] = useState<PulseCard[]>(initialPulseCards);
    const [blockers, setBlockers] = useState(seed.blockers);
    const [dailyTier, setDailyTier] = useState<'tier1' | 'tier2' | 'tier3'>('tier1');
    const [scope, setScopeState] = useState<string>('Organization');
    const [safetyMonth, setSafetyMonth] = useState<string>('2027-07');

    const modules = {
      strategyA3: true,
      daily: true,
      kpis: true,
      pdca: true,
      iso: true,
      xmatrix: true,
      catchball: true,
    };

    const wsDoc = {
      id: workspaceId,
      name: 'SafeQMS Test',
      ownerUid: uid,
      memberUids: [uid],
      scope: 'Organization',
      year: '2027',
      packageTier: 'hoshin' as const,
      enabledModules: modules,
    };

    const ctx = {
      user: { uid, email: 'test@safeqms.local', displayName: 'Test User' },
      authReady: true,
      workspaces: [wsDoc],
      activeWorkspaceId: workspaceId,
      activeWorkspace: wsDoc,
      members: [],
      invites: [],
      pendingInvitesForMe: [],
      myRole: activeRole,
      activeRole,
      actualRole: activeRole,
      rolePreview: null,
      setRolePreview: () => {},
      isActualAdmin: activeRole === 'Administratör',
      canEditWorkspace: activeRole !== 'Auditor',
      goals: seed.goals,
      initiatives: seed.initiatives,
      projects: seed.projects,
      tasks: seed.tasks,
      kpis: harnessKpis,
      relations: seed.relations,
      kpiOwners: seed.kpiOwners,
      pulseCards,
      safetyCross: seed.safetyCross,
      blockers,
      reviews: seed.reviews,
      catchballs: seed.catchballs,
      approvals: seed.approvals,
      activities: seed.activities,
      loadingData: false,
      scope,
      setScope: async (next: string) => setScopeState(next),
      planningYear: '2027',
      year: '2027',
      setPlanningYear: async () => {},
      reportingMonth: 6,
      setReportingMonth: () => {},
      dailyTier,
      setDailyTier,
      safetyMonth,
      setSafetyMonth,
      theme: 'light' as const,
      toggleTheme: () => {},
      route: 'daily' as const,
      routeId: '',
      navigate: (route: string, id?: string) => {
        calls.push({ name: 'navigate', args: [route, id] });
      },
      today: '2027-07-12',
      enabledModules: modules,
      domainSnapshot: {
        scope,
        year: '2027',
        activeRole,
        goals: seed.goals,
        initiatives: seed.initiatives,
        projects: seed.projects,
        tasks: seed.tasks,
        kpis: harnessKpis,
        relations: seed.relations,
        kpiOwners: seed.kpiOwners,
        blockers,
        reviews: seed.reviews,
        catchballs: seed.catchballs,
        approvals: seed.approvals,
        activities: seed.activities,
      },
      toasts: [],
      toast: () => {},
      modal: { isOpen: false, type: 'alert' as const, title: '', message: '' },
      showModal: async () => false,
      closeModal: () => {},
      toggleTaskStatus: async () => true,
      toggleSafetyDay: async () => {},
      createPulseCard: async (input: unknown) => {
        calls.push({ name: 'createPulseCard', args: [input] });
      },
      savePulseCardDetails: async (
        cardId: string,
        patch: { title: string; details: string; due: string; routeType: PulseCard['routeType']; kpi: string }
      ) => {
        calls.push({ name: 'savePulseCardDetails', args: [cardId, patch] });
        setPulseCards((prev) =>
          prev.map((c) =>
            c.id === cardId
              ? { ...c, title: patch.title, details: patch.details, due: patch.due, routeType: patch.routeType, kpi: patch.kpi }
              : c
          )
        );
      },
      movePulseCardStatus: async (cardId: string, nextStatus: PulseCard['status']) => {
        calls.push({ name: 'movePulseCardStatus', args: [cardId, nextStatus] });
        setPulseCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, status: nextStatus } : c)));
      },
      togglePulseCardDone: async (cardId: string) => {
        calls.push({ name: 'togglePulseCardDone', args: [cardId] });
        setPulseCards((prev) =>
          prev.map((c) =>
            c.id === cardId
              ? {
                  ...c,
                  status: c.status === 'Done' ? 'Team action' : 'Done',
                  comments: [...c.comments, { by: activeRole, at: '2027-07-12', text: c.status === 'Done' ? 'Reopened card' : '✓ Marked Done' }],
                }
              : c
          )
        );
      },
      escalatePulseCard: async (cardId: string) => {
        calls.push({ name: 'escalatePulseCard', args: [cardId] });
        setPulseCards((prev) =>
          prev.map((c) =>
            c.id === cardId
              ? {
                  ...c,
                  status: 'Escalated',
                  routeType: 'Escalate',
                  comments: [...c.comments, { by: activeRole, at: '2027-07-12', text: '↑ Escalated to Tier 2/3 & PDCA Queue as BL-009' }],
                }
              : c
          )
        );
      },
      delegatePulseCard: async (cardId: string, targetScope: string, targetOwner: string, note: string) => {
        calls.push({ name: 'delegatePulseCard', args: [cardId, targetScope, targetOwner, note] });
        setPulseCards((prev) =>
          prev.map((c) =>
            c.id === cardId
              ? {
                  ...c,
                  scope: targetScope,
                  owner: targetOwner,
                  status: 'Team action',
                  delegatedBy: activeRole,
                  delegatedAt: '2027-07-12',
                  delegationNote: note,
                  comments: [...c.comments, { by: activeRole, at: '2027-07-12', text: `↳ Delegated to ${targetOwner} (${targetScope})` }],
                }
              : c
          )
        );
      },
      addPulseCardComment: async (cardId: string, text: string) => {
        calls.push({ name: 'addPulseCardComment', args: [cardId, text] });
        setPulseCards((prev) =>
          prev.map((c) =>
            c.id === cardId ? { ...c, comments: [...c.comments, { by: activeRole, at: '2027-07-12', text }] } : c
          )
        );
      },
      convertToPdcaDecision: async (blockerId: string, targetType: string, targetId: string, fixedReviewId?: string) => {
        calls.push({ name: 'convertToPdcaDecision', args: [blockerId, targetType, targetId, fixedReviewId] });
        if (blockerId) {
          setBlockers((prev) =>
            prev.map((b) => (b.id === blockerId ? { ...b, status: 'In review', reviewId: 'R-NEW-1' } : b))
          );
        }
        return 'R-NEW-1';
      },
      resolveBlocker: async (blockerId: string) => {
        calls.push({ name: 'resolveBlocker', args: [blockerId] });
        setBlockers((prev) => prev.map((b) => (b.id === blockerId ? { ...b, status: 'Resolved' } : b)));
      },
      reopenBlocker: async (blockerId: string) => {
        calls.push({ name: 'reopenBlocker', args: [blockerId] });
        setBlockers((prev) => prev.map((b) => (b.id === blockerId ? { ...b, status: 'Open' } : b)));
      },
      hierarchyData: undefined,
    } as unknown as WorkspaceContextValue;

    return (
      <LanguageProvider>
        <WorkspaceContext.Provider value={ctx}>
          <WalkthroughProvider>
            <DailyBoardPage />
          </WalkthroughProvider>
        </WorkspaceContext.Provider>
      </LanguageProvider>
    );
  };

  return { Wrapper, calls, seed };
}

async function mountComponent(element: React.ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(element);
  });
  return {
    container,
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

test('PCD-1: Opening PC-001 shows full metadata, compact strategy/KPI/initiative/A3/blocker links, and preserves navigation in SV & EN', async () => {
  for (const lang of ['sv', 'en'] as const) {
    const { Wrapper, calls } = createDailyBoardHarness({ lang });
    const mounted = await mountComponent(React.createElement(Wrapper));
    try {
      // Open PC-001 from the unchanged Kanban board
      const pc001Btn = Array.from(mounted.container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('PC-001')
      );
      assert.ok(pc001Btn, 'Expected PC-001 card button on Kanban board');
      await act(async () => {
        pc001Btn.click();
      });

      const dialog = mounted.container.querySelector('[data-testid="pulse-card-detail-modal"]');
      assert.ok(dialog, 'Expected PulseCardDetailModal dialog to open');
      assert.equal(dialog.getAttribute('role'), 'dialog');
      assert.equal(dialog.getAttribute('aria-modal'), 'true');

      const text = dialog.textContent || '';
      assert.ok(text.includes('PC-001'), 'Card ID PC-001 visible');
      assert.ok(text.includes('Line 3 pre-heating electrical delay on Shift B changeover'), 'Card title visible');
      assert.ok(text.includes('Team Leader'), 'Card owner visible');
      assert.ok(text.includes('2027-07-18'), 'Card due date visible');
      assert.ok(text.includes('2027-07-02'), 'Card created date visible');
      assert.ok(text.includes('BL-001'), 'Blocker BL-001 visible');
      assert.ok(text.includes('K-002'), 'Linked KPI K-002 visible');
      assert.ok(text.includes('I-001'), 'Linked Initiative I-001 visible');
      assert.ok(text.includes('P-001'), 'Linked Project A3 P-001 visible');
      assert.ok(text.includes('G-003'), 'Linked Strategy Goal G-003 visible');
      assert.ok(text.includes('A3'), 'A3 terminology preserved');

      // Clicking Project A3 link closes modal and navigates via existing navigate handler
      const projLink = dialog.querySelector('[data-testid="pulse-detail-link-project"]') as HTMLButtonElement | null;
      assert.ok(projLink, 'Expected Project A3 link button');
      await act(async () => {
        projLink.click();
      });
      assert.equal(mounted.container.querySelector('[data-testid="pulse-card-detail-modal"]'), null);
      assert.deepEqual(calls.at(-1), { name: 'navigate', args: ['project', 'P-001'] });

      // Re-open PC-001 and verify KPI navigation
      await act(async () => {
        pc001Btn.click();
      });
      const kpiLink = mounted.container.querySelector('[data-testid="pulse-detail-link-kpi"]') as HTMLButtonElement | null;
      assert.ok(kpiLink);
      await act(async () => {
        kpiLink.click();
      });
      assert.deepEqual(calls.at(-1), { name: 'navigate', args: ['kpis', 'K-002'] });
    } finally {
      await mounted.unmount();
    }
  }
});

test('PCD-2: Chat note posting and existing actions (save, Done/Reopen, Delegate, Escalate, Kanban drag) reuse exact workspace handlers', async () => {
  const { Wrapper, calls } = createDailyBoardHarness({ lang: 'sv' });
  const mounted = await mountComponent(React.createElement(Wrapper));
  try {
    // Open PC-001
    const pc001Btn = Array.from(mounted.container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('PC-001')
    );
    assert.ok(pc001Btn);
    await act(async () => {
      pc001Btn.click();
    });

    // 1. Post a card-specific note in the right-hand chat panel
    const commentInput = mounted.container.querySelector('[data-testid="pulse-detail-comment-input"]') as HTMLInputElement;
    const commentSubmit = mounted.container.querySelector('[data-testid="pulse-detail-comment-submit"]') as HTMLButtonElement;
    assert.ok(commentInput && commentSubmit);
    await act(async () => {
      setNativeInputValue(commentInput, 'Relä kontrollerat på skift B, reservdel beställd.');
    });
    await act(async () => {
      commentSubmit.click();
    });
    assert.deepEqual(
      calls.find((c) => c.name === 'addPulseCardComment'),
      { name: 'addPulseCardComment', args: ['PC-001', 'Relä kontrollerat på skift B, reservdel beställd.'] }
    );
    assert.ok(
      mounted.container.textContent?.includes('Relä kontrollerat på skift B, reservdel beställd.'),
      'Posted note appears immediately in card chat log'
    );

    // 2. Edit details and save via exact savePulseCardDetails handler
    const detailsInput = mounted.container.querySelector('#pulse-detail-details-input') as HTMLTextAreaElement;
    const saveBtn = mounted.container.querySelector('[data-testid="pulse-detail-save"]') as HTMLButtonElement;
    await act(async () => {
      setNativeInputValue(detailsInput, 'Uppdaterad kontext: relä zon 2 verifieras.');
    });
    await act(async () => {
      saveBtn.click();
    });
    const saveCall = calls.find((c) => c.name === 'savePulseCardDetails');
    assert.ok(saveCall, 'Expected savePulseCardDetails to be invoked');
    assert.equal(saveCall.args[0], 'PC-001');
    assert.equal((saveCall.args[1] as { details: string }).details, 'Uppdaterad kontext: relä zon 2 verifieras.');

    // 3. Toggle Done via exact togglePulseCardDone handler
    const doneBtn = mounted.container.querySelector('[data-testid="pulse-detail-toggle-done"]') as HTMLButtonElement;
    await act(async () => {
      doneBtn.click();
    });
    assert.deepEqual(
      calls.find((c) => c.name === 'togglePulseCardDone'),
      { name: 'togglePulseCardDone', args: ['PC-001'] }
    );

    // 4. Delegate via inline delegation form inside modal -> exact delegatePulseCard handler
    const delegateToggle = mounted.container.querySelector('[data-testid="pulse-detail-delegate-toggle"]') as HTMLButtonElement;
    await act(async () => {
      delegateToggle.click();
    });
    const delegateForm = mounted.container.querySelector('[data-testid="pulse-detail-delegate-form"]');
    assert.ok(delegateForm, 'Expected inline delegation form to open');
    const confirmDelegate = mounted.container.querySelector('[data-testid="pulse-detail-delegate-confirm"]') as HTMLButtonElement;
    await act(async () => {
      confirmDelegate.click();
    });
    assert.ok(calls.some((c) => c.name === 'delegatePulseCard' && c.args[0] === 'PC-001'));

    // 5. Close with Escape key and verify PC-002 Escalate works via exact escalatePulseCard handler
    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
    });
    assert.equal(mounted.container.querySelector('[data-testid="pulse-card-detail-modal"]'), null);

    // 6. Verify unchanged Kanban board drag-and-drop still invokes movePulseCardStatus
    const doneCol = Array.from(mounted.container.querySelectorAll('div')).find((el) =>
      el.className.includes('min-h-[260px]') && el.textContent?.includes('Verifierade & stängda åtgärder')
    );
    assert.ok(doneCol, 'Expected unchanged Done Kanban column');
    const dropEvent = new window.Event('drop', { bubbles: true, cancelable: true }) as unknown as DragEvent;
    Object.defineProperty(dropEvent, 'dataTransfer', {
      value: { getData: () => 'PC-002' },
    });
    await act(async () => {
      doneCol.dispatchEvent(dropEvent);
    });
    assert.ok(calls.some((c) => c.name === 'movePulseCardStatus' && c.args[0] === 'PC-002' && c.args[1] === 'Done'));

    // 7. Open PC-002 and verify Escalate inside opened card invokes exact escalatePulseCard handler
    const pc002Btn = Array.from(mounted.container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('PC-002')
    );
    assert.ok(pc002Btn);
    await act(async () => {
      pc002Btn.click();
    });
    const escalateBtn = mounted.container.querySelector('[data-testid="pulse-detail-escalate"]') as HTMLButtonElement;
    assert.ok(escalateBtn, 'Expected Escalate button on non-escalated card PC-002');
    await act(async () => {
      escalateBtn.click();
    });
    assert.deepEqual(
      calls.find((c) => c.name === 'escalatePulseCard'),
      { name: 'escalatePulseCard', args: ['PC-002'] }
    );
  } finally {
    await mounted.unmount();
  }
});

test('PCD-3: Read-only Auditor sees PC-001 details, links, and log with zero write controls or image picker', async () => {
  const { Wrapper } = createDailyBoardHarness({ activeRole: 'Auditor', lang: 'sv' });
  const mounted = await mountComponent(React.createElement(Wrapper));
  try {
    const pc001Btn = Array.from(mounted.container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('PC-001')
    );
    assert.ok(pc001Btn);
    await act(async () => {
      pc001Btn.click();
    });

    const dialog = mounted.container.querySelector('[data-testid="pulse-card-detail-modal"]');
    assert.ok(dialog);
    assert.ok(dialog.querySelector('[data-testid="pulse-detail-readonly-notice"]'));
    assert.ok(dialog.querySelector('[data-testid="pulse-detail-chat-readonly"]'));

    // Zero write controls for Auditor
    assert.equal(dialog.querySelector('[data-testid="pulse-detail-save"]'), null);
    assert.equal(dialog.querySelector('[data-testid="pulse-detail-toggle-done"]'), null);
    assert.equal(dialog.querySelector('[data-testid="pulse-detail-escalate"]'), null);
    assert.equal(dialog.querySelector('[data-testid="pulse-detail-delegate-toggle"]'), null);
    assert.equal(dialog.querySelector('[data-testid="pulse-detail-comment-input"]'), null);
    assert.equal(dialog.querySelector('[data-testid="pulse-detail-comment-submit"]'), null);
    assert.equal(dialog.querySelector('[data-testid="pulse-detail-image-pick"]'), null);

    // Inputs are strictly disabled
    const titleInput = dialog.querySelector('#pulse-detail-title-input') as HTMLInputElement;
    const detailsInput = dialog.querySelector('#pulse-detail-details-input') as HTMLTextAreaElement;
    assert.equal(titleInput.disabled, true);
    assert.equal(detailsInput.disabled, true);
  } finally {
    await mounted.unmount();
  }
});

test('PCD-4: Local-only test image preview validates MIME/size, revokes object URLs, and triggers zero database writes', async () => {
  // Unit validation checks
  assert.equal(validateLocalPreviewImageFile({ name: 'test.png', type: 'image/png', size: 12000 }).ok, true);
  assert.equal(validateLocalPreviewImageFile({ name: 'test.webp', type: 'image/webp', size: 250000 }).ok, true);
  assert.deepEqual(validateLocalPreviewImageFile({ name: 'xss.svg', type: 'image/svg+xml', size: 1200 }), {
    ok: false,
    code: 'invalid_type',
  });
  assert.deepEqual(validateLocalPreviewImageFile({ name: 'doc.pdf', type: 'application/pdf', size: 5000 }), {
    ok: false,
    code: 'invalid_type',
  });
  assert.deepEqual(
    validateLocalPreviewImageFile({ name: 'huge.png', type: 'image/png', size: MAX_LOCAL_PREVIEW_IMAGE_BYTES + 1 }),
    { ok: false, code: 'file_too_large' }
  );

  // Lifecycle & revocation test on real PulseCardDetailModal
  const seed = createSeedDataset('ws_img_test', 'uid_admin', 'test@safeqms.local');
  const pc001 = seed.pulseCards[0];
  let writeCalled = false;

  const createdUrls: string[] = [];
  const revokedUrls: string[] = [];
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  let seq = 0;
  URL.createObjectURL = () => {
    const u = `blob:safeqms-local-test-${++seq}`;
    createdUrls.push(u);
    return u;
  };
  URL.revokeObjectURL = (u: string) => {
    revokedUrls.push(u);
  };

  window.localStorage.setItem('safeqms_lang', 'sv');

  const mounted = await mountComponent(
    React.createElement(
      LanguageProvider,
      null,
      React.createElement(PulseCardDetailModal, {
        card: pc001,
        readOnly: false,
        kpis: seed.kpis,
        goals: seed.goals,
        initiatives: seed.initiatives,
        projects: seed.projects,
        blockers: seed.blockers,
        tasks: seed.tasks,
        onClose: () => {},
        onSaveDetails: async () => {
          writeCalled = true;
        },
        onToggleDone: async () => {
          writeCalled = true;
        },
        onEscalate: async () => {
          writeCalled = true;
        },
        onDelegate: async () => {
          writeCalled = true;
        },
        onAddComment: async () => {
          writeCalled = true;
        },
        onNavigate: () => {},
      })
    )
  );

  try {
    const fileInput = mounted.container.querySelector('[data-testid="pulse-detail-image-input"]') as HTMLInputElement;
    assert.ok(fileInput);

    // 1. Reject SVG file with inline alert and zero createObjectURL calls
    const badSvg = new File(['<svg></svg>'], 'bad.svg', { type: 'image/svg+xml' });
    Object.defineProperty(fileInput, 'files', { value: [badSvg], configurable: true });
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert.ok(mounted.container.querySelector('[data-testid="pulse-detail-image-error"]'));
    assert.equal(createdUrls.length, 0);

    // 2. Select valid PNG -> renders inline preview with clear local-only notice
    const goodPng1 = new File([new Uint8Array([137, 80, 78, 71])], 'mock-line3.png', { type: 'image/png' });
    Object.defineProperty(fileInput, 'files', { value: [goodPng1], configurable: true });
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert.equal(createdUrls.length, 1);
    const img = mounted.container.querySelector('[data-testid="pulse-detail-image-stage"] img') as HTMLImageElement | null;
    assert.ok(img, 'Expected inline <img> preview');
    assert.equal(img.getAttribute('src'), 'blob:safeqms-local-test-1');
    assert.equal(img.getAttribute('referrerpolicy'), 'no-referrer');
    assert.ok(
      mounted.container.textContent?.includes('sparas ej'),
      'Expected explicit notice that preview is local only and not saved'
    );

    // 3. Replace with second PNG -> revokes first URL immediately
    const goodPng2 = new File([new Uint8Array([137, 80, 78, 71])], 'mock-line3-v2.png', { type: 'image/png' });
    Object.defineProperty(fileInput, 'files', { value: [goodPng2], configurable: true });
    await act(async () => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert.equal(createdUrls.length, 2);
    assert.deepEqual(revokedUrls, ['blob:safeqms-local-test-1']);

    // 4. Unmount revokes second URL and zero DB write callbacks were triggered
    await mounted.unmount();
    assert.deepEqual(revokedUrls, ['blob:safeqms-local-test-1', 'blob:safeqms-local-test-2']);
    assert.equal(writeCalled, false, 'Local image preview must never call any persistence write handler');
  } finally {
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
    if (mounted.container.isConnected) {
      await mounted.unmount();
    }
  }
});

test('PCD-5: Responsive 2-column desktop + stacked mobile layout classes with overflow containment', async () => {
  const { Wrapper } = createDailyBoardHarness({ lang: 'en' });
  const mounted = await mountComponent(React.createElement(Wrapper));
  try {
    const pc001Btn = Array.from(mounted.container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('PC-001')
    );
    assert.ok(pc001Btn);
    await act(async () => {
      pc001Btn.click();
    });

    const dialog = mounted.container.querySelector('[data-testid="pulse-card-detail-modal"]')!;
    const grid = dialog.querySelector('.lg\\:grid-cols-12');
    const chat = dialog.querySelector('[data-testid="pulse-detail-chat"]');
    assert.ok(grid, 'Expected 12-column responsive desktop grid stacking to 1 column on mobile');
    assert.ok(grid.className.includes('grid-cols-1'), 'Expected mobile single-column stack');
    assert.ok(chat?.className.includes('lg:col-span-5'), 'Expected right-column card chat on desktop');
    assert.ok(dialog.className.includes('overflow-hidden'), 'Expected horizontal overflow containment');
  } finally {
    await mounted.unmount();
  }
});

test('PCD-6: Cards/Rows switcher preserves exact unique IDs, opens exact PulseCardDetailModal from Rows, and avoids duplicated controls', async () => {
  const extraNoA3Card: PulseCard = {
    id: 'PC-005',
    workspaceId: 'ws_daily_test',
    ownerUid: 'uid_admin',
    memberUids: ['uid_admin'],
    title: 'Check compressed air leak at Station 4',
    details: 'Quick operator adjustment without A3 project.',
    due: '2027-07-22',
    scope: 'Department: Production',
    routeType: 'Direct fix',
    owner: 'Team Leader',
    kpi: '',
    initiative: '',
    project: '',
    blockerId: '',
    status: 'Team action',
    createdDate: '2027-07-12',
    comments: [],
  };

  for (const lang of ['sv', 'en'] as const) {
    const { Wrapper } = createDailyBoardHarness({ lang, extraPulseCards: [extraNoA3Card] });
    const mounted = await mountComponent(React.createElement(Wrapper));
    try {
      const cardsBtn = mounted.container.querySelector('[data-testid="daily-view-cards"]') as HTMLButtonElement;
      const rowsBtn = mounted.container.querySelector('[data-testid="daily-view-rows"]') as HTMLButtonElement;
      assert.ok(cardsBtn && rowsBtn, 'Expected Cards/Rows view switcher buttons');
      assert.equal(cardsBtn.textContent?.trim(), lang === 'sv' ? 'Kort' : 'Cards');
      assert.equal(rowsBtn.textContent?.trim(), lang === 'sv' ? 'Rader' : 'Rows');

      // Default view is Cards
      assert.equal(cardsBtn.getAttribute('aria-pressed'), 'true');
      assert.equal(rowsBtn.getAttribute('aria-pressed'), 'false');
      assert.ok(mounted.container.querySelector('[data-testid="daily-cards-view"]'));
      assert.equal(mounted.container.querySelector('[data-testid="daily-rows-view"]'), null);

      const cardIdsInCardsMode = Array.from(
        mounted.container.querySelectorAll('[data-testid^="daily-card-"]')
      )
        .map((el) => el.getAttribute('data-testid')?.replace('daily-card-', '') || '')
        .sort();
      assert.deepEqual(cardIdsInCardsMode, ['PC-001', 'PC-002', 'PC-003', 'PC-004', 'PC-005']);

      // Switch to Rows
      await act(async () => {
        rowsBtn.click();
      });
      assert.equal(cardsBtn.getAttribute('aria-pressed'), 'false');
      assert.equal(rowsBtn.getAttribute('aria-pressed'), 'true');
      assert.equal(mounted.container.querySelector('[data-testid="daily-cards-view"]'), null);
      const rowsContainer = mounted.container.querySelector('[data-testid="daily-rows-view"]');
      assert.ok(rowsContainer, 'Expected compact Rows view to render');

      // Exact same unique IDs, rendered once each (single-DOM responsive row)
      const rowIdsInRowsMode = Array.from(
        mounted.container.querySelectorAll('[data-testid^="daily-row-PC-"]')
      )
        .map((el) => el.getAttribute('data-testid')?.replace('daily-row-', '') || '')
        .sort();
      assert.deepEqual(rowIdsInRowsMode, cardIdsInCardsMode);
      assert.equal(new Set(rowIdsInRowsMode).size, rowIdsInRowsMode.length, 'Every ID must be unique');

      // Non-duplicated status/escalation/delegation controls per card
      for (const id of rowIdsInRowsMode) {
        assert.equal(
          mounted.container.querySelectorAll(`[data-testid="pulse-action-done-${id}"]`).length,
          1,
          `Expected exactly one Done/Reopen button for ${id}`
        );
        assert.equal(
          mounted.container.querySelectorAll(`[data-testid="pulse-action-delegate-${id}"]`).length,
          1,
          `Expected exactly one Delegate button for ${id}`
        );
      }
      // Already Escalated cards do not render duplicate Escalate button; non-escalated render exactly one
      assert.equal(mounted.container.querySelectorAll('[data-testid="pulse-action-escalate-PC-001"]').length, 0);
      assert.equal(mounted.container.querySelectorAll('[data-testid="pulse-action-escalate-PC-002"]').length, 1);
      // A3 link appears ONLY where card.project exists
      assert.equal(mounted.container.querySelectorAll('[data-testid="pulse-action-a3-PC-001"]').length, 1);
      assert.equal(mounted.container.querySelectorAll('[data-testid="pulse-action-a3-PC-005"]').length, 0);

      // Clicking ID/Title in Rows opens the exact same PulseCardDetailModal
      const openRowBtn = mounted.container.querySelector('[data-testid="daily-row-open-PC-001"]') as HTMLButtonElement;
      assert.ok(openRowBtn);
      await act(async () => {
        openRowBtn.click();
      });
      const dialog = mounted.container.querySelector('[data-testid="pulse-card-detail-modal"]');
      assert.ok(dialog, 'Expected exact PulseCardDetailModal to open from Rows view');
      assert.ok(dialog.textContent?.includes('PC-001'));
      assert.ok(dialog.textContent?.includes('Line 3 pre-heating electrical delay on Shift B changeover'));
      assert.ok(dialog.querySelector('[data-testid="pulse-detail-chat"]'));

      // Close modal and switch back to Cards
      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
      });
      assert.equal(mounted.container.querySelector('[data-testid="pulse-card-detail-modal"]'), null);
      await act(async () => {
        cardsBtn.click();
      });
      assert.ok(mounted.container.querySelector('[data-testid="daily-cards-view"]'));
      assert.equal(mounted.container.querySelector('[data-testid="daily-rows-view"]'), null);
    } finally {
      await mounted.unmount();
    }
  }
});

test('PCD-7: Search, path, and owner filters match identically across Cards & Rows, and Rows actions reuse exact workspace handlers', async () => {
  const { Wrapper, calls } = createDailyBoardHarness({ lang: 'sv' });
  const mounted = await mountComponent(React.createElement(Wrapper));
  try {
    const cardsBtn = mounted.container.querySelector('[data-testid="daily-view-cards"]') as HTMLButtonElement;
    const rowsBtn = mounted.container.querySelector('[data-testid="daily-view-rows"]') as HTMLButtonElement;
    const searchInput = mounted.container.querySelector(
      'input[placeholder="Sök Kanban-kort..."]'
    ) as HTMLInputElement;
    const toolbarSelects = Array.from(
      searchInput.closest('.flex-wrap')!.querySelectorAll('select')
    ) as HTMLSelectElement[];
    const [routeSelect, ownerSelect] = toolbarSelects;
    assert.ok(searchInput && routeSelect && ownerSelect);

    // Switch to Rows and test search filter
    await act(async () => {
      rowsBtn.click();
    });
    await act(async () => {
      setNativeInputValue(searchInput, 'Shift B');
    });
    const rowsAfterSearch = Array.from(mounted.container.querySelectorAll('[data-testid^="daily-row-PC-"]')).map(
      (el) => el.getAttribute('data-testid')?.replace('daily-row-', '')
    );
    assert.deepEqual(rowsAfterSearch, ['PC-001']);

    // Switch to Cards with same active search filter -> identical filtered result
    await act(async () => {
      cardsBtn.click();
    });
    const cardsAfterSearch = Array.from(mounted.container.querySelectorAll('[data-testid^="daily-card-"]')).map(
      (el) => el.getAttribute('data-testid')?.replace('daily-card-', '')
    );
    assert.deepEqual(cardsAfterSearch, rowsAfterSearch);

    // Clear search, switch back to Rows, test route & owner filters
    await act(async () => {
      setNativeInputValue(searchInput, '');
      rowsBtn.click();
    });
    await act(async () => {
      setNativeInputValue(routeSelect, 'A3');
    });
    assert.deepEqual(
      Array.from(mounted.container.querySelectorAll('[data-testid^="daily-row-PC-"]')).map((el) =>
        el.getAttribute('data-testid')?.replace('daily-row-', '')
      ),
      ['PC-003']
    );

    await act(async () => {
      setNativeInputValue(routeSelect, 'ALL');
      setNativeInputValue(ownerSelect, 'Safety Coordinator');
    });
    assert.deepEqual(
      Array.from(mounted.container.querySelectorAll('[data-testid^="daily-row-PC-"]')).map((el) =>
        el.getAttribute('data-testid')?.replace('daily-row-', '')
      ),
      ['PC-004']
    );

    // Reset filters and invoke existing action handlers directly from Rows mode
    await act(async () => {
      setNativeInputValue(ownerSelect, 'ALL');
    });

    // 1. Done/Reopen
    await act(async () => {
      (mounted.container.querySelector('[data-testid="pulse-action-done-PC-001"]') as HTMLButtonElement).click();
    });
    assert.deepEqual(
      calls.find((c) => c.name === 'togglePulseCardDone'),
      { name: 'togglePulseCardDone', args: ['PC-001'] }
    );

    // 2. Escalate
    await act(async () => {
      (mounted.container.querySelector('[data-testid="pulse-action-escalate-PC-002"]') as HTMLButtonElement).click();
    });
    assert.deepEqual(
      calls.find((c) => c.name === 'escalatePulseCard'),
      { name: 'escalatePulseCard', args: ['PC-002'] }
    );

    // 3. Inline Delegate in Rows
    await act(async () => {
      (mounted.container.querySelector('[data-testid="pulse-action-delegate-PC-003"]') as HTMLButtonElement).click();
    });
    assert.ok(mounted.container.querySelector('[data-testid="pulse-inline-delegate-PC-003"]'));
    await act(async () => {
      (mounted.container.querySelector('[data-testid="pulse-inline-delegate-confirm-PC-003"]') as HTMLButtonElement).click();
    });
    assert.ok(calls.some((c) => c.name === 'delegatePulseCard' && c.args[0] === 'PC-003'));

    // 4. Project A3 link
    await act(async () => {
      (mounted.container.querySelector('[data-testid="pulse-action-a3-PC-001"]') as HTMLButtonElement).click();
    });
    assert.deepEqual(calls.at(-1), { name: 'navigate', args: ['project', 'P-001'] });
  } finally {
    await mounted.unmount();
  }
});

test('PCD-8: Local view preference persists per user/workspace across reload and falls back safely to cards on missing/corrupt values', async () => {
  const keyA1 = getDailyBoardViewStorageKey('uid_alpha', 'ws_one');
  const keyB1 = getDailyBoardViewStorageKey('uid_beta', 'ws_one');
  const keyA2 = getDailyBoardViewStorageKey('uid_alpha', 'ws_two');
  assert.notEqual(keyA1, keyB1, 'Separate users must have isolated preference keys');
  assert.notEqual(keyA1, keyA2, 'Separate workspaces must have isolated preference keys');

  // Missing and invalid values always fall back to 'cards'
  window.localStorage.removeItem(keyA1);
  assert.equal(readDailyBoardViewPreference('uid_alpha', 'ws_one'), 'cards');
  for (const invalid of ['', 'table', 'ROWS', 'null', '{bad json}', 'kanban']) {
    window.localStorage.setItem(keyA1, invalid);
    assert.equal(readDailyBoardViewPreference('uid_alpha', 'ws_one'), 'cards');
  }

  // Valid write isolated per user/workspace
  writeDailyBoardViewPreference('rows', 'uid_alpha', 'ws_one');
  assert.equal(readDailyBoardViewPreference('uid_alpha', 'ws_one'), 'rows');
  assert.equal(readDailyBoardViewPreference('uid_beta', 'ws_one'), 'cards');
  assert.equal(readDailyBoardViewPreference('uid_alpha', 'ws_two'), 'cards');

  // Real component persistence across unmount + remount
  window.localStorage.removeItem(getDailyBoardViewStorageKey('uid_reload', 'ws_reload'));
  const firstMount = await mountComponent(
    React.createElement(
      createDailyBoardHarness({ uid: 'uid_reload', workspaceId: 'ws_reload', preserveViewPref: true }).Wrapper
    )
  );
  try {
    assert.ok(firstMount.container.querySelector('[data-testid="daily-cards-view"]'));
    await act(async () => {
      (firstMount.container.querySelector('[data-testid="daily-view-rows"]') as HTMLButtonElement).click();
    });
    assert.ok(firstMount.container.querySelector('[data-testid="daily-rows-view"]'));
  } finally {
    await firstMount.unmount();
  }

  // Remount same user + workspace -> restores Rows directly
  const secondMount = await mountComponent(
    React.createElement(
      createDailyBoardHarness({ uid: 'uid_reload', workspaceId: 'ws_reload', preserveViewPref: true }).Wrapper
    )
  );
  try {
    assert.ok(secondMount.container.querySelector('[data-testid="daily-rows-view"]'));
    assert.equal(secondMount.container.querySelector('[data-testid="daily-cards-view"]'), null);
  } finally {
    await secondMount.unmount();
  }

  // Corrupt stored preference -> remount falls back safely to Cards
  window.localStorage.setItem(getDailyBoardViewStorageKey('uid_reload', 'ws_reload'), 'corrupt_value');
  const thirdMount = await mountComponent(
    React.createElement(
      createDailyBoardHarness({ uid: 'uid_reload', workspaceId: 'ws_reload', preserveViewPref: true }).Wrapper
    )
  );
  try {
    assert.ok(thirdMount.container.querySelector('[data-testid="daily-cards-view"]'));
    assert.equal(thirdMount.container.querySelector('[data-testid="daily-rows-view"]'), null);
  } finally {
    await thirdMount.unmount();
  }
});

test('PCD-9: Read-only Auditor stays strictly read-only in both Cards and Rows modes, and Rows view has overflow-safe responsive layout', async () => {
  const { Wrapper, calls } = createDailyBoardHarness({ activeRole: 'Auditor', lang: 'sv' });
  const mounted = await mountComponent(React.createElement(Wrapper));
  try {
    // Cards mode: zero write buttons
    assert.ok(mounted.container.querySelector('[data-testid="daily-cards-view"]'));
    assert.equal(mounted.container.querySelectorAll('[data-testid^="pulse-action-"]').length, 0);

    // Auditor can locally toggle to Rows (UI-only preference, zero DB write)
    const rowsBtn = mounted.container.querySelector('[data-testid="daily-view-rows"]') as HTMLButtonElement;
    await act(async () => {
      rowsBtn.click();
    });
    const rowsView = mounted.container.querySelector('[data-testid="daily-rows-view"]');
    assert.ok(rowsView, 'Auditor should be able to view compact Rows layout');
    assert.ok(rowsView.className.includes('overflow-hidden'), 'Rows container must guard against horizontal overflow');
    assert.ok(rowsView.className.includes('max-w-full'), 'Rows container must stay within viewport width');

    const rowPc001 = mounted.container.querySelector('[data-testid="daily-row-PC-001"]');
    assert.ok(rowPc001?.className.includes('grid-cols-1'), 'Rows must stack cleanly on mobile');
    assert.ok(rowPc001?.className.includes('lg:grid-cols-12'), 'Rows must align as compact columns on desktop');

    // Zero write/action buttons in Rows mode for Auditor
    assert.equal(mounted.container.querySelectorAll('[data-testid^="pulse-action-"]').length, 0);

    // Opening card from Rows keeps PulseCardDetailModal strictly read-only
    await act(async () => {
      (mounted.container.querySelector('[data-testid="daily-row-open-PC-001"]') as HTMLButtonElement).click();
    });
    const dialog = mounted.container.querySelector('[data-testid="pulse-card-detail-modal"]');
    assert.ok(dialog);
    assert.ok(dialog.querySelector('[data-testid="pulse-detail-readonly-notice"]'));
    assert.equal(dialog.querySelector('[data-testid="pulse-detail-save"]'), null);
    assert.equal(dialog.querySelector('[data-testid="pulse-detail-toggle-done"]'), null);
    assert.equal(dialog.querySelector('[data-testid="pulse-detail-escalate"]'), null);
    assert.equal(calls.length, 0, 'Read-only browsing & view switching must trigger zero workspace writes');
  } finally {
    await mounted.unmount();
  }
});

test('PCD-10: Tiers 1-3 share unified visual tier header while preserving distinct domain tasks in SV and EN', async () => {
  for (const lang of ['sv', 'en'] as const) {
    const { Wrapper, calls } = createDailyBoardHarness({ lang, uid: `uid_tiers_${lang}` });
    const mounted = await mountComponent(React.createElement(Wrapper));
    try {
      // Tier 1 (Teampuls)
      const tier1View = mounted.container.querySelector('[data-testid="daily-tier1-view"]');
      assert.ok(tier1View, `${lang}: Tier 1 view should render by default`);
      const tier1Header = tier1View.querySelector('[data-testid="daily-tier-header"]');
      assert.equal(tier1Header?.getAttribute('data-tier'), 'tier1');
      assert.ok(tier1Header?.textContent?.includes(lang === 'sv' ? 'Nivå 1' : 'Tier 1'));
      assert.ok(tier1Header?.textContent?.includes(lang === 'sv' ? 'Organisation' : 'Organization'));
      assert.ok(tier1View.textContent?.includes(lang === 'sv' ? 'Säkerhets- & Kvalitetskors' : 'Safety & Quality Cross'));
      assert.ok(tier1View.textContent?.includes(lang === 'sv' ? 'Live KPI-puls' : 'Live KPI Pulse'));
      assert.ok(tier1View.querySelector('[data-testid="daily-cards-view"]'), 'Tier 1 keeps PulseCard Kanban board');
      assert.ok(tier1View.textContent?.includes(lang === 'sv' ? 'Aktiva teamuppgifter' : 'Active Team Tasks'));

      // Switch to Tier 2 (Anläggning / Plant)
      const tier2Tab = mounted.container.querySelector('[data-testid="daily-tier-tab-tier2"]') as HTMLButtonElement;
      assert.ok(tier2Tab);
      await act(async () => {
        tier2Tab.click();
      });
      assert.equal(tier2Tab.getAttribute('aria-pressed'), 'true');
      const tier2View = mounted.container.querySelector('[data-testid="daily-tier2-view"]');
      assert.ok(tier2View, `${lang}: Tier 2 view should render`);
      const tier2Header = tier2View.querySelector('[data-testid="daily-tier-header"]');
      assert.equal(tier2Header?.getAttribute('data-tier'), 'tier2');
      assert.ok(tier2Header?.textContent?.includes(lang === 'sv' ? 'Nivå 2' : 'Tier 2'));
      assert.ok(tier2View.querySelector('[data-testid="daily-tier2-scorecards"]'), 'Tier 2 keeps unit risk scorecards');
      assert.ok(tier2View.querySelector('[data-testid="daily-tier2-exceptions"]'), 'Tier 2 keeps escalated exceptions');
      assert.equal(tier2View.querySelector('[data-testid="daily-cards-view"]'), null, 'Tier 2 must NOT render Tier 1 Kanban board');

      // Switch to Tier 3 (Obeya)
      const tier3Tab = mounted.container.querySelector('[data-testid="daily-tier-tab-tier3"]') as HTMLButtonElement;
      assert.ok(tier3Tab);
      await act(async () => {
        tier3Tab.click();
      });
      assert.equal(tier3Tab.getAttribute('aria-pressed'), 'true');
      const tier3View = mounted.container.querySelector('[data-testid="daily-tier3-view"]');
      assert.ok(tier3View, `${lang}: Tier 3 view should render`);
      const tier3Header = tier3View.querySelector('[data-testid="daily-tier-header"]');
      assert.equal(tier3Header?.getAttribute('data-tier'), 'tier3');
      assert.ok(tier3Header?.textContent?.includes(lang === 'sv' ? 'Nivå 3' : 'Tier 3'));
      assert.ok(tier3View.querySelector('[data-testid="daily-tier3-exceptions"]'), 'Tier 3 keeps management exception queue');
      assert.ok(tier3View.querySelector('[data-testid="daily-cards-view"]'), 'Tier 3 keeps active PulseCards below queue');

      // Tier 3 PDCA Reviews link uses existing navigation route
      const pdcaLink = tier3View.querySelector('[data-testid="daily-tier3-open-pdca"]') as HTMLButtonElement;
      assert.ok(pdcaLink);
      await act(async () => {
        pdcaLink.click();
      });
      assert.ok(calls.some((c) => c.name === 'navigate' && c.args[0] === 'reviews'));
    } finally {
      await mounted.unmount();
    }
  }
});

test('PCD-11: Tier 2 & Tier 3 Cards/Rows share exact blocker/signal IDs, keep blockers separate from PulseCards, and reuse existing handlers', async () => {
  const { Wrapper, calls } = createDailyBoardHarness({ lang: 'sv', uid: 'uid_tier23_parity', explicitKpiYear: '2027' });
  const mounted = await mountComponent(React.createElement(Wrapper));
  try {
    // Open Tier 2
    await act(async () => {
      (mounted.container.querySelector('[data-testid="daily-tier-tab-tier2"]') as HTMLButtonElement).click();
    });

    const cardsContainer = mounted.container.querySelector('[data-testid="tier-exceptions-cards"]');
    assert.ok(cardsContainer, 'Tier 2 exceptions default to Cards view');
    const cardIds = Array.from(cardsContainer.querySelectorAll('[data-testid^="exception-card-"]')).map((el) =>
      el.getAttribute('data-testid')!.replace('exception-card-', '')
    );
    assert.ok(cardIds.length >= 2, 'Expected manual blockers and auto signals in seed dataset');
    assert.equal(new Set(cardIds).size, cardIds.length, 'Every exception ID must appear once in Cards mode');
    assert.ok(cardIds.includes('BL-001'), 'Manual blocker BL-001 should be present');
    assert.ok(cardIds.some((id) => id.startsWith('AUTO-')), 'Auto signals should be present with real AUTO- IDs');
    assert.ok(cardIds.every((id) => !id.startsWith('PC-')), 'Blockers/signals must never be converted to PulseCard IDs');

    // Switch to Rows mode via Tier 2 exception view switcher
    const rowsBtn = mounted.container.querySelector('[data-testid="tier-exception-view-rows"]') as HTMLButtonElement;
    assert.ok(rowsBtn);
    await act(async () => {
      rowsBtn.click();
    });

    const rowsContainer = mounted.container.querySelector('[data-testid="tier-exceptions-rows"]');
    assert.ok(rowsContainer, 'Tier 2 exceptions should switch to compact Rows view');
    assert.ok(rowsContainer.className.includes('overflow-hidden'), 'Exception rows container must guard against horizontal overflow');
    assert.ok(rowsContainer.className.includes('max-w-full'), 'Exception rows container must stay within viewport width');

    const rowIds = Array.from(rowsContainer.querySelectorAll('[data-testid^="exception-row-"]'))
      .filter((el) => !el.getAttribute('data-testid')!.startsWith('exception-row-open-'))
      .map((el) => el.getAttribute('data-testid')!.replace('exception-row-', ''));
    assert.deepEqual(rowIds, cardIds, 'Rows mode must display the exact same exception IDs in the same order as Cards mode');

    const bl001Row = rowsContainer.querySelector('[data-testid="exception-row-BL-001"]');
    assert.ok(bl001Row?.className.includes('grid-cols-1'), 'Exception row must stack cleanly on mobile');
    assert.ok(bl001Row?.className.includes('lg:grid-cols-12'), 'Exception row must align as compact columns on desktop');

    // Clicking blocker row title/ID opens target route (I-001) and NEVER opens PulseCardDetailModal
    await act(async () => {
      (rowsContainer.querySelector('[data-testid="exception-row-open-BL-001"]') as HTMLButtonElement).click();
    });
    assert.equal(
      mounted.container.querySelector('[data-testid="pulse-card-detail-modal"]'),
      null,
      'Blockers must NOT open PulseCardDetailModal'
    );
    assert.ok(
      calls.some((c) => c.name === 'navigate' && c.args[0] === 'initiative' && c.args[1] === 'I-001'),
      'Clicking blocker row must navigate to its real target entity'
    );

    // Auto signals must NOT expose manual resolve button
    const firstAutoId = rowIds.find((id) => id.startsWith('AUTO-'))!;
    assert.equal(
      rowsContainer.querySelector(`[data-testid="blocker-action-resolve-${firstAutoId}"]`),
      null,
      'Auto signals must not offer manual Resolve action'
    );

    // Manual blocker exposes Log PDCA Decision & Resolve via existing handlers
    const pdcaBtn = rowsContainer.querySelector('[data-testid="blocker-action-pdca-BL-001"]') as HTMLButtonElement;
    assert.ok(pdcaBtn);
    await act(async () => {
      pdcaBtn.click();
    });
    assert.ok(
      calls.some(
        (c) => c.name === 'convertToPdcaDecision' && c.args[0] === 'BL-001' && c.args[1] === 'initiative' && c.args[2] === 'I-001'
      ),
      'Rows mode must call exact convertToPdcaDecision handler'
    );
    assert.ok(
      calls.some((c) => c.name === 'navigate' && c.args[0] === 'review' && c.args[1] === 'R-NEW-1'),
      'PDCA conversion must navigate to the created review'
    );

    const resolveBtn = rowsContainer.querySelector('[data-testid="blocker-action-resolve-BL-001"]') as HTMLButtonElement;
    assert.ok(resolveBtn);
    await act(async () => {
      resolveBtn.click();
    });
    assert.ok(
      calls.some((c) => c.name === 'resolveBlocker' && c.args[0] === 'BL-001'),
      'Rows mode must call exact resolveBlocker handler'
    );

    // Switch to Tier 3: both exception queue AND PulseCard board stay synced in Rows mode
    await act(async () => {
      (mounted.container.querySelector('[data-testid="daily-tier-tab-tier3"]') as HTMLButtonElement).click();
    });
    assert.ok(mounted.container.querySelector('[data-testid="tier-exceptions-rows"]'), 'Tier 3 exception queue respects Rows view');
    assert.ok(mounted.container.querySelector('[data-testid="daily-rows-view"]'), 'Tier 3 PulseCard board respects Rows view');

    // PulseCard row in Tier 3 still opens PulseCardDetailModal
    await act(async () => {
      (mounted.container.querySelector('[data-testid="daily-row-open-PC-001"]') as HTMLButtonElement).click();
    });
    assert.ok(
      mounted.container.querySelector('[data-testid="pulse-card-detail-modal"]'),
      'PulseCard row on Tier 3 must still open PulseCardDetailModal'
    );
  } finally {
    await mounted.unmount();
  }
});

test('PCD-12: Tier 2 scope filtering updates Tier 2 & Tier 3 exceptions identically across Cards and Rows without duplication', async () => {
  const { Wrapper } = createDailyBoardHarness({ activeRole: 'General director', lang: 'en', uid: 'uid_tier2_scope' });
  const mounted = await mountComponent(React.createElement(Wrapper));
  try {
    await act(async () => {
      (mounted.container.querySelector('[data-testid="daily-tier-tab-tier2"]') as HTMLButtonElement).click();
    });

    const qualityCard = mounted.container.querySelector('[data-testid="tier2-scope-card-Department: Quality"]');
    assert.ok(qualityCard, 'Tier 2 should display Department: Quality scorecard');

    // Filter Tier 2 scope to Department: Quality
    const filterBtn = Array.from(qualityCard.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Filter Tier 2 scope')
    );
    assert.ok(filterBtn, 'Scorecard should expose Filter Tier 2 scope button');
    await act(async () => {
      filterBtn.click();
    });

    const header = mounted.container.querySelector('[data-testid="daily-tier-header"]');
    assert.ok(header?.textContent?.includes('Department: Quality'), 'Unified Tier 2 header must show active filtered scope');

    const getCardIds = () =>
      Array.from(mounted.container.querySelectorAll('[data-testid^="exception-card-"]')).map((el) =>
        el.getAttribute('data-testid')!.replace('exception-card-', '')
      );
    const getRowIds = () =>
      Array.from(mounted.container.querySelectorAll('[data-testid^="exception-row-"]'))
        .filter((el) => !el.getAttribute('data-testid')!.startsWith('exception-row-open-'))
        .map((el) => el.getAttribute('data-testid')!.replace('exception-row-', ''));

    const filteredCards = getCardIds();
    assert.ok(filteredCards.includes('BL-002'), 'Quality blocker BL-002 must remain in filtered scope');
    assert.equal(filteredCards.includes('BL-001'), false, 'Production blocker BL-001 must be filtered out');
    assert.equal(new Set(filteredCards).size, filteredCards.length, 'No duplicate exception IDs');

    // Switch to Rows: exact same filtered IDs
    await act(async () => {
      (mounted.container.querySelector('[data-testid="tier-exception-view-rows"]') as HTMLButtonElement).click();
    });
    assert.deepEqual(getRowIds(), filteredCards, 'Rows view must show exact same filtered exception IDs');

    // Switch to Tier 3: exact same filtered IDs and scope header
    await act(async () => {
      (mounted.container.querySelector('[data-testid="daily-tier-tab-tier3"]') as HTMLButtonElement).click();
    });
    assert.ok(
      mounted.container.querySelector('[data-testid="daily-tier-header"]')?.textContent?.includes('Department: Quality')
    );
    assert.deepEqual(getRowIds(), filteredCards, 'Tier 3 must respect exact same filtered exception IDs');

    // Return to Tier 2 and click Open Tier 1 on Production card
    await act(async () => {
      (mounted.container.querySelector('[data-testid="daily-tier-tab-tier2"]') as HTMLButtonElement).click();
    });
    const prodCard = mounted.container.querySelector('[data-testid="tier2-scope-card-Department: Production"]');
    const openTier1Btn = Array.from(prodCard!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Open Tier 1')
    );
    assert.ok(openTier1Btn);
    await act(async () => {
      openTier1Btn.click();
    });
    assert.ok(mounted.container.querySelector('[data-testid="daily-tier1-view"]'), 'Open Tier 1 should navigate to Tier 1');
    assert.ok(
      mounted.container.querySelector('[data-testid="daily-tier-header"]')?.textContent?.includes('Department: Production'),
      'Tier 1 header should reflect selected Production scope'
    );
  } finally {
    await mounted.unmount();
  }
});

test('PCD-13: Read-only Auditor has zero write actions across Tiers 1-3 in both Cards and Rows modes', async () => {
  const { Wrapper, calls } = createDailyBoardHarness({ activeRole: 'Auditor', lang: 'sv', uid: 'uid_auditor_tiers' });
  const mounted = await mountComponent(React.createElement(Wrapper));
  try {
    // Check Tier 2 in Cards & Rows
    await act(async () => {
      (mounted.container.querySelector('[data-testid="daily-tier-tab-tier2"]') as HTMLButtonElement).click();
    });
    assert.ok(mounted.container.querySelectorAll('[data-testid^="blocker-action-open-"]').length > 0, 'Read-only open link stays available');
    assert.equal(mounted.container.querySelectorAll('[data-testid^="blocker-action-pdca-"]').length, 0);
    assert.equal(mounted.container.querySelectorAll('[data-testid^="blocker-action-resolve-"]').length, 0);
    assert.equal(mounted.container.querySelectorAll('[data-testid^="blocker-action-reopen-"]').length, 0);

    await act(async () => {
      (mounted.container.querySelector('[data-testid="tier-exception-view-rows"]') as HTMLButtonElement).click();
    });
    assert.ok(mounted.container.querySelector('[data-testid="tier-exceptions-rows"]'));
    assert.ok(mounted.container.querySelectorAll('[data-testid^="blocker-action-open-"]').length > 0);
    assert.equal(mounted.container.querySelectorAll('[data-testid^="blocker-action-pdca-"]').length, 0);
    assert.equal(mounted.container.querySelectorAll('[data-testid^="blocker-action-resolve-"]').length, 0);
    assert.equal(mounted.container.querySelectorAll('[data-testid^="blocker-action-reopen-"]').length, 0);

    // Check Tier 3 in Rows & Cards
    await act(async () => {
      (mounted.container.querySelector('[data-testid="daily-tier-tab-tier3"]') as HTMLButtonElement).click();
    });
    assert.equal(mounted.container.querySelectorAll('[data-testid^="blocker-action-pdca-"]').length, 0);
    assert.equal(mounted.container.querySelectorAll('[data-testid^="blocker-action-resolve-"]').length, 0);
    assert.equal(mounted.container.querySelectorAll('[data-testid^="pulse-action-"]').length, 0);

    await act(async () => {
      (mounted.container.querySelector('[data-testid="tier-exception-view-cards"]') as HTMLButtonElement).click();
    });
    assert.equal(mounted.container.querySelectorAll('[data-testid^="blocker-action-pdca-"]').length, 0);
    assert.equal(mounted.container.querySelectorAll('[data-testid^="blocker-action-resolve-"]').length, 0);
    assert.equal(mounted.container.querySelectorAll('[data-testid^="pulse-action-"]').length, 0);
    assert.equal(calls.length, 0, 'Auditor browsing across Tiers 1-3 and Cards/Rows must trigger zero writes');
  } finally {
    await mounted.unmount();
  }
});

