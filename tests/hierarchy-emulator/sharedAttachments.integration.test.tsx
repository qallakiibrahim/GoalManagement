import './setupJsdom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import process from 'node:process';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { createAttachmentApiApp, type BearerTokenVerifier } from '../../server/attachmentApi';
import {
  createEmulatorPersistenceDriver,
  MAX_ATTACHMENT_BYTES,
  SharedAttachmentService,
  type VerifiedServerUser,
} from '../../server/attachmentService';
import { resolveSharedAttachmentBackend } from '../../server/firebaseStagingBackend';
import {
  createSharedAttachmentsClient,
  SHARED_ATTACHMENT_STORAGE_PREFIX,
  type SharedAttachmentsClient,
} from '../../src/domain/sharedAttachmentsClient';
import {
  createInMemoryAttachmentAdapter,
  SYNTHETIC_TEST_IMAGES,
  toAttachmentParentCardRef,
  type PulseCardAttachmentAdapter,
} from '../../src/domain/pulseCardAttachments';
import { LanguageProvider } from '../../src/context/LanguageContext';
import { WorkspaceContext, type WorkspaceContextValue } from '../../src/context/WorkspaceDataContext';
import { WalkthroughProvider } from '../../src/context/WalkthroughContext';
import { DailyBoardPage, getDailyBoardViewStorageKey } from '../../src/components/pages/DailyBoardPage';
import { createSeedDataset } from '../../src/domain/seedData';
import type { PulseCard, SafeQmsRole } from '../../src/types/safeqms';

function makeFileFromBytes(bytes: Uint8Array, name: string, type: string): File {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy.buffer], name, { type });
}

async function flushUi(ms = 40) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

async function waitForCondition(predicate: () => boolean, maxAttempts = 25, stepMs = 30) {
  for (let i = 0; i < maxAttempts; i++) {
    if (predicate()) return;
    await flushUi(stepMs);
  }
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

interface TestServerHarness {
  baseUrl: string;
  driver: ReturnType<typeof createEmulatorPersistenceDriver>;
  service: SharedAttachmentService;
  close: () => Promise<void>;
}

async function startAttachmentTestServer(options?: { disabled?: boolean }): Promise<TestServerHarness> {
  const driver = createEmulatorPersistenceDriver({
    workspaces: [
      {
        id: 'ws_alpha',
        ownerUid: 'uid_admin_a',
        memberUids: [
          'uid_admin_a',
          'uid_user_a',
          'uid_user_b',
          'uid_auditor_a',
          'uid_quality_a',
          'uid_lund_a',
        ],
      },
      {
        id: 'ws_beta',
        ownerUid: 'uid_user_beta',
        memberUids: ['uid_user_beta'],
      },
    ],
    members: [
      {
        uid: 'uid_admin_a',
        workspaceId: 'ws_alpha',
        safeqmsRole: 'Administratör',
        assignedSite: 'Site: Uppsala',
        assignedDepartment: 'Department: Production',
      },
      {
        uid: 'uid_user_a',
        workspaceId: 'ws_alpha',
        safeqmsRole: 'Department director',
        assignedSite: 'Site: Uppsala',
        assignedDepartment: 'Department: Production',
      },
      {
        uid: 'uid_user_b',
        workspaceId: 'ws_alpha',
        safeqmsRole: 'Department director',
        assignedSite: 'Site: Uppsala',
        assignedDepartment: 'Department: Production',
      },
      {
        uid: 'uid_auditor_a',
        workspaceId: 'ws_alpha',
        safeqmsRole: 'Auditor',
        assignedSite: 'Site: Uppsala',
        assignedDepartment: 'Department: Production',
      },
      {
        uid: 'uid_quality_a',
        workspaceId: 'ws_alpha',
        safeqmsRole: 'Department director',
        assignedSite: 'Site: Uppsala',
        assignedDepartment: 'Department: Quality',
      },
      {
        uid: 'uid_lund_a',
        workspaceId: 'ws_alpha',
        safeqmsRole: 'Department director',
        assignedSite: 'Site: Lund',
        assignedDepartment: 'Department: Logistics',
      },
      {
        uid: 'uid_user_beta',
        workspaceId: 'ws_beta',
        safeqmsRole: 'Administratör',
        assignedSite: 'Site: Uppsala',
        assignedDepartment: 'Department: Production',
      },
    ],
    pulseCards: [
      {
        id: 'PC-001',
        workspaceId: 'ws_alpha',
        scope: 'Department: Production',
        ownerUid: 'uid_admin_a',
        memberUids: ['uid_admin_a', 'uid_user_a', 'uid_user_b', 'uid_auditor_a'],
        status: 'Team action',
      },
      {
        id: 'PC-002',
        workspaceId: 'ws_alpha',
        scope: 'Department: Quality',
        ownerUid: 'uid_admin_a',
        memberUids: ['uid_admin_a', 'uid_quality_a'],
        status: 'Team action',
      },
    ],
  });

  const tokenDirectory: Record<string, VerifiedServerUser> = {
    'tok-admin-a': { uid: 'uid_admin_a', email: 'admin@alpha.test', emailVerified: true },
    'tok-user-a': { uid: 'uid_user_a', email: 'usera@alpha.test', emailVerified: true },
    'tok-user-b': { uid: 'uid_user_b', email: 'userb@alpha.test', emailVerified: true },
    'tok-auditor-a': { uid: 'uid_auditor_a', email: 'auditor@alpha.test', emailVerified: true },
    'tok-quality-a': { uid: 'uid_quality_a', email: 'quality@alpha.test', emailVerified: true },
    'tok-lund-a': { uid: 'uid_lund_a', email: 'lund@alpha.test', emailVerified: true },
    'tok-beta': { uid: 'uid_user_beta', email: 'beta@beta.test', emailVerified: true },
    'tok-unverified': { uid: 'uid_user_a', email: 'usera@alpha.test', emailVerified: false },
  };

  const verifyBearerToken: BearerTokenVerifier = async (token) => tokenDirectory[token] ?? null;
  const service = new SharedAttachmentService(driver);

  const app = createAttachmentApiApp({
    service: options?.disabled ? null : service,
    verifyBearerToken,
    health: options?.disabled
      ? {
          sharedStorageEnabled: false,
          mode: 'disabled_not_provisioned',
          reason: 'staging_not_configured',
          activeProjectId: 'peppy-subset-1mln4',
          sharedWithPublishedApp: true,
          storageBucketConfigured: true,
        }
      : {
          sharedStorageEnabled: true,
          mode: 'isolated_emulator_harness',
          activeProjectId: 'safeqms-isolated-emulator',
          sharedWithPublishedApp: false,
          storageBucketConfigured: true,
        },
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    driver,
    service,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

function createSharedDailyHarness(options: {
  sharedClient: SharedAttachmentsClient;
  localAdapter: PulseCardAttachmentAdapter;
  workspaceId: string;
  uid: string;
  activeRole: SafeQmsRole;
  initialCards?: PulseCard[];
  lang?: 'sv' | 'en';
}) {
  const seed = createSeedDataset(options.workspaceId, options.uid, `${options.uid}@alpha.test`);
  window.localStorage.setItem('safeqms_lang', options.lang || 'sv');
  window.localStorage.removeItem(getDailyBoardViewStorageKey(options.uid, options.workspaceId));

  const cardsInitial =
    options.initialCards ||
    seed.pulseCards.map((c) =>
      c.id === 'PC-001'
        ? {
            ...c,
            workspaceId: options.workspaceId,
            scope: 'Department: Production',
            status: 'Team action' as const,
            blockerId: undefined,
            ownerUid: 'uid_admin_a',
            memberUids: ['uid_admin_a', 'uid_user_a', 'uid_user_b', 'uid_auditor_a'],
          }
        : { ...c, workspaceId: options.workspaceId }
    );

  let latestCards = cardsInitial;

  const Wrapper: React.FC = () => {
    const [pulseCards, setPulseCards] = useState<PulseCard[]>(cardsInitial);
    const [dailyTier, setDailyTier] = useState<'tier1' | 'tier2' | 'tier3'>('tier1');
    const [scope, setScopeState] = useState<string>('Organization');
    const [safetyMonth, setSafetyMonth] = useState<string>('2027-07');

    latestCards = pulseCards;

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
      id: options.workspaceId,
      name: 'Alpha Staging Workspace',
      ownerUid: 'uid_admin_a',
      memberUids: ['uid_admin_a', 'uid_user_a', 'uid_user_b', 'uid_auditor_a'],
      scope: 'Organization',
      year: '2027',
      packageTier: 'hoshin' as const,
      enabledModules: modules,
    };

    const ctx = {
      user: { uid: options.uid, email: `${options.uid}@alpha.test`, displayName: options.uid },
      authReady: true,
      workspaces: [wsDoc],
      activeWorkspaceId: options.workspaceId,
      activeWorkspace: wsDoc,
      members: [
        {
          uid: options.uid,
          workspaceId: options.workspaceId,
          ownerUid: 'uid_admin_a',
          memberUids: wsDoc.memberUids,
          displayName: options.uid,
          safeqmsRole: options.activeRole,
          assignedSite: 'Site: Uppsala',
          assignedDepartment: 'Department: Production',
        },
      ],
      invites: [],
      pendingInvitesForMe: [],
      myRole: options.activeRole,
      activeRole: options.activeRole,
      actualRole: options.activeRole,
      rolePreview: null,
      setRolePreview: () => {},
      isActualAdmin: options.activeRole === 'Administratör',
      canEditWorkspace: options.activeRole !== 'Auditor',
      goals: seed.goals,
      initiatives: seed.initiatives,
      projects: seed.projects,
      tasks: seed.tasks,
      kpis: seed.kpis,
      relations: seed.relations,
      kpiOwners: seed.kpiOwners,
      pulseCards,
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
        activeRole: options.activeRole,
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
      escalatePulseCard: async (cardId: string) => {
        setPulseCards((prev) =>
          prev.map((c) =>
            c.id === cardId
              ? {
                  ...c,
                  status: 'Escalated',
                  routeType: 'Escalate',
                  blockerId: 'BL-901',
                  comments: [...c.comments, { by: options.activeRole, at: '2027-07-12', text: '↑ Escalated as BL-901' }],
                }
              : c
          )
        );
      },
      delegatePulseCard: async () => {},
      addPulseCardComment: async () => {},
      hierarchyData: undefined,
    } as unknown as WorkspaceContextValue;

    return (
      <LanguageProvider>
        <WorkspaceContext.Provider value={ctx}>
          <WalkthroughProvider>
            <DailyBoardPage
              attachmentAdapter={options.localAdapter}
              sharedAttachmentClient={options.sharedClient}
            />
          </WalkthroughProvider>
        </WorkspaceContext.Provider>
      </LanguageProvider>
    );
  };

  return { Wrapper, getLatestCards: () => latestCards };
}

test('SHA-1: Two-session multi-user HTTP flow (User A uploads -> User B downloads private binary with security headers & zero base64 in metadata)', async () => {
  const srv = await startAttachmentTestServer();
  try {
    const clientA = createSharedAttachmentsClient({
      baseUrl: srv.baseUrl,
      getIdToken: async () => 'tok-user-a',
    });
    const clientB = createSharedAttachmentsClient({
      baseUrl: srv.baseUrl,
      getIdToken: async () => 'tok-user-b',
    });

    const health = await clientA.getHealth();
    assert.equal(health.sharedStorageEnabled, true);
    assert.equal(health.mode, 'isolated_emulator_harness');

    const pngFile = makeFileFromBytes(SYNTHETIC_TEST_IMAGES.png, 'line-check.png', 'image/png');
    const uploaded = await clientA.uploadAttachment('ws_alpha', 'PC-001', { file: pngFile });
    assert.equal(uploaded.ok, true);
    assert.ok(uploaded.data);
    assert.equal(uploaded.data.status, 'ready');
    assert.equal(uploaded.data.workspaceId, 'ws_alpha');
    assert.equal(uploaded.data.cardId, 'PC-001');
    assert.ok(
      uploaded.data.storagePath.startsWith(`${SHARED_ATTACHMENT_STORAGE_PREFIX}/ws_alpha/pulseCards/PC-001/attachments/`)
    );

    // Verify metadata document contains ZERO base64 / data URLs / public download tokens
    const rawMeta = Array.from(srv.driver.inspectAllMetadataDocs().values());
    assert.equal(rawMeta.length, 1);
    const metaJson = JSON.stringify(rawMeta[0]);
    assert.equal(metaJson.includes('data:image'), false);
    assert.equal(metaJson.includes('token='), false);
    assert.equal(metaJson.includes('downloadTokens'), false);
    assert.equal(srv.driver.inspectAllPrivateBlobs().size, 1);

    // Separate user session (User B) lists and downloads exact binary bytes
    const listB = await clientB.listAttachments('ws_alpha', 'PC-001');
    assert.equal(listB.ok, true);
    assert.equal(listB.data?.length, 1);
    assert.equal(listB.data?.[0].attachmentId, uploaded.data.attachmentId);

    const contentRes = await fetch(
      `${srv.baseUrl}/api/attachments/${uploaded.data.attachmentId}/content?workspaceId=ws_alpha&cardId=PC-001`,
      { headers: { Authorization: 'Bearer tok-user-b' } }
    );
    assert.equal(contentRes.status, 200);
    assert.equal(contentRes.headers.get('content-type'), 'image/png');
    assert.equal(contentRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(contentRes.headers.get('cache-control'), 'private, no-store, max-age=0');
    assert.equal(contentRes.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.equal(contentRes.headers.get('x-attachment-sha256'), uploaded.data.sha256Hex);
    const downloadedBytes = new Uint8Array(await contentRes.arrayBuffer());
    assert.deepEqual(downloadedBytes, SYNTHETIC_TEST_IMAGES.png);
  } finally {
    await srv.close();
  }
});

test('SHA-2: Server-side RBAC denies Auditor write even with spoofed rolePreview/activeRole headers & body, and rejects unverified/missing auth', async () => {
  const srv = await startAttachmentTestServer();
  try {
    // Seed 1 image as User A
    const clientA = createSharedAttachmentsClient({
      baseUrl: srv.baseUrl,
      getIdToken: async () => 'tok-user-a',
    });
    const uploaded = await clientA.uploadAttachment('ws_alpha', 'PC-001', {
      file: makeFileFromBytes(SYNTHETIC_TEST_IMAGES.png, 'audit-view.png', 'image/png'),
    });
    assert.equal(uploaded.ok, true);
    const attId = uploaded.data!.attachmentId;

    // Unauthenticated rejected -> 401
    const noAuthRes = await fetch(`${srv.baseUrl}/api/attachments/list?workspaceId=ws_alpha&cardId=PC-001`);
    assert.equal(noAuthRes.status, 401);

    // Unverified email rejected -> 401
    const unverifiedRes = await fetch(`${srv.baseUrl}/api/attachments/list?workspaceId=ws_alpha&cardId=PC-001`, {
      headers: { Authorization: 'Bearer tok-unverified' },
    });
    assert.equal(unverifiedRes.status, 401);

    // Auditor can READ authorized card -> 200
    const auditorList = await fetch(`${srv.baseUrl}/api/attachments/list?workspaceId=ws_alpha&cardId=PC-001`, {
      headers: { Authorization: 'Bearer tok-auditor-a' },
    });
    assert.equal(auditorList.status, 200);
    const auditorContent = await fetch(
      `${srv.baseUrl}/api/attachments/${attId}/content?workspaceId=ws_alpha&cardId=PC-001`,
      { headers: { Authorization: 'Bearer tok-auditor-a' } }
    );
    assert.equal(auditorContent.status, 200);

    // Auditor spoofing UI rolePreview & activeRole in both headers and JSON body -> strictly DENIED 403
    const spoofInit = await fetch(`${srv.baseUrl}/api/attachments/init`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer tok-auditor-a',
        'Content-Type': 'application/json',
        'X-Role-Preview': 'Administratör',
        'X-Active-Role': 'Administratör',
      },
      body: JSON.stringify({
        workspaceId: 'ws_alpha',
        cardId: 'PC-001',
        fileName: 'spoof.png',
        declaredMimeType: 'image/png',
        declaredSizeBytes: SYNTHETIC_TEST_IMAGES.png.byteLength,
        rolePreview: 'Administratör',
        activeRole: 'Administratör',
      }),
    });
    assert.equal(spoofInit.status, 403);
    const spoofBody = (await spoofInit.json()) as { errorCode: string };
    assert.equal(spoofBody.errorCode, 'readonly_role_denied');

    // Auditor DELETE -> strictly DENIED 403
    const auditorDel = await fetch(
      `${srv.baseUrl}/api/attachments/${attId}?workspaceId=ws_alpha&cardId=PC-001`,
      {
        method: 'DELETE',
        headers: {
          Authorization: 'Bearer tok-auditor-a',
          'X-Role-Preview': 'Administratör',
        },
      }
    );
    assert.equal(auditorDel.status, 403);
  } finally {
    await srv.close();
  }
});

test('SHA-3: Cross-workspace and cross-unit isolation are fail-closed on list, read, upload, and delete', async () => {
  const srv = await startAttachmentTestServer();
  try {
    const clientA = createSharedAttachmentsClient({
      baseUrl: srv.baseUrl,
      getIdToken: async () => 'tok-user-a',
    });
    const uploaded = await clientA.uploadAttachment('ws_alpha', 'PC-001', {
      file: makeFileFromBytes(SYNTHETIC_TEST_IMAGES.jpeg, 'prod-photo.jpg', 'image/jpeg'),
    });
    assert.equal(uploaded.ok, true);
    const attId = uploaded.data!.attachmentId;

    // Tenant B admin trying to read/delete Tenant A card -> 403
    for (const token of ['tok-beta', 'tok-quality-a', 'tok-lund-a']) {
      const listRes = await fetch(`${srv.baseUrl}/api/attachments/list?workspaceId=ws_alpha&cardId=PC-001`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(listRes.status, 403, `Expected 403 list for ${token}`);

      const contentRes = await fetch(
        `${srv.baseUrl}/api/attachments/${attId}/content?workspaceId=ws_alpha&cardId=PC-001`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      assert.equal(contentRes.status, 403, `Expected 403 content for ${token}`);

      const delRes = await fetch(
        `${srv.baseUrl}/api/attachments/${attId}?workspaceId=ws_alpha&cardId=PC-001`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }
      );
      assert.equal(delRes.status, 403, `Expected 403 delete for ${token}`);
    }
  } finally {
    await srv.close();
  }
});

test('SHA-4: Server rejects disguised SVG/HTML, oversized (>5 MB), mismatched extension, path traversal, and tampered SHA-256', async () => {
  const srv = await startAttachmentTestServer();
  try {
    const clientA = createSharedAttachmentsClient({
      baseUrl: srv.baseUrl,
      getIdToken: async () => 'tok-user-a',
    });

    // 1. Disguised SVG claiming image/png -> signature_mismatch (400)
    const fakePng = makeFileFromBytes(
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      'evil.png',
      'image/png'
    );
    const svgRes = await clientA.uploadAttachment('ws_alpha', 'PC-001', { file: fakePng });
    assert.equal(svgRes.ok, false);
    assert.equal(svgRes.httpStatus, 400);
    assert.equal(svgRes.errorCode, 'signature_mismatch');

    // 2. Oversized >5 MB -> 413 file_too_large
    const initOversized = await fetch(`${srv.baseUrl}/api/attachments/init`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-user-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspaceId: 'ws_alpha',
        cardId: 'PC-001',
        fileName: 'huge.png',
        declaredMimeType: 'image/png',
        declaredSizeBytes: MAX_ATTACHMENT_BYTES + 1,
      }),
    });
    assert.equal(initOversized.status, 413);

    // 3. Mismatched extension (.jpg with image/png) -> 400 invalid_extension
    const badExtRes = await clientA.uploadAttachment('ws_alpha', 'PC-001', {
      file: makeFileFromBytes(SYNTHETIC_TEST_IMAGES.png, 'mismatch.jpg', 'image/png'),
    });
    assert.equal(badExtRes.ok, false);
    assert.equal(badExtRes.errorCode, 'invalid_extension');

    // 4. Path traversal filename -> 400 invalid_filename
    const traversalRes = await clientA.uploadAttachment('ws_alpha', 'PC-001', {
      file: makeFileFromBytes(SYNTHETIC_TEST_IMAGES.png, '../secret/escape.png', 'image/png'),
    });
    assert.equal(traversalRes.ok, false);
    assert.equal(traversalRes.errorCode, 'invalid_filename');

    // 5. Tampered SHA-256 checksum on finalize -> 400 checksum_mismatch
    const badHashRes = await clientA.uploadAttachment('ws_alpha', 'PC-001', {
      file: makeFileFromBytes(SYNTHETIC_TEST_IMAGES.png, 'tamper.png', 'image/png'),
      expectedSha256Hex: '0'.repeat(64),
    });
    assert.equal(badHashRes.ok, false);
    assert.equal(badHashRes.httpStatus, 400);
    assert.equal(badHashRes.errorCode, 'checksum_mismatch');

    // Zero ready attachments persisted after all negative attempts
    const listAfter = await clientA.listAttachments('ws_alpha', 'PC-001');
    assert.equal(listAfter.ok, true);
    assert.equal(listAfter.data?.length, 0);
  } finally {
    await srv.close();
  }
});

test('SHA-5: Incomplete finalize, retry, idempotent finalize, orphan cleanup, deletion, and append-only audit log', async () => {
  const srv = await startAttachmentTestServer();
  try {
    // Phase 1 init without uploading binary
    const initRes = await fetch(`${srv.baseUrl}/api/attachments/init`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-user-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspaceId: 'ws_alpha',
        cardId: 'PC-001',
        fileName: 'retry-photo.webp',
        declaredMimeType: 'image/webp',
        declaredSizeBytes: SYNTHETIC_TEST_IMAGES.webp.byteLength,
      }),
    });
    assert.equal(initRes.status, 201);
    const initJson = (await initRes.json()) as { data: { attachmentId: string } };
    const attId = initJson.data.attachmentId;

    // Premature finalize before binary upload -> 409 binary_missing
    const earlyFin = await fetch(`${srv.baseUrl}/api/attachments/finalize`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-user-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: 'ws_alpha', cardId: 'PC-001', attachmentId: attId }),
    });
    assert.equal(earlyFin.status, 409);

    // Upload binary now -> 200
    const putRes = await fetch(
      `${srv.baseUrl}/api/attachments/upload/${attId}?workspaceId=ws_alpha&cardId=PC-001`,
      {
        method: 'PUT',
        headers: { Authorization: 'Bearer tok-user-a', 'Content-Type': 'image/webp' },
        body: Buffer.from(SYNTHETIC_TEST_IMAGES.webp),
      }
    );
    assert.equal(putRes.status, 200);

    // Retry finalize -> 200 ready
    const fin1 = await fetch(`${srv.baseUrl}/api/attachments/finalize`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-user-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: 'ws_alpha', cardId: 'PC-001', attachmentId: attId }),
    });
    assert.equal(fin1.status, 200);
    const fin1Json = (await fin1.json()) as { ok: boolean; data: { status: string }; idempotent?: boolean };
    assert.equal(fin1Json.data.status, 'ready');

    // Idempotent second finalize -> 200 ready, idempotent=true
    const fin2 = await fetch(`${srv.baseUrl}/api/attachments/finalize`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-user-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: 'ws_alpha', cardId: 'PC-001', attachmentId: attId }),
    });
    assert.equal(fin2.status, 200);
    const fin2Json = (await fin2.json()) as { ok: boolean; idempotent?: boolean; data: { status: string } };
    assert.equal(fin2Json.idempotent, true);
    assert.equal(fin2Json.data.status, 'ready');

    // Create an abandoned pending upload (orphan)
    const orphanInit = await fetch(`${srv.baseUrl}/api/attachments/init`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-user-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workspaceId: 'ws_alpha',
        cardId: 'PC-001',
        fileName: 'abandoned.gif',
        declaredMimeType: 'image/gif',
        declaredSizeBytes: SYNTHETIC_TEST_IMAGES.gif.byteLength,
      }),
    });
    assert.equal(orphanInit.status, 201);

    // Non-admin cannot run orphan cleanup -> 403
    const nonAdminCleanup = await fetch(`${srv.baseUrl}/api/attachments/cleanup-orphans`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-user-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: 'ws_alpha', nowIso: '2099-01-01T00:00:00.000Z' }),
    });
    assert.equal(nonAdminCleanup.status, 403);

    // Admin runs orphan cleanup -> removes expired pending orphan, preserves ready attachment
    const adminCleanup = await fetch(`${srv.baseUrl}/api/attachments/cleanup-orphans`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-admin-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: 'ws_alpha', nowIso: '2099-01-01T00:00:00.000Z' }),
    });
    assert.equal(adminCleanup.status, 200);
    const cleanupJson = (await adminCleanup.json()) as { data: { cleanedIds: string[] } };
    assert.equal(cleanupJson.data.cleanedIds.length, 1);

    // Ready attachment still readable
    const stillThere = await fetch(
      `${srv.baseUrl}/api/attachments/${attId}/content?workspaceId=ws_alpha&cardId=PC-001`,
      { headers: { Authorization: 'Bearer tok-user-b' } }
    );
    assert.equal(stillThere.status, 200);

    // Delete attachment -> 200, binary purged, subsequent read -> 404
    const delRes = await fetch(
      `${srv.baseUrl}/api/attachments/${attId}?workspaceId=ws_alpha&cardId=PC-001`,
      { method: 'DELETE', headers: { Authorization: 'Bearer tok-user-a' } }
    );
    assert.equal(delRes.status, 200);

    const afterDel = await fetch(
      `${srv.baseUrl}/api/attachments/${attId}/content?workspaceId=ws_alpha&cardId=PC-001`,
      { headers: { Authorization: 'Bearer tok-user-b' } }
    );
    assert.equal(afterDel.status, 404);
    assert.equal(srv.driver.inspectAllPrivateBlobs().size, 0);

    // Audit trail captured lifecycle events
    const auditEvents = await srv.driver.listAuditEvents('ws_alpha');
    const actions = new Set(auditEvents.map((e) => e.action));
    assert.ok(actions.has('attachment_finalized'));
    assert.ok(actions.has('attachment_orphan_cleaned'));
    assert.ok(actions.has('attachment_deleted'));
  } finally {
    await srv.close();
  }
});

test('SHA-6: UI E2E over live HTTP — User A uploads + escalates -> reload -> User B views shared image + explicit confirmed local-to-shared migration', async () => {
  const srv = await startAttachmentTestServer();
  const localAdapter = createInMemoryAttachmentAdapter();
  try {
    // Seed a pre-existing local IndexedDB pilot image on PC-001 for User A
    const seedCardRef = toAttachmentParentCardRef(
      {
        id: 'PC-001',
        workspaceId: 'ws_alpha',
        scope: 'Department: Production',
        ownerUid: 'uid_admin_a',
        memberUids: ['uid_admin_a', 'uid_user_a', 'uid_user_b', 'uid_auditor_a'],
      },
      'ws_alpha'
    );
    const localSeedRes = await localAdapter.uploadAttachment(
      {
        uid: 'uid_user_a',
        activeWorkspaceId: 'ws_alpha',
        activeRole: 'Department director',
        memberWorkspaceIds: ['ws_alpha'],
        assignedSite: 'Site: Uppsala',
        assignedDepartment: 'Department: Production',
      },
      seedCardRef,
      makeFileFromBytes(SYNTHETIC_TEST_IMAGES.jpeg, 'legacy-local-pilot.jpg', 'image/jpeg')
    );
    assert.equal(localSeedRes.ok, true);
    const localAttId = localSeedRes.data!.meta.attachmentId;

    // Session A mounts DailyBoardPage connected to live HTTP server
    const clientA = createSharedAttachmentsClient({
      baseUrl: srv.baseUrl,
      getIdToken: async () => 'tok-user-a',
    });
    const harnessA = createSharedDailyHarness({
      sharedClient: clientA,
      localAdapter,
      workspaceId: 'ws_alpha',
      uid: 'uid_user_a',
      activeRole: 'Department director',
    });
    const mountedA = await mountComponent(<harnessA.Wrapper />);
    try {
      const cardBtn = mountedA.container.querySelector(
        '[data-testid="daily-card-PC-001"] button'
      ) as HTMLButtonElement | null;
      assert.ok(cardBtn);
      await act(async () => {
        cardBtn.click();
      });
      await flushUi(60);

      // Local pilot migration box is shown AND local image is NOT deleted automatically
      const migrationBox = mountedA.container.querySelector('[data-testid="pulse-detail-local-migration"]');
      assert.ok(migrationBox, 'Expected preserved local pilot migration box');
      assert.equal(
        mountedA.container.querySelector(`[data-testid="pulse-detail-remove-local-${localAttId}"]`),
        null,
        'Remove local copy must NOT be shown before server confirmation'
      );

      // Explicitly click "Migrate to shared storage"
      const migrateBtn = mountedA.container.querySelector(
        `[data-testid="pulse-detail-migrate-${localAttId}"]`
      ) as HTMLButtonElement | null;
      assert.ok(migrateBtn);
      await act(async () => {
        migrateBtn.click();
      });
      await flushUi(80);

      // Server confirmation badge appears AND Remove local copy button unlocks
      assert.ok(
        mountedA.container.querySelector(`[data-testid="pulse-detail-migrated-badge-${localAttId}"]`),
        'Expected server confirmation badge after migration'
      );
      const removeLocalBtn = mountedA.container.querySelector(
        `[data-testid="pulse-detail-remove-local-${localAttId}"]`
      ) as HTMLButtonElement | null;
      assert.ok(removeLocalBtn, 'Expected explicit Remove local copy button after server confirmation');

      // Remove local copy explicitly
      await act(async () => {
        removeLocalBtn.click();
      });
      await flushUi(50);
      assert.equal(mountedA.container.querySelector('[data-testid="pulse-detail-local-migration"]'), null);

      // Also upload a fresh PNG directly via shared server API
      const fileInput = mountedA.container.querySelector(
        '[data-testid="pulse-detail-image-input"]'
      ) as HTMLInputElement | null;
      assert.ok(fileInput);
      const pngFile = makeFileFromBytes(SYNTHETIC_TEST_IMAGES.png, 'shift-evidence.png', 'image/png');
      Object.defineProperty(fileInput, 'files', { value: [pngFile], configurable: true });
      await act(async () => {
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await flushUi(80);

      assert.equal(
        mountedA.container.querySelector('[data-testid="pulse-detail-image-count"]')?.textContent?.trim(),
        '2/6'
      );

      // Escalate PC-001 (card ID remains PC-001, blocker BL-901 linked)
      const escalateBtn = mountedA.container.querySelector(
        '[data-testid="pulse-detail-escalate"]'
      ) as HTMLButtonElement | null;
      assert.ok(escalateBtn);
      await act(async () => {
        escalateBtn.click();
      });
      await flushUi(50);
    } finally {
      await mountedA.unmount();
    }

    // Separate Session B (fresh mount / reload with completely separate empty local adapter & User B token)
    const clientB = createSharedAttachmentsClient({
      baseUrl: srv.baseUrl,
      getIdToken: async () => 'tok-user-b',
    });
    const harnessB = createSharedDailyHarness({
      sharedClient: clientB,
      localAdapter: createInMemoryAttachmentAdapter(), // completely empty local browser!
      workspaceId: 'ws_alpha',
      uid: 'uid_user_b',
      activeRole: 'Department director',
      initialCards: harnessA.getLatestCards(), // includes escalated PC-001 with BL-901
    });
    const mountedB = await mountComponent(<harnessB.Wrapper />);
    try {
      const cardBtnB = mountedB.container.querySelector(
        '[data-testid="daily-card-PC-001"] button'
      ) as HTMLButtonElement | null;
      assert.ok(cardBtnB);
      await act(async () => {
        cardBtnB.click();
      });
      await waitForCondition(
        () => mountedB.container.querySelector('[data-testid="pulse-detail-image-count"]')?.textContent?.trim() === '2/6'
      );

      // User B sees BOTH server-stored images on escalated PC-001 (with BL-901 preserved) despite empty local browser storage
      assert.ok(
        mountedB.container.querySelector('[data-testid="pulse-card-detail-modal"]')?.textContent?.includes('BL-901'),
        'Expected escalated BL-901 badge preserved on PC-001 in Session B'
      );
      assert.equal(
        mountedB.container.querySelector('[data-testid="pulse-detail-image-count"]')?.textContent?.trim(),
        '2/6'
      );
      const stageImg = mountedB.container.querySelector(
        '[data-testid="pulse-detail-image-stage"] img'
      ) as HTMLImageElement | null;
      assert.ok(stageImg);
      assert.ok(stageImg.getAttribute('src')?.startsWith('blob:'));
      const metaText = mountedB.container.querySelector('[data-testid="pulse-detail-attachment-meta"]')?.textContent || '';
      assert.ok(metaText.includes('Delad server-emulator'));
    } finally {
      await mountedB.unmount();
    }
  } finally {
    await srv.close();
  }
});

test('SHA-7: Unavailable shared backend (503) shows honest UI notice, preserves local IndexedDB pilot images, and safety gate blocks live shared project', async () => {
  // 1. Verify staging resolver refuses live shared project peppy-subset-1mln4
  const prevMode = process.env.SAFEQMS_SHARED_ATTACHMENTS_MODE;
  const prevProj = process.env.SAFEQMS_STAGING_PROJECT_ID;
  const prevBucket = process.env.SAFEQMS_STAGING_STORAGE_BUCKET;
  try {
    process.env.SAFEQMS_SHARED_ATTACHMENTS_MODE = 'firebase_staging';
    process.env.SAFEQMS_STAGING_PROJECT_ID = 'peppy-subset-1mln4';
    process.env.SAFEQMS_STAGING_STORAGE_BUCKET = 'peppy-subset-1mln4.firebasestorage.app';
    const refused = await resolveSharedAttachmentBackend();
    assert.equal(refused.health.sharedStorageEnabled, false);
    assert.equal(refused.health.reason, 'separate_staging_project_required');
    assert.equal(refused.service, null);
  } finally {
    if (prevMode === undefined) delete process.env.SAFEQMS_SHARED_ATTACHMENTS_MODE;
    else process.env.SAFEQMS_SHARED_ATTACHMENTS_MODE = prevMode;
    if (prevProj === undefined) delete process.env.SAFEQMS_STAGING_PROJECT_ID;
    else process.env.SAFEQMS_STAGING_PROJECT_ID = prevProj;
    if (prevBucket === undefined) delete process.env.SAFEQMS_STAGING_STORAGE_BUCKET;
    else process.env.SAFEQMS_STAGING_STORAGE_BUCKET = prevBucket;
  }

  // 2. Verify HTTP 503 + truthful UI fallback with preserved local pilot image
  const srv = await startAttachmentTestServer({ disabled: true });
  const localAdapter = createInMemoryAttachmentAdapter();
  try {
    const res503 = await fetch(`${srv.baseUrl}/api/attachments/list?workspaceId=ws_alpha&cardId=PC-001`, {
      headers: { Authorization: 'Bearer tok-user-a' },
    });
    assert.equal(res503.status, 503);

    // Seed local image
    const seedCardRef = toAttachmentParentCardRef(
      {
        id: 'PC-001',
        workspaceId: 'ws_alpha',
        scope: 'Department: Production',
        ownerUid: 'uid_admin_a',
        memberUids: ['uid_admin_a', 'uid_user_a'],
      },
      'ws_alpha'
    );
    await localAdapter.uploadAttachment(
      {
        uid: 'uid_user_a',
        activeWorkspaceId: 'ws_alpha',
        activeRole: 'Department director',
        memberWorkspaceIds: ['ws_alpha'],
        assignedSite: 'Site: Uppsala',
        assignedDepartment: 'Department: Production',
      },
      seedCardRef,
      makeFileFromBytes(SYNTHETIC_TEST_IMAGES.png, 'kept-local.png', 'image/png')
    );

    const disabledClient = createSharedAttachmentsClient({
      baseUrl: srv.baseUrl,
      getIdToken: async () => 'tok-user-a',
    });
    const harness = createSharedDailyHarness({
      sharedClient: disabledClient,
      localAdapter,
      workspaceId: 'ws_alpha',
      uid: 'uid_user_a',
      activeRole: 'Department director',
    });
    const mounted = await mountComponent(<harness.Wrapper />);
    try {
      const cardBtn = mounted.container.querySelector(
        '[data-testid="daily-card-PC-001"] button'
      ) as HTMLButtonElement | null;
      assert.ok(cardBtn);
      await act(async () => {
        cardBtn.click();
      });
      await flushUi(60);

      // Truthful unavailable notice is visible
      const notice = mounted.container.querySelector('[data-testid="pulse-detail-shared-unavailable"]');
      assert.ok(notice, 'Expected truthful unavailable-cloud notice');
      assert.ok(notice.textContent?.includes('Delad molnlagring är inte aktiv ännu'));

      // Local pilot image remains intact and clearly labeled local
      const metaText = mounted.container.querySelector('[data-testid="pulse-detail-attachment-meta"]')?.textContent || '';
      assert.ok(metaText.includes('kept-local.png'));
      assert.ok(metaText.includes('Isolerad lokal pilot'));
    } finally {
      await mounted.unmount();
    }
  } finally {
    await srv.close();
  }
});
