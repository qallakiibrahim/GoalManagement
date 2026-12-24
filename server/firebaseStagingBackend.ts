import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { AttachmentApiHealthInfo, BearerTokenVerifier } from './attachmentApi';
import {
  ServerAttachmentPersistenceDriver,
  ServerMemberRecord,
  ServerPulseCardRecord,
  ServerWorkspaceRecord,
  SharedAttachmentAuditEvent,
  SharedAttachmentMetadata,
  SharedAttachmentService,
  StoredPrivateBinary,
} from './attachmentService';

interface AppletFirebaseConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
}

function readAppletFirebaseConfig(): AppletFirebaseConfig {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    return JSON.parse(raw) as AppletFirebaseConfig;
  } catch {
    return {};
  }
}

export interface ResolvedStagingBackend {
  health: AttachmentApiHealthInfo;
  service: SharedAttachmentService | null;
  verifyBearerToken: BearerTokenVerifier;
}

/**
 * Resolves the server-side shared attachment backend configuration strictly from environment variables.
 *
 * SAFETY GATE:
 * - AI Studio preview shares `firebase-applet-config.json` (`peppy-subset-1mln4`) with the published
 *   Vercel app and runs on Starter Tier without owner-granted Admin IAM.
 * - Therefore, shared cloud storage stays FAIL-CLOSED (`disabled_not_provisioned`) until a SEPARATE,
 *   user-owned staging Firebase project & private Storage bucket are explicitly configured via env vars:
 *     - SAFEQMS_SHARED_ATTACHMENTS_MODE=firebase_staging
 *     - SAFEQMS_STAGING_PROJECT_ID=<separate-staging-project-id> (must differ from live project)
 *     - SAFEQMS_STAGING_FIRESTORE_DATABASE_ID=<staging-db-id> (defaults to '(default)')
 *     - SAFEQMS_STAGING_STORAGE_BUCKET=<private-staging-bucket>
 *   and `firebase-admin` is installed with ADC + least-privilege IAM roles (`roles/datastore.user`,
 *   `roles/storage.objectAdmin` scoped to the staging bucket).
 */
export async function resolveSharedAttachmentBackend(): Promise<ResolvedStagingBackend> {
  const appletCfg = readAppletFirebaseConfig();
  const liveProjectId = appletCfg.projectId || 'unconfigured';
  const modeEnv = (process.env.SAFEQMS_SHARED_ATTACHMENTS_MODE || '').trim();
  const stagingProjectId = (process.env.SAFEQMS_STAGING_PROJECT_ID || '').trim();
  const stagingDbId = (process.env.SAFEQMS_STAGING_FIRESTORE_DATABASE_ID || '(default)').trim();
  const stagingBucket = (process.env.SAFEQMS_STAGING_STORAGE_BUCKET || '').trim();

  const rejectToken: BearerTokenVerifier = async () => null;

  if (modeEnv !== 'firebase_staging') {
    return {
      health: {
        sharedStorageEnabled: false,
        mode: 'disabled_not_provisioned',
        reason: 'staging_not_configured',
        activeProjectId: liveProjectId,
        sharedWithPublishedApp: true,
        storageBucketConfigured: Boolean(appletCfg.storageBucket),
      },
      service: null,
      verifyBearerToken: rejectToken,
    };
  }

  // Hard guard: never mutate the live shared Vercel/Starter Tier project from preview
  if (!stagingProjectId || !stagingBucket || stagingProjectId === liveProjectId) {
    return {
      health: {
        sharedStorageEnabled: false,
        mode: 'disabled_not_provisioned',
        reason: 'separate_staging_project_required',
        activeProjectId: liveProjectId,
        sharedWithPublishedApp: true,
        storageBucketConfigured: Boolean(stagingBucket),
      },
      service: null,
      verifyBearerToken: rejectToken,
    };
  }

  // Dynamically load firebase-admin only when separate user-owned staging is explicitly configured
  try {
    const loadOptional = (specifier: string): Promise<Record<string, any>> =>
      import(/* @vite-ignore */ specifier) as Promise<Record<string, any>>;

    const adminAppMod = await loadOptional('firebase-admin/app');
    const adminAuthMod = await loadOptional('firebase-admin/auth');
    const adminFsMod = await loadOptional('firebase-admin/firestore');
    const adminStorageMod = await loadOptional('firebase-admin/storage');

    const app = adminAppMod.getApps().length
      ? adminAppMod.getApp()
      : adminAppMod.initializeApp({
          projectId: stagingProjectId,
          storageBucket: stagingBucket,
        });

    const auth = adminAuthMod.getAuth(app);
    const db =
      stagingDbId && stagingDbId !== '(default)'
        ? adminFsMod.getFirestore(app, stagingDbId)
        : adminFsMod.getFirestore(app);
    const bucket = adminStorageMod.getStorage(app).bucket(stagingBucket);

    const driver = createFirebaseStagingDriver(db, bucket);
    const service = new SharedAttachmentService(driver);

    const verifyBearerToken: BearerTokenVerifier = async (token: string) => {
      const decoded = await auth.verifyIdToken(token);
      return {
        uid: decoded.uid,
        email: decoded.email,
        emailVerified: decoded.email_verified === true,
      };
    };

    return {
      health: {
        sharedStorageEnabled: true,
        mode: 'firebase_staging_cloud',
        activeProjectId: stagingProjectId,
        sharedWithPublishedApp: false,
        storageBucketConfigured: true,
      },
      service,
      verifyBearerToken,
    };
  } catch {
    return {
      health: {
        sharedStorageEnabled: false,
        mode: 'disabled_not_provisioned',
        reason: 'firebase_admin_not_installed_or_iam_unavailable',
        activeProjectId: stagingProjectId,
        sharedWithPublishedApp: false,
        storageBucketConfigured: Boolean(stagingBucket),
      },
      service: null,
      verifyBearerToken: rejectToken,
    };
  }
}

/**
 * Production/Staging Firebase Admin Persistence Driver.
 * Writes ONLY metadata to Firestore subcollection:
 *   /workspaces/{workspaceId}/pulseCards/{cardId}/attachments/{attachmentId}
 * and private binary bytes strictly to Cloud Storage under:
 *   workspaces/{workspaceId}/pulseCards/{cardId}/attachments/{attachmentId}.{ext}
 * with zero public ACLs and zero download tokens.
 */
function createFirebaseStagingDriver(db: any, bucket: any): ServerAttachmentPersistenceDriver {
  const attCol = (workspaceId: string, cardId: string) =>
    db.collection('workspaces').doc(workspaceId).collection('pulseCards').doc(cardId).collection('attachments');

  return {
    backendMode: 'firebase_staging_cloud',

    async getWorkspace(workspaceId) {
      const snap = await db.collection('workspaces').doc(workspaceId).get();
      if (!snap.exists) return null;
      const d = snap.data();
      return {
        id: snap.id,
        ownerUid: String(d.ownerUid || ''),
        memberUids: Array.isArray(d.memberUids) ? d.memberUids : [],
      } satisfies ServerWorkspaceRecord;
    },

    async getMember(workspaceId, uid) {
      const snap = await db.collection('workspaces').doc(workspaceId).collection('members').doc(uid).get();
      if (!snap.exists) return null;
      const d = snap.data();
      return {
        uid: snap.id,
        workspaceId,
        safeqmsRole: d.safeqmsRole,
        assignedSite: d.assignedSite,
        assignedDepartment: d.assignedDepartment,
        allowedUnitScopes: Array.isArray(d.allowedUnitScopes) ? d.allowedUnitScopes : undefined,
      } satisfies ServerMemberRecord;
    },

    async getPulseCard(workspaceId, cardId) {
      const snap = await db.collection('workspaces').doc(workspaceId).collection('pulseCards').doc(cardId).get();
      if (!snap.exists) return null;
      const d = snap.data();
      return {
        id: snap.id,
        workspaceId: String(d.workspaceId || workspaceId),
        scope: String(d.scope || ''),
        ownerUid: String(d.ownerUid || ''),
        memberUids: Array.isArray(d.memberUids) ? d.memberUids : [],
        status: d.status,
        blockerId: d.blockerId,
      } satisfies ServerPulseCardRecord;
    },

    async getAttachmentMeta(workspaceId, cardId, attachmentId) {
      const snap = await attCol(workspaceId, cardId).doc(attachmentId).get();
      return snap.exists ? (snap.data() as SharedAttachmentMetadata) : null;
    },

    async listAttachmentMetaForCard(workspaceId, cardId) {
      const snaps = await attCol(workspaceId, cardId).limit(20).get();
      return snaps.docs.map((d: any) => d.data() as SharedAttachmentMetadata);
    },

    async listPendingAttachmentMetaForWorkspace(workspaceId) {
      const snaps = await db
        .collectionGroup('attachments')
        .where('workspaceId', '==', workspaceId)
        .where('status', '==', 'pending')
        .limit(100)
        .get();
      return snaps.docs.map((d: any) => d.data() as SharedAttachmentMetadata);
    },

    async saveAttachmentMeta(meta) {
      await attCol(meta.workspaceId, meta.cardId).doc(meta.attachmentId).set(meta, { merge: false });
    },

    async putPrivateBinary(entry: StoredPrivateBinary) {
      const file = bucket.file(entry.storagePath);
      await file.save(Buffer.from(entry.bytes), {
        resumable: false,
        metadata: {
          contentType: entry.contentType,
          cacheControl: 'private, no-store',
          metadata: {
            sha256Hex: entry.sha256Hex,
            uploadedAt: entry.uploadedAt,
          },
        },
      });
    },

    async getPrivateBinary(storagePath) {
      const file = bucket.file(storagePath);
      const [exists] = await file.exists();
      if (!exists) return null;
      const [buf] = await file.download();
      const [metadata] = await file.getMetadata();
      const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      return {
        storagePath,
        contentType: metadata.contentType,
        bytes,
        sha256Hex: String(metadata.metadata?.sha256Hex || ''),
        sizeBytes: bytes.byteLength,
        uploadedAt: String(metadata.metadata?.uploadedAt || ''),
      };
    },

    async deletePrivateBinary(storagePath) {
      const file = bucket.file(storagePath);
      await file.delete({ ignoreNotFound: true });
    },

    async appendAuditEvent(event: SharedAttachmentAuditEvent) {
      await db.collection('workspaces').doc(event.workspaceId).collection('attachmentAudit').doc(event.id).set(event);
    },

    async listAuditEvents(workspaceId) {
      const snaps = await db
        .collection('workspaces')
        .doc(workspaceId)
        .collection('attachmentAudit')
        .orderBy('at', 'desc')
        .limit(100)
        .get();
      return snaps.docs.map((d: any) => d.data() as SharedAttachmentAuditEvent);
    },
  };
}
