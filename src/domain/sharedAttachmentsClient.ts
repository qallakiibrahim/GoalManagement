import {
  AttachmentOperationResult,
  computeSha256Hex,
  PulseCardAttachmentMeta,
} from './pulseCardAttachments';

export const SHARED_ATTACHMENT_STORAGE_PREFIX = 'workspaces';

export type SharedBackendMode =
  | 'firebase_staging_cloud'
  | 'isolated_emulator_harness'
  | 'disabled_not_provisioned';

export interface SharedAttachmentHealth {
  sharedStorageEnabled: boolean;
  mode: SharedBackendMode;
  reason?: string;
  activeProjectId: string;
  sharedWithPublishedApp: boolean;
  storageBucketConfigured: boolean;
}

export type SharedAttachmentErrorCode =
  | NonNullable<AttachmentOperationResult<unknown>['errorCode']>
  | 'unauthenticated'
  | 'email_not_verified'
  | 'shared_storage_unavailable'
  | 'binary_missing'
  | 'checksum_mismatch'
  | 'invalid_state'
  | 'network_error';

export interface SharedAttachmentRecord {
  attachmentId: string;
  workspaceId: string;
  cardId: string;
  parentScope: string;
  storagePath: string;
  safeFileName: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  sizeBytes: number;
  sha256Hex: string;
  status: 'pending' | 'ready' | 'deleted';
  uploadedByUid: string;
  uploadedByRole: string;
  createdAt: string;
  finalizedAt?: string;
  backendMode: 'firebase_staging_cloud' | 'isolated_emulator_harness';
}

export interface SharedAttachmentResult<T> {
  ok: boolean;
  httpStatus?: number;
  data?: T;
  errorCode?: SharedAttachmentErrorCode;
  pendingAttachmentId?: string;
  idempotent?: boolean;
}

export interface SharedAttachmentUploadInput {
  file: Blob & { name?: string; type?: string };
  fileName?: string;
  resumePendingAttachmentId?: string;
  expectedSha256Hex?: string;
}

export interface SharedAttachmentsClient {
  getHealth(): Promise<SharedAttachmentHealth>;
  listAttachments(workspaceId: string, cardId: string): Promise<SharedAttachmentResult<SharedAttachmentRecord[]>>;
  fetchAttachmentBlob(
    workspaceId: string,
    cardId: string,
    attachmentId: string
  ): Promise<SharedAttachmentResult<Blob>>;
  uploadAttachment(
    workspaceId: string,
    cardId: string,
    input: SharedAttachmentUploadInput
  ): Promise<SharedAttachmentResult<SharedAttachmentRecord>>;
  deleteAttachment(
    workspaceId: string,
    cardId: string,
    attachmentId: string
  ): Promise<SharedAttachmentResult<{ attachmentId: string; status: 'deleted' }>>;
}

export interface CreateSharedAttachmentsClientOptions {
  baseUrl?: string;
  getIdToken: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
}

function defaultUnavailableHealth(reason: string): SharedAttachmentHealth {
  return {
    sharedStorageEnabled: false,
    mode: 'disabled_not_provisioned',
    reason,
    activeProjectId: '',
    sharedWithPublishedApp: true,
    storageBucketConfigured: false,
  };
}

function normalizeBaseUrl(baseUrl?: string): string {
  if (!baseUrl) return '';
  return baseUrl.replace(/\/+$/, '');
}

async function safeReadJson(res: Response): Promise<Record<string, any> | null> {
  try {
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) return null;
    return (await res.json()) as Record<string, any>;
  } catch {
    return null;
  }
}

async function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  const buf = await new Response(blob).arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Browser / integration client for the private server-side PulseCard attachment API.
 * Strictly passes ONLY Firebase ID token (`Authorization: Bearer <token>`) and never
 * sends client-side `rolePreview` or self-asserted authorization claims.
 */
export function createSharedAttachmentsClient(
  options: CreateSharedAttachmentsClientOptions
): SharedAttachmentsClient {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const fetchFn = options.fetchImpl ?? globalThis.fetch.bind(globalThis);

  const authHeaders = async (): Promise<Record<string, string> | null> => {
    try {
      const token = await options.getIdToken();
      if (!token) return null;
      return { Authorization: `Bearer ${token}` };
    } catch {
      return null;
    }
  };

  return {
    async getHealth(): Promise<SharedAttachmentHealth> {
      try {
        const res = await fetchFn(`${baseUrl}/api/attachments/health`, {
          method: 'GET',
          cache: 'no-store',
        });
        const json = await safeReadJson(res);
        if (!res.ok || !json || typeof json.sharedStorageEnabled !== 'boolean') {
          return defaultUnavailableHealth('backend_unreachable');
        }
        return {
          sharedStorageEnabled: Boolean(json.sharedStorageEnabled),
          mode:
            json.mode === 'firebase_staging_cloud' ||
            json.mode === 'isolated_emulator_harness' ||
            json.mode === 'disabled_not_provisioned'
              ? json.mode
              : 'disabled_not_provisioned',
          reason: typeof json.reason === 'string' ? json.reason : undefined,
          activeProjectId: typeof json.activeProjectId === 'string' ? json.activeProjectId : '',
          sharedWithPublishedApp: Boolean(json.sharedWithPublishedApp),
          storageBucketConfigured: Boolean(json.storageBucketConfigured),
        };
      } catch {
        return defaultUnavailableHealth('backend_unreachable');
      }
    },

    async listAttachments(workspaceId, cardId) {
      const headers = await authHeaders();
      if (!headers) {
        return { ok: false, httpStatus: 401, errorCode: 'unauthenticated' };
      }
      try {
        const qs = new URLSearchParams({ workspaceId, cardId }).toString();
        const res = await fetchFn(`${baseUrl}/api/attachments/list?${qs}`, {
          method: 'GET',
          headers,
          cache: 'no-store',
        });
        const json = await safeReadJson(res);
        if (!res.ok || !json?.ok) {
          return {
            ok: false,
            httpStatus: res.status,
            errorCode: (json?.errorCode as SharedAttachmentErrorCode) || 'storage_error',
          };
        }
        return {
          ok: true,
          httpStatus: res.status,
          data: Array.isArray(json.data) ? (json.data as SharedAttachmentRecord[]) : [],
        };
      } catch {
        return { ok: false, errorCode: 'network_error' };
      }
    },

    async fetchAttachmentBlob(workspaceId, cardId, attachmentId) {
      const headers = await authHeaders();
      if (!headers) {
        return { ok: false, httpStatus: 401, errorCode: 'unauthenticated' };
      }
      try {
        const qs = new URLSearchParams({ workspaceId, cardId }).toString();
        const res = await fetchFn(
          `${baseUrl}/api/attachments/${encodeURIComponent(attachmentId)}/content?${qs}`,
          {
            method: 'GET',
            headers,
            cache: 'no-store',
          }
        );
        if (!res.ok) {
          const json = await safeReadJson(res);
          return {
            ok: false,
            httpStatus: res.status,
            errorCode: (json?.errorCode as SharedAttachmentErrorCode) || 'not_found',
          };
        }
        const blob = await res.blob();
        return { ok: true, httpStatus: res.status, data: blob };
      } catch {
        return { ok: false, errorCode: 'network_error' };
      }
    },

    async uploadAttachment(workspaceId, cardId, input) {
      const headers = await authHeaders();
      if (!headers) {
        return { ok: false, httpStatus: 401, errorCode: 'unauthenticated' };
      }

      const fileName = input.fileName || input.file.name || 'image.png';
      const declaredMimeType = input.file.type || '';
      const bytes = await readBlobBytes(input.file);
      const sha256Hex = input.expectedSha256Hex || (await computeSha256Hex(bytes));

      let attachmentId = input.resumePendingAttachmentId;

      // Phase 1: Initialize pending attachment metadata (skipped on clean retry of pending upload)
      if (!attachmentId) {
        try {
          const initRes = await fetchFn(`${baseUrl}/api/attachments/init`, {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              workspaceId,
              cardId,
              fileName,
              declaredMimeType,
              declaredSizeBytes: bytes.byteLength,
              expectedSha256Hex: sha256Hex,
            }),
            cache: 'no-store',
          });
          const initJson = await safeReadJson(initRes);
          if (!initRes.ok || !initJson?.ok || !initJson.data?.attachmentId) {
            return {
              ok: false,
              httpStatus: initRes.status,
              errorCode: (initJson?.errorCode as SharedAttachmentErrorCode) || 'storage_error',
            };
          }
          attachmentId = String(initJson.data.attachmentId);
        } catch {
          return { ok: false, errorCode: 'network_error' };
        }
      }

      // Phase 2a: Upload private binary payload
      try {
        const qs = new URLSearchParams({ workspaceId, cardId }).toString();
        const uploadRes = await fetchFn(
          `${baseUrl}/api/attachments/upload/${encodeURIComponent(attachmentId)}?${qs}`,
          {
            method: 'PUT',
            headers: {
              ...headers,
              'Content-Type': declaredMimeType || 'application/octet-stream',
            },
            body: bytes.slice().buffer,
            cache: 'no-store',
          }
        );
        const uploadJson = await safeReadJson(uploadRes);
        if (!uploadRes.ok || !uploadJson?.ok) {
          return {
            ok: false,
            httpStatus: uploadRes.status,
            errorCode: (uploadJson?.errorCode as SharedAttachmentErrorCode) || 'storage_error',
            pendingAttachmentId: attachmentId,
          };
        }
      } catch {
        return { ok: false, errorCode: 'network_error', pendingAttachmentId: attachmentId };
      }

      // Phase 2b: Idempotent server-side finalize & checksum confirmation
      try {
        const finRes = await fetchFn(`${baseUrl}/api/attachments/finalize`, {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspaceId,
            cardId,
            attachmentId,
            expectedSha256Hex: sha256Hex,
          }),
          cache: 'no-store',
        });
        const finJson = await safeReadJson(finRes);
        if (!finRes.ok || !finJson?.ok || !finJson.data) {
          return {
            ok: false,
            httpStatus: finRes.status,
            errorCode: (finJson?.errorCode as SharedAttachmentErrorCode) || 'storage_error',
            pendingAttachmentId: attachmentId,
          };
        }
        return {
          ok: true,
          httpStatus: finRes.status,
          data: finJson.data as SharedAttachmentRecord,
          idempotent: Boolean(finJson.idempotent),
        };
      } catch {
        return { ok: false, errorCode: 'network_error', pendingAttachmentId: attachmentId };
      }
    },

    async deleteAttachment(workspaceId, cardId, attachmentId) {
      const headers = await authHeaders();
      if (!headers) {
        return { ok: false, httpStatus: 401, errorCode: 'unauthenticated' };
      }
      try {
        const qs = new URLSearchParams({ workspaceId, cardId }).toString();
        const res = await fetchFn(
          `${baseUrl}/api/attachments/${encodeURIComponent(attachmentId)}?${qs}`,
          {
            method: 'DELETE',
            headers,
            cache: 'no-store',
          }
        );
        const json = await safeReadJson(res);
        if (!res.ok || !json?.ok) {
          return {
            ok: false,
            httpStatus: res.status,
            errorCode: (json?.errorCode as SharedAttachmentErrorCode) || 'storage_error',
          };
        }
        return {
          ok: true,
          httpStatus: res.status,
          data: { attachmentId, status: 'deleted' },
        };
      } catch {
        return { ok: false, errorCode: 'network_error' };
      }
    },
  };
}

/**
 * Helper verifying whether a finalized server attachment matches a local IndexedDB pilot
 * attachment before allowing explicit local copy removal.
 */
export function isLocalMigrationConfirmedOnServer(
  localMeta: PulseCardAttachmentMeta,
  serverRecord: SharedAttachmentRecord | null | undefined
): boolean {
  if (!serverRecord) return false;
  return (
    serverRecord.status === 'ready' &&
    serverRecord.workspaceId === localMeta.workspaceId &&
    serverRecord.cardId === localMeta.cardId &&
    serverRecord.sha256Hex === localMeta.sha256Hex &&
    serverRecord.storagePath.startsWith(`${SHARED_ATTACHMENT_STORAGE_PREFIX}/${localMeta.workspaceId}/`)
  );
}
