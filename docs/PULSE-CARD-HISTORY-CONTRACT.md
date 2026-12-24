# PulseCard Traceable Event History (Without 50-Item Cap) — Audit, Architecture & Migration Contract

## 1. Verified Root Cause of Silent Truncation (Reproduced Before Changes)

Two coupled constraints caused silent loss of the oldest PulseCard comments and system events once a card exceeded 50 entries:

1. **Live Firestore Rule Cap (`firestore.rules`, line 666):**
   - `&& data.comments is list && data.comments.size() <= 50;`
2. **All 7 Destructive `.slice(-50)` Write Paths in `src/context/WorkspaceContext.tsx`:**
   1. `togglePulseCardDone` (line 2923)
   2. `escalatePulseCard` (line 3027)
   3. `movePulseCardStatus` (line 3057)
   4. `delegatePulseCard` (line 3079)
   5. `addPulseCardComment` (line 3125)
   6. `resolveBlocker` (line 3255)
   7. `toggleDecision` (line 3453)
3. **Additional verified hazards in the legacy array model:**
   - Non-atomic read-modify-write overwrites of `card.comments[]` cause lost messages when two users write concurrently.
   - Legacy entries recorded `activeRole` (UI preview role) rather than verified authenticated user identity (`actorUid` + DB `actualRole`).

---

## 2. What Works Today vs. What Requires Staging / Rules Activation

| Capability | Current Status | Where Active |
| :--- | :--- | :--- |
| **Non-truncating legacy cap guard across all 7 write paths** | **ACTIVE NOW** | `src/domain/pulseCardEvents.ts` + `src/context/WorkspaceContext.tsx` — zero `.slice(-50)` on PulseCards; warns at 40/50 and blocks destructive 51st append instead of silently dropping oldest history; normal writes under 50 unchanged; read-only Auditor unaffected. |
| **Scope & role re-evaluation guard on open `PulseCardDetailModal`** | **ACTIVE NOW** | `src/components/pages/DailyBoardPage.tsx` — closes open card modal immediately if active scope or role changes to a context that no longer permits access to the opened card's scope. |
| **Append-only subcollection domain, transactional adapter, pagination (last 25 + load older), idempotent retry & legacy migration** | **IMPLEMENTED & VERIFIED IN ISOLATED EMULATOR / UI HARNESS** | `src/domain/pulseCardEvents.ts`, `PulseCardDetailModal.tsx`, `tests/hierarchy-emulator/pulseCardEvents.test.tsx`. |
| **Live Firestore subcollection `/workspaces/{workspaceId}/pulseCards/{cardId}/events/{eventId}`** | **GATED (REQUIRES STAGING & RULES DEPLOYMENT)** | Blocked until `docs/rules-draft/DRAFT_firestore.pulseCardEvents.rules` is deployed to a staging/target Firebase project and `firebase-blueprint.json` + live `firestore.rules` are explicitly promoted. Live `peppy-subset-1mln4` remains untouched. |

---

## 3. Target Subcollection Schema (`/workspaces/{workspaceId}/pulseCards/{cardId}/events/{eventId}`)

- **Stable `eventId`:**
  - New events: `evt_<idempotencyKey>` (`^[a-zA-Z0-9_-]{8,96}$`) guaranteeing idempotent retries never duplicate events.
  - Migrated legacy entries: `legacy_<zeroPaddedIndex>_<16hexFingerprint>` preserving exact legacy order, `by`, `at`, `text`.
- **Categorized `eventType`:**
  - `'comment'` | `'status_change'` | `'completed'` | `'reopened'` | `'escalated'` | `'delegated'` | `'blocker_sync'` | `'legacy_unclassified'`
  - Historical legacy entries whose exact type cannot be guaranteed from known system prefixes are strictly marked `'legacy_unclassified'` (never guessed or reconstructed).
- **Verified Actor Identity:**
  - `actorUid` = verified `request.auth.uid` (never `rolePreview` or client-supplied role).
  - `actorRole` = real workspace member role from `/workspaces/{workspaceId}/members/{uid}`.
- **Ordering & Pagination:**
  - Server timestamp (`createdAt == request.time`) + monotonic `serverSequence` / `eventId` tiebreaker guarantees deterministic total ordering even when two writers commit in the same millisecond.
  - UI loads **latest 25 first** with explicit **"Load older"** pagination and total count.
- **Immutability:** `allow update: if false; allow delete: if false;` in `DRAFT_firestore.pulseCardEvents.rules`.

---

## 4. Parallel Old-Client Coexistence, Freeze, Cutover & Rollback Plan

To prevent any lost comments while older browser tabs or cached clients are still running during rollout:

1. **Phase 0 (Live Today — Legacy Guard):**
   - All 7 PulseCard write paths use `appendLegacyCommentSafe()` (warns at `>= 40/50`, refuses destructive 51st append instead of silently trimming). Existing `card.comments[]` remain intact.
2. **Phase 1 (Deploy Draft Rules to Staging & Enable Read-Union):**
   - Deploy `DRAFT_firestore.pulseCardEvents.rules` alongside existing `pulseCards` rules.
   - New clients read the **deterministic union** (`mergeLegacyAndSubcollectionEvents`) of subcollection `events/*` PLUS any unmigrated items in `card.comments[]`.
   - New clients write new events strictly as append-only subcollection documents inside atomic Firestore transactions alongside card status updates (`card.id` immutable).
   - **Zero loss from parallel old clients:** If an older client still appends to legacy `card.comments[]` while under 50, `mergeLegacyAndSubcollectionEvents` surfaces that entry in chronological order with `source: 'legacy_live'` until the backfill sweeps it up.
3. **Phase 2 (Idempotent Backfill Migration):**
   - Run `migrateLegacyCardComments` (or Admin SDK staging backfill job) per card.
   - Deterministic IDs `legacy_0000_<fingerprint>` make re-runs 100% idempotent (zero duplicates, zero missing entries, original `by`/`at`/`text` preserved).
   - **NEVER clears `card.comments[]` during Phase 1–2.**
4. **Phase 3 (Client Cutoff & Legacy Array Freeze):**
   - After verifying 100% client version uptake and parity (`migratedCount + skippedAlreadyMigrated == totalLegacy`), freeze `card.comments` in `firestore.rules` (`incoming().comments == existing().comments`) so older clients can no longer write to the legacy array, keeping legacy entries strictly read-only archival.
5. **Zero-Loss Rollback Procedure (Any Time During Phase 1–2):**
   - Switch the client activation gate back to `'legacy_guarded'`.
   - All original pre-migration `card.comments[]` are still untouched on every card document, and all subcollection `events/*` remain safely persisted in Firestore with zero data deletion.
