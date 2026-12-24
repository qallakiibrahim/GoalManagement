import { createHash, randomBytes } from 'node:crypto';
import {
  ALLOWED_ATTACHMENT_MIMES,
  AllowedAttachmentMime,
  buildCanonicalAttachmentStorageKey,
  detectImageMimeFromBytes,
  isCanonicalAttachmentStorageKey,
  isValidAttachmentEntityId,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_CARD,
  MIME_TO_CANONICAL_EXT,
  validateAndSanitizeAttachmentFileName,
} from '../src/domain/pulseCardAttachments';
import { ASSIGNED_DEPARTMENT, ASSIGNED_SITE, SafeQmsRole } from '../src/types/safeqms';
import { blockerMatchesScope, isLimitedRole } from '../src/domain/syncEngine';

export type SharedAttachmentStatus = 'pending' | 'ready' | 'deleted';

export interface VerifiedServerUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
}

export interface ServerWorkspaceRecord {
  id: string;
  ownerUid: string;
  memberUids: string[];
}

export interface ServerMemberRecord {
  uid: string;
  workspaceId: string;
  safeqmsRole: SafeQmsRole;
  assignedSite?: string;
  assignedDepartment?: string;
  allowedUnitScopes?: string[];
}

export interface ServerPulseCardRecord {
  id: string;
  workspaceId: string;
  scope: string;
  ownerUid: string;
  memberUids: string[];
  status: 'Team action' | 'Escalated' | 'Done';
  blockerId?: string;
}

/**
 * Firestore metadata document shape stored at:
 *   /workspaces/{workspaceId}/pulseCards/{cardId}/attachments/{attachmentId}
 *
 * Strictly metadata-only: NEVER contains base64, data URLs, binary payloads, or public download tokens.
 */
export interface SharedAttachmentMetadata {
  attachmentId: string;
  workspaceId: string;
  cardId: string;
  parentScope: string;
  ownerUid: string;
  memberUids: string[];
  storagePath: string;
  safeFileName: string;
  mimeType: AllowedAttachmentMime;
  sizeBytes: number;
  sha256Hex: string;
  expectedSha256Hex?: string;
  status: SharedAttachmentStatus;
  uploadedByUid: string;
  uploadedByRole: SafeQmsRole;
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
  finalizedAt?: string;
  deletedAt?: string;
  deletedByUid?: string;
  deletedReason?: string;
}

export interface StoredPrivateBinary {
  storagePath: string;
  contentType: AllowedAttachmentMime;
  bytes: Uint8Array;
  sha256Hex: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface SharedAttachmentAuditEvent {
  id: string;
  workspaceId: string;
  cardId: string;
  attachmentId?: string;
  action:
    | 'attachment_init'
    | 'attachment_binary_uploaded'
    | 'attachment_finalized'
    | 'attachment_deleted'
    | 'attachment_orphan_cleaned'
    | 'attachment_access_denied'
    | 'attachment_validation_rejected';
  actorUid: string;
  actorRole?: SafeQmsRole;
  detail: string;
  at: string;
}

export type ServerAttachmentErrorCode =
  | 'unauthenticated'
  | 'email_not_verified'
  | 'invalid_request'
  | 'invalid_context'
  | 'cross_tenant_denied'
  | 'not_workspace_member'
  | 'not_card_member'
  | 'scope_out_of_bounds'
  | 'readonly_role_denied'
  | 'admin_required'
  | 'card_not_found'
  | 'not_found'
  | 'empty_file'
  | 'file_too_large'
  | 'invalid_mime'
  | 'invalid_filename'
  | 'invalid_extension'
  | 'signature_mismatch'
  | 'checksum_mismatch'
  | 'max_attachments_reached'
  | 'invalid_state'
  | 'upload_expired'
  | 'binary_missing'
  | 'storage_error';

export interface ServerAttachmentResult<T> {
  ok: boolean;
  httpStatus: number;
  data?: T;
  errorCode?: ServerAttachmentErrorCode;
  message?: string;
  idempotent?: boolean;
}

/**
 * Abstract persistence driver separating:
 *   1. Parent authority reads (Firestore workspace/member/card docs)
 *   2. Attachment metadata subcollection (Firestore)
 *   3. Private binary object storage (Cloud Storage bucket)
 *   4. Append-only audit events
 */
export interface ServerAttachmentPersistenceDriver {
  readonly backendMode: 'firebase_staging_cloud' | 'isolated_emulator_harness';
  getWorkspace(workspaceId: string): Promise<ServerWorkspaceRecord | null>;
  getMember(workspaceId: string, uid: string): Promise<ServerMemberRecord | null>;
  getPulseCard(workspaceId: string, cardId: string): Promise<ServerPulseCardRecord | null>;

  getAttachmentMeta(
    workspaceId: string,
    cardId: string,
    attachmentId: string
  ): Promise<SharedAttachmentMetadata | null>;
  listAttachmentMetaForCard(workspaceId: string, cardId: string): Promise<SharedAttachmentMetadata[]>;
  listPendingAttachmentMetaForWorkspace(workspaceId: string): Promise<SharedAttachmentMetadata[]>;
  saveAttachmentMeta(meta: SharedAttachmentMetadata): Promise<void>;

  putPrivateBinary(entry: StoredPrivateBinary): Promise<void>;
  getPrivateBinary(storagePath: string): Promise<StoredPrivateBinary | null>;
  deletePrivateBinary(storagePath: string): Promise<void>;

  appendAuditEvent(event: SharedAttachmentAuditEvent): Promise<void>;
  listAuditEvents(workspaceId: string): Promise<SharedAttachmentAuditEvent[]>;
}

export const PENDING_UPLOAD_TTL_MS = 15 * 60 * 1000; // 15 minutes
const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;

export function computeServerSha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function generateServerAttachmentId(): string {
  return `att_${Date.now().toString(36)}_${randomBytes(8).toString('hex')}`;
}

export interface ServerAuthDecision {
  allowed: boolean;
  httpStatus: number;
  errorCode?: ServerAttachmentErrorCode;
  role?: SafeQmsRole;
  workspace?: ServerWorkspaceRecord;
  card?: ServerPulseCardRecord;
}

/**
 * Strictly server-authoritative fail-closed authorization check.
 * Reads real workspace, member, and parent PulseCard documents from persistence.
 * NEVER trusts client rolePreview, activeRole, scope, or ownerUid claims.
 */
export async function authorizeServerParentCard(
  driver: ServerAttachmentPersistenceDriver,
  user: VerifiedServerUser | null | undefined,
  workspaceId: string,
  cardId: string,
  action: 'read' | 'upload' | 'delete'
): Promise<ServerAuthDecision> {
  if (!user || !isValidAttachmentEntityId(user.uid)) {
    return { allowed: false, httpStatus: 401, errorCode: 'unauthenticated' };
  }
  if (!user.emailVerified) {
    return { allowed: false, httpStatus: 401, errorCode: 'email_not_verified' };
  }
  if (!isValidAttachmentEntityId(workspaceId) || !isValidAttachmentEntityId(cardId)) {
    return { allowed: false, httpStatus: 400, errorCode: 'invalid_context' };
  }

  const workspace = await driver.getWorkspace(workspaceId);
  if (!workspace || workspace.id !== workspaceId) {
    return { allowed: false, httpStatus: 403, errorCode: 'cross_tenant_denied' };
  }

  const isMember =
    workspace.ownerUid === user.uid ||
    (Array.isArray(workspace.memberUids) && workspace.memberUids.includes(user.uid));
  if (!isMember) {
    return { allowed: false, httpStatus: 403, errorCode: 'not_workspace_member' };
  }

  const member = await driver.getMember(workspaceId, user.uid);
  const actualRole: SafeQmsRole = member
    ? member.safeqmsRole
    : workspace.ownerUid === user.uid
      ? 'Administratör'
      : 'Basic user';

  const card = await driver.getPulseCard(workspaceId, cardId);
  if (!card || card.workspaceId !== workspaceId) {
    return { allowed: false, httpStatus: 404, errorCode: 'card_not_found' };
  }

  // Non-admin must also be authorized on the card's membership list when present
  if (
    actualRole !== 'Administratör' &&
    Array.isArray(card.memberUids) &&
    card.memberUids.length > 0 &&
    card.ownerUid !== user.uid &&
    !card.memberUids.includes(user.uid)
  ) {
    return { allowed: false, httpStatus: 403, errorCode: 'not_card_member' };
  }

  // Enforce server-side unit scope (fail-closed)
  if (member?.allowedUnitScopes && member.allowedUnitScopes.length > 0) {
    const matched = member.allowedUnitScopes.some(
      (allowed) => allowed === card.scope || blockerMatchesScope(card.scope, allowed)
    );
    if (!matched) {
      return { allowed: false, httpStatus: 403, errorCode: 'scope_out_of_bounds' };
    }
  } else if (isLimitedRole(actualRole)) {
    const allowedScopes = new Set<string>([
      member?.assignedDepartment || ASSIGNED_DEPARTMENT,
      member?.assignedSite || ASSIGNED_SITE,
      'Organization',
    ]);
    if (!allowedScopes.has(card.scope)) {
      return { allowed: false, httpStatus: 403, errorCode: 'scope_out_of_bounds' };
    }
  }

  // Read-only Auditor can read authorized cards, never upload or delete
  if ((action === 'upload' || action === 'delete') && actualRole === 'Auditor') {
    return { allowed: false, httpStatus: 403, errorCode: 'readonly_role_denied' };
  }

  return {
    allowed: true,
    httpStatus: 200,
    role: actualRole,
    workspace,
    card,
  };
}

export class SharedAttachmentService {
  constructor(
    private readonly driver: ServerAttachmentPersistenceDriver,
    private readonly nowFn: () => Date = () => new Date()
  ) {}

  get backendMode() {
    return this.driver.backendMode;
  }

  private async logAudit(
    workspaceId: string,
    cardId: string,
    action: SharedAttachmentAuditEvent['action'],
    actorUid: string,
    detail: string,
    attachmentId?: string,
    actorRole?: SafeQmsRole
  ) {
    if (!isValidAttachmentEntityId(workspaceId)) return;
    await this.driver.appendAuditEvent({
      id: `aud_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`,
      workspaceId,
      cardId: isValidAttachmentEntityId(cardId) ? cardId : 'workspace',
      attachmentId,
      action,
      actorUid: actorUid || 'anonymous',
      actorRole,
      detail: detail.slice(0, 500),
      at: this.nowFn().toISOString(),
    });
  }

  /**
   * Phase 1: Validate request, check parent card authorization, and create `pending` metadata doc.
   */
  async initUpload(
    user: VerifiedServerUser | null | undefined,
    params: {
      workspaceId: string;
      cardId: string;
      fileName: string;
      declaredMimeType: string;
      declaredSizeBytes: number;
      expectedSha256Hex?: string;
    }
  ): Promise<ServerAttachmentResult<SharedAttachmentMetadata>> {
    const auth = await authorizeServerParentCard(this.driver, user, params.workspaceId, params.cardId, 'upload');
    if (!auth.allowed || !auth.card || !auth.role || !user) {
      if (user?.uid && isValidAttachmentEntityId(params.workspaceId)) {
        await this.logAudit(
          params.workspaceId,
          params.cardId,
          'attachment_access_denied',
          user.uid,
          `initUpload denied: ${auth.errorCode}`
        );
      }
      return { ok: false, httpStatus: auth.httpStatus, errorCode: auth.errorCode };
    }

    const declaredMime = (params.declaredMimeType || '').toLowerCase().trim();
    if (!ALLOWED_ATTACHMENT_MIMES.has(declaredMime)) {
      await this.logAudit(
        params.workspaceId,
        params.cardId,
        'attachment_validation_rejected',
        user.uid,
        `initUpload invalid_mime: ${declaredMime}`,
        undefined,
        auth.role
      );
      return { ok: false, httpStatus: 400, errorCode: 'invalid_mime' };
    }
    const mimeType = declaredMime as AllowedAttachmentMime;

    if (!Number.isFinite(params.declaredSizeBytes) || params.declaredSizeBytes <= 0) {
      return { ok: false, httpStatus: 400, errorCode: 'empty_file' };
    }
    if (params.declaredSizeBytes > MAX_ATTACHMENT_BYTES) {
      return { ok: false, httpStatus: 413, errorCode: 'file_too_large' };
    }

    const nameCheck = validateAndSanitizeAttachmentFileName(params.fileName, mimeType);
    if (!nameCheck.ok) {
      return { ok: false, httpStatus: 400, errorCode: nameCheck.code };
    }

    const expectedSha = params.expectedSha256Hex?.toLowerCase().trim();
    if (expectedSha && !SHA256_HEX_REGEX.test(expectedSha)) {
      return { ok: false, httpStatus: 400, errorCode: 'invalid_request', message: 'Invalid SHA-256 format' };
    }

    const now = this.nowFn();
    const existing = await this.driver.listAttachmentMetaForCard(params.workspaceId, params.cardId);
    const activeCount = existing.filter(
      (m) => m.status === 'ready' || (m.status === 'pending' && (!m.expiresAt || m.expiresAt > now.toISOString()))
    ).length;
    if (activeCount >= MAX_ATTACHMENTS_PER_CARD) {
      return { ok: false, httpStatus: 409, errorCode: 'max_attachments_reached' };
    }

    const attachmentId = generateServerAttachmentId();
    const storagePath = buildCanonicalAttachmentStorageKey(
      params.workspaceId,
      params.cardId,
      attachmentId,
      mimeType
    );
    if (!storagePath) {
      return { ok: false, httpStatus: 400, errorCode: 'invalid_context' };
    }

    const nowIso = now.toISOString();
    const expiresIso = new Date(now.getTime() + PENDING_UPLOAD_TTL_MS).toISOString();
    const meta: SharedAttachmentMetadata = {
      attachmentId,
      workspaceId: params.workspaceId,
      cardId: params.cardId,
      parentScope: auth.card.scope,
      ownerUid: auth.card.ownerUid,
      memberUids: [...auth.card.memberUids],
      storagePath,
      safeFileName: nameCheck.safeFileName,
      mimeType,
      sizeBytes: Math.trunc(params.declaredSizeBytes),
      sha256Hex: '',
      ...(expectedSha ? { expectedSha256Hex: expectedSha } : {}),
      status: 'pending',
      uploadedByUid: user.uid,
      uploadedByRole: auth.role,
      createdAt: nowIso,
      updatedAt: nowIso,
      expiresAt: expiresIso,
    };

    await this.driver.saveAttachmentMeta(meta);
    await this.logAudit(
      params.workspaceId,
      params.cardId,
      'attachment_init',
      user.uid,
      `Initialized pending attachment ${meta.safeFileName} (${meta.mimeType}, ${meta.sizeBytes} B)`,
      attachmentId,
      auth.role
    );

    return { ok: true, httpStatus: 201, data: meta };
  }

  /**
   * Phase 2a: Receive private binary payload, verify size + magic bytes + MIME + SHA-256 on server,
   * and store strictly in private binary storage under the canonical storagePath (NEVER in Firestore metadata).
   */
  async uploadBinary(
    user: VerifiedServerUser | null | undefined,
    params: {
      workspaceId: string;
      cardId: string;
      attachmentId: string;
      contentType: string;
      bytes: Uint8Array;
    }
  ): Promise<ServerAttachmentResult<{ attachmentId: string; sizeBytes: number; sha256Hex: string }>> {
    const auth = await authorizeServerParentCard(this.driver, user, params.workspaceId, params.cardId, 'upload');
    if (!auth.allowed || !auth.role || !user) {
      return { ok: false, httpStatus: auth.httpStatus, errorCode: auth.errorCode };
    }
    if (!isValidAttachmentEntityId(params.attachmentId)) {
      return { ok: false, httpStatus: 400, errorCode: 'invalid_context' };
    }

    const meta = await this.driver.getAttachmentMeta(params.workspaceId, params.cardId, params.attachmentId);
    if (!meta || meta.workspaceId !== params.workspaceId || meta.cardId !== params.cardId) {
      return { ok: false, httpStatus: 404, errorCode: 'not_found' };
    }
    if (meta.uploadedByUid !== user.uid && auth.role !== 'Administratör') {
      return { ok: false, httpStatus: 403, errorCode: 'not_card_member' };
    }
    if (meta.status !== 'pending') {
      return { ok: false, httpStatus: 409, errorCode: 'invalid_state' };
    }
    const nowIso = this.nowFn().toISOString();
    if (meta.expiresAt && meta.expiresAt < nowIso) {
      return { ok: false, httpStatus: 410, errorCode: 'upload_expired' };
    }

    if (!(params.bytes instanceof Uint8Array) || params.bytes.byteLength <= 0) {
      return { ok: false, httpStatus: 400, errorCode: 'empty_file' };
    }
    if (params.bytes.byteLength > MAX_ATTACHMENT_BYTES) {
      return { ok: false, httpStatus: 413, errorCode: 'file_too_large' };
    }

    const declaredContentType = (params.contentType || '').split(';')[0].toLowerCase().trim();
    if (declaredContentType && declaredContentType !== meta.mimeType && declaredContentType !== 'application/octet-stream') {
      return { ok: false, httpStatus: 400, errorCode: 'invalid_mime' };
    }

    // Server-side magic bytes verification (never trust client Content-Type)
    const detectedMime = detectImageMimeFromBytes(params.bytes);
    if (!detectedMime || detectedMime !== meta.mimeType) {
      await this.logAudit(
        params.workspaceId,
        params.cardId,
        'attachment_validation_rejected',
        user.uid,
        `uploadBinary signature_mismatch (expected ${meta.mimeType}, detected ${detectedMime || 'unknown'})`,
        meta.attachmentId,
        auth.role
      );
      return { ok: false, httpStatus: 400, errorCode: 'signature_mismatch' };
    }

    if (
      !isCanonicalAttachmentStorageKey(
        meta.storagePath,
        meta.workspaceId,
        meta.cardId,
        meta.attachmentId,
        meta.mimeType
      )
    ) {
      return { ok: false, httpStatus: 400, errorCode: 'invalid_context' };
    }

    const sha256Hex = computeServerSha256Hex(params.bytes);
    if (meta.expectedSha256Hex && meta.expectedSha256Hex !== sha256Hex) {
      await this.logAudit(
        params.workspaceId,
        params.cardId,
        'attachment_validation_rejected',
        user.uid,
        `uploadBinary checksum_mismatch`,
        meta.attachmentId,
        auth.role
      );
      return { ok: false, httpStatus: 400, errorCode: 'checksum_mismatch' };
    }

    const copy = new Uint8Array(params.bytes.byteLength);
    copy.set(params.bytes);
    await this.driver.putPrivateBinary({
      storagePath: meta.storagePath,
      contentType: meta.mimeType,
      bytes: copy,
      sha256Hex,
      sizeBytes: copy.byteLength,
      uploadedAt: nowIso,
    });

    await this.logAudit(
      params.workspaceId,
      params.cardId,
      'attachment_binary_uploaded',
      user.uid,
      `Stored private binary (${copy.byteLength} B, sha256=${sha256Hex.slice(0, 12)}...)`,
      meta.attachmentId,
      auth.role
    );

    return {
      ok: true,
      httpStatus: 200,
      data: {
        attachmentId: meta.attachmentId,
        sizeBytes: copy.byteLength,
        sha256Hex,
      },
    };
  }

  /**
   * Phase 2b: Atomic, idempotent finalize.
   * Re-verifies stored binary existence, size, magic bytes, and SHA-256 before transitioning `pending` -> `ready`.
   */
  async finalizeUpload(
    user: VerifiedServerUser | null | undefined,
    params: {
      workspaceId: string;
      cardId: string;
      attachmentId: string;
      expectedSha256Hex?: string;
    }
  ): Promise<ServerAttachmentResult<SharedAttachmentMetadata>> {
    const auth = await authorizeServerParentCard(this.driver, user, params.workspaceId, params.cardId, 'upload');
    if (!auth.allowed || !auth.role || !user) {
      return { ok: false, httpStatus: auth.httpStatus, errorCode: auth.errorCode };
    }
    if (!isValidAttachmentEntityId(params.attachmentId)) {
      return { ok: false, httpStatus: 400, errorCode: 'invalid_context' };
    }

    const meta = await this.driver.getAttachmentMeta(params.workspaceId, params.cardId, params.attachmentId);
    if (!meta || meta.workspaceId !== params.workspaceId || meta.cardId !== params.cardId) {
      return { ok: false, httpStatus: 404, errorCode: 'not_found' };
    }

    // Idempotent retry: already finalized to `ready`
    if (meta.status === 'ready') {
      const requestedSha = params.expectedSha256Hex?.toLowerCase().trim();
      if (requestedSha && requestedSha !== meta.sha256Hex) {
        return { ok: false, httpStatus: 400, errorCode: 'checksum_mismatch' };
      }
      return { ok: true, httpStatus: 200, data: meta, idempotent: true };
    }

    if (meta.status === 'deleted') {
      return { ok: false, httpStatus: 409, errorCode: 'invalid_state' };
    }

    if (meta.uploadedByUid !== user.uid && auth.role !== 'Administratör') {
      return { ok: false, httpStatus: 403, errorCode: 'not_card_member' };
    }

    const nowIso = this.nowFn().toISOString();
    if (meta.expiresAt && meta.expiresAt < nowIso) {
      return { ok: false, httpStatus: 410, errorCode: 'upload_expired' };
    }

    const binary = await this.driver.getPrivateBinary(meta.storagePath);
    if (!binary || !(binary.bytes instanceof Uint8Array) || binary.bytes.byteLength <= 0) {
      return { ok: false, httpStatus: 409, errorCode: 'binary_missing' };
    }
    if (binary.bytes.byteLength > MAX_ATTACHMENT_BYTES) {
      await this.driver.deletePrivateBinary(meta.storagePath);
      return { ok: false, httpStatus: 413, errorCode: 'file_too_large' };
    }

    const detectedMime = detectImageMimeFromBytes(binary.bytes);
    if (!detectedMime || detectedMime !== meta.mimeType) {
      await this.driver.deletePrivateBinary(meta.storagePath);
      return { ok: false, httpStatus: 400, errorCode: 'signature_mismatch' };
    }

    const verifiedSha256 = computeServerSha256Hex(binary.bytes);
    const expectedSha = (params.expectedSha256Hex || meta.expectedSha256Hex || '').toLowerCase().trim();
    if (expectedSha && expectedSha !== verifiedSha256) {
      return { ok: false, httpStatus: 400, errorCode: 'checksum_mismatch' };
    }

    const finalizedMeta: SharedAttachmentMetadata = {
      ...meta,
      sizeBytes: binary.bytes.byteLength,
      sha256Hex: verifiedSha256,
      status: 'ready',
      finalizedAt: nowIso,
      updatedAt: nowIso,
    };

    await this.driver.saveAttachmentMeta(finalizedMeta);
    await this.logAudit(
      params.workspaceId,
      params.cardId,
      'attachment_finalized',
      user.uid,
      `Finalized attachment ${finalizedMeta.safeFileName} (sha256=${verifiedSha256.slice(0, 12)}...)`,
      finalizedMeta.attachmentId,
      auth.role
    );

    return { ok: true, httpStatus: 200, data: finalizedMeta };
  }

  /**
   * Lists only `ready` attachments authorized for the caller on `(workspaceId, cardId)`.
   */
  async listAttachments(
    user: VerifiedServerUser | null | undefined,
    params: { workspaceId: string; cardId: string }
  ): Promise<ServerAttachmentResult<SharedAttachmentMetadata[]>> {
    const auth = await authorizeServerParentCard(this.driver, user, params.workspaceId, params.cardId, 'read');
    if (!auth.allowed) {
      return { ok: false, httpStatus: auth.httpStatus, errorCode: auth.errorCode };
    }

    const all = await this.driver.listAttachmentMetaForCard(params.workspaceId, params.cardId);
    const ready = all
      .filter(
        (m) =>
          m.status === 'ready' &&
          m.workspaceId === params.workspaceId &&
          m.cardId === params.cardId &&
          isCanonicalAttachmentStorageKey(m.storagePath, m.workspaceId, m.cardId, m.attachmentId, m.mimeType)
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    return { ok: true, httpStatus: 200, data: ready };
  }

  /**
   * Returns private binary bytes only after server-side parent authorization and `status === 'ready'` check.
   */
  async readAttachmentBinary(
    user: VerifiedServerUser | null | undefined,
    params: { workspaceId: string; cardId: string; attachmentId: string }
  ): Promise<ServerAttachmentResult<{ meta: SharedAttachmentMetadata; bytes: Uint8Array }>> {
    const auth = await authorizeServerParentCard(this.driver, user, params.workspaceId, params.cardId, 'read');
    if (!auth.allowed) {
      return { ok: false, httpStatus: auth.httpStatus, errorCode: auth.errorCode };
    }
    if (!isValidAttachmentEntityId(params.attachmentId)) {
      return { ok: false, httpStatus: 400, errorCode: 'invalid_context' };
    }

    const meta = await this.driver.getAttachmentMeta(params.workspaceId, params.cardId, params.attachmentId);
    if (
      !meta ||
      meta.status !== 'ready' ||
      meta.workspaceId !== params.workspaceId ||
      meta.cardId !== params.cardId
    ) {
      return { ok: false, httpStatus: 404, errorCode: 'not_found' };
    }
    if (
      !isCanonicalAttachmentStorageKey(meta.storagePath, meta.workspaceId, meta.cardId, meta.attachmentId, meta.mimeType)
    ) {
      return { ok: false, httpStatus: 404, errorCode: 'not_found' };
    }

    const binary = await this.driver.getPrivateBinary(meta.storagePath);
    if (!binary) {
      return { ok: false, httpStatus: 404, errorCode: 'not_found' };
    }

    return { ok: true, httpStatus: 200, data: { meta, bytes: binary.bytes } };
  }

  /**
   * Soft-deletes metadata (`status: 'deleted'`) and deletes the private binary object.
   * Strictly denies read-only Auditor and unauthorized cross-unit/cross-tenant callers.
   */
  async deleteAttachment(
    user: VerifiedServerUser | null | undefined,
    params: { workspaceId: string; cardId: string; attachmentId: string }
  ): Promise<ServerAttachmentResult<{ deletedId: string }>> {
    const auth = await authorizeServerParentCard(this.driver, user, params.workspaceId, params.cardId, 'delete');
    if (!auth.allowed || !auth.role || !user) {
      if (user?.uid && isValidAttachmentEntityId(params.workspaceId)) {
        await this.logAudit(
          params.workspaceId,
          params.cardId,
          'attachment_access_denied',
          user.uid,
          `deleteAttachment denied: ${auth.errorCode}`,
          params.attachmentId
        );
      }
      return { ok: false, httpStatus: auth.httpStatus, errorCode: auth.errorCode };
    }
    if (!isValidAttachmentEntityId(params.attachmentId)) {
      return { ok: false, httpStatus: 400, errorCode: 'invalid_context' };
    }

    const meta = await this.driver.getAttachmentMeta(params.workspaceId, params.cardId, params.attachmentId);
    if (!meta || meta.workspaceId !== params.workspaceId || meta.cardId !== params.cardId) {
      return { ok: false, httpStatus: 404, errorCode: 'not_found' };
    }
    if (meta.status === 'deleted') {
      return { ok: true, httpStatus: 200, data: { deletedId: meta.attachmentId }, idempotent: true };
    }

    const nowIso = this.nowFn().toISOString();
    const deletedMeta: SharedAttachmentMetadata = {
      ...meta,
      status: 'deleted',
      deletedAt: nowIso,
      deletedByUid: user.uid,
      deletedReason: 'user_deleted',
      updatedAt: nowIso,
    };

    await this.driver.saveAttachmentMeta(deletedMeta);
    await this.driver.deletePrivateBinary(meta.storagePath);
    await this.logAudit(
      params.workspaceId,
      params.cardId,
      'attachment_deleted',
      user.uid,
      `Deleted attachment ${meta.safeFileName}`,
      meta.attachmentId,
      auth.role
    );

    return { ok: true, httpStatus: 200, data: { deletedId: meta.attachmentId } };
  }

  /**
   * Purges expired `pending` uploads and orphaned binary objects without ever touching `ready` attachments.
   */
  async cleanupExpiredOrphans(
    user: VerifiedServerUser | null | undefined,
    params: { workspaceId: string; nowIso?: string }
  ): Promise<ServerAttachmentResult<{ cleanedIds: string[] }>> {
    if (!user || !isValidAttachmentEntityId(user.uid) || !user.emailVerified) {
      return { ok: false, httpStatus: 401, errorCode: 'unauthenticated' };
    }
    if (!isValidAttachmentEntityId(params.workspaceId)) {
      return { ok: false, httpStatus: 400, errorCode: 'invalid_context' };
    }
    const workspace = await this.driver.getWorkspace(params.workspaceId);
    if (!workspace) {
      return { ok: false, httpStatus: 403, errorCode: 'cross_tenant_denied' };
    }
    const member = await this.driver.getMember(params.workspaceId, user.uid);
    const actualRole: SafeQmsRole = member
      ? member.safeqmsRole
      : workspace.ownerUid === user.uid
        ? 'Administratör'
        : 'Basic user';
    if (actualRole !== 'Administratör') {
      return { ok: false, httpStatus: 403, errorCode: 'admin_required' };
    }

    const cutoffIso = params.nowIso || this.nowFn().toISOString();
    const pendingList = await this.driver.listPendingAttachmentMetaForWorkspace(params.workspaceId);
    const cleanedIds: string[] = [];

    for (const meta of pendingList) {
      if (meta.status !== 'pending') continue;
      if (!meta.expiresAt || meta.expiresAt >= cutoffIso) continue;

      await this.driver.deletePrivateBinary(meta.storagePath);
      await this.driver.saveAttachmentMeta({
        ...meta,
        status: 'deleted',
        deletedAt: cutoffIso,
        deletedByUid: user.uid,
        deletedReason: 'orphan_expired',
        updatedAt: cutoffIso,
      });
      cleanedIds.push(meta.attachmentId);
      await this.logAudit(
        params.workspaceId,
        meta.cardId,
        'attachment_orphan_cleaned',
        user.uid,
        `Cleaned expired pending attachment ${meta.attachmentId}`,
        meta.attachmentId,
        actualRole
      );
    }

    return { ok: true, httpStatus: 200, data: { cleanedIds } };
  }
}

/**
 * Isolated Emulator / Integration Persistence Driver.
 * Strictly separates Firestore-like metadata docs from private Storage-like binary objects
 * (zero base64/binary in metadata) for real HTTP multi-session testing.
 */
export interface EmulatorDriverFixture {
  workspaces: ServerWorkspaceRecord[];
  members: ServerMemberRecord[];
  pulseCards: ServerPulseCardRecord[];
}

export function createEmulatorPersistenceDriver(fixture: EmulatorDriverFixture) {
  const workspaces = new Map<string, ServerWorkspaceRecord>(fixture.workspaces.map((w) => [w.id, { ...w }]));
  const members = new Map<string, ServerMemberRecord>(
    fixture.members.map((m) => [`${m.workspaceId}::${m.uid}`, { ...m }])
  );
  const pulseCards = new Map<string, ServerPulseCardRecord>(
    fixture.pulseCards.map((c) => [`${c.workspaceId}::${c.id}`, { ...c }])
  );
  const metadataDocs = new Map<string, SharedAttachmentMetadata>();
  const privateBlobs = new Map<string, StoredPrivateBinary>();
  const auditEvents: SharedAttachmentAuditEvent[] = [];

  const metaKey = (workspaceId: string, cardId: string, attachmentId: string) =>
    `workspaces/${workspaceId}/pulseCards/${cardId}/attachments/${attachmentId}`;

  const driver: ServerAttachmentPersistenceDriver & {
    updatePulseCard: (workspaceId: string, cardId: string, patch: Partial<ServerPulseCardRecord>) => void;
    inspectAllMetadataDocs: () => Map<string, SharedAttachmentMetadata>;
    inspectAllPrivateBlobs: () => Map<string, StoredPrivateBinary>;
  } = {
    backendMode: 'isolated_emulator_harness',

    async getWorkspace(workspaceId) {
      return workspaces.get(workspaceId) || null;
    },
    async getMember(workspaceId, uid) {
      return members.get(`${workspaceId}::${uid}`) || null;
    },
    async getPulseCard(workspaceId, cardId) {
      return pulseCards.get(`${workspaceId}::${cardId}`) || null;
    },
    async getAttachmentMeta(workspaceId, cardId, attachmentId) {
      const doc = metadataDocs.get(metaKey(workspaceId, cardId, attachmentId));
      return doc ? { ...doc } : null;
    },
    async listAttachmentMetaForCard(workspaceId, cardId) {
      return Array.from(metadataDocs.values())
        .filter((d) => d.workspaceId === workspaceId && d.cardId === cardId)
        .map((d) => ({ ...d }));
    },
    async listPendingAttachmentMetaForWorkspace(workspaceId) {
      return Array.from(metadataDocs.values())
        .filter((d) => d.workspaceId === workspaceId && d.status === 'pending')
        .map((d) => ({ ...d }));
    },
    async saveAttachmentMeta(meta) {
      metadataDocs.set(metaKey(meta.workspaceId, meta.cardId, meta.attachmentId), { ...meta });
    },
    async putPrivateBinary(entry) {
      const copy = new Uint8Array(entry.bytes.byteLength);
      copy.set(entry.bytes);
      privateBlobs.set(entry.storagePath, { ...entry, bytes: copy });
    },
    async getPrivateBinary(storagePath) {
      const found = privateBlobs.get(storagePath);
      if (!found) return null;
      const copy = new Uint8Array(found.bytes.byteLength);
      copy.set(found.bytes);
      return { ...found, bytes: copy };
    },
    async deletePrivateBinary(storagePath) {
      privateBlobs.delete(storagePath);
    },
    async appendAuditEvent(event) {
      auditEvents.push({ ...event });
    },
    async listAuditEvents(workspaceId) {
      return auditEvents.filter((e) => e.workspaceId === workspaceId).map((e) => ({ ...e }));
    },
    updatePulseCard(workspaceId, cardId, patch) {
      const key = `${workspaceId}::${cardId}`;
      const existing = pulseCards.get(key);
      if (existing) {
        pulseCards.set(key, { ...existing, ...patch });
      }
    },
    inspectAllMetadataDocs() {
      return new Map(metadataDocs);
    },
    inspectAllPrivateBlobs() {
      return new Map(privateBlobs);
    },
  };

  return driver;
}

export { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_CARD, MIME_TO_CANONICAL_EXT };
