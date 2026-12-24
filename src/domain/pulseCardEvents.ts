import type { PulseCard, PulseComment, SafeQmsRole } from '../types/safeqms';
import { blockerMatchesScope } from './syncEngine';

export const LEGACY_PULSE_COMMENTS_CAP = 50;
export const LEGACY_PULSE_COMMENTS_WARN_THRESHOLD = 40;
export const DEFAULT_EVENT_PAGE_SIZE = 25;
export const MAX_EVENT_TEXT_LENGTH = 1000;
export const PULSE_CARD_EVENT_SUBCOLLECTION = 'events';

export type PulseCardEventType =
  | 'comment'
  | 'status_change'
  | 'completed'
  | 'reopened'
  | 'escalated'
  | 'delegated'
  | 'blocker_sync'
  | 'legacy_unclassified';

export type PulseCardEventSource = 'subcollection' | 'legacy_migrated' | 'legacy_live';

export type PulseCardHistoryMode = 'legacy_guarded' | 'subcollection_enabled';

export type PulseCardEventErrorCode =
  | 'unauthenticated'
  | 'email_not_verified'
  | 'cross_tenant_denied'
  | 'not_workspace_member'
  | 'not_card_member'
  | 'scope_out_of_bounds'
  | 'readonly_role_denied'
  | 'not_found'
  | 'invalid_context'
  | 'invalid_text'
  | 'invalid_idempotency_key'
  | 'append_only_denied'
  | 'legacy_cap_reached'
  | 'storage_error';

export interface PulseCardEventRecord {
  eventId: string;
  workspaceId: string;
  cardId: string;
  eventType: PulseCardEventType;
  source: PulseCardEventSource;
  text: string;
  /** Real authenticated UID (never rolePreview). 'legacy_unrecorded' only when migrating historical entries without UID. */
  actorUid: string;
  actorDisplayName: string;
  actorRole: SafeQmsRole | 'legacy_recorded';
  /** Server-assigned epoch ms (never client clock). */
  createdAtMs: number;
  /** Server-assigned ISO timestamp (or preserved historical YYYY-MM-DD for legacy entries). */
  createdAtIso: string;
  /** Monotonic server-assigned sequence per card for deterministic ordering within the same millisecond. */
  serverSequence: number;
  idempotencyKey: string;
  cardStatusAfter?: PulseCard['status'];
  blockerId?: string;
  delegatedToScope?: string;
  delegatedToOwner?: string;
  legacyIndex?: number;
  legacyAt?: string;
  legacyBy?: string;
  legacyFingerprint?: string;
}

export interface LegacyCapacityEvaluation {
  currentCount: number;
  cap: number;
  warnThreshold: number;
  remaining: number;
  isWarning: boolean;
  isAtOrOverCap: boolean;
}

export interface LegacySafeAppendResult {
  ok: boolean;
  comments?: PulseComment[];
  errorCode?: 'legacy_cap_reached' | 'invalid_text';
  capacity: LegacyCapacityEvaluation;
}

export interface PulseCardEventAuthContext {
  uid: string;
  emailVerified: boolean;
  displayName?: string;
  /** Ignored by server/adapter authorization; real role is ALWAYS read from workspace member record. */
  rolePreview?: SafeQmsRole | null;
}

export interface PulseCardEventMemberRecord {
  uid: string;
  workspaceId: string;
  displayName: string;
  safeqmsRole: SafeQmsRole;
  assignedSite?: string;
  assignedDepartment?: string;
  allowedUnitScopes?: string[];
}

export interface PulseCardEventWorkspaceRecord {
  id: string;
  ownerUid: string;
  memberUids: string[];
}

export interface PulseCardEventCardRecord {
  id: string;
  workspaceId: string;
  ownerUid: string;
  memberUids: string[];
  scope: string;
  status: PulseCard['status'];
  routeType: PulseCard['routeType'];
  owner: string;
  title: string;
  blockerId?: string;
  delegatedBy?: string;
  delegatedAt?: string;
  delegationNote?: string;
  comments: PulseComment[];
}

export interface PulseCardEventOperationResult<T> {
  ok: boolean;
  data?: T;
  errorCode?: PulseCardEventErrorCode;
  idempotent?: boolean;
}

export interface PulseCardEventsPage {
  events: PulseCardEventRecord[];
  hasMore: boolean;
  nextBeforeSequence: number | null;
  totalCount: number;
  mode: PulseCardHistoryMode;
}

export interface PulseCardAtomicMutationInput {
  workspaceId: string;
  cardId: string;
  idempotencyKey: string;
  eventType: Exclude<PulseCardEventType, 'comment' | 'legacy_unclassified'>;
  text: string;
  nextStatus?: PulseCard['status'];
  nextRouteType?: PulseCard['routeType'];
  blockerId?: string;
  nextScope?: string;
  nextOwner?: string;
  delegationNote?: string;
}

export interface PulseCardEventHistoryAdapter {
  readonly mode: PulseCardHistoryMode;
  listEventsPage(
    auth: PulseCardEventAuthContext,
    params: { workspaceId: string; cardId: string; pageSize?: number; beforeSequence?: number }
  ): Promise<PulseCardEventOperationResult<PulseCardEventsPage>>;
  appendComment(
    auth: PulseCardEventAuthContext,
    params: { workspaceId: string; cardId: string; text: string; idempotencyKey: string }
  ): Promise<PulseCardEventOperationResult<PulseCardEventRecord>>;
  mutateCardWithEvent(
    auth: PulseCardEventAuthContext,
    params: PulseCardAtomicMutationInput
  ): Promise<PulseCardEventOperationResult<{ card: PulseCardEventCardRecord; event: PulseCardEventRecord }>>;
  migrateLegacyCardComments(
    auth: PulseCardEventAuthContext,
    params: { workspaceId: string; cardId: string }
  ): Promise<PulseCardEventOperationResult<{ migratedCount: number; skippedAlreadyMigrated: number; totalLegacy: number }>>;
  getCard(
    auth: PulseCardEventAuthContext,
    workspaceId: string,
    cardId: string
  ): Promise<PulseCardEventOperationResult<PulseCardEventCardRecord>>;
  attemptUpdateEvent(
    auth: PulseCardEventAuthContext,
    workspaceId: string,
    cardId: string,
    eventId: string,
    patch: Partial<PulseCardEventRecord>
  ): Promise<PulseCardEventOperationResult<never>>;
  attemptDeleteEvent(
    auth: PulseCardEventAuthContext,
    workspaceId: string,
    cardId: string,
    eventId: string
  ): Promise<PulseCardEventOperationResult<never>>;
}

const VALID_ENTITY_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_IDEMPOTENCY_KEY_RE = /^[a-zA-Z0-9_-]{6,80}$/;

export function isValidEventEntityId(value: string | undefined | null): value is string {
  return typeof value === 'string' && VALID_ENTITY_ID_RE.test(value);
}

export function isValidIdempotencyKey(value: string | undefined | null): value is string {
  return typeof value === 'string' && VALID_IDEMPOTENCY_KEY_RE.test(value);
}

export function generateIdempotencyKey(prefix = 'op'): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'op';
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${safePrefix}_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  const rand = Math.random().toString(36).slice(2, 12);
  return `${safePrefix}_${Date.now().toString(36)}_${rand}`;
}

/**
 * Evaluates current capacity of a legacy `card.comments[]` array against the live
 * Firestore rule ceiling (`comments.size() <= 50`).
 */
export function evaluateLegacyCommentCapacity(
  comments: PulseComment[] | undefined | null
): LegacyCapacityEvaluation {
  const currentCount = Array.isArray(comments) ? comments.length : 0;
  const remaining = Math.max(0, LEGACY_PULSE_COMMENTS_CAP - currentCount);
  return {
    currentCount,
    cap: LEGACY_PULSE_COMMENTS_CAP,
    warnThreshold: LEGACY_PULSE_COMMENTS_WARN_THRESHOLD,
    remaining,
    isWarning: currentCount >= LEGACY_PULSE_COMMENTS_WARN_THRESHOLD && currentCount < LEGACY_PULSE_COMMENTS_CAP,
    isAtOrOverCap: currentCount >= LEGACY_PULSE_COMMENTS_CAP,
  };
}

/**
 * Non-truncating legacy guard:
 * - Under 50 entries: appends normally without `.slice(-50)` (preserving 100% compatibility
 *   with live `firestore.rules` `comments.size() <= 50`).
 * - At or above 50 entries: REFUSES the destructive append rather than silently dropping the
 *   oldest comment/event!
 */
export function appendLegacyCommentSafe(
  existingComments: PulseComment[] | undefined | null,
  entry: PulseComment
): LegacySafeAppendResult {
  const list = Array.isArray(existingComments) ? existingComments : [];
  const capacity = evaluateLegacyCommentCapacity(list);
  const cleanText = String(entry.text || '').trim().slice(0, 500);
  if (!cleanText) {
    return { ok: false, errorCode: 'invalid_text', capacity };
  }
  if (capacity.isAtOrOverCap) {
    return { ok: false, errorCode: 'legacy_cap_reached', capacity };
  }
  const cleanEntry: PulseComment = {
    by: String(entry.by || 'Unknown').trim().slice(0, 120) || 'Unknown',
    at: String(entry.at || '').trim().slice(0, 40),
    text: cleanText,
  };
  return {
    ok: true,
    comments: [...list, cleanEntry],
    capacity: evaluateLegacyCommentCapacity([...list, cleanEntry]),
  };
}

/**
 * Categorizes legacy `card.comments[]` strings strictly by exact known system prefixes.
 * Any entry whose exact type cannot be guaranteed is labeled `'legacy_unclassified'`
 * (never guessed or fabricated).
 */
export function classifyLegacyCommentText(text: string): PulseCardEventType {
  const trimmed = String(text || '').trim();
  if (
    trimmed.startsWith('✓ Closed via Blocker ') ||
    trimmed.startsWith('✓ Closed via PDCA decision ')
  ) {
    return 'blocker_sync';
  }
  if (trimmed === '✓ Marked Done') {
    return 'completed';
  }
  if (trimmed === 'Reopened card') {
    return 'reopened';
  }
  if (
    trimmed.startsWith('↑ Escalated ') ||
    trimmed.startsWith('↑ Re-escalated ')
  ) {
    return 'escalated';
  }
  if (trimmed.startsWith('↳ Delegated to ')) {
    return 'delegated';
  }
  if (trimmed.startsWith('Moved to ')) {
    return 'status_change';
  }
  return 'legacy_unclassified';
}

/**
 * Deterministic 64-bit FNV-1a hex fingerprint for legacy comment deduplication and stable IDs.
 */
export function computeLegacyEntryFingerprint(index: number, entry: PulseComment): string {
  const canonical = `${index}|${String(entry.by || '').trim()}|${String(entry.at || '').trim()}|${String(entry.text || '').trim()}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function buildLegacyEventId(index: number, entry: PulseComment): string {
  const fp = computeLegacyEntryFingerprint(index, entry);
  return `legacy_${String(index).padStart(4, '0')}_${fp}`;
}

export function buildStableEventId(idempotencyKey: string): string {
  const safe = idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  return `evt_${safe}`;
}

export function buildPulseCardEventDocPath(
  workspaceId: string,
  cardId: string,
  eventId: string
): string {
  return `workspaces/${workspaceId}/pulseCards/${cardId}/${PULSE_CARD_EVENT_SUBCOLLECTION}/${eventId}`;
}

function parseLegacyDateMs(at: string, fallbackOffsetIndex: number): number {
  const parsed = Date.parse(at);
  if (Number.isFinite(parsed)) {
    return parsed + fallbackOffsetIndex;
  }
  return fallbackOffsetIndex;
}

/**
 * Produces a read-union of subcollection events + any unmigrated legacy `card.comments[]`
 * (including entries written by parallel older clients), deduplicated strictly by
 * `(legacyIndex, legacyFingerprint)` and sorted deterministically chronologically.
 */
export function mergeLegacyAndSubcollectionEvents(
  legacyComments: PulseComment[] | undefined | null,
  subcollectionEvents: PulseCardEventRecord[],
  workspaceId: string,
  cardId: string
): PulseCardEventRecord[] {
  const legacyList = Array.isArray(legacyComments) ? legacyComments : [];
  const migratedFingerprints = new Set<string>();
  const migratedIndices = new Set<number>();

  for (const evt of subcollectionEvents) {
    if (evt.legacyFingerprint) migratedFingerprints.add(evt.legacyFingerprint);
    if (typeof evt.legacyIndex === 'number') migratedIndices.add(evt.legacyIndex);
  }

  const unmigratedLegacy: PulseCardEventRecord[] = [];
  legacyList.forEach((entry, idx) => {
    const fp = computeLegacyEntryFingerprint(idx, entry);
    if (migratedFingerprints.has(fp) || migratedIndices.has(idx)) {
      return;
    }
    unmigratedLegacy.push({
      eventId: buildLegacyEventId(idx, entry),
      workspaceId,
      cardId,
      eventType: classifyLegacyCommentText(entry.text),
      source: 'legacy_live',
      text: entry.text,
      actorUid: 'legacy_unrecorded',
      actorDisplayName: entry.by || 'Unknown',
      actorRole: 'legacy_recorded',
      createdAtMs: parseLegacyDateMs(entry.at, idx),
      createdAtIso: entry.at || '',
      // Unmigrated legacy entries use negative/zero-anchored sequence strictly below subcollection positive sequences
      serverSequence: -1_000_000 + idx,
      idempotencyKey: buildLegacyEventId(idx, entry),
      legacyIndex: idx,
      legacyAt: entry.at,
      legacyBy: entry.by,
      legacyFingerprint: fp,
    });
  });

  const combined = [...unmigratedLegacy, ...subcollectionEvents];
  combined.sort((a, b) => {
    // 1. Both legacy (migrated or live): preserve original legacyIndex order strictly
    if (typeof a.legacyIndex === 'number' && typeof b.legacyIndex === 'number') {
      return a.legacyIndex - b.legacyIndex;
    }
    // 2. Subcollection events have strictly monotonic positive serverSequence; legacy_live uses negative
    if (a.serverSequence !== b.serverSequence) {
      return a.serverSequence - b.serverSequence;
    }
    if (a.createdAtMs !== b.createdAtMs) {
      return a.createdAtMs - b.createdAtMs;
    }
    return a.eventId.localeCompare(b.eventId);
  });
  return combined;
}

/**
 * Checks whether a member with real DB role & assigned unit scope is permitted to view/act
 * on a card with `cardScope`. Never trusts UI `rolePreview`.
 */
export function memberCanAccessPulseCardScope(
  member: Pick<PulseCardEventMemberRecord, 'safeqmsRole' | 'assignedSite' | 'assignedDepartment' | 'allowedUnitScopes'>,
  cardScope: string
): boolean {
  if (
    member.safeqmsRole === 'Administratör' ||
    member.safeqmsRole === 'General director' ||
    member.safeqmsRole === 'QMS auditor' ||
    member.safeqmsRole === 'Auditor'
  ) {
    // Organization-wide roles (including Auditor) may read across their workspace unless explicitly narrowed
    if (member.allowedUnitScopes && member.allowedUnitScopes.length > 0) {
      return member.allowedUnitScopes.some((allowed) => blockerMatchesScope(cardScope, allowed));
    }
    return true;
  }

  if (member.allowedUnitScopes && member.allowedUnitScopes.length > 0) {
    return member.allowedUnitScopes.some((allowed) => blockerMatchesScope(cardScope, allowed));
  }
  if (member.assignedDepartment && blockerMatchesScope(cardScope, member.assignedDepartment)) {
    return true;
  }
  if (
    member.safeqmsRole === 'Department director' &&
    !member.assignedDepartment &&
    member.assignedSite &&
    blockerMatchesScope(cardScope, member.assignedSite)
  ) {
    return true;
  }
  return false;
}

export function authorizePulseCardEventAccess(params: {
  auth: PulseCardEventAuthContext | null | undefined;
  workspace: PulseCardEventWorkspaceRecord | null | undefined;
  member: PulseCardEventMemberRecord | null | undefined;
  card: PulseCardEventCardRecord | null | undefined;
  workspaceId: string;
  cardId: string;
  operation: 'read' | 'write';
}): { allowed: boolean; errorCode?: PulseCardEventErrorCode; resolvedRole?: SafeQmsRole; resolvedDisplayName?: string } {
  const { auth, workspace, member, card, workspaceId, cardId, operation } = params;
  if (!auth || !isValidEventEntityId(auth.uid)) {
    return { allowed: false, errorCode: 'unauthenticated' };
  }
  if (!auth.emailVerified) {
    return { allowed: false, errorCode: 'email_not_verified' };
  }
  if (!isValidEventEntityId(workspaceId) || !isValidEventEntityId(cardId)) {
    return { allowed: false, errorCode: 'invalid_context' };
  }
  if (!workspace || workspace.id !== workspaceId) {
    return { allowed: false, errorCode: 'cross_tenant_denied' };
  }
  const isWorkspaceMember =
    workspace.ownerUid === auth.uid ||
    (Array.isArray(workspace.memberUids) && workspace.memberUids.includes(auth.uid));
  if (!isWorkspaceMember) {
    return { allowed: false, errorCode: 'not_workspace_member' };
  }
  if (!member || member.workspaceId !== workspaceId || member.uid !== auth.uid) {
    return { allowed: false, errorCode: 'not_workspace_member' };
  }
  if (!card || card.id !== cardId) {
    return { allowed: false, errorCode: 'not_found' };
  }
  if (card.workspaceId !== workspaceId) {
    return { allowed: false, errorCode: 'cross_tenant_denied' };
  }

  // Strictly use real DB role — NEVER trust auth.rolePreview
  const actualRole = member.safeqmsRole;
  if (operation === 'write' && actualRole === 'Auditor') {
    return { allowed: false, errorCode: 'readonly_role_denied' };
  }

  const isAdmin = actualRole === 'Administratör';
  if (!isAdmin) {
    const isCardMember =
      card.ownerUid === auth.uid ||
      (Array.isArray(card.memberUids) && card.memberUids.includes(auth.uid));
    if (!isCardMember) {
      return { allowed: false, errorCode: 'not_card_member' };
    }
    if (!memberCanAccessPulseCardScope(member, card.scope)) {
      return { allowed: false, errorCode: 'scope_out_of_bounds' };
    }
  }

  return {
    allowed: true,
    resolvedRole: actualRole,
    resolvedDisplayName: member.displayName || auth.displayName || auth.uid,
  };
}

export interface InMemoryPulseCardEventFixture {
  workspaces: PulseCardEventWorkspaceRecord[];
  members: PulseCardEventMemberRecord[];
  pulseCards: PulseCardEventCardRecord[];
  nowFn?: () => number;
}

/**
 * Isolated transactional append-only PulseCard event history adapter.
 * Models Firestore subcollection `/workspaces/{workspaceId}/pulseCards/{cardId}/events/{eventId}`
 * with serialized per-card atomic transactions, server-assigned timestamps + monotonic sequence,
 * idempotency keys, read-union with legacy `card.comments[]`, and rollback-safe legacy migration.
 */
export function createInMemoryPulseCardEventAdapter(
  fixture: InMemoryPulseCardEventFixture
): PulseCardEventHistoryAdapter & {
  /** Simulates an older parallel client appending directly to legacy `card.comments[]`. */
  simulateOldClientLegacyAppend: (workspaceId: string, cardId: string, comment: PulseComment) => boolean;
  /** Test/audit inspection of raw subcollection documents keyed by canonical path. */
  inspectRawSubcollectionDocs: () => Map<string, PulseCardEventRecord>;
  /** Allows injecting a controlled clock (e.g. same millisecond for concurrent writer tests). */
  setClock: (fn: () => number) => void;
} {
  const workspaces = new Map<string, PulseCardEventWorkspaceRecord>(
    fixture.workspaces.map((w) => [w.id, { ...w, memberUids: [...w.memberUids] }])
  );
  const members = new Map<string, PulseCardEventMemberRecord>(
    fixture.members.map((m) => [`${m.workspaceId}::${m.uid}`, { ...m }])
  );
  const cards = new Map<string, PulseCardEventCardRecord>(
    fixture.pulseCards.map((c) => [
      `${c.workspaceId}::${c.id}`,
      {
        ...c,
        memberUids: [...c.memberUids],
        comments: (c.comments || []).map((cm) => ({ ...cm })),
      },
    ])
  );

  // Subcollection store keyed by canonical path: workspaces/{wsId}/pulseCards/{cardId}/events/{eventId}
  const eventDocs = new Map<string, PulseCardEventRecord>();
  // Per-card idempotency index: `${workspaceId}::${cardId}::${idempotencyKey}` -> eventId
  const idempotencyIndex = new Map<string, string>();
  // Per-card strictly monotonic server sequence counter
  const cardSequenceCounter = new Map<string, number>();
  // Per-card serialized transaction queue guaranteeing atomic concurrent writes
  const cardTxQueue = new Map<string, Promise<unknown>>();

  let clockFn: () => number = fixture.nowFn ?? (() => Date.now());

  const cardKey = (workspaceId: string, cardId: string) => `${workspaceId}::${cardId}`;

  const nextSequence = (workspaceId: string, cardId: string): number => {
    const key = cardKey(workspaceId, cardId);
    const next = (cardSequenceCounter.get(key) ?? 0) + 1;
    cardSequenceCounter.set(key, next);
    return next;
  };

  const withCardTransaction = <T>(
    workspaceId: string,
    cardId: string,
    work: () => Promise<T> | T
  ): Promise<T> => {
    const key = cardKey(workspaceId, cardId);
    const prev = cardTxQueue.get(key) ?? Promise.resolve();
    const run = prev.then(() => work());
    cardTxQueue.set(
      key,
      run.catch(() => undefined)
    );
    return run;
  };

  const getSubcollectionEventsForCard = (workspaceId: string, cardId: string): PulseCardEventRecord[] => {
    const prefix = `workspaces/${workspaceId}/pulseCards/${cardId}/${PULSE_CARD_EVENT_SUBCOLLECTION}/`;
    const list: PulseCardEventRecord[] = [];
    for (const [docPath, docData] of eventDocs.entries()) {
      if (docPath.startsWith(prefix)) {
        list.push({ ...docData });
      }
    }
    return list;
  };

  const authorize = (
    auth: PulseCardEventAuthContext,
    workspaceId: string,
    cardId: string,
    operation: 'read' | 'write'
  ) => {
    const workspace = workspaces.get(workspaceId) || null;
    const member = members.get(`${workspaceId}::${auth?.uid || ''}`) || null;
    const card = cards.get(cardKey(workspaceId, cardId)) || null;
    return {
      card,
      decision: authorizePulseCardEventAccess({
        auth,
        workspace,
        member,
        card,
        workspaceId,
        cardId,
        operation,
      }),
    };
  };

  return {
    mode: 'subcollection_enabled',

    async listEventsPage(auth, params) {
      const { workspaceId, cardId } = params;
      const { card, decision } = authorize(auth, workspaceId, cardId, 'read');
      if (!decision.allowed || !card) {
        return { ok: false, errorCode: decision.errorCode || 'not_found' };
      }

      const pageSize = Math.max(1, Math.min(100, Math.floor(params.pageSize ?? DEFAULT_EVENT_PAGE_SIZE)));
      const subEvents = getSubcollectionEventsForCard(workspaceId, cardId);
      const merged = mergeLegacyAndSubcollectionEvents(card.comments, subEvents, workspaceId, cardId);
      const totalCount = merged.length;

      const filtered =
        typeof params.beforeSequence === 'number'
          ? merged.filter((e) => e.serverSequence < params.beforeSequence!)
          : merged;

      const sliceStart = Math.max(0, filtered.length - pageSize);
      const pageEvents = filtered.slice(sliceStart);
      const hasMore = sliceStart > 0;
      const nextBeforeSequence = hasMore && pageEvents.length > 0 ? pageEvents[0].serverSequence : null;

      return {
        ok: true,
        data: {
          events: pageEvents,
          hasMore,
          nextBeforeSequence,
          totalCount,
          mode: 'subcollection_enabled',
        },
      };
    },

    async appendComment(auth, params) {
      const { workspaceId, cardId, idempotencyKey } = params;
      const cleanText = String(params.text || '').trim();
      if (!cleanText || cleanText.length > MAX_EVENT_TEXT_LENGTH) {
        return { ok: false, errorCode: 'invalid_text' };
      }
      if (!isValidIdempotencyKey(idempotencyKey)) {
        return { ok: false, errorCode: 'invalid_idempotency_key' };
      }

      return withCardTransaction(workspaceId, cardId, async () => {
        const { card, decision } = authorize(auth, workspaceId, cardId, 'write');
        if (!decision.allowed || !card || !decision.resolvedRole) {
          return { ok: false, errorCode: decision.errorCode || 'cross_tenant_denied' };
        }

        const idemKey = `${workspaceId}::${cardId}::${idempotencyKey}`;
        const existingEventId = idempotencyIndex.get(idemKey);
        if (existingEventId) {
          const existingDoc = eventDocs.get(buildPulseCardEventDocPath(workspaceId, cardId, existingEventId));
          if (existingDoc) {
            return { ok: true, idempotent: true, data: { ...existingDoc } };
          }
        }

        const nowMs = clockFn();
        const eventId = buildStableEventId(idempotencyKey);
        const seq = nextSequence(workspaceId, cardId);
        const record: PulseCardEventRecord = {
          eventId,
          workspaceId,
          cardId,
          eventType: 'comment',
          source: 'subcollection',
          text: cleanText,
          actorUid: auth.uid,
          actorDisplayName: decision.resolvedDisplayName || auth.uid,
          actorRole: decision.resolvedRole,
          createdAtMs: nowMs,
          createdAtIso: new Date(nowMs).toISOString(),
          serverSequence: seq,
          idempotencyKey,
        };

        eventDocs.set(buildPulseCardEventDocPath(workspaceId, cardId, eventId), record);
        idempotencyIndex.set(idemKey, eventId);
        return { ok: true, data: { ...record } };
      });
    },

    async mutateCardWithEvent(auth, params) {
      const { workspaceId, cardId, idempotencyKey } = params;
      const cleanText = String(params.text || '').trim();
      if (!cleanText || cleanText.length > MAX_EVENT_TEXT_LENGTH) {
        return { ok: false, errorCode: 'invalid_text' };
      }
      if (!isValidIdempotencyKey(idempotencyKey)) {
        return { ok: false, errorCode: 'invalid_idempotency_key' };
      }

      return withCardTransaction(workspaceId, cardId, async () => {
        const { card, decision } = authorize(auth, workspaceId, cardId, 'write');
        if (!decision.allowed || !card || !decision.resolvedRole) {
          return { ok: false, errorCode: decision.errorCode || 'cross_tenant_denied' };
        }

        const idemKey = `${workspaceId}::${cardId}::${idempotencyKey}`;
        const existingEventId = idempotencyIndex.get(idemKey);
        if (existingEventId) {
          const existingDoc = eventDocs.get(buildPulseCardEventDocPath(workspaceId, cardId, existingEventId));
          if (existingDoc) {
            return {
              ok: true,
              idempotent: true,
              data: { card: { ...card, comments: [...card.comments] }, event: { ...existingDoc } },
            };
          }
        }

        const nowMs = clockFn();
        const nowIso = new Date(nowMs).toISOString();
        const updatedCard: PulseCardEventCardRecord = {
          ...card,
          // Card identity is strictly immutable across escalation / delegation / reopen / done
          id: card.id,
          workspaceId: card.workspaceId,
          status: params.nextStatus ?? card.status,
          routeType: params.nextRouteType ?? card.routeType,
          blockerId: params.blockerId !== undefined ? params.blockerId : card.blockerId,
          scope: params.nextScope ? params.nextScope.slice(0, 120) : card.scope,
          owner: params.nextOwner ? params.nextOwner.slice(0, 120) : card.owner,
          delegatedBy:
            params.eventType === 'delegated'
              ? decision.resolvedDisplayName || decision.resolvedRole
              : card.delegatedBy,
          delegatedAt: params.eventType === 'delegated' ? nowIso.slice(0, 10) : card.delegatedAt,
          delegationNote:
            params.eventType === 'delegated'
              ? (params.delegationNote || '').slice(0, 500)
              : card.delegationNote,
          comments: [...card.comments], // Legacy array untouched (never truncated)
        };

        const eventId = buildStableEventId(idempotencyKey);
        const seq = nextSequence(workspaceId, cardId);
        const record: PulseCardEventRecord = {
          eventId,
          workspaceId,
          cardId,
          eventType: params.eventType,
          source: 'subcollection',
          text: cleanText,
          actorUid: auth.uid,
          actorDisplayName: decision.resolvedDisplayName || auth.uid,
          actorRole: decision.resolvedRole,
          createdAtMs: nowMs,
          createdAtIso: nowIso,
          serverSequence: seq,
          idempotencyKey,
          cardStatusAfter: updatedCard.status,
          ...(updatedCard.blockerId ? { blockerId: updatedCard.blockerId } : {}),
          ...(params.nextScope ? { delegatedToScope: params.nextScope } : {}),
          ...(params.nextOwner ? { delegatedToOwner: params.nextOwner } : {}),
        };

        // Atomic commit of card update + event doc together
        cards.set(cardKey(workspaceId, cardId), updatedCard);
        eventDocs.set(buildPulseCardEventDocPath(workspaceId, cardId, eventId), record);
        idempotencyIndex.set(idemKey, eventId);

        return {
          ok: true,
          data: {
            card: { ...updatedCard, comments: [...updatedCard.comments] },
            event: { ...record },
          },
        };
      });
    },

    async migrateLegacyCardComments(auth, params) {
      const { workspaceId, cardId } = params;
      return withCardTransaction(workspaceId, cardId, async () => {
        const { card, decision } = authorize(auth, workspaceId, cardId, 'write');
        if (!decision.allowed || !card) {
          return { ok: false, errorCode: decision.errorCode || 'cross_tenant_denied' };
        }

        const legacyList = Array.isArray(card.comments) ? card.comments : [];
        let migratedCount = 0;
        let skippedAlreadyMigrated = 0;

        for (let idx = 0; idx < legacyList.length; idx++) {
          const entry = legacyList[idx];
          const fp = computeLegacyEntryFingerprint(idx, entry);
          const eventId = buildLegacyEventId(idx, entry);
          const docPath = buildPulseCardEventDocPath(workspaceId, cardId, eventId);

          if (eventDocs.has(docPath)) {
            skippedAlreadyMigrated += 1;
            continue;
          }

          const record: PulseCardEventRecord = {
            eventId,
            workspaceId,
            cardId,
            eventType: classifyLegacyCommentText(entry.text),
            source: 'legacy_migrated',
            text: String(entry.text || '').trim().slice(0, MAX_EVENT_TEXT_LENGTH) || '(empty legacy entry)',
            actorUid: 'legacy_unrecorded',
            actorDisplayName: String(entry.by || 'Unknown').trim().slice(0, 120) || 'Unknown',
            actorRole: 'legacy_recorded',
            createdAtMs: parseLegacyDateMs(entry.at, idx),
            createdAtIso: String(entry.at || ''),
            // Migrated legacy records occupy negative-offset chronological slots ahead of new positive subcollection sequences
            serverSequence: -1_000_000 + idx,
            idempotencyKey: eventId,
            legacyIndex: idx,
            legacyAt: entry.at,
            legacyBy: entry.by,
            legacyFingerprint: fp,
          };

          eventDocs.set(docPath, record);
          idempotencyIndex.set(`${workspaceId}::${cardId}::${eventId}`, eventId);
          migratedCount += 1;
        }

        // Rollback-safe: legacy `card.comments[]` is intentionally preserved untouched!
        return {
          ok: true,
          data: {
            migratedCount,
            skippedAlreadyMigrated,
            totalLegacy: legacyList.length,
          },
        };
      });
    },

    async getCard(auth, workspaceId, cardId) {
      const { card, decision } = authorize(auth, workspaceId, cardId, 'read');
      if (!decision.allowed || !card) {
        return { ok: false, errorCode: decision.errorCode || 'not_found' };
      }
      return { ok: true, data: { ...card, comments: [...card.comments] } };
    },

    async attemptUpdateEvent() {
      return { ok: false, errorCode: 'append_only_denied' };
    },

    async attemptDeleteEvent() {
      return { ok: false, errorCode: 'append_only_denied' };
    },

    simulateOldClientLegacyAppend(workspaceId, cardId, comment) {
      const card = cards.get(cardKey(workspaceId, cardId));
      if (!card) return false;
      const guarded = appendLegacyCommentSafe(card.comments, comment);
      if (!guarded.ok || !guarded.comments) return false;
      cards.set(cardKey(workspaceId, cardId), {
        ...card,
        comments: guarded.comments,
      });
      return true;
    },

    inspectRawSubcollectionDocs() {
      return new Map(eventDocs);
    },

    setClock(fn) {
      clockFn = fn;
    },
  };
}
