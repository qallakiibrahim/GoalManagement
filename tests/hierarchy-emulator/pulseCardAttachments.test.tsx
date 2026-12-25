import './setupJsdom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { LanguageProvider } from '../../src/context/LanguageContext';
import { WorkspaceContext, type WorkspaceContextValue } from '../../src/context/WorkspaceDataContext';
import { WalkthroughProvider } from '../../src/context/WalkthroughContext';
import { DailyBoardPage, getDailyBoardViewStorageKey } from '../../src/components/pages/DailyBoardPage';
import { createSeedDataset } from '../../src/domain/seedData';
import type { PulseCard, SafeQmsRole } from '../../src/types/safeqms';
import {
  AttachmentAuthContext,
  AttachmentParentCardRef,
  authorizePulseCardAttachmentAccess,
  buildCanonicalAttachmentStorageKey,
  createIndexedDbAttachmentAdapter,
  createInMemoryAttachmentAdapter,
  detectImageMimeFromBytes,
  isCanonicalAttachmentStorageKey,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_CARD,
  PulseCardAttachmentAdapter,
  SYNTHETIC_TEST_IMAGES,
  validatePulseCardAttachmentBytes,
} from '../../src/domain/pulseCardAttachments';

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

function createPilotDailyHarness(options: {
  adapter: PulseCardAttachmentAdapter;
  workspaceId?: string;
  uid?: string;
  activeRole?: SafeQmsRole;
  lang?: 'sv' | 'en';
  initialCards?: PulseCard[];
}) {
  const uid = options.uid || 'uid_pilot_owner';
  const workspaceId = options.workspaceId || 'ws_pilot_alpha';
  const activeRole = options.activeRole || 'General director';
  const seed = createSeedDataset(workspaceId, uid, 'pilot@safeqms.local');
  const calls: Array<{ name: string; args: unknown[] }> = [];

  window.localStorage.setItem('safeqms_lang', options.lang || 'sv');
  window.localStorage.removeItem(getDailyBoardViewStorageKey(uid, workspaceId));

  const Wrapper: React.FC = () => {
    const [pulseCards, setPulseCards] = useState<PulseCard[]>(options.initialCards || seed.pulseCards);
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
      name: 'Pilot Workspace Alpha',
      ownerUid: uid,
      memberUids: [uid, 'uid_pilot_auditor'],
      scope: 'Organization',
      year: '2027',
      packageTier: 'hoshin' as const,
      enabledModules: modules,
    };

    const ctx = {
      user: { uid, email: 'pilot@safeqms.local', displayName: 'Pilot User' },
      authReady: true,
      workspaces: [wsDoc],
      activeWorkspaceId: workspaceId,
      activeWorkspace: wsDoc,
      members: [
        {
          uid,
          workspaceId,
          ownerUid: uid,
          memberUids: [uid, 'uid_pilot_auditor'],
          displayName: 'Pilot User',
          safeqmsRole: activeRole,
          assignedSite: 'Site: Uppsala',
          assignedDepartment: 'Department: Production',
        },
      ],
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
      createPulseCard: async () => {
        calls.push({ name: 'createPulseCard', args: [] });
      },
      savePulseCardDetails: async (cardId: string, patch: unknown) => {
        calls.push({ name: 'savePulseCardDetails', args: [cardId, patch] });
      },
      movePulseCardStatus: async (cardId: string, nextStatus: PulseCard['status']) => {
        calls.push({ name: 'movePulseCardStatus', args: [cardId, nextStatus] });
        setPulseCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, status: nextStatus } : c)));
      },
      togglePulseCardDone: async (cardId: string) => {
        calls.push({ name: 'togglePulseCardDone', args: [cardId] });
        setPulseCards((prev) =>
          prev.map((c) => (c.id === cardId ? { ...c, status: c.status === 'Done' ? 'Team action' : 'Done' } : c))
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
                  blockerId: 'BL-901',
                  comments: [...c.comments, { by: activeRole, at: '2027-07-12', text: '↑ Escalated as BL-901' }],
                }
              : c
          )
        );
      },
      delegatePulseCard: async (cardId: string, targetScope: string, targetOwner: string, note: string) => {
        calls.push({ name: 'delegatePulseCard', args: [cardId, targetScope, targetOwner, note] });
      },
      addPulseCardComment: async (cardId: string, text: string) => {
        calls.push({ name: 'addPulseCardComment', args: [cardId, text] });
      },
      hierarchyData: undefined,
    } as unknown as WorkspaceContextValue;

    return (
      <LanguageProvider>
        <WorkspaceContext.Provider value={ctx}>
          <WalkthroughProvider>
            <DailyBoardPage attachmentAdapter={options.adapter} />
          </WalkthroughProvider>
        </WorkspaceContext.Provider>
      </LanguageProvider>
    );
  };

  return { Wrapper, calls, seed };
}

/**
 * Minimal in-memory IndexedDB shim to verify createIndexedDbAttachmentAdapter's real
 * object-store split (attachment_meta vs attachment_blobs), index lookup, and persistence
 * across separate adapter instances in headless Node tests.
 */
function installFakeIndexedDb() {
  const dbs = new Map<string, Map<string, Map<string, Record<string, unknown>>>>();

  const makeReq = <T,>(resolver: () => T): IDBRequest<T> => {
    const req = {
      result: undefined as unknown as T,
      error: null,
      onsuccess: null as ((ev: Event) => void) | null,
      onerror: null as ((ev: Event) => void) | null,
    } as unknown as IDBRequest<T>;
    queueMicrotask(() => {
      try {
        (req as unknown as { result: T }).result = resolver();
        req.onsuccess?.(new Event('success'));
      } catch (err) {
        (req as unknown as { error: unknown }).error = err;
        req.onerror?.(new Event('error'));
      }
    });
    return req;
  };

  const fakeIdb = {
    open(name: string) {
      const openReq = {
        result: null as unknown as IDBDatabase,
        error: null,
        onupgradeneeded: null as ((ev: Event) => void) | null,
        onsuccess: null as ((ev: Event) => void) | null,
        onerror: null as ((ev: Event) => void) | null,
      };
      queueMicrotask(() => {
        const isNew = !dbs.has(name);
        if (isNew) {
          dbs.set(name, new Map());
        }
        const stores = dbs.get(name)!;
        const dbObj = {
          objectStoreNames: {
            contains: (s: string) => stores.has(s),
          },
          createObjectStore: (s: string) => {
            if (!stores.has(s)) stores.set(s, new Map());
            return { createIndex: () => ({}) };
          },
          transaction: (_storeNames: string | string[]) => {
            const tx = {
              oncomplete: null as ((ev: Event) => void) | null,
              onerror: null as ((ev: Event) => void) | null,
              onabort: null as ((ev: Event) => void) | null,
              objectStore: (storeName: string) => {
                const map = stores.get(storeName)!;
                const keyField = storeName === 'attachment_meta' ? 'attachmentId' : 'storageKey';
                return {
                  put: (val: Record<string, unknown>) =>
                    makeReq(() => {
                      map.set(String(val[keyField]), val);
                      return val[keyField];
                    }),
                  get: (key: string) => makeReq(() => map.get(String(key))),
                  delete: (key: string) =>
                    makeReq(() => {
                      map.delete(String(key));
                      return undefined;
                    }),
                  index: () => ({
                    getAll: ([wsId, cardId]: [string, string]) =>
                      makeReq(() =>
                        Array.from(map.values()).filter(
                          (item) => item.workspaceId === wsId && item.cardId === cardId
                        )
                      ),
                  }),
                };
              },
            };
            setTimeout(() => {
              tx.oncomplete?.(new Event('complete'));
            }, 0);
            return tx;
          },
        } as unknown as IDBDatabase;
        openReq.result = dbObj;
        if (isNew) openReq.onupgradeneeded?.(new Event('upgradeneeded'));
        openReq.onsuccess?.(new Event('success'));
      });
      return openReq;
    },
  };

  return { fakeIdb, dbs };
}

test('PCA-1: Synthetic PNG/JPG/WebP/GIF uploads persist with canonical private keys, unique IDs, SHA-256, and zero base64 in metadata', async () => {
  const adapter = createInMemoryAttachmentAdapter();
  const auth: AttachmentAuthContext = {
    uid: 'uid_pilot_1',
    activeWorkspaceId: 'ws_pilot_alpha',
    activeRole: 'Department director',
    memberWorkspaceIds: ['ws_pilot_alpha'],
    assignedSite: 'Site: Uppsala',
    assignedDepartment: 'Department: Production',
  };
  const card: AttachmentParentCardRef = {
    id: 'PC-PILOT-001',
    workspaceId: 'ws_pilot_alpha',
    scope: 'Department: Production',
    ownerUid: 'uid_pilot_1',
    memberUids: ['uid_pilot_1'],
  };

  const samples = [
    { fileName: 'Line 3 Photo (Final)!.png', declaredMimeType: 'image/png', bytes: SYNTHETIC_TEST_IMAGES.png, ext: 'png' },
    { fileName: 'defect_01.jpeg', declaredMimeType: 'image/jpeg', bytes: SYNTHETIC_TEST_IMAGES.jpeg, ext: 'jpg' },
    { fileName: 'gauge_reading.webp', declaredMimeType: 'image/webp', bytes: SYNTHETIC_TEST_IMAGES.webp, ext: 'webp' },
    { fileName: 'trend_clip.gif', declaredMimeType: 'image/gif', bytes: SYNTHETIC_TEST_IMAGES.gif, ext: 'gif' },
  ];

  const ids = new Set<string>();
  for (const s of samples) {
    const res = await adapter.uploadAttachment(auth, card, s);
    assert.equal(res.ok, true, `Expected upload to succeed for ${s.fileName}`);
    assert.ok(res.data);
    const { meta, blob } = res.data;
    assert.ok(!ids.has(meta.attachmentId), 'Every attachment must get a unique attachmentId');
    ids.add(meta.attachmentId);
    assert.equal(meta.workspaceId, 'ws_pilot_alpha');
    assert.equal(meta.cardId, 'PC-PILOT-001');
    assert.equal(meta.mimeType, s.declaredMimeType);
    assert.equal(meta.sizeBytes, s.bytes.byteLength);
    assert.ok(meta.sha256Hex.length >= 16);
    assert.equal(
      meta.storageKey,
      `workspaces/ws_pilot_alpha/pulseCards/PC-PILOT-001/attachments/${meta.attachmentId}.${s.ext}`
    );
    assert.ok(
      isCanonicalAttachmentStorageKey(meta.storageKey, meta.workspaceId, meta.cardId, meta.attachmentId, meta.mimeType)
    );
    assert.equal(blob.size, s.bytes.byteLength);
    assert.equal(blob.type, s.declaredMimeType);
  }

  // Metadata records must never contain base64, data: URLs, or binary bytes
  const metas = await adapter.inspectMetadataForCard('ws_pilot_alpha', 'PC-PILOT-001');
  assert.equal(metas.length, 4);
  const serializedMeta = JSON.stringify(metas);
  assert.equal(serializedMeta.includes('data:image'), false);
  assert.equal(serializedMeta.includes('base64'), false);
  assert.equal(serializedMeta.includes('http://'), false);
  assert.equal(serializedMeta.includes('https://'), false);
  assert.equal(metas[0].safeFileName, 'Line_3_Photo_Final.png');
  assert.equal(metas[1].safeFileName, 'defect_01.jpg');
});

test('PCA-2: Negative file validation rejects oversized, empty, SVG/HTML/PDF, disguised magic bytes, extension mismatch, path traversal, and card cap', async () => {
  // Magic byte detection checks
  assert.equal(detectImageMimeFromBytes(SYNTHETIC_TEST_IMAGES.png), 'image/png');
  assert.equal(detectImageMimeFromBytes(SYNTHETIC_TEST_IMAGES.jpeg), 'image/jpeg');
  assert.equal(detectImageMimeFromBytes(SYNTHETIC_TEST_IMAGES.webp), 'image/webp');
  assert.equal(detectImageMimeFromBytes(SYNTHETIC_TEST_IMAGES.gif), 'image/gif');
  assert.equal(detectImageMimeFromBytes(new TextEncoder().encode('<svg onload=alert(1)></svg>')), null);

  // Oversized (> 5 MB)
  const oversized = new Uint8Array(MAX_ATTACHMENT_BYTES + 1);
  oversized.set(SYNTHETIC_TEST_IMAGES.png, 0);
  assert.deepEqual(
    validatePulseCardAttachmentBytes({ fileName: 'huge.png', declaredMimeType: 'image/png', bytes: oversized }),
    { ok: false, code: 'file_too_large' }
  );

  // Empty 0-byte file
  assert.deepEqual(
    validatePulseCardAttachmentBytes({ fileName: 'empty.png', declaredMimeType: 'image/png', bytes: new Uint8Array(0) }),
    { ok: false, code: 'empty_file' }
  );

  // Disallowed MIME types (SVG, HTML, PDF)
  assert.deepEqual(
    validatePulseCardAttachmentBytes({
      fileName: 'xss.svg',
      declaredMimeType: 'image/svg+xml',
      bytes: new TextEncoder().encode('<svg></svg>'),
    }),
    { ok: false, code: 'invalid_mime' }
  );
  assert.deepEqual(
    validatePulseCardAttachmentBytes({
      fileName: 'doc.pdf',
      declaredMimeType: 'application/pdf',
      bytes: new TextEncoder().encode('%PDF-1.7'),
    }),
    { ok: false, code: 'invalid_mime' }
  );

  // Disguised SVG/HTML claiming image/png -> signature mismatch!
  assert.deepEqual(
    validatePulseCardAttachmentBytes({
      fileName: 'fake.png',
      declaredMimeType: 'image/png',
      bytes: new TextEncoder().encode('<html><script>alert(1)</script></html>'),
    }),
    { ok: false, code: 'signature_mismatch' }
  );

  // PNG bytes claiming image/jpeg -> signature mismatch!
  assert.deepEqual(
    validatePulseCardAttachmentBytes({
      fileName: 'wrong_mime.jpg',
      declaredMimeType: 'image/jpeg',
      bytes: SYNTHETIC_TEST_IMAGES.png,
    }),
    { ok: false, code: 'signature_mismatch' }
  );

  // Valid PNG bytes + image/png MIME but .jpg extension -> invalid_extension!
  assert.deepEqual(
    validatePulseCardAttachmentBytes({
      fileName: 'mismatch.jpg',
      declaredMimeType: 'image/png',
      bytes: SYNTHETIC_TEST_IMAGES.png,
    }),
    { ok: false, code: 'invalid_extension' }
  );

  // Path traversal & null byte filenames -> invalid_filename!
  for (const badName of ['../../etc/passwd.png', 'dir/photo.png', 'dir\\photo.png', 'evil\x00.png', '']) {
    assert.deepEqual(
      validatePulseCardAttachmentBytes({
        fileName: badName,
        declaredMimeType: 'image/png',
        bytes: SYNTHETIC_TEST_IMAGES.png,
      }),
      { ok: false, code: 'invalid_filename' }
    );
  }

  // Canonical storage key rejects arbitrary path injection
  assert.equal(buildCanonicalAttachmentStorageKey('../ws_b', 'PC-001', 'att_1', 'image/png'), null);
  assert.equal(buildCanonicalAttachmentStorageKey('ws_a', 'PC/001', 'att_1', 'image/png'), null);
  assert.equal(buildCanonicalAttachmentStorageKey('ws_a', 'PC-001', 'att..1', 'image/png'), null);

  // Max attachments per card cap enforced
  const adapter = createInMemoryAttachmentAdapter();
  const auth: AttachmentAuthContext = {
    uid: 'uid_cap',
    activeWorkspaceId: 'ws_cap',
    activeRole: 'Administratör',
  };
  const card: AttachmentParentCardRef = {
    id: 'PC-CAP-1',
    workspaceId: 'ws_cap',
    scope: 'Department: Production',
  };
  for (let i = 0; i < MAX_ATTACHMENTS_PER_CARD; i++) {
    const r = await adapter.uploadAttachment(auth, card, {
      fileName: `img_${i}.png`,
      declaredMimeType: 'image/png',
      bytes: SYNTHETIC_TEST_IMAGES.png,
    });
    assert.equal(r.ok, true);
  }
  const overCap = await adapter.uploadAttachment(auth, card, {
    fileName: 'img_over.png',
    declaredMimeType: 'image/png',
    bytes: SYNTHETIC_TEST_IMAGES.png,
  });
  assert.deepEqual(overCap, { ok: false, errorCode: 'max_attachments_reached' });
});

test('PCA-3: Fail-closed authorization blocks cross-tenant, cross-card, out-of-scope units, non-members, and read-only Auditor writes', async () => {
  const adapter = createInMemoryAttachmentAdapter();

  const alphaProdCard: AttachmentParentCardRef = {
    id: 'PC-PILOT-001',
    workspaceId: 'ws_pilot_alpha',
    scope: 'Department: Production',
    ownerUid: 'uid_alpha_dir',
    memberUids: ['uid_alpha_dir', 'uid_alpha_auditor', 'uid_alpha_basic'],
  };
  const alphaQualityCard: AttachmentParentCardRef = {
    id: 'PC-PILOT-002',
    workspaceId: 'ws_pilot_alpha',
    scope: 'Department: Quality',
    ownerUid: 'uid_alpha_dir',
    memberUids: ['uid_alpha_dir', 'uid_alpha_auditor'],
  };
  const betaProdCard: AttachmentParentCardRef = {
    id: 'PC-PILOT-001', // same card ID in another tenant!
    workspaceId: 'ws_pilot_beta',
    scope: 'Department: Production',
    ownerUid: 'uid_beta_dir',
    memberUids: ['uid_beta_dir'],
  };

  const alphaDirector: AttachmentAuthContext = {
    uid: 'uid_alpha_dir',
    activeWorkspaceId: 'ws_pilot_alpha',
    activeRole: 'Department director',
    memberWorkspaceIds: ['ws_pilot_alpha'],
    assignedSite: 'Site: Uppsala',
    assignedDepartment: 'Department: Production',
  };
  const alphaAuditor: AttachmentAuthContext = {
    uid: 'uid_alpha_auditor',
    activeWorkspaceId: 'ws_pilot_alpha',
    activeRole: 'Auditor',
    memberWorkspaceIds: ['ws_pilot_alpha'],
  };
  const betaDirector: AttachmentAuthContext = {
    uid: 'uid_beta_dir',
    activeWorkspaceId: 'ws_pilot_beta',
    activeRole: 'Administratör',
    memberWorkspaceIds: ['ws_pilot_beta'],
  };
  const outsiderUser: AttachmentAuthContext = {
    uid: 'uid_outsider',
    activeWorkspaceId: 'ws_pilot_alpha',
    activeRole: 'General director',
    memberWorkspaceIds: ['ws_pilot_alpha'],
  };

  // Authorized upload on ws_pilot_alpha / PC-PILOT-001
  const uploaded = await adapter.uploadAttachment(alphaDirector, alphaProdCard, {
    fileName: 'alpha_line1.png',
    declaredMimeType: 'image/png',
    bytes: SYNTHETIC_TEST_IMAGES.png,
  });
  assert.equal(uploaded.ok, true);
  const attId = uploaded.data!.meta.attachmentId;

  // 1. Cross-tenant attack: ws_pilot_beta user targeting alpha card -> cross_tenant_denied
  assert.deepEqual(await adapter.listAttachments(betaDirector, alphaProdCard), {
    ok: false,
    errorCode: 'cross_tenant_denied',
  });
  assert.deepEqual(await adapter.getAttachmentBlob(betaDirector, alphaProdCard, attId), {
    ok: false,
    errorCode: 'cross_tenant_denied',
  });
  assert.deepEqual(await adapter.deleteAttachment(betaDirector, alphaProdCard, attId), {
    ok: false,
    errorCode: 'cross_tenant_denied',
  });

  // 2. Same card ID in ws_pilot_beta sees ZERO attachments from ws_pilot_alpha
  const betaList = await adapter.listAttachments(betaDirector, betaProdCard);
  assert.equal(betaList.ok, true);
  assert.equal(betaList.data?.length, 0, 'Attachments must never leak across workspaces sharing a card ID');
  assert.deepEqual(await adapter.getAttachmentBlob(betaDirector, betaProdCard, attId), {
    ok: false,
    errorCode: 'not_found',
  });

  // 3. Cross-card isolation within same workspace (PC-PILOT-002 cannot read or delete PC-PILOT-001's attachment)
  const alphaAdmin: AttachmentAuthContext = {
    uid: 'uid_alpha_admin',
    activeWorkspaceId: 'ws_pilot_alpha',
    activeRole: 'Administratör',
    memberWorkspaceIds: ['ws_pilot_alpha'],
  };
  const qualityList = await adapter.listAttachments(alphaAdmin, alphaQualityCard);
  assert.equal(qualityList.ok, true);
  assert.equal(qualityList.data?.length, 0);
  assert.deepEqual(await adapter.deleteAttachment(alphaAdmin, alphaQualityCard, attId), {
    ok: false,
    errorCode: 'not_found',
  });

  // 4. Unit scope isolation: Production Department director cannot access Quality card
  assert.deepEqual(authorizePulseCardAttachmentAccess(alphaDirector, alphaQualityCard, 'read'), {
    allowed: false,
    code: 'scope_out_of_bounds',
  });
  assert.deepEqual(
    await adapter.uploadAttachment(alphaDirector, alphaQualityCard, {
      fileName: 'unauth.png',
      declaredMimeType: 'image/png',
      bytes: SYNTHETIC_TEST_IMAGES.png,
    }),
    { ok: false, errorCode: 'scope_out_of_bounds' }
  );

  // Explicit hierarchy allowedScopes isolation (e.g., Site: Lund cannot touch Site: Malmö)
  const lundAuth: AttachmentAuthContext = {
    uid: 'uid_lund',
    activeWorkspaceId: 'ws_pilot_alpha',
    activeRole: 'Department director',
    allowedScopes: ['Site: Lund', 'Department: Lund Assembly'],
  };
  assert.deepEqual(
    authorizePulseCardAttachmentAccess(lundAuth, { id: 'PC-M1', workspaceId: 'ws_pilot_alpha', scope: 'Site: Malmö' }, 'read'),
    { allowed: false, code: 'scope_out_of_bounds' }
  );

  // 5. Non-member cannot read/upload on card with explicit memberUids
  assert.deepEqual(await adapter.listAttachments(outsiderUser, alphaProdCard), {
    ok: false,
    errorCode: 'not_card_member',
  });

  // 6. Read-only Auditor CAN read authorized attachment, DENIED upload and delete
  const auditorRead = await adapter.listAttachments(alphaAuditor, alphaProdCard);
  assert.equal(auditorRead.ok, true);
  assert.equal(auditorRead.data?.length, 1);
  assert.equal(auditorRead.data?.[0].meta.attachmentId, attId);

  assert.deepEqual(
    await adapter.uploadAttachment(alphaAuditor, alphaProdCard, {
      fileName: 'auditor_try.png',
      declaredMimeType: 'image/png',
      bytes: SYNTHETIC_TEST_IMAGES.png,
    }),
    { ok: false, errorCode: 'readonly_role_denied' }
  );
  assert.deepEqual(await adapter.deleteAttachment(alphaAuditor, alphaProdCard, attId), {
    ok: false,
    errorCode: 'readonly_role_denied',
  });
});

test('PCA-4: PulseCardDetailModal saves synthetic images per card, survives close/reopen/escalation/reload, never leaks to other cards, and revokes URLs', async () => {
  const adapter = createInMemoryAttachmentAdapter();
  const createdUrls: string[] = [];
  const revokedUrls: string[] = [];
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  let seq = 0;
  URL.createObjectURL = () => {
    const u = `blob:safeqms-pilot-test-${++seq}`;
    createdUrls.push(u);
    return u;
  };
  URL.revokeObjectURL = (u: string) => {
    revokedUrls.push(u);
  };

  try {
    const first = createPilotDailyHarness({ adapter, activeRole: 'General director', lang: 'sv' });
    const mounted = await mountComponent(React.createElement(first.Wrapper));

    try {
      // Open PC-001
      const openCard = async (id: string) => {
        const btn = Array.from(mounted.container.querySelectorAll('button')).find((b) =>
          b.textContent?.includes(id)
        );
        assert.ok(btn, `Expected card button ${id}`);
        await act(async () => {
          btn.click();
        });
      };

      await openCard('PC-001');
      assert.ok(mounted.container.querySelector('[data-testid="pulse-detail-image-empty"]'));

      // Reject disguised SVG claiming image/png via real UI file input
      const input = mounted.container.querySelector('[data-testid="pulse-detail-image-input"]') as HTMLInputElement;
      const disguised = new File([new TextEncoder().encode('<svg></svg>')], 'fake.png', { type: 'image/png' });
      Object.defineProperty(input, 'files', { value: [disguised], configurable: true });
      await act(async () => {
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));
      });
      assert.ok(mounted.container.querySelector('[data-testid="pulse-detail-image-error"]'));
      assert.equal(createdUrls.length, 0);

      // Upload valid synthetic PNG on PC-001
      const pngFile = new File([SYNTHETIC_TEST_IMAGES.png], 'line3_stop.png', { type: 'image/png' });
      Object.defineProperty(input, 'files', { value: [pngFile], configurable: true });
      await act(async () => {
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));
      });

      const stage = mounted.container.querySelector('[data-testid="pulse-detail-image-stage"]');
      assert.ok(stage, 'Saved PNG should render immediately on PC-001');
      assert.ok(stage.textContent?.includes('line3_stop.png'));
      assert.ok(stage.textContent?.includes('att_'), 'Attachment ID must be shown');
      assert.ok(
        mounted.container.textContent?.includes('lokal pilotlagring'),
        'Must clearly indicate local pilot storage (not production cloud storage)'
      );

      // Upload second valid synthetic WebP on PC-001
      const webpFile = new File([SYNTHETIC_TEST_IMAGES.webp], 'sensor_fix.webp', { type: 'image/webp' });
      Object.defineProperty(input, 'files', { value: [webpFile], configurable: true });
      await act(async () => {
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));
      });
      assert.equal(mounted.container.querySelector('[data-testid="pulse-detail-image-count"]')?.textContent, '2/6');
      assert.ok(mounted.container.querySelector('[data-testid="pulse-detail-image-thumbnails"]'));

      // Zero Firestore/workspace write handlers were invoked for binary image upload
      assert.equal(first.calls.length, 0);

      // Escalate PC-001 (same card ID, adds BL-901) -> images remain attached!
      const escalateBtn = mounted.container.querySelector('[data-testid="pulse-detail-escalate"]') as HTMLButtonElement;
      if (escalateBtn) {
        await act(async () => {
          escalateBtn.click();
        });
      }
      assert.equal(mounted.container.querySelector('[data-testid="pulse-detail-image-count"]')?.textContent, '2/6');

      // Close modal -> revokes active URLs -> reopen PC-001 -> both images still present!
      await act(async () => {
        (mounted.container.querySelector('[data-testid="pulse-detail-close"]') as HTMLButtonElement).click();
      });
      assert.equal(mounted.container.querySelector('[data-testid="pulse-card-detail-modal"]'), null);
      assert.ok(revokedUrls.length >= 2, 'Closing modal must revoke object URLs');

      await openCard('PC-001');
      assert.equal(mounted.container.querySelector('[data-testid="pulse-detail-image-count"]')?.textContent, '2/6');
      assert.ok(mounted.container.querySelector('[data-testid="pulse-detail-image-stage"] img'));

      // Close and open PC-002 -> PC-001 images must NOT leak to PC-002
      await act(async () => {
        (mounted.container.querySelector('[data-testid="pulse-detail-close"]') as HTMLButtonElement).click();
      });
      await openCard('PC-002');
      assert.ok(
        mounted.container.querySelector('[data-testid="pulse-detail-image-empty"]'),
        'PC-002 must NOT show PC-001 attachments'
      );
      assert.equal(mounted.container.querySelector('[data-testid="pulse-detail-image-stage"]'), null);
    } finally {
      await mounted.unmount();
    }

    // Simulated page reload: mount a brand new DailyBoardPage instance sharing the persisted adapter
    const reloaded = createPilotDailyHarness({ adapter, activeRole: 'General director', lang: 'en' });
    const mountedReload = await mountComponent(React.createElement(reloaded.Wrapper));
    try {
      const pc001Btn = Array.from(mountedReload.container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('PC-001')
      );
      await act(async () => {
        pc001Btn!.click();
      });
      assert.equal(
        mountedReload.container.querySelector('[data-testid="pulse-detail-image-count"]')?.textContent,
        '2/6',
        'Saved images must persist across simulated reload'
      );

      // Delete active image -> count drops to 1/6 and persists on reopen
      await act(async () => {
        (mountedReload.container.querySelector('[data-testid="pulse-detail-image-clear"]') as HTMLButtonElement).click();
      });
      assert.equal(
        mountedReload.container.querySelector('[data-testid="pulse-detail-image-count"]')?.textContent,
        '1/6'
      );

      // Close and reopen -> still 1/6
      await act(async () => {
        (mountedReload.container.querySelector('[data-testid="pulse-detail-close"]') as HTMLButtonElement).click();
      });
      await act(async () => {
        pc001Btn!.click();
      });
      assert.equal(
        mountedReload.container.querySelector('[data-testid="pulse-detail-image-count"]')?.textContent,
        '1/6'
      );
    } finally {
      await mountedReload.unmount();
    }

    // Every created object URL was revoked after unmount
    assert.equal(revokedUrls.length, createdUrls.length, 'Every created blob URL must be revoked with zero leaks');
  } finally {
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
  }
});

test('PCA-5: Read-only Auditor can view saved card images in PulseCardDetailModal with zero upload/delete controls', async () => {
  const adapter = createInMemoryAttachmentAdapter();
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;
  let seq = 0;
  URL.createObjectURL = () => `blob:safeqms-auditor-view-${++seq}`;
  URL.revokeObjectURL = () => {};

  try {
    // Seed a saved image on ws_pilot_alpha / PC-001 by authorized owner
    const uploadRes = await adapter.uploadAttachment(
      {
        uid: 'uid_pilot_owner',
        activeWorkspaceId: 'ws_pilot_alpha',
        activeRole: 'General director',
        memberWorkspaceIds: ['ws_pilot_alpha'],
      },
      {
        id: 'PC-001',
        workspaceId: 'ws_pilot_alpha',
        scope: 'Department: Production',
      },
      {
        fileName: 'audit_evidence.jpg',
        declaredMimeType: 'image/jpeg',
        bytes: SYNTHETIC_TEST_IMAGES.jpeg,
      }
    );
    assert.equal(uploadRes.ok, true);

    const auditorHarness = createPilotDailyHarness({
      adapter,
      workspaceId: 'ws_pilot_alpha',
      uid: 'uid_pilot_auditor',
      activeRole: 'Auditor',
      lang: 'sv',
    });
    const mounted = await mountComponent(React.createElement(auditorHarness.Wrapper));
    try {
      const pc001Btn = Array.from(mounted.container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('PC-001')
      );
      await act(async () => {
        pc001Btn!.click();
      });

      assert.ok(
        mounted.container.querySelector('[data-testid="pulse-detail-image-stage"] img'),
        'Auditor should be able to view saved image read-only on authorized card'
      );
      assert.ok(mounted.container.textContent?.includes('audit_evidence.jpg'));
      assert.equal(mounted.container.querySelector('[data-testid="pulse-detail-image-pick"]'), null);
      assert.equal(mounted.container.querySelector('[data-testid="pulse-detail-image-input"]'), null);
      assert.equal(mounted.container.querySelector('[data-testid="pulse-detail-image-clear"]'), null);
      assert.equal(auditorHarness.calls.length, 0);
    } finally {
      await mounted.unmount();
    }
  } finally {
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
  }
});

test('PCA-6: IndexedDB adapter separates metadata & private blobs, persists across instances, isolates tenants, and deletes cleanly', async () => {
  const { fakeIdb, dbs } = installFakeIndexedDb();
  const origIdb = (globalThis as unknown as Record<string, unknown>).indexedDB;
  (globalThis as unknown as Record<string, unknown>).indexedDB = fakeIdb;

  try {
    const dbName = 'safeqms_test_idb_pilot';
    const adapter1 = createIndexedDbAttachmentAdapter(dbName);
    const authA: AttachmentAuthContext = {
      uid: 'uid_idb_1',
      activeWorkspaceId: 'ws_idb_a',
      activeRole: 'Administratör',
    };
    const cardA: AttachmentParentCardRef = {
      id: 'PC-IDB-1',
      workspaceId: 'ws_idb_a',
      scope: 'Department: Production',
    };

    const up = await adapter1.uploadAttachment(authA, cardA, {
      fileName: 'idb_photo.png',
      declaredMimeType: 'image/png',
      bytes: SYNTHETIC_TEST_IMAGES.png,
    });
    assert.equal(up.ok, true);
    assert.equal(up.data?.meta.storageMode, 'local_indexeddb_pilot');
    const attId = up.data!.meta.attachmentId;

    // Verify metadata store has ZERO binary/base64, blob store holds private binary separately
    const rawStores = dbs.get(dbName)!;
    const metaStore = rawStores.get('attachment_meta')!;
    const blobStore = rawStores.get('attachment_blobs')!;
    assert.equal(metaStore.size, 1);
    assert.equal(blobStore.size, 1);
    assert.equal(JSON.stringify(Array.from(metaStore.values())).includes('base64'), false);

    // Brand-new adapter instance against same IndexedDB simulates full page reload
    const adapter2 = createIndexedDbAttachmentAdapter(dbName);
    const listed = await adapter2.listAttachments(authA, cardA);
    assert.equal(listed.ok, true);
    assert.equal(listed.data?.length, 1);
    assert.equal(listed.data?.[0].meta.attachmentId, attId);
    assert.equal(listed.data?.[0].blob.size, SYNTHETIC_TEST_IMAGES.png.byteLength);

    // Cross-workspace cannot read
    const authB: AttachmentAuthContext = {
      uid: 'uid_idb_2',
      activeWorkspaceId: 'ws_idb_b',
      activeRole: 'Administratör',
    };
    assert.deepEqual(await adapter2.listAttachments(authB, cardA), {
      ok: false,
      errorCode: 'cross_tenant_denied',
    });

    // Delete cleans BOTH metadata and binary blob stores
    const del = await adapter2.deleteAttachment(authA, cardA, attId);
    assert.equal(del.ok, true);
    assert.equal(metaStore.size, 0);
    assert.equal(blobStore.size, 0);
  } finally {
    (globalThis as unknown as Record<string, unknown>).indexedDB = origIdb;
  }
});
