import './setupJsdom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';

import {
  appendLegacyCommentSafe,
  classifyLegacyCommentText,
  createInMemoryPulseCardEventAdapter,
  DEFAULT_EVENT_PAGE_SIZE,
  evaluateLegacyCommentCapacity,
  LEGACY_PULSE_COMMENTS_CAP,
  LEGACY_PULSE_COMMENTS_WARN_THRESHOLD,
  type PulseCardEventAuthContext,
  type PulseCardEventHistoryAdapter,
} from '../../src/domain/pulseCardEvents';
import { createSeedDataset } from '../../src/domain/seedData';
import { LanguageProvider } from '../../src/context/LanguageContext';
import { WalkthroughProvider } from '../../src/context/WalkthroughContext';
import { WorkspaceContext, type WorkspaceContextValue } from '../../src/context/WorkspaceDataContext';
import { DailyBoardPage, getDailyBoardViewStorageKey } from '../../src/components/pages/DailyBoardPage';
import { PulseCardDetailModal } from '../../src/components/ui/PulseCardDetailModal';
import type { PulseCard, PulseComment, SafeQmsRole, WorkspaceMember } from '../../src/types/safeqms';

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

function makeLegacyComments(count: number, prefix = 'Note'): PulseComment[] {
  return Array.from({ length: count }, (_, idx) => ({
    by: idx % 2 === 0 ? 'Anna Lind' : 'Erik Holm',
    at: `2027-07-${String((idx % 28) + 1).padStart(2, '0')}`,
    text: `${prefix} #${String(idx + 1).padStart(3, '0')}`,
  }));
}

function createStandardFixture(initialLegacyComments: PulseComment[] = []) {
  return createInMemoryPulseCardEventAdapter({
    workspaces: [
      {
        id: 'ws_alpha',
        ownerUid: 'uid_admin',
        memberUids: ['uid_admin', 'uid_prod_lead', 'uid_maint_lead', 'uid_qual_lead', 'uid_auditor'],
      },
      {
        id: 'ws_beta',
        ownerUid: 'uid_beta_admin',
        memberUids: ['uid_beta_admin'],
      },
    ],
    members: [
      {
        uid: 'uid_admin',
        workspaceId: 'ws_alpha',
        displayName: 'Anna Admin',
        safeqmsRole: 'Administratör',
      },
      {
        uid: 'uid_prod_lead',
        workspaceId: 'ws_alpha',
        displayName: 'Per Produktion',
        safeqmsRole: 'Department director',
        assignedSite: 'Site: Gothenburg Plant',
        assignedDepartment: 'Department: Production',
      },
      {
        uid: 'uid_maint_lead',
        workspaceId: 'ws_alpha',
        displayName: 'Maja Underhåll',
        safeqmsRole: 'Department director',
        assignedSite: 'Site: Gothenburg Plant',
        assignedDepartment: 'Department: Maintenance',
      },
      {
        uid: 'uid_qual_lead',
        workspaceId: 'ws_alpha',
        displayName: 'Karin Kvalitet',
        safeqmsRole: 'Department director',
        assignedSite: 'Site: Gothenburg Plant',
        assignedDepartment: 'Department: Quality',
      },
      {
        uid: 'uid_auditor',
        workspaceId: 'ws_alpha',
        displayName: 'Revisor Rolf',
        safeqmsRole: 'Auditor',
      },
      {
        uid: 'uid_beta_admin',
        workspaceId: 'ws_beta',
        displayName: 'Beta Admin',
        safeqmsRole: 'Administratör',
      },
    ],
    pulseCards: [
      {
        id: 'PC-001',
        workspaceId: 'ws_alpha',
        ownerUid: 'uid_admin',
        memberUids: ['uid_admin', 'uid_prod_lead', 'uid_qual_lead', 'uid_auditor'],
        scope: 'Department: Production',
        status: 'Team action',
        routeType: 'Direct fix',
        owner: 'Per Produktion',
        title: 'Stabilize Line 2 press changeover',
        comments: initialLegacyComments,
      },
      {
        id: 'PC-002',
        workspaceId: 'ws_alpha',
        ownerUid: 'uid_admin',
        memberUids: ['uid_admin', 'uid_maint_lead', 'uid_auditor'],
        scope: 'Department: Maintenance',
        status: 'Team action',
        routeType: 'A3',
        owner: 'Maja Underhåll',
        title: 'Replace bearing housing on Pump 4',
        comments: [{ by: 'Maja Underhåll', at: '2027-07-01', text: 'Initial PC-002 maintenance log' }],
      },
      {
        id: 'PC-BETA-1',
        workspaceId: 'ws_beta',
        ownerUid: 'uid_beta_admin',
        memberUids: ['uid_beta_admin'],
        scope: 'Department: Production',
        status: 'Team action',
        routeType: 'Direct fix',
        owner: 'Beta Admin',
        title: 'Tenant Beta card',
        comments: [{ by: 'Beta Admin', at: '2027-07-02', text: 'Confidential Beta note' }],
      },
    ],
  });
}

test('PCE-1: Reproduces 50-item truncation hazard across all 7 write paths and proves non-truncating guard protects oldest entries', () => {
  const full50 = makeLegacyComments(50, 'Historic');
  const oldestEntryText = full50[0].text;
  assert.equal(oldestEntryText, 'Historic #001');

  // 1. Reproduce the old `.slice(-50)` bug across all 7 verified write paths
  const sevenWritePaths: Array<{ name: string; entry: PulseComment }> = [
    { name: 'togglePulseCardDone', entry: { by: 'Anna Admin', at: '2027-07-12', text: '✓ Marked Done' } },
    { name: 'escalatePulseCard', entry: { by: 'Anna Admin', at: '2027-07-12', text: '↑ Escalated to Tier 2/3 & PDCA Queue as BL-009' } },
    { name: 'movePulseCardStatus', entry: { by: 'Anna Admin', at: '2027-07-12', text: 'Moved to Escalated' } },
    { name: 'delegatePulseCard', entry: { by: 'Anna Admin', at: '2027-07-12', text: '↳ Delegated to Department: Production (Team Leader) — Check line' } },
    { name: 'addPulseCardComment', entry: { by: 'Anna Admin', at: '2027-07-12', text: 'Stand-up note #51' } },
    { name: 'resolveBlocker', entry: { by: 'Anna Admin', at: '2027-07-12', text: '✓ Linked blocker BL-009 resolved — returned to Team action' } },
    { name: 'toggleDecision', entry: { by: 'Anna Admin', at: '2027-07-12', text: '✓ Linked PDCA decision completed — card marked Done' } },
  ];

  for (const pathCase of sevenWritePaths) {
    // Old buggy behavior: `.slice(-50)` silently drops entry #0!
    const buggyResult = [...full50, pathCase.entry].slice(-50);
    assert.equal(buggyResult.length, 50);
    assert.equal(
      buggyResult.some((c) => c.text === oldestEntryText),
      false,
      `Repro: naive .slice(-50) in ${pathCase.name} silently dropped oldest entry`
    );

    // New non-truncating guard: refuses 51st append instead of silently dropping entry #0!
    const guarded = appendLegacyCommentSafe(full50, pathCase.entry);
    assert.equal(guarded.ok, false, `Guarded path ${pathCase.name} must refuse destructive 51st append`);
    assert.equal(guarded.errorCode, 'legacy_cap_reached');
    assert.equal(guarded.capacity.isAtOrOverCap, true);
    assert.equal(guarded.capacity.currentCount, LEGACY_PULSE_COMMENTS_CAP);
    // Original 50 entries remain untouched
    assert.equal(full50[0].text, oldestEntryText);
  }

  // 2. Verify warning threshold (40..49) and normal writes (under 50) remain intact
  const at39 = evaluateLegacyCommentCapacity(makeLegacyComments(39));
  assert.equal(at39.isWarning, false);
  assert.equal(at39.isAtOrOverCap, false);

  const at40 = evaluateLegacyCommentCapacity(makeLegacyComments(LEGACY_PULSE_COMMENTS_WARN_THRESHOLD));
  assert.equal(at40.isWarning, true);
  assert.equal(at40.isAtOrOverCap, false);
  assert.equal(at40.remaining, 10);

  const at49List = makeLegacyComments(49);
  const append50th = appendLegacyCommentSafe(at49List, { by: 'Anna Admin', at: '2027-07-12', text: 'Entry #50' });
  assert.equal(append50th.ok, true);
  assert.equal(append50th.comments?.length, 50);
  assert.equal(append50th.comments?.[0].text, 'Note #001');
  assert.equal(append50th.comments?.[49].text, 'Entry #50');

  // 3. Static audit: WorkspaceContext.tsx must have ZERO PulseCard `.slice(-50)` truncations remaining
  const wsContextPath = path.resolve(process.cwd(), 'src/context/WorkspaceContext.tsx');
  const wsSource = fs.readFileSync(wsContextPath, 'utf8');
  const pulseSliceMatches = wsSource.match(/card\.comments[\s\S]{0,120}\.slice\(-50\)/g) || [];
  assert.equal(pulseSliceMatches.length, 0, 'WorkspaceContext must not use .slice(-50) on PulseCard comments');
});

test('PCE-2: Handles 125+ comments & system events with latest-25 pagination, totalCount, chronological order, and zero cross-card mixing', async () => {
  let clock = 1750000000000;
  const adapter = createStandardFixture();
  adapter.setClock(() => {
    clock += 1000;
    return clock;
  });

  const adminAuth: PulseCardEventAuthContext = { uid: 'uid_admin', emailVerified: true };

  // Write 120 comments + 6 categorized system events = 126 events on PC-001
  for (let i = 1; i <= 120; i++) {
    const res = await adapter.appendComment(adminAuth, {
      workspaceId: 'ws_alpha',
      cardId: 'PC-001',
      text: `Stand-up note ${String(i).padStart(3, '0')}`,
      idempotencyKey: `note_key_${String(i).padStart(3, '0')}`,
    });
    assert.equal(res.ok, true);
    assert.equal(res.data?.eventType, 'comment');
  }

  const systemOps: Array<{
    eventType: 'status_change' | 'escalated' | 'blocker_sync' | 'delegated' | 'completed' | 'reopened';
    text: string;
    nextStatus?: PulseCard['status'];
  }> = [
    { eventType: 'status_change', text: 'Moved to Escalated', nextStatus: 'Escalated' },
    { eventType: 'escalated', text: '↑ Escalated to Tier 2/3 & PDCA Queue as BL-101', nextStatus: 'Escalated' },
    { eventType: 'blocker_sync', text: '✓ Linked blocker BL-101 resolved — returned to Team action', nextStatus: 'Team action' },
    { eventType: 'delegated', text: '↳ Delegated to Department: Production (Team Leader)', nextStatus: 'Team action' },
    { eventType: 'completed', text: '✓ Marked Done', nextStatus: 'Done' },
    { eventType: 'reopened', text: 'Reopened card', nextStatus: 'Team action' },
  ];

  for (let i = 0; i < systemOps.length; i++) {
    const op = systemOps[i];
    const res = await adapter.mutateCardWithEvent(adminAuth, {
      workspaceId: 'ws_alpha',
      cardId: 'PC-001',
      idempotencyKey: `sys_op_${i + 1}_key`,
      eventType: op.eventType,
      text: op.text,
      nextStatus: op.nextStatus,
    });
    assert.equal(res.ok, true);
    assert.equal(res.data?.event.eventType, op.eventType);
  }

  // Also add 2 events to PC-002 to prove strict zero cross-card mixing
  await adapter.appendComment(adminAuth, {
    workspaceId: 'ws_alpha',
    cardId: 'PC-002',
    text: 'PC-002 isolated entry A',
    idempotencyKey: 'pc002_entry_a_key',
  });

  // Page 1: latest 25 first, totalCount = 126
  const page1 = await adapter.listEventsPage(adminAuth, {
    workspaceId: 'ws_alpha',
    cardId: 'PC-001',
    pageSize: DEFAULT_EVENT_PAGE_SIZE,
  });
  assert.equal(page1.ok, true);
  assert.equal(page1.data?.totalCount, 126);
  assert.equal(page1.data?.events.length, 25);
  assert.equal(page1.data?.hasMore, true);
  assert.equal(page1.data?.events[24].text, 'Reopened card');
  assert.equal(page1.data?.events[24].eventType, 'reopened');

  // Walk backwards through all remaining pages until hasMore === false
  const collected = [...(page1.data?.events || [])];
  let cursor = page1.data?.nextBeforeSequence ?? null;
  let guardLoops = 0;
  while (cursor !== null && guardLoops < 20) {
    guardLoops++;
    const nextPage = await adapter.listEventsPage(adminAuth, {
      workspaceId: 'ws_alpha',
      cardId: 'PC-001',
      pageSize: DEFAULT_EVENT_PAGE_SIZE,
      beforeSequence: cursor,
    });
    assert.equal(nextPage.ok, true);
    collected.unshift(...(nextPage.data?.events || []));
    cursor = nextPage.data?.hasMore ? nextPage.data.nextBeforeSequence : null;
  }

  assert.equal(collected.length, 126);
  assert.equal(collected[0].text, 'Stand-up note 001');
  assert.equal(collected[119].text, 'Stand-up note 120');
  assert.equal(collected[125].text, 'Reopened card');

  // Verify strict chronological sequence and zero cross-card leakage
  for (let i = 1; i < collected.length; i++) {
    assert.ok(collected[i].serverSequence > collected[i - 1].serverSequence);
    assert.equal(collected[i].cardId, 'PC-001');
    assert.equal(collected[i].workspaceId, 'ws_alpha');
  }

  // Verify PC-002 only contains its own 2 entries (1 legacy + 1 subcollection)
  const pc2Page = await adapter.listEventsPage(adminAuth, {
    workspaceId: 'ws_alpha',
    cardId: 'PC-002',
    pageSize: 25,
  });
  assert.equal(pc2Page.ok, true);
  assert.equal(pc2Page.data?.totalCount, 2);
  assert.equal(pc2Page.data?.events.every((e) => e.cardId === 'PC-002'), true);
});

test('PCE-3: Two concurrent writers in the exact same millisecond preserve both writes with unique monotonic serverSequence', async () => {
  const FIXED_MS = 1800000000000;
  const adapter = createStandardFixture();
  adapter.setClock(() => FIXED_MS);

  const writerA: PulseCardEventAuthContext = { uid: 'uid_admin', emailVerified: true };
  const writerB: PulseCardEventAuthContext = { uid: 'uid_prod_lead', emailVerified: true };

  // Fire 10 concurrent operations (5 from Writer A, 5 from Writer B) in the exact same millisecond
  const promises = [];
  for (let i = 0; i < 5; i++) {
    promises.push(
      adapter.appendComment(writerA, {
        workspaceId: 'ws_alpha',
        cardId: 'PC-001',
        text: `Writer A concurrent #${i + 1}`,
        idempotencyKey: `conc_a_${i + 1}_key`,
      }),
      adapter.appendComment(writerB, {
        workspaceId: 'ws_alpha',
        cardId: 'PC-001',
        text: `Writer B concurrent #${i + 1}`,
        idempotencyKey: `conc_b_${i + 1}_key`,
      })
    );
  }

  const results = await Promise.all(promises);
  assert.equal(results.every((r) => r.ok), true);

  const page = await adapter.listEventsPage(writerA, {
    workspaceId: 'ws_alpha',
    cardId: 'PC-001',
    pageSize: 25,
  });
  assert.equal(page.ok, true);
  assert.equal(page.data?.totalCount, 10);

  const events = page.data!.events;
  const sequences = new Set(events.map((e) => e.serverSequence));
  const ids = new Set(events.map((e) => e.eventId));
  assert.equal(sequences.size, 10, 'Every concurrent write must receive a unique monotonic serverSequence');
  assert.equal(ids.size, 10, 'Every concurrent write must receive a unique eventId');
  assert.equal(events.every((e) => e.createdAtMs === FIXED_MS), true);

  // Real DB actor identities must be accurately stored per writer
  const aEvents = events.filter((e) => e.actorUid === 'uid_admin');
  const bEvents = events.filter((e) => e.actorUid === 'uid_prod_lead');
  assert.equal(aEvents.length, 5);
  assert.equal(bEvents.length, 5);
  assert.equal(aEvents[0].actorRole, 'Administratör');
  assert.equal(bEvents[0].actorRole, 'Department director');
});

test('PCE-4: Idempotent retry prevents duplicates on comment and atomic card mutation, and events are strictly append-only', async () => {
  const adapter = createStandardFixture();
  const adminAuth: PulseCardEventAuthContext = { uid: 'uid_admin', emailVerified: true };

  // 1. Idempotent comment retry
  const first = await adapter.appendComment(adminAuth, {
    workspaceId: 'ws_alpha',
    cardId: 'PC-001',
    text: 'Check torque spec on Station 3',
    idempotencyKey: 'retry_comment_key_001',
  });
  const second = await adapter.appendComment(adminAuth, {
    workspaceId: 'ws_alpha',
    cardId: 'PC-001',
    text: 'Check torque spec on Station 3',
    idempotencyKey: 'retry_comment_key_001',
  });

  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(second.idempotent, true);
  assert.equal(first.data?.eventId, second.data?.eventId);

  // 2. Idempotent atomic card status mutation retry
  const mut1 = await adapter.mutateCardWithEvent(adminAuth, {
    workspaceId: 'ws_alpha',
    cardId: 'PC-001',
    idempotencyKey: 'retry_escalate_key_001',
    eventType: 'escalated',
    text: '↑ Escalated to Tier 2/3 & PDCA Queue as BL-777',
    nextStatus: 'Escalated',
    nextRouteType: 'Escalate',
    blockerId: 'BL-777',
  });
  const mut2 = await adapter.mutateCardWithEvent(adminAuth, {
    workspaceId: 'ws_alpha',
    cardId: 'PC-001',
    idempotencyKey: 'retry_escalate_key_001',
    eventType: 'escalated',
    text: '↑ Escalated to Tier 2/3 & PDCA Queue as BL-777',
    nextStatus: 'Escalated',
    nextRouteType: 'Escalate',
    blockerId: 'BL-777',
  });

  assert.equal(mut1.ok, true);
  assert.equal(mut2.ok, true);
  assert.equal(mut2.idempotent, true);
  assert.equal(mut1.data?.event.eventId, mut2.data?.event.eventId);

  const page = await adapter.listEventsPage(adminAuth, { workspaceId: 'ws_alpha', cardId: 'PC-001', pageSize: 25 });
  assert.equal(page.data?.totalCount, 2, 'Retries must NEVER create duplicate events');

  // 3. Append-only immutability: update and delete must always be rejected
  const upd = await adapter.attemptUpdateEvent(adminAuth, 'ws_alpha', 'PC-001', first.data!.eventId, {
    text: 'Tampered text',
  });
  const del = await adapter.attemptDeleteEvent(adminAuth, 'ws_alpha', 'PC-001', first.data!.eventId);
  assert.equal(upd.ok, false);
  assert.equal(upd.errorCode, 'append_only_denied');
  assert.equal(del.ok, false);
  assert.equal(del.errorCode, 'append_only_denied');
});

test('PCE-5: Legacy migration preserves content/timestamps, stays idempotent & rollback-safe, and supports parallel older clients', async () => {
  const legacyEntries: PulseComment[] = [
    { by: 'Anna Lind', at: '2027-06-01', text: 'Initial machine audit observation' },
    { by: 'Erik Holm', at: '2027-06-02', text: '↑ Escalated to Tier 2/3 & PDCA Queue as BL-005' },
    { by: 'Erik Holm', at: '2027-06-03', text: '↳ Delegated to Department: Production (Team Leader)' },
    { by: 'Anna Lind', at: '2027-06-04', text: 'Moved to Done' },
    { by: 'Anna Lind', at: '2027-06-05', text: '✓ Marked Done' },
    { by: 'Anna Lind', at: '2027-06-06', text: 'Reopened card' },
    { by: 'System', at: '2027-06-07', text: '✓ Closed via Blocker BL-005 resolution' },
    ...makeLegacyComments(42, 'Legacy note'),
  ];
  assert.equal(legacyEntries.length, 49);

  // Verify strict classification without inventing missing metadata
  assert.equal(classifyLegacyCommentText('Initial machine audit observation'), 'legacy_unclassified');
  assert.equal(classifyLegacyCommentText('↑ Escalated to Tier 2/3 & PDCA Queue as BL-005'), 'escalated');
  assert.equal(classifyLegacyCommentText('↳ Delegated to Department: Production'), 'delegated');
  assert.equal(classifyLegacyCommentText('Moved to Done'), 'status_change');
  assert.equal(classifyLegacyCommentText('✓ Marked Done'), 'completed');
  assert.equal(classifyLegacyCommentText('Reopened card'), 'reopened');
  assert.equal(classifyLegacyCommentText('✓ Closed via Blocker BL-005 resolution'), 'blocker_sync');
  assert.equal(classifyLegacyCommentText('✓ Closed via PDCA decision D-01'), 'blocker_sync');

  const adapter = createStandardFixture(legacyEntries);
  const adminAuth: PulseCardEventAuthContext = { uid: 'uid_admin', emailVerified: true };

  // First migration run
  const mig1 = await adapter.migrateLegacyCardComments(adminAuth, { workspaceId: 'ws_alpha', cardId: 'PC-001' });
  assert.equal(mig1.ok, true);
  assert.equal(mig1.data?.migratedCount, 49);
  assert.equal(mig1.data?.skippedAlreadyMigrated, 0);

  // Second migration run must be 100% idempotent
  const mig2 = await adapter.migrateLegacyCardComments(adminAuth, { workspaceId: 'ws_alpha', cardId: 'PC-001' });
  assert.equal(mig2.ok, true);
  assert.equal(mig2.data?.migratedCount, 0);
  assert.equal(mig2.data?.skippedAlreadyMigrated, 49);

  // Rollback safety: legacy `card.comments[]` must still be preserved intact!
  const cardBeforeRollback = await adapter.getCard(adminAuth, 'ws_alpha', 'PC-001');
  assert.equal(cardBeforeRollback.ok, true);
  assert.equal(cardBeforeRollback.data?.comments.length, 49);
  assert.equal(cardBeforeRollback.data?.comments[0].text, 'Initial machine audit observation');

  // Parallel older client appends entry #50 directly to legacy `card.comments[]` while new client appends to subcollection
  const oldClientAppended = adapter.simulateOldClientLegacyAppend('ws_alpha', 'PC-001', {
    by: 'Old Client User',
    at: '2027-07-10',
    text: 'Parallel old-client note #50',
  });
  assert.equal(oldClientAppended, true);

  const newClientRes = await adapter.appendComment(adminAuth, {
    workspaceId: 'ws_alpha',
    cardId: 'PC-001',
    text: 'New subcollection client note #51',
    idempotencyKey: 'new_client_note_51',
  });
  assert.equal(newClientRes.ok, true);

  // Read-union must surface all 49 migrated + 1 parallel old-client + 1 new subcollection = 51 total with zero loss!
  const page = await adapter.listEventsPage(adminAuth, { workspaceId: 'ws_alpha', cardId: 'PC-001', pageSize: 100 });
  assert.equal(page.ok, true);
  assert.equal(page.data?.totalCount, 51);
  const events = page.data!.events;
  assert.equal(events[0].text, 'Initial machine audit observation');
  assert.equal(events[0].eventType, 'legacy_unclassified');
  assert.equal(events[0].legacyBy, 'Anna Lind');
  assert.equal(events[0].legacyAt, '2027-06-01');
  assert.equal(events[0].source, 'legacy_migrated');
  assert.equal(events.some((e) => e.text === 'Parallel old-client note #50' && e.source === 'legacy_live'), true);
  assert.equal(events.some((e) => e.text === 'New subcollection client note #51' && e.source === 'subcollection'), true);
});

test('PCE-6: Escalation, delegation, completion, and reopen preserve immutable card.id and retain all 125+ historical events', async () => {
  const adapter = createStandardFixture();
  const adminAuth: PulseCardEventAuthContext = { uid: 'uid_admin', emailVerified: true };

  for (let i = 1; i <= 125; i++) {
    const r = await adapter.appendComment(adminAuth, {
      workspaceId: 'ws_alpha',
      cardId: 'PC-001',
      text: `Pre-escalation log #${i}`,
      idempotencyKey: `pre_esc_${i}_key`,
    });
    assert.equal(r.ok, true);
  }

  const esc = await adapter.mutateCardWithEvent(adminAuth, {
    workspaceId: 'ws_alpha',
    cardId: 'PC-001',
    idempotencyKey: 'esc_op_001',
    eventType: 'escalated',
    text: '↑ Escalated to Tier 2/3 & PDCA Queue as BL-900',
    nextStatus: 'Escalated',
    nextRouteType: 'Escalate',
    blockerId: 'BL-900',
  });
  assert.equal(esc.ok, true);
  assert.equal(esc.data?.card.id, 'PC-001');
  assert.equal(esc.data?.card.status, 'Escalated');

  const del = await adapter.mutateCardWithEvent(adminAuth, {
    workspaceId: 'ws_alpha',
    cardId: 'PC-001',
    idempotencyKey: 'del_op_001',
    eventType: 'delegated',
    text: '↳ Delegated to Department: Production (Shift Lead)',
    nextScope: 'Department: Production',
    nextOwner: 'Shift Lead',
    delegationNote: 'Verify calibration',
  });
  assert.equal(del.ok, true);
  assert.equal(del.data?.card.id, 'PC-001');

  const done = await adapter.mutateCardWithEvent(adminAuth, {
    workspaceId: 'ws_alpha',
    cardId: 'PC-001',
    idempotencyKey: 'done_op_001',
    eventType: 'completed',
    text: '✓ Marked Done',
    nextStatus: 'Done',
  });
  assert.equal(done.ok, true);
  assert.equal(done.data?.card.id, 'PC-001');
  assert.equal(done.data?.card.status, 'Done');

  const reopen = await adapter.mutateCardWithEvent(adminAuth, {
    workspaceId: 'ws_alpha',
    cardId: 'PC-001',
    idempotencyKey: 'reopen_op_001',
    eventType: 'reopened',
    text: 'Reopened card',
    nextStatus: 'Team action',
  });
  assert.equal(reopen.ok, true);
  assert.equal(reopen.data?.card.id, 'PC-001');
  assert.equal(reopen.data?.card.status, 'Team action');

  const fullHistory = await adapter.listEventsPage(adminAuth, {
    workspaceId: 'ws_alpha',
    cardId: 'PC-001',
    pageSize: 25,
  });
  assert.equal(fullHistory.ok, true);
  assert.equal(fullHistory.data?.totalCount, 129);
  assert.equal(fullHistory.data?.events[24].text, 'Reopened card');
});

test('PCE-7: Security & RBAC — Auditor read-only, rolePreview spoofing ignored, unverified/unauth/cross-unit/cross-workspace fail-closed', async () => {
  const adapter = createStandardFixture([{ by: 'Anna Admin', at: '2027-07-01', text: 'Initial note' }]);

  const auditorWithSpoofedPreview: PulseCardEventAuthContext = {
    uid: 'uid_auditor',
    emailVerified: true,
    rolePreview: 'Administratör', // Spoofed UI preview MUST be completely ignored!
  };

  // Auditor can read history cleanly
  const auditorRead = await adapter.listEventsPage(auditorWithSpoofedPreview, {
    workspaceId: 'ws_alpha',
    cardId: 'PC-001',
  });
  assert.equal(auditorRead.ok, true);
  assert.equal(auditorRead.data?.totalCount, 1);

  // Auditor MUST be denied write even with spoofed rolePreview='Administratör'
  const auditorWrite = await adapter.appendComment(auditorWithSpoofedPreview, {
    workspaceId: 'ws_alpha',
    cardId: 'PC-001',
    text: 'Auditor attempt',
    idempotencyKey: 'auditor_spoof_key',
  });
  assert.equal(auditorWrite.ok, false);
  assert.equal(auditorWrite.errorCode, 'readonly_role_denied');

  // Unauthenticated & emailVerified=false MUST fail closed
  const unauthRead = await adapter.listEventsPage(
    { uid: '', emailVerified: true },
    { workspaceId: 'ws_alpha', cardId: 'PC-001' }
  );
  assert.equal(unauthRead.ok, false);
  assert.equal(unauthRead.errorCode, 'unauthenticated');

  const unverifiedWrite = await adapter.appendComment(
    { uid: 'uid_admin', emailVerified: false },
    { workspaceId: 'ws_alpha', cardId: 'PC-001', text: 'Unverified', idempotencyKey: 'unverified_key_1' }
  );
  assert.equal(unverifiedWrite.ok, false);
  assert.equal(unverifiedWrite.errorCode, 'email_not_verified');

  // Cross-unit: Quality director (even if listed in card.memberUids) CANNOT read or write Production PC-001
  const qualAuth: PulseCardEventAuthContext = { uid: 'uid_qual_lead', emailVerified: true };
  const crossUnitRead = await adapter.listEventsPage(qualAuth, { workspaceId: 'ws_alpha', cardId: 'PC-001' });
  const crossUnitWrite = await adapter.appendComment(qualAuth, {
    workspaceId: 'ws_alpha',
    cardId: 'PC-001',
    text: 'Cross unit attempt',
    idempotencyKey: 'cross_unit_key_1',
  });
  assert.equal(crossUnitRead.ok, false);
  assert.equal(crossUnitRead.errorCode, 'scope_out_of_bounds');
  assert.equal(crossUnitWrite.ok, false);
  assert.equal(crossUnitWrite.errorCode, 'scope_out_of_bounds');

  // Cross-workspace: Beta Admin CANNOT read or write Alpha PC-001
  const betaAuth: PulseCardEventAuthContext = { uid: 'uid_beta_admin', emailVerified: true };
  const crossWsRead = await adapter.listEventsPage(betaAuth, { workspaceId: 'ws_alpha', cardId: 'PC-001' });
  const crossWsWrite = await adapter.appendComment(betaAuth, {
    workspaceId: 'ws_alpha',
    cardId: 'PC-001',
    text: 'Cross tenant write',
    idempotencyKey: 'cross_tenant_key_1',
  });
  assert.equal(crossWsRead.ok, false);
  assert.equal(crossWsRead.errorCode, 'not_workspace_member');
  assert.equal(crossWsWrite.ok, false);
  assert.equal(crossWsWrite.errorCode, 'not_workspace_member');

  // Verify live firestore.rules was NOT modified and draft rules exist with append-only guard
  const liveRules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.ok(liveRules.includes('comments.size() <= 50'), 'Live firestore.rules must remain untouched');
  const draftRules = fs.readFileSync(
    path.resolve(process.cwd(), 'docs/rules-draft/DRAFT_firestore.pulseCardEvents.rules'),
    'utf8'
  );
  assert.ok(draftRules.includes('match /workspaces/{workspaceId}/pulseCards/{cardId}/events/{eventId}'));
  assert.ok(draftRules.includes('allow update: if false;'));
  assert.ok(draftRules.includes('allow delete: if false;'));
});

test('PCE-8: Real UI (PulseCardDetailModal) — latest-25 pagination, Load older, draft preserved + idempotent retry on error, and legacy 40/50 & 50/50 guard', async () => {
  window.localStorage.setItem('safeqms_lang', 'sv');
  const seed = createSeedDataset('ws_alpha', 'uid_admin', 'anna@safeqms.local');
  const card = {
    ...seed.pulseCards[0],
    id: 'PC-001',
    workspaceId: 'ws_alpha',
    scope: 'Department: Production',
  };

  // Part A: Subcollection mode with 60 events + transient failure retry preserving draft & idempotencyKey
  const baseAdapter = createStandardFixture();
  const adminAuth: PulseCardEventAuthContext = { uid: 'uid_admin', emailVerified: true };
  for (let i = 1; i <= 60; i++) {
    await baseAdapter.appendComment(adminAuth, {
      workspaceId: 'ws_alpha',
      cardId: 'PC-001',
      text: `Sub-event #${String(i).padStart(3, '0')}`,
      idempotencyKey: `ui_sub_ev_${String(i).padStart(3, '0')}`,
    });
  }

  let failNextAppend = true;
  const observedIdemKeys: string[] = [];
  const flakyAdapter: PulseCardEventHistoryAdapter = {
    ...baseAdapter,
    async appendComment(auth, params) {
      observedIdemKeys.push(params.idempotencyKey);
      if (failNextAppend) {
        failNextAppend = false;
        return { ok: false, errorCode: 'storage_error' };
      }
      return baseAdapter.appendComment(auth, params);
    },
  };

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(
      <LanguageProvider>
        <PulseCardDetailModal
          card={card}
          readOnly={false}
          kpis={seed.kpis}
          goals={seed.goals}
          initiatives={seed.initiatives}
          projects={seed.projects}
          blockers={seed.blockers}
          tasks={seed.tasks}
          eventHistoryAdapter={flakyAdapter}
          eventHistoryAuth={adminAuth}
          onClose={() => {}}
          onSaveDetails={async () => {}}
          onToggleDone={async () => {}}
          onEscalate={async () => {}}
          onDelegate={async () => {}}
          onAddComment={async () => {}}
          onNavigate={() => {}}
        />
      </LanguageProvider>
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 25));
  });

  // Total count = 60, initial render = latest 25 events, Load older button visible
  assert.equal(container.querySelector('[data-testid="pulse-detail-history-count"]')?.textContent?.trim(), '60');
  assert.equal(container.querySelectorAll('[data-testid^="pulse-detail-event-evt_"]').length, 25);
  const loadOlderBtn = container.querySelector('[data-testid="pulse-detail-load-older"]') as HTMLButtonElement | null;
  assert.ok(loadOlderBtn, 'Load older button must be rendered when >25 events exist');

  // Click Load older -> now 50 events shown
  await act(async () => {
    loadOlderBtn!.click();
    await new Promise((r) => setTimeout(r, 25));
  });
  assert.equal(container.querySelectorAll('[data-testid^="pulse-detail-event-evt_"]').length, 50);

  // Type a draft note and submit -> first attempt fails transiently, draft MUST remain intact!
  const input = container.querySelector('[data-testid="pulse-detail-comment-input"]') as HTMLInputElement;
  const submitBtn = container.querySelector('[data-testid="pulse-detail-comment-submit"]') as HTMLButtonElement;
  await act(async () => {
    setNativeInputValue(input, 'Important shift handover note');
  });
  await act(async () => {
    submitBtn.click();
    await new Promise((r) => setTimeout(r, 25));
  });

  assert.ok(container.querySelector('[data-testid="pulse-detail-comment-error"]'), 'Error banner must appear');
  assert.equal(input.value, 'Important shift handover note', 'Unsaved draft MUST be preserved on failure');

  // Retry submit without retyping -> must reuse the EXACT same idempotencyKey and succeed!
  await act(async () => {
    submitBtn.click();
    await new Promise((r) => setTimeout(r, 25));
  });
  assert.equal(observedIdemKeys.length, 2);
  assert.equal(observedIdemKeys[0], observedIdemKeys[1], 'Retry must reuse the exact same idempotencyKey');
  assert.equal(input.value, '', 'Draft clears only after confirmed save');
  assert.equal(container.querySelector('[data-testid="pulse-detail-history-count"]')?.textContent?.trim(), '61');

  // Part B: Legacy guarded mode — warning at 42/50, cap block at 50/50 preserving draft, Auditor read-only OK
  const card42: PulseCard = { ...card, comments: makeLegacyComments(42, 'WarnNote') };
  await act(async () => {
    root.render(
      <LanguageProvider>
        <PulseCardDetailModal
          card={card42}
          readOnly={false}
          kpis={seed.kpis}
          goals={seed.goals}
          initiatives={seed.initiatives}
          projects={seed.projects}
          blockers={seed.blockers}
          tasks={seed.tasks}
          onClose={() => {}}
          onSaveDetails={async () => {}}
          onToggleDone={async () => {}}
          onEscalate={async () => {}}
          onDelegate={async () => {}}
          onAddComment={async () => {}}
          onNavigate={() => {}}
        />
      </LanguageProvider>
    );
  });
  assert.ok(container.querySelector('[data-testid="pulse-detail-history-cap-warning"]'), '42/50 must show amber warning');

  const card50: PulseCard = { ...card, comments: makeLegacyComments(50, 'FullNote') };
  let onAddCalledAt50 = false;
  await act(async () => {
    root.render(
      <LanguageProvider>
        <PulseCardDetailModal
          card={card50}
          readOnly={false}
          kpis={seed.kpis}
          goals={seed.goals}
          initiatives={seed.initiatives}
          projects={seed.projects}
          blockers={seed.blockers}
          tasks={seed.tasks}
          onClose={() => {}}
          onSaveDetails={async () => {}}
          onToggleDone={async () => {}}
          onEscalate={async () => {}}
          onDelegate={async () => {}}
          onAddComment={async () => {
            onAddCalledAt50 = true;
          }}
          onNavigate={() => {}}
        />
      </LanguageProvider>
    );
  });
  assert.ok(container.querySelector('[data-testid="pulse-detail-history-cap-reached"]'), '50/50 must show non-truncating cap banner');

  const input50 = container.querySelector('[data-testid="pulse-detail-comment-input"]') as HTMLInputElement;
  const submit50 = container.querySelector('[data-testid="pulse-detail-comment-submit"]') as HTMLButtonElement;
  await act(async () => {
    setNativeInputValue(input50, 'Draft that must not be lost at 50/50');
  });
  await act(async () => {
    submit50.click();
  });
  assert.equal(onAddCalledAt50, false, 'Destructive 51st legacy write must be refused');
  assert.equal(input50.value, 'Draft that must not be lost at 50/50', 'Draft must be preserved at 50/50');

  // Auditor at 50/50 still reads history cleanly without error
  await act(async () => {
    root.render(
      <LanguageProvider>
        <PulseCardDetailModal
          card={card50}
          readOnly={true}
          kpis={seed.kpis}
          goals={seed.goals}
          initiatives={seed.initiatives}
          projects={seed.projects}
          blockers={seed.blockers}
          tasks={seed.tasks}
          onClose={() => {}}
          onSaveDetails={async () => {}}
          onToggleDone={async () => {}}
          onEscalate={async () => {}}
          onDelegate={async () => {}}
          onAddComment={async () => {}}
          onNavigate={() => {}}
        />
      </LanguageProvider>
    );
  });
  assert.ok(container.querySelector('[data-testid="pulse-detail-chat-readonly"]'));
  assert.equal(container.querySelector('[data-testid="pulse-detail-history-count"]')?.textContent?.trim(), '50');

  await act(async () => {
    root.unmount();
  });
  container.remove();
});

test('PCE-9: Scope and Role switch re-evaluates and immediately closes an open PulseCardDetailModal that becomes out-of-scope', async () => {
  const uid = 'uid_admin';
  const workspaceId = 'ws_scope_guard';
  window.localStorage.setItem('safeqms_lang', 'sv');
  window.localStorage.removeItem(getDailyBoardViewStorageKey(uid, workspaceId));

  const seed = createSeedDataset(workspaceId, uid, 'admin@safeqms.local');
  const pcProd: PulseCard = {
    ...seed.pulseCards[0],
    id: 'PC-001',
    workspaceId,
    scope: 'Department: Production',
    title: 'Production Card',
  };
  const pcMaint: PulseCard = {
    ...seed.pulseCards[1],
    id: 'PC-002',
    workspaceId,
    scope: 'Department: Maintenance',
    title: 'Maintenance Card',
  };

  let triggerSetScope: ((s: string) => void) | null = null;
  let triggerSetRole: ((r: SafeQmsRole) => void) | null = null;

  const Harness: React.FC = () => {
    const [scope, setScopeState] = useState<string>('Organization');
    const [activeRole, setActiveRole] = useState<SafeQmsRole>('Administratör');
    const [dailyTier, setDailyTier] = useState<'tier1' | 'tier2' | 'tier3'>('tier1');
    const [safetyMonth, setSafetyMonth] = useState<string>('2027-07');

    triggerSetScope = setScopeState;
    triggerSetRole = setActiveRole;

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
      name: 'Scope Guard WS',
      ownerUid: uid,
      memberUids: [uid],
      scope: 'Organization',
      year: '2027',
      packageTier: 'hoshin' as const,
      enabledModules: modules,
    };
    const memberList: WorkspaceMember[] = [
      {
        workspaceId,
        ownerUid: uid,
        memberUids: [uid],
        uid,
        displayName: 'Anna Admin',
        safeqmsRole: activeRole,
        assignedSite: 'Site: Gothenburg Plant',
        assignedDepartment: 'Department: Production',
      },
    ];

    const ctx = {
      user: { uid, email: 'admin@safeqms.local', displayName: 'Anna Admin' },
      authReady: true,
      workspaces: [wsDoc],
      activeWorkspaceId: workspaceId,
      activeWorkspace: wsDoc,
      members: memberList,
      invites: [],
      pendingInvitesForMe: [],
      myRole: activeRole,
      activeRole,
      actualRole: 'Administratör' as SafeQmsRole,
      rolePreview: activeRole === 'Administratör' ? null : activeRole,
      setRolePreview: () => {},
      isActualAdmin: true,
      canEditWorkspace: activeRole !== 'Auditor',
      goals: seed.goals,
      initiatives: seed.initiatives,
      projects: seed.projects,
      tasks: seed.tasks,
      kpis: seed.kpis,
      relations: seed.relations,
      kpiOwners: seed.kpiOwners,
      pulseCards: [pcProd, pcMaint],
      safetyCross: seed.safetyCross,
      blockers: seed.blockers,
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
      navigate: () => {},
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
        kpis: seed.kpis,
        relations: seed.relations,
        kpiOwners: seed.kpiOwners,
        blockers: seed.blockers,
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
      createPulseCard: async () => {},
      savePulseCardDetails: async () => {},
      movePulseCardStatus: async () => {},
      togglePulseCardDone: async () => {},
      escalatePulseCard: async () => {},
      delegatePulseCard: async () => {},
      addPulseCardComment: async () => {},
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

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);

  await act(async () => {
    root.render(<Harness />);
  });

  // 1. Open PC-001 (Department: Production) under Organization scope
  const findCardBtn = (titleText: string) =>
    Array.from(container.querySelectorAll('button')).find((btn) => btn.textContent?.includes(titleText)) || null;

  const openProdBtn = findCardBtn('Production Card');
  assert.ok(openProdBtn, 'PC-001 card button must be visible');
  await act(async () => {
    openProdBtn.click();
  });
  assert.ok(container.querySelector('[data-testid="pulse-card-detail-modal"]'), 'PC-001 modal must open');

  // Switch active scope to Department: Maintenance -> PC-001 modal MUST close immediately!
  await act(async () => {
    triggerSetScope!('Department: Maintenance');
  });
  assert.equal(
    container.querySelector('[data-testid="pulse-card-detail-modal"]'),
    null,
    'Open PC-001 (Production) modal MUST close immediately when scope switches to Maintenance'
  );

  // 2. Switch back to Organization, open PC-002 (Department: Maintenance), then switch activeRole to Department director (assigned to Production)
  await act(async () => {
    triggerSetScope!('Organization');
  });
  const openMaintBtn = findCardBtn('Maintenance Card');
  assert.ok(openMaintBtn, 'PC-002 card button must be visible under Organization');
  await act(async () => {
    openMaintBtn.click();
  });
  assert.ok(container.querySelector('[data-testid="pulse-card-detail-modal"]'), 'PC-002 modal must open');

  await act(async () => {
    triggerSetRole!('Department director');
  });
  assert.equal(
    container.querySelector('[data-testid="pulse-card-detail-modal"]'),
    null,
    'Open PC-002 (Maintenance) modal MUST close immediately when role switches to Production-scoped Department director'
  );

  await act(async () => {
    root.unmount();
  });
  container.remove();
});
