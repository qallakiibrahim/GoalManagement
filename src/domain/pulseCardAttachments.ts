import { ASSIGNED_DEPARTMENT, ASSIGNED_SITE, PulseCard, SafeQmsRole } from '../types/safeqms';
import { blockerMatchesScope, isLimitedRole } from './syncEngine';

/**
 * Isolated PulseCard Image Attachment Contract & Local Pilot Adapter.
 *
 * IMPORTANT BOUNDARY:
 * - This module provides the strict validation, fail-closed authorization, and isolated
 *   local persistence adapter (browser IndexedDB + in-memory test adapter) for PulseCard images.
 * - It NEVER writes base64/binary data to Firestore, NEVER calls Firebase Storage, and
 *   NEVER generates public URLs. Production cloud storage remains NO-GO until the server-side
 *   two-phase finalize, private Storage rules, and staging verification contract in
 *   docs/PULSE-CARD-ATTACHMENTS-CONTRACT.md are implemented.
 */

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_ATTACHMENTS_PER_CARD = 6;
export const ATTACHMENT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export type AllowedAttachmentMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';

export const ALLOWED_ATTACHMENT_MIMES: ReadonlySet<string> = new Set<AllowedAttachmentMime>([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export const MIME_TO_CANONICAL_EXT: Record<AllowedAttachmentMime, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const MIME_TO_ALLOWED_EXTENSIONS: Record<AllowedAttachmentMime, ReadonlySet<string>> = {
  'image/png': new Set(['png']),
  'image/jpeg': new Set(['jpg', 'jpeg']),
  'image/webp': new Set(['webp']),
  'image/gif': new Set(['gif']),
};

export type AttachmentStorageMode = 'local_indexeddb_pilot' | 'memory_isolated_pilot';

export type AttachmentValidationErrorCode =
  | 'empty_file'
  | 'file_too_large'
  | 'invalid_mime'
  | 'invalid_filename'
  | 'invalid_extension'
  | 'signature_mismatch'
  | 'invalid_storage_path'
  | 'max_attachments_reached';

export type AttachmentAuthErrorCode =
  | 'invalid_context'
  | 'cross_tenant_denied'
  | 'not_workspace_member'
  | 'not_card_member'
  | 'scope_out_of_bounds'
  | 'readonly_role_denied';

export interface PulseCardAttachmentMeta {
  attachmentId: string;
  workspaceId: string;
  cardId: string;
  parentScope: string;
  storageKey: string;
  safeFileName: string;
  mimeType: AllowedAttachmentMime;
  sizeBytes: number;
  sha256Hex: string;
  uploadedByUid: string;
  uploadedByRole: SafeQmsRole;
  createdAt: string;
  storageMode: AttachmentStorageMode;
}

export interface PulseCardAttachmentWithBlob {
  meta: PulseCardAttachmentMeta;
  blob: Blob;
}

export interface AttachmentParentCardRef {
  id: string;
  workspaceId: string;
  scope: string;
  ownerUid?: string;
  memberUids?: string[];
}

export interface AttachmentAuthContext {
  uid: string;
  activeWorkspaceId: string;
  activeRole: SafeQmsRole;
  memberWorkspaceIds?: string[];
  allowedScopes?: string[];
  assignedSite?: string;
  assignedDepartment?: string;
}

export interface AttachmentAuthResult {
  allowed: boolean;
  code?: AttachmentAuthErrorCode;
}

export interface AttachmentValidationSuccess {
  ok: true;
  mimeType: AllowedAttachmentMime;
  canonicalExt: string;
  safeFileName: string;
  sizeBytes: number;
  bytes: Uint8Array;
}

export interface AttachmentValidationFailure {
  ok: false;
  code: AttachmentValidationErrorCode;
}

export type AttachmentValidationResult = AttachmentValidationSuccess | AttachmentValidationFailure;

export interface AttachmentUploadInput {
  fileName: string;
  declaredMimeType: string;
  bytes: Uint8Array;
}

export interface AttachmentOperationResult<T> {
  ok: boolean;
  data?: T;
  errorCode?: AttachmentValidationErrorCode | AttachmentAuthErrorCode | 'not_found' | 'storage_error';
}

export interface PulseCardAttachmentAdapter {
  readonly mode: AttachmentStorageMode;
  listAttachments(
    auth: AttachmentAuthContext,
    parentCard: AttachmentParentCardRef
  ): Promise<AttachmentOperationResult<PulseCardAttachmentWithBlob[]>>;
  uploadAttachment(
    auth: AttachmentAuthContext,
    parentCard: AttachmentParentCardRef,
    file: File | AttachmentUploadInput
  ): Promise<AttachmentOperationResult<PulseCardAttachmentWithBlob>>;
  deleteAttachment(
    auth: AttachmentAuthContext,
    parentCard: AttachmentParentCardRef,
    attachmentId: string
  ): Promise<AttachmentOperationResult<{ deletedId: string }>>;
  getAttachmentBlob(
    auth: AttachmentAuthContext,
    parentCard: AttachmentParentCardRef,
    attachmentId: string
  ): Promise<AttachmentOperationResult<PulseCardAttachmentWithBlob>>;
  /** Test/inspection helper returning metadata records only (never includes binary/base64 payloads). */
  inspectMetadataForCard(workspaceId: string, cardId: string): Promise<PulseCardAttachmentMeta[]>;
}

/**
 * Validates strict document/entity ID format (blocks traversal, slashes, whitespace, special chars).
 */
export function isValidAttachmentEntityId(id: string | undefined | null): id is string {
  return typeof id === 'string' && ATTACHMENT_ID_PATTERN.test(id) && !id.includes('..');
}

/**
 * Generates a unique, safe attachment ID matching ^[a-zA-Z0-9_-]+$.
 */
export function generateAttachmentId(): string {
  const ts = Date.now().toString(36);
  let rand = '';
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const buf = new Uint8Array(6);
    globalThis.crypto.getRandomValues(buf);
    rand = Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
  } else {
    rand = Math.random().toString(36).slice(2, 14).padEnd(12, '0');
  }
  return `att_${ts}_${rand}`;
}

/**
 * Builds the ONLY permitted canonical private storage key for an attachment.
 * Rejects arbitrary paths, traversal segments, slashes in IDs, and unapproved extensions.
 */
export function buildCanonicalAttachmentStorageKey(
  workspaceId: string,
  cardId: string,
  attachmentId: string,
  mimeType: AllowedAttachmentMime
): string | null {
  if (
    !isValidAttachmentEntityId(workspaceId) ||
    !isValidAttachmentEntityId(cardId) ||
    !isValidAttachmentEntityId(attachmentId)
  ) {
    return null;
  }
  const ext = MIME_TO_CANONICAL_EXT[mimeType];
  if (!ext) return null;
  return `workspaces/${workspaceId}/pulseCards/${cardId}/attachments/${attachmentId}.${ext}`;
}

/**
 * Verifies a storage key strictly equals the canonical path for its workspace/card/attachment/mime.
 */
export function isCanonicalAttachmentStorageKey(
  storageKey: string,
  workspaceId: string,
  cardId: string,
  attachmentId: string,
  mimeType: AllowedAttachmentMime
): boolean {
  const expected = buildCanonicalAttachmentStorageKey(workspaceId, cardId, attachmentId, mimeType);
  return expected !== null && storageKey === expected;
}

/**
 * Detects real raster image MIME strictly from binary magic bytes.
 * Never trusts filename or browser-reported File.type alone.
 */
export function detectImageMimeFromBytes(bytes: Uint8Array): AllowedAttachmentMime | null {
  if (!bytes || bytes.length < 4) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A (8 bytes)
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF (3 bytes; require >= 4 bytes to exclude trivial truncated headers)
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // WebP: RIFF....WEBP (12 bytes)
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return 'image/webp';
  }

  // GIF87a or GIF89a (6 bytes)
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 && // G
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x38 && // 8
    (bytes[4] === 0x37 || bytes[4] === 0x39) && // 7 or 9
    bytes[5] === 0x61 // a
  ) {
    return 'image/gif';
  }

  return null;
}

/**
 * Validates raw user filename against path traversal / null bytes and sanitizes to a safe display name.
 */
export function validateAndSanitizeAttachmentFileName(
  rawFileName: string,
  expectedMime: AllowedAttachmentMime
): { ok: true; safeFileName: string } | { ok: false; code: 'invalid_filename' | 'invalid_extension' } {
  if (typeof rawFileName !== 'string') {
    return { ok: false, code: 'invalid_filename' };
  }
  const trimmed = rawFileName.trim();
  if (!trimmed || trimmed.length > 255) {
    return { ok: false, code: 'invalid_filename' };
  }
  // Reject path separators, traversal, null bytes, or ASCII control characters
  if (
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    /[\x00-\x1f\x7f]/.test(trimmed)
  ) {
    return { ok: false, code: 'invalid_filename' };
  }

  const lastDot = trimmed.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === trimmed.length - 1) {
    return { ok: false, code: 'invalid_extension' };
  }

  const rawBase = trimmed.slice(0, lastDot);
  const rawExt = trimmed.slice(lastDot + 1).toLowerCase();
  const allowedExts = MIME_TO_ALLOWED_EXTENSIONS[expectedMime];
  if (!allowedExts || !allowedExts.has(rawExt)) {
    return { ok: false, code: 'invalid_extension' };
  }

  const safeBase = rawBase
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);

  const canonicalExt = MIME_TO_CANONICAL_EXT[expectedMime];
  return {
    ok: true,
    safeFileName: `${safeBase || 'image'}.${canonicalExt}`,
  };
}

/**
 * Full binary + metadata validation for an image attachment.
 * Checks size (1..5 MB), declared MIME allowlist, real magic bytes, MIME-signature parity,
 * filename safety, and extension-MIME parity.
 */
export function validatePulseCardAttachmentBytes(input: AttachmentUploadInput): AttachmentValidationResult {
  const bytes = input.bytes;
  if (!(bytes instanceof Uint8Array) || bytes.byteLength <= 0) {
    return { ok: false, code: 'empty_file' };
  }
  if (bytes.byteLength > MAX_ATTACHMENT_BYTES) {
    return { ok: false, code: 'file_too_large' };
  }

  const declaredMime = (input.declaredMimeType || '').toLowerCase().trim();
  if (!ALLOWED_ATTACHMENT_MIMES.has(declaredMime)) {
    return { ok: false, code: 'invalid_mime' };
  }

  const detectedMime = detectImageMimeFromBytes(bytes);
  if (!detectedMime || detectedMime !== declaredMime) {
    return { ok: false, code: 'signature_mismatch' };
  }

  const nameCheck = validateAndSanitizeAttachmentFileName(input.fileName, detectedMime);
  if (!nameCheck.ok) {
    return { ok: false, code: nameCheck.code };
  }

  return {
    ok: true,
    mimeType: detectedMime,
    canonicalExt: MIME_TO_CANONICAL_EXT[detectedMime],
    safeFileName: nameCheck.safeFileName,
    sizeBytes: bytes.byteLength,
    bytes,
  };
}

/**
 * Reads binary bytes reliably from a File/Blob across browsers and jsdom test environments.
 */
export async function readBlobToBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    const buf = await blob.arrayBuffer();
    return new Uint8Array(buf);
  }
  if (typeof FileReader !== 'undefined') {
    return await new Promise<Uint8Array>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result instanceof ArrayBuffer) {
          resolve(new Uint8Array(reader.result));
        } else {
          reject(new Error('Failed to read blob bytes'));
        }
      };
      reader.onerror = () => reject(reader.error || new Error('FileReader error'));
      reader.readAsArrayBuffer(blob);
    });
  }
  const resp = new Response(blob);
  return new Uint8Array(await resp.arrayBuffer());
}

/**
 * Computes SHA-256 hex digest over raw bytes (uses Web Crypto when available, deterministic fallback otherwise).
 */
export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Deterministic non-cryptographic fallback only for constrained runtimes lacking crypto.subtle
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    h1 = Math.imul(h1 ^ bytes[i], 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (bytes[i] + i), 0x85ebca6b) >>> 0;
  }
  return `fallback_${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

/**
 * Fail-closed parent-card authorization check for read, upload, and delete.
 * Enforces workspace match, membership, unit scope isolation, and read-only Auditor restrictions.
 */
export function authorizePulseCardAttachmentAccess(
  auth: AttachmentAuthContext | null | undefined,
  parentCard: AttachmentParentCardRef | null | undefined,
  action: 'read' | 'upload' | 'delete'
): AttachmentAuthResult {
  if (
    !auth ||
    !parentCard ||
    !isValidAttachmentEntityId(auth.uid) ||
    !isValidAttachmentEntityId(auth.activeWorkspaceId) ||
    !isValidAttachmentEntityId(parentCard.id) ||
    !isValidAttachmentEntityId(parentCard.workspaceId) ||
    !parentCard.scope?.trim()
  ) {
    return { allowed: false, code: 'invalid_context' };
  }

  // 1. Strict cross-tenant boundary
  if (parentCard.workspaceId !== auth.activeWorkspaceId) {
    return { allowed: false, code: 'cross_tenant_denied' };
  }

  // 2. Explicit workspace membership check when provided
  if (Array.isArray(auth.memberWorkspaceIds) && !auth.memberWorkspaceIds.includes(parentCard.workspaceId)) {
    return { allowed: false, code: 'not_workspace_member' };
  }

  // 3. Parent card membership check (non-admin must be owner or listed in memberUids when present)
  if (
    auth.activeRole !== 'Administratör' &&
    Array.isArray(parentCard.memberUids) &&
    parentCard.memberUids.length > 0 &&
    parentCard.ownerUid !== auth.uid &&
    !parentCard.memberUids.includes(auth.uid)
  ) {
    return { allowed: false, code: 'not_card_member' };
  }

  // 4. Unit scope enforcement (fail-closed)
  if (Array.isArray(auth.allowedScopes)) {
    const scopeMatched = auth.allowedScopes.some(
      (allowed) => allowed === parentCard.scope || blockerMatchesScope(parentCard.scope, allowed)
    );
    if (!scopeMatched) {
      return { allowed: false, code: 'scope_out_of_bounds' };
    }
  } else if (isLimitedRole(auth.activeRole)) {
    const permittedUnitScopes = new Set<string>([
      auth.assignedDepartment || ASSIGNED_DEPARTMENT,
      auth.assignedSite || ASSIGNED_SITE,
      'Organization',
    ]);
    if (!permittedUnitScopes.has(parentCard.scope)) {
      return { allowed: false, code: 'scope_out_of_bounds' };
    }
  }

  // 5. Read-only Auditor can never upload or delete
  if ((action === 'upload' || action === 'delete') && auth.activeRole === 'Auditor') {
    return { allowed: false, code: 'readonly_role_denied' };
  }

  return { allowed: true };
}

/**
 * Helper to derive AttachmentParentCardRef cleanly from an existing PulseCard.
 */
export function toAttachmentParentCardRef(
  card: Pick<PulseCard, 'id' | 'workspaceId' | 'scope' | 'ownerUid' | 'memberUids'>,
  fallbackWorkspaceId?: string
): AttachmentParentCardRef {
  return {
    id: card.id,
    workspaceId: card.workspaceId || fallbackWorkspaceId || '',
    scope: card.scope,
    ownerUid: card.ownerUid,
    memberUids: card.memberUids,
  };
}

function isFileLike(input: File | AttachmentUploadInput): input is File {
  return typeof Blob !== 'undefined' && input instanceof Blob;
}

async function normalizeUploadInput(fileOrInput: File | AttachmentUploadInput): Promise<AttachmentUploadInput> {
  if (isFileLike(fileOrInput)) {
    const bytes = await readBlobToBytes(fileOrInput);
    return {
      fileName: fileOrInput.name,
      declaredMimeType: fileOrInput.type,
      bytes,
    };
  }
  return fileOrInput;
}

function createBlobFromBytes(bytes: Uint8Array, mimeType: AllowedAttachmentMime): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: mimeType });
}

interface StoredBlobEntry {
  storageKey: string;
  workspaceId: string;
  cardId: string;
  attachmentId: string;
  mimeType: AllowedAttachmentMime;
  bytes: ArrayBuffer;
}

/**
 * Creates an isolated in-memory binary + metadata attachment adapter.
 * Keeps metadata and private binary buffers strictly separated (zero base64 in metadata).
 */
export function createInMemoryAttachmentAdapter(): PulseCardAttachmentAdapter {
  const metaStore = new Map<string, PulseCardAttachmentMeta>();
  const blobStore = new Map<string, StoredBlobEntry>();

  const listForCardRaw = (workspaceId: string, cardId: string): PulseCardAttachmentMeta[] =>
    Array.from(metaStore.values())
      .filter((m) => m.workspaceId === workspaceId && m.cardId === cardId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  return {
    mode: 'memory_isolated_pilot',

    async inspectMetadataForCard(workspaceId, cardId) {
      if (!isValidAttachmentEntityId(workspaceId) || !isValidAttachmentEntityId(cardId)) return [];
      return listForCardRaw(workspaceId, cardId).map((m) => ({ ...m }));
    },

    async listAttachments(auth, parentCard) {
      const decision = authorizePulseCardAttachmentAccess(auth, parentCard, 'read');
      if (!decision.allowed) {
        return { ok: false, errorCode: decision.code };
      }

      const records = listForCardRaw(parentCard.workspaceId, parentCard.id);
      const out: PulseCardAttachmentWithBlob[] = [];
      for (const meta of records) {
        if (
          !isCanonicalAttachmentStorageKey(
            meta.storageKey,
            parentCard.workspaceId,
            parentCard.id,
            meta.attachmentId,
            meta.mimeType
          )
        ) {
          continue;
        }
        const entry = blobStore.get(meta.storageKey);
        if (!entry || entry.workspaceId !== parentCard.workspaceId || entry.cardId !== parentCard.id) {
          continue;
        }
        out.push({
          meta: { ...meta },
          blob: createBlobFromBytes(new Uint8Array(entry.bytes), meta.mimeType),
        });
      }
      return { ok: true, data: out };
    },

    async uploadAttachment(auth, parentCard, fileOrInput) {
      const decision = authorizePulseCardAttachmentAccess(auth, parentCard, 'upload');
      if (!decision.allowed) {
        return { ok: false, errorCode: decision.code };
      }

      const existing = listForCardRaw(parentCard.workspaceId, parentCard.id);
      if (existing.length >= MAX_ATTACHMENTS_PER_CARD) {
        return { ok: false, errorCode: 'max_attachments_reached' };
      }

      let normalized: AttachmentUploadInput;
      try {
        normalized = await normalizeUploadInput(fileOrInput);
      } catch {
        return { ok: false, errorCode: 'storage_error' };
      }

      const validated = validatePulseCardAttachmentBytes(normalized);
      if (!validated.ok) {
        return { ok: false, errorCode: validated.code };
      }

      const attachmentId = generateAttachmentId();
      const storageKey = buildCanonicalAttachmentStorageKey(
        parentCard.workspaceId,
        parentCard.id,
        attachmentId,
        validated.mimeType
      );
      if (!storageKey) {
        return { ok: false, errorCode: 'invalid_storage_path' };
      }

      const sha256Hex = await computeSha256Hex(validated.bytes);
      const meta: PulseCardAttachmentMeta = {
        attachmentId,
        workspaceId: parentCard.workspaceId,
        cardId: parentCard.id,
        parentScope: parentCard.scope,
        storageKey,
        safeFileName: validated.safeFileName,
        mimeType: validated.mimeType,
        sizeBytes: validated.sizeBytes,
        sha256Hex,
        uploadedByUid: auth.uid,
        uploadedByRole: auth.activeRole,
        createdAt: new Date().toISOString(),
        storageMode: 'memory_isolated_pilot',
      };

      const copy = new Uint8Array(validated.bytes.byteLength);
      copy.set(validated.bytes);

      // Two-step isolated commit: private binary first, then metadata record
      blobStore.set(storageKey, {
        storageKey,
        workspaceId: parentCard.workspaceId,
        cardId: parentCard.id,
        attachmentId,
        mimeType: validated.mimeType,
        bytes: copy.buffer,
      });
      metaStore.set(attachmentId, meta);

      return {
        ok: true,
        data: {
          meta: { ...meta },
          blob: createBlobFromBytes(validated.bytes, validated.mimeType),
        },
      };
    },

    async getAttachmentBlob(auth, parentCard, attachmentId) {
      const decision = authorizePulseCardAttachmentAccess(auth, parentCard, 'read');
      if (!decision.allowed) {
        return { ok: false, errorCode: decision.code };
      }
      if (!isValidAttachmentEntityId(attachmentId)) {
        return { ok: false, errorCode: 'not_found' };
      }
      const meta = metaStore.get(attachmentId);
      if (!meta || meta.workspaceId !== parentCard.workspaceId || meta.cardId !== parentCard.id) {
        return { ok: false, errorCode: 'not_found' };
      }
      if (
        !isCanonicalAttachmentStorageKey(
          meta.storageKey,
          parentCard.workspaceId,
          parentCard.id,
          meta.attachmentId,
          meta.mimeType
        )
      ) {
        return { ok: false, errorCode: 'invalid_storage_path' };
      }
      const entry = blobStore.get(meta.storageKey);
      if (!entry || entry.workspaceId !== parentCard.workspaceId || entry.cardId !== parentCard.id) {
        return { ok: false, errorCode: 'not_found' };
      }
      return {
        ok: true,
        data: {
          meta: { ...meta },
          blob: createBlobFromBytes(new Uint8Array(entry.bytes), meta.mimeType),
        },
      };
    },

    async deleteAttachment(auth, parentCard, attachmentId) {
      const decision = authorizePulseCardAttachmentAccess(auth, parentCard, 'delete');
      if (!decision.allowed) {
        return { ok: false, errorCode: decision.code };
      }
      if (!isValidAttachmentEntityId(attachmentId)) {
        return { ok: false, errorCode: 'not_found' };
      }
      const meta = metaStore.get(attachmentId);
      if (!meta || meta.workspaceId !== parentCard.workspaceId || meta.cardId !== parentCard.id) {
        return { ok: false, errorCode: 'not_found' };
      }
      metaStore.delete(attachmentId);
      blobStore.delete(meta.storageKey);
      return { ok: true, data: { deletedId: attachmentId } };
    },
  };
}

const DEFAULT_IDB_NAME = 'safeqms_isolated_pulse_attachments_v1';
const IDB_VERSION = 1;
const META_STORE_NAME = 'attachment_meta';
const BLOB_STORE_NAME = 'attachment_blobs';

function openAttachmentDb(dbName: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = globalThis.indexedDB.open(dbName, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(META_STORE_NAME)) {
        const metaStore = db.createObjectStore(META_STORE_NAME, { keyPath: 'attachmentId' });
        metaStore.createIndex('by_workspace_card', ['workspaceId', 'cardId'], { unique: false });
      }
      if (!db.objectStoreNames.contains(BLOB_STORE_NAME)) {
        db.createObjectStore(BLOB_STORE_NAME, { keyPath: 'storageKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
  });
}

function idbTxComplete(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

/**
 * Creates a browser IndexedDB isolated pilot adapter.
 * Persists metadata in `attachment_meta` and private binary blobs separately in `attachment_blobs`
 * across card close/reopen, escalation, and page reloads in the local browser only.
 */
export function createIndexedDbAttachmentAdapter(dbName = DEFAULT_IDB_NAME): PulseCardAttachmentAdapter {
  let dbPromise: Promise<IDBDatabase> | null = null;
  const getDb = () => {
    if (!dbPromise) {
      dbPromise = openAttachmentDb(dbName);
    }
    return dbPromise;
  };

  const queryMetaByCard = async (workspaceId: string, cardId: string): Promise<PulseCardAttachmentMeta[]> => {
    const db = await getDb();
    const tx = db.transaction(META_STORE_NAME, 'readonly');
    const store = tx.objectStore(META_STORE_NAME);
    const index = store.index('by_workspace_card');
    const records = (await idbRequest(index.getAll([workspaceId, cardId]))) as PulseCardAttachmentMeta[];
    await idbTxComplete(tx);
    return records.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  };

  return {
    mode: 'local_indexeddb_pilot',

    async inspectMetadataForCard(workspaceId, cardId) {
      if (!isValidAttachmentEntityId(workspaceId) || !isValidAttachmentEntityId(cardId)) return [];
      try {
        return await queryMetaByCard(workspaceId, cardId);
      } catch {
        return [];
      }
    },

    async listAttachments(auth, parentCard) {
      const decision = authorizePulseCardAttachmentAccess(auth, parentCard, 'read');
      if (!decision.allowed) {
        return { ok: false, errorCode: decision.code };
      }
      try {
        const metas = await queryMetaByCard(parentCard.workspaceId, parentCard.id);
        if (metas.length === 0) return { ok: true, data: [] };

        const validMetas = metas.filter((meta) =>
          isCanonicalAttachmentStorageKey(
            meta.storageKey,
            parentCard.workspaceId,
            parentCard.id,
            meta.attachmentId,
            meta.mimeType
          )
        );
        if (validMetas.length === 0) return { ok: true, data: [] };

        const db = await getDb();
        const tx = db.transaction(BLOB_STORE_NAME, 'readonly');
        const blobStore = tx.objectStore(BLOB_STORE_NAME);
        // Queue all gets synchronously in the same transaction tick
        const requests = validMetas.map((meta) => idbRequest<StoredBlobEntry | undefined>(blobStore.get(meta.storageKey)));
        const [entries] = await Promise.all([Promise.all(requests), idbTxComplete(tx)]);

        const out: PulseCardAttachmentWithBlob[] = [];
        for (let i = 0; i < validMetas.length; i++) {
          const meta = validMetas[i];
          const entry = entries[i];
          if (!entry || entry.workspaceId !== parentCard.workspaceId || entry.cardId !== parentCard.id) {
            continue;
          }
          out.push({
            meta,
            blob: createBlobFromBytes(new Uint8Array(entry.bytes), meta.mimeType),
          });
        }
        return { ok: true, data: out };
      } catch {
        return { ok: false, errorCode: 'storage_error' };
      }
    },

    async uploadAttachment(auth, parentCard, fileOrInput) {
      const decision = authorizePulseCardAttachmentAccess(auth, parentCard, 'upload');
      if (!decision.allowed) {
        return { ok: false, errorCode: decision.code };
      }

      let normalized: AttachmentUploadInput;
      try {
        normalized = await normalizeUploadInput(fileOrInput);
      } catch {
        return { ok: false, errorCode: 'storage_error' };
      }

      const validated = validatePulseCardAttachmentBytes(normalized);
      if (!validated.ok) {
        return { ok: false, errorCode: validated.code };
      }

      try {
        const existing = await queryMetaByCard(parentCard.workspaceId, parentCard.id);
        if (existing.length >= MAX_ATTACHMENTS_PER_CARD) {
          return { ok: false, errorCode: 'max_attachments_reached' };
        }

        const attachmentId = generateAttachmentId();
        const storageKey = buildCanonicalAttachmentStorageKey(
          parentCard.workspaceId,
          parentCard.id,
          attachmentId,
          validated.mimeType
        );
        if (!storageKey) {
          return { ok: false, errorCode: 'invalid_storage_path' };
        }

        const sha256Hex = await computeSha256Hex(validated.bytes);
        const meta: PulseCardAttachmentMeta = {
          attachmentId,
          workspaceId: parentCard.workspaceId,
          cardId: parentCard.id,
          parentScope: parentCard.scope,
          storageKey,
          safeFileName: validated.safeFileName,
          mimeType: validated.mimeType,
          sizeBytes: validated.sizeBytes,
          sha256Hex,
          uploadedByUid: auth.uid,
          uploadedByRole: auth.activeRole,
          createdAt: new Date().toISOString(),
          storageMode: 'local_indexeddb_pilot',
        };

        const copy = new Uint8Array(validated.bytes.byteLength);
        copy.set(validated.bytes);
        const blobEntry: StoredBlobEntry = {
          storageKey,
          workspaceId: parentCard.workspaceId,
          cardId: parentCard.id,
          attachmentId,
          mimeType: validated.mimeType,
          bytes: copy.buffer,
        };

        const db = await getDb();
        const tx = db.transaction([BLOB_STORE_NAME, META_STORE_NAME], 'readwrite');
        tx.objectStore(BLOB_STORE_NAME).put(blobEntry);
        tx.objectStore(META_STORE_NAME).put(meta);
        await idbTxComplete(tx);

        return {
          ok: true,
          data: {
            meta,
            blob: createBlobFromBytes(validated.bytes, validated.mimeType),
          },
        };
      } catch {
        return { ok: false, errorCode: 'storage_error' };
      }
    },

    async getAttachmentBlob(auth, parentCard, attachmentId) {
      const decision = authorizePulseCardAttachmentAccess(auth, parentCard, 'read');
      if (!decision.allowed) {
        return { ok: false, errorCode: decision.code };
      }
      if (!isValidAttachmentEntityId(attachmentId)) {
        return { ok: false, errorCode: 'not_found' };
      }
      try {
        const db = await getDb();
        return await new Promise<AttachmentOperationResult<PulseCardAttachmentWithBlob>>((resolve, reject) => {
          const tx = db.transaction([META_STORE_NAME, BLOB_STORE_NAME], 'readonly');
          const metaReq = tx.objectStore(META_STORE_NAME).get(attachmentId);
          let result: AttachmentOperationResult<PulseCardAttachmentWithBlob> = { ok: false, errorCode: 'not_found' };

          metaReq.onsuccess = () => {
            const meta = metaReq.result as PulseCardAttachmentMeta | undefined;
            if (!meta || meta.workspaceId !== parentCard.workspaceId || meta.cardId !== parentCard.id) {
              result = { ok: false, errorCode: 'not_found' };
              return;
            }
            if (
              !isCanonicalAttachmentStorageKey(
                meta.storageKey,
                parentCard.workspaceId,
                parentCard.id,
                meta.attachmentId,
                meta.mimeType
              )
            ) {
              result = { ok: false, errorCode: 'invalid_storage_path' };
              return;
            }
            const blobReq = tx.objectStore(BLOB_STORE_NAME).get(meta.storageKey);
            blobReq.onsuccess = () => {
              const entry = blobReq.result as StoredBlobEntry | undefined;
              if (!entry || entry.workspaceId !== parentCard.workspaceId || entry.cardId !== parentCard.id) {
                result = { ok: false, errorCode: 'not_found' };
                return;
              }
              result = {
                ok: true,
                data: {
                  meta,
                  blob: createBlobFromBytes(new Uint8Array(entry.bytes), meta.mimeType),
                },
              };
            };
          };
          tx.oncomplete = () => resolve(result);
          tx.onerror = () => reject(tx.error || new Error('IndexedDB read error'));
          tx.onabort = () => reject(tx.error || new Error('IndexedDB read aborted'));
        });
      } catch {
        return { ok: false, errorCode: 'storage_error' };
      }
    },

    async deleteAttachment(auth, parentCard, attachmentId) {
      const decision = authorizePulseCardAttachmentAccess(auth, parentCard, 'delete');
      if (!decision.allowed) {
        return { ok: false, errorCode: decision.code };
      }
      if (!isValidAttachmentEntityId(attachmentId)) {
        return { ok: false, errorCode: 'not_found' };
      }
      try {
        const db = await getDb();
        return await new Promise<AttachmentOperationResult<{ deletedId: string }>>((resolve, reject) => {
          const tx = db.transaction([META_STORE_NAME, BLOB_STORE_NAME], 'readwrite');
          const metaStore = tx.objectStore(META_STORE_NAME);
          const blobStore = tx.objectStore(BLOB_STORE_NAME);
          const metaReq = metaStore.get(attachmentId);
          let deleted = false;

          metaReq.onsuccess = () => {
            const meta = metaReq.result as PulseCardAttachmentMeta | undefined;
            if (!meta || meta.workspaceId !== parentCard.workspaceId || meta.cardId !== parentCard.id) {
              deleted = false;
              return;
            }
            metaStore.delete(attachmentId);
            blobStore.delete(meta.storageKey);
            deleted = true;
          };

          tx.oncomplete = () =>
            resolve(deleted ? { ok: true, data: { deletedId: attachmentId } } : { ok: false, errorCode: 'not_found' });
          tx.onerror = () => reject(tx.error || new Error('IndexedDB delete error'));
          tx.onabort = () => reject(tx.error || new Error('IndexedDB delete aborted'));
        });
      } catch {
        return { ok: false, errorCode: 'storage_error' };
      }
    },
  };
}

let defaultBrowserAdapter: PulseCardAttachmentAdapter | null = null;

/**
 * Returns the default local isolated attachment adapter for the current runtime:
 * - Browser with IndexedDB -> persistent local IndexedDB pilot adapter
 * - Headless/restricted runtime without IndexedDB -> isolated in-memory pilot adapter
 */
export function getDefaultLocalAttachmentAdapter(): PulseCardAttachmentAdapter {
  if (!defaultBrowserAdapter) {
    if (typeof globalThis.indexedDB !== 'undefined') {
      defaultBrowserAdapter = createIndexedDbAttachmentAdapter();
    } else {
      defaultBrowserAdapter = createInMemoryAttachmentAdapter();
    }
  }
  return defaultBrowserAdapter;
}

/**
 * Generates minimal, spec-compliant synthetic raster image binaries for isolated pilot testing.
 */
export const SYNTHETIC_TEST_IMAGES = {
  // Valid 1x1 transparent PNG (67 bytes, valid PNG signature + IHDR + IDAT + IEND)
  png: new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
    0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
    0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
    0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
    0x42, 0x60, 0x82,
  ]),
  // Minimal valid JPEG SOI + APP0 JFIF + EOI
  jpeg: new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
    0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
    0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
  ]),
  // Minimal valid RIFF WEBP VP8L header
  webp: new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c,
    0x0d, 0x00, 0x00, 0x00, 0x2f, 0x00, 0x00, 0x00,
    0x10, 0x07, 0x10, 0x11, 0x11, 0x88, 0x88, 0xfe,
    0x07, 0x00,
  ]),
  // Minimal valid 1x1 GIF89a
  gif: new Uint8Array([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00,
    0x01, 0x00, 0x80, 0x00, 0x00, 0x00, 0x00, 0x00,
    0xff, 0xff, 0xff, 0x21, 0xf9, 0x04, 0x01, 0x00,
    0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x01, 0x00, 0x00, 0x02, 0x02, 0x44,
    0x01, 0x00, 0x3b,
  ]),
} as const;
