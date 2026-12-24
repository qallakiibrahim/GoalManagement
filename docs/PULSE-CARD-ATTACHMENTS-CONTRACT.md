# PulseCard Image Attachments — Baseline Audit, Isolated Pilot & Production Contract

## 1. Verified Repository Baseline (Inspected Before Changes)

The following facts were directly verified in the current repository prior to UX-Iteration 5:

1. **No Firebase Storage SDK usage or rules exist in the codebase:**
   - `src/lib/firebase.ts` imports only `firebase/app`, `firebase/auth`, and `firebase/firestore` — zero `firebase/storage` or `getStorage` imports exist anywhere under `src/`.
   - `firebase-applet-config.json` contains `"storageBucket": "peppy-subset-1mln4.firebasestorage.app"`, **but** there is no `storage.rules` file, no verified Storage security ruleset, no dedicated staging bucket isolated from production, and no server-side upload/download/scan service.
2. **PulseCard schema and Firestore rules are closed (`hasOnly`) with zero attachment fields:**
   - `src/types/safeqms.ts` (`PulseCard`, lines 346–364), `firebase-blueprint.json` (lines 250–272), and `firestore.rules` (`isValidPulseCard`, lines 639–694) strictly whitelist fields and contain no attachment or base64 fields.
   - `escalatePulseCard` and `delegatePulseCard` (`src/context/WorkspaceContext.tsx`, lines 2966–3116) preserve the exact `card.id` (`PC-*`) in place while linking `blockerId` (`BL-*`).
3. **Comment history truncation (`slice(-50)`) and Firestore cap (`<= 50`) are still active (unmodified in this iteration):**
   - `firestore.rules` line 666: `&& data.comments is list && data.comments.size() <= 50;`
   - `src/context/WorkspaceContext.tsx` still truncates `comments` with `.slice(-50)` in all 7 PulseCard write paths:
     - `togglePulseCardDone` (line 2923)
     - `escalatePulseCard` (line 3027)
     - `movePulseCardStatus` (line 3057)
     - `delegatePulseCard` (line 3079)
     - `addPulseCardComment` (line 3125)
     - `resolveBlocker` (line 3255)
     - `updatePdcaDecision` (line 3453)
   - *(Note: `CatchballThread.messages` also uses `.slice(-50)` on lines 1702, 1748, 1846, 3598, 3645, 3703, 3756, 3801.)*
   - No comment or migration logic was modified in UX-Iteration 5, preserving 100% existing behavior and history.

---

## 2. What Is Implemented Today (Isolated Local Pilot Only)

- **Module:** `src/domain/pulseCardAttachments.ts`
- **UI integration:** `src/components/ui/PulseCardDetailModal.tsx` and `src/components/pages/DailyBoardPage.tsx`
- **Where data is stored:** Strictly **local browser IndexedDB** (`safeqms_isolated_pulse_attachments_v1`, with an isolated in-memory adapter for headless tests):
  - Object store `attachment_meta`: stores metadata only (`attachmentId`, `workspaceId`, `cardId`, `parentScope`, canonical `storageKey`, `safeFileName`, `mimeType`, `sizeBytes`, `sha256Hex`, `uploadedByUid`, `uploadedByRole`, `createdAt`, `storageMode`). **Never contains binary data or base64.**
  - Object store `attachment_blobs`: stores raw `ArrayBuffer` binary keyed strictly by canonical private `storageKey` (`workspaces/{workspaceId}/pulseCards/{cardId}/attachments/{attachmentId}.{ext}`).
- **Enforced controls in pilot:**
  - Max 5 MB, max 6 images per card, empty file rejected.
  - Strict MIME allowlist (`image/png`, `image/jpeg`, `image/webp`, `image/gif`), real magic-byte signature verification (8-byte PNG, 3-byte JPEG, 12-byte RIFF+WEBP, 6-byte GIF87a/89a), extension-to-MIME match, path-traversal/control-char filename rejection, and safe filename sanitization.
  - Fail-closed parent-card authorization: requires matching `workspaceId`, workspace membership, card membership (for non-admin), unit scope within role bounds, and denies `upload`/`delete` for read-only `Auditor` (while allowing `Auditor` read-only viewing on authorized cards).
  - Rendered exclusively via short-lived `URL.createObjectURL(blob)` (no `data:` URLs, no public links) and strictly revoked on card switch, deletion, and unmount.
- **Explicit non-production boundary:** Clearly labeled in UI (`Local Pilot Storage` / `Lokal pilotlagring (IndexedDB)`). Does **not** sync across users/devices and does **not** touch live Firestore or Cloud Storage.

---

## 3. Proposed Production Cloud Storage Contract (For Future Staging Rollout)

### 3.1 Metadata Subcollection (Firestore)
- **Path:** `/workspaces/{workspaceId}/pulseCards/{cardId}/attachments/{attachmentId}`
- **Schema:**
  - `attachmentId`: `string` (`^[a-zA-Z0-9_-]{8,64}$`, equals doc ID)
  - `workspaceId`: `string` (immutable, equals path `{workspaceId}`)
  - `cardId`: `string` (immutable, equals path `{cardId}`)
  - `parentScope`: `string` (copied from verified parent card at init time)
  - `ownerUid`, `memberUids`: mirrored from parent card for fail-closed list/get queries
  - `storagePath`: `string` (canonical `workspaces/{workspaceId}/pulseCards/{cardId}/attachments/{attachmentId}.{ext}`)
  - `safeFileName`: `string` (sanitized, max 80 chars)
  - `mimeType`: `'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'`
  - `sizeBytes`: `number` (`1..5242880`)
  - `sha256Hex`: `string` (64 lowercase hex chars)
  - `status`: `'pending_upload' | 'quarantined' | 'active' | 'deleted'`
  - `scanStatus`: `'pending' | 'clean' | 'infected' | 'failed'`
  - `uploadedByUid`, `uploadedByRole`, `createdAt`, `finalizedAt`, `deletedAt?`, `deletedByUid?`
- **Hard ban:** Never store base64, `data:` URLs, or public download URLs (`getDownloadURL` persistent tokens) in Firestore.

### 3.2 Separate Private Object Storage Path
- **Quarantine prefix (upload target):** `quarantine/workspaces/{workspaceId}/pulseCards/{cardId}/attachments/{attachmentId}.{ext}`
- **Clean private prefix (serving source):** `workspaces/{workspaceId}/pulseCards/{cardId}/attachments/{attachmentId}.{ext}`
- **Bucket posture:** Uniform Bucket-Level Access enabled, Public Access Prevention enforced, zero public ACLs, zero long-lived Firebase download tokens.

### 3.3 Server-Side Parent Authorization (Fail-Closed)
Every upload-init, finalize, signed-read, and delete call MUST execute on a trusted server (Cloud Functions / Cloud Run) verifying Firebase ID token (`email_verified == true`) and reading:
1. Workspace doc + member doc (`/workspaces/{workspaceId}/members/{uid}`) for active role & unit hierarchy (`orgUnitId` / `contextAncestorUnitIds` / `assignedSite` / `assignedDepartment`).
2. Parent PulseCard doc (`/workspaces/{workspaceId}/pulseCards/{cardId}`) confirming existence, `workspaceId` match, and unit scope authorization.
3. Role check: `Auditor` is strictly denied `initUpload`, `finalizeUpload`, and `delete`; permitted read-only download only on cards within authorized workspace + unit scope.
4. Direct client reads/writes to Storage are denied (`allow read, write: if false;` in `storage.rules`) or restricted strictly to short-lived single-object signed URLs minted after server authorization.

### 3.4 Two-Phase Finalize Flow
1. **Phase 1 — `POST /api/attachments/init`:**
   - Authenticates user & authorizes parent card (`upload`).
   - Validates requested filename, extension, declared MIME, declared size (`<= 5 MB`), and card attachment count (`< MAX_ATTACHMENTS_PER_CARD`).
   - Creates Firestore metadata doc with `status: 'pending_upload'`, `scanStatus: 'pending'`, `expiresAt: now + 15 min`.
   - Returns a single-use, short-TTL (5 min) V4 Signed Upload URL constrained by exact `Content-Type`, exact `Content-Length`, and `quarantine/...` object path.
2. **Phase 2 — `POST /api/attachments/finalize`:**
   - Verifies object exists in quarantine bucket, actual byte size `<= 5 MB`, real magic bytes match declared MIME, and SHA-256 matches.
   - Triggers malware scan + image CDR (decode & re-encode raster image, stripping EXIF/GPS metadata and neutralizing polyglots).
   - On `scanStatus == 'clean'`, copies sanitized binary to private clean bucket, deletes quarantine object, and atomically transitions metadata doc to `status: 'active'`, `scanStatus: 'clean'`.
   - On scan failure / signature mismatch: deletes quarantine object, marks metadata `deleted`/`infected`, and logs security audit event.
3. **Authorized Read — `POST /api/attachments/read-url`:**
   - Re-checks parent card workspace + unit scope + membership + `status == 'active' && scanStatus == 'clean'`.
   - Mints a short-lived (60–120 s) V4 Signed GET URL with `Content-Disposition: inline; filename="..."`, `X-Content-Type-Options: nosniff`, and `Cache-Control: private, no-store`.

### 3.5 Orphan Cleanup & Lifecycle
- Cloud Storage Lifecycle Rule on `quarantine/` deletes any unfinalized object after 1 day.
- Scheduled cleanup job (hourly) marks expired `pending_upload` metadata docs (`now > expiresAt`) as deleted and deletes matching quarantine blobs.
- On attachment delete (or card archival/deletion): soft-delete metadata (`status: 'deleted'`) immediately revoking read URLs, followed by scheduled physical purge of the clean binary object after retention window (or immediate purge on GDPR/tenant erasure).

### 3.6 Audit Trail
- Append-only `WorkspaceActivity` / `auditEvents` entries written server-side on:
  - `attachment_uploaded` (includes `attachmentId`, `cardId`, `sha256Hex`, `sizeBytes`, `actorUid`, `actorRole`)
  - `attachment_deleted` (includes `attachmentId`, `cardId`, `actorUid`, `actorRole`)
  - `attachment_rejected` (invalid signature, malware detection, or unauthorized cross-tenant/scope attempt)

### 3.7 Backup & Restore Contract
- Tenant backup exports a canonical manifest (`attachments_manifest.json` with `workspaceId`, `cardId`, `attachmentId`, `sha256Hex`, `storagePath`) alongside the encrypted private binary archive.
- Restore validates manifest checksum + `workspaceId` binding (same anti-tamper & tenant-isolation rules as Phase 9C/9E), re-verifies SHA-256 per blob, and restores binaries strictly under the target tenant's private prefix.

### 3.8 Malware Scanning & Content Disarm (CDR)
- Asynchronous antivirus scan (e.g., ClamAV / Cloud Run scanner) on `quarantine/` uploads PLUS deterministic raster re-encoding (Sharp/libvips) to PNG/JPEG/WebP/GIF stripping EXIF/embedded scripts.
- Downloads remain blocked (`status != 'active' || scanStatus != 'clean'`) until scanning and sanitization succeed.

### 3.9 Multi-User Persistence Verification Plan (Required in Staging)
Before production GO, staging E2E must prove:
1. User A (Production) uploads synthetic PNG on `PC-001` -> finalizes -> reloads browser -> sees image.
2. User B (Production, separate browser session/account in same workspace) opens `PC-001` -> sees exact same image via fresh short-lived signed URL.
3. User C (`Auditor` in same workspace) opens `PC-001` -> sees image read-only, gets HTTP 403 / `PERMISSION_DENIED` on direct upload/delete API & Storage calls.
4. User D (different unit scope or different workspace) requests `PC-001`'s `attachmentId` or signed URL -> gets HTTP 403 / `PERMISSION_DENIED`.
5. Escalation of `PC-001` (linking `BL-*`) preserves `cardId` and all active attachments for User A and User B.

### 3.10 Safe Migration of Chat History (`comments` Cap & Concurrent Appends)
Current `PulseCard.comments` is capped at 50 items (`slice(-50)` in client + `comments.size() <= 50` in `firestore.rules`). Migrating to unbounded history without losing entries or corrupting concurrent writes requires a 4-stage zero-loss rollout:
1. **Target subcollection:** `/workspaces/{workspaceId}/pulseCards/{cardId}/comments/{commentId}` with append-only rules (`allow update, delete: if false;`), immutable `serverTimestamp()` (`createdAt`), `clientSeqId` (UUIDv4 idempotency key), `authorUid`, `authorRole`, `kind: 'note' | 'system_event'`, `text`.
2. **Stage 1 (Dual-write + Read-union):** Clients write new comments as individual documents in the `comments` subcollection using deterministic/UUID `commentId` (making concurrent appends from multiple users completely conflict-free — zero read-modify-write array race!), while optionally keeping a summary counter (`commentCount`) updated via atomic `increment(1)`. UI reads union of legacy `card.comments[]` + subcollection docs deduplicated by `(id / legacyIndex)` and sorted chronologically.
3. **Stage 2 (Idempotent Backfill):** Server migration script reads each `pulseCard` snapshot, writes every historical entry `comments[i]` into `comments/legacy_${i}_${hash}` using `create()` / idempotent merge (preserving original `by`, `at`, `text` without overwriting newer subcollection entries arriving concurrently).
4. **Stage 3 (Verification Gate):** Automated parity audit confirms 100% of legacy comments across all workspaces exist in the subcollection with identical count and content hash, plus concurrent append test (two users posting simultaneously) loses zero messages.
5. **Stage 4 (Cutover & Cleanup):** Switch clients to subcollection-only reads/writes, freeze legacy `card.comments` array in `firestore.rules` (read-only archival field or remove in subsequent release after backup).

---

## 4. Current Blockers & GO / NO-GO Matrix

| Scope | Status | Rationale / Blocking Items |
| :--- | :--- | :--- |
| **Isolated Local UX Pilot (IndexedDB in browser + in-memory test adapter)** | **GO (Verified)** | Validated binary signature/MIME/extension/5 MB, fail-closed auth, zero base64 in metadata, persists across close/reopen/escalation/reload locally, zero cross-card/cross-tenant leakage, clearly labeled non-production. |
| **Production Cloud Image Storage (Multi-User Persistent)** | **NO-GO** | Blocked by: (1) No isolated staging Firebase project/bucket; (2) No deployed private `storage.rules`; (3) No server-side `initUpload`/`finalizeUpload`/signed-URL service (Admin SDK IAM unavailable on Starter Tier); (4) No malware scan / CDR pipeline; (5) No orphan cleanup scheduler; (6) No multi-user staging E2E verification. |
| **Unbounded PulseCard Chat History Migration** | **NO-GO (Deferred)** | Blocked by planned subcollection schema + rules update + backfill parity & concurrent-append testing in staging (kept untouched in UX-Iteration 5 by design). |

---

## 5. UX-Iteration 6 — Implemented Shared Attachment Backend Candidate & Staging Activation

### 5.1 Verified AI Studio Preview Environment Audit
Inspected directly before writing backend code (zero secrets logged):
- `firebase-applet-config.json` points to:
  - `projectId`: `peppy-subset-1mln4`
  - `firestoreDatabaseId`: `ai-studio-safeqmsgoalmanag-64442976-521d-41b0-bb6c-b0b9298b1e20`
  - `storageBucket`: `peppy-subset-1mln4.firebasestorage.app`
- **Confirmed shared with published Vercel app:** This is the single live Firebase project (Starter Tier without user-owned Admin IAM and without a separate staging project/bucket). No `SAFEQMS_STAGING_*` environment variables are configured in the preview container, and Java is not installed for the local Firebase Java Emulator Suite.
- **Safety enforcement:** `server/firebaseStagingBackend.ts` strictly refuses to activate against `peppy-subset-1mln4` (`sharedStorageEnabled: false`, `mode: 'disabled_not_provisioned'`). Live `firestore.rules`, `firebase-blueprint.json`, `src/lib/firebase.ts`, and live Firestore/Storage remain **100% untouched**.

### 5.2 Implemented Working Backend Candidate (Workspace Code)
1. **Server domain & authorization (`server/attachmentService.ts`)**:
   - `SharedAttachmentService`: two-phase `initUpload` (`status: 'pending'`) -> `uploadBinary` (private binary only, zero base64 in metadata) -> atomic/idempotent `finalizeUpload` (`status: 'ready'`, server-side SHA-256 verification), `listAttachments`, `readAttachmentBinary`, `deleteAttachment` (`status: 'deleted'` + binary purge), `cleanupExpiredOrphans`.
   - `authorizeServerParentCard`: strictly fail-closed using **server-side database records** (workspace doc, member doc with real `safeqmsRole`/`assignedSite`/`assignedDepartment`/`allowedUnitScopes`, parent PulseCard doc). Strictly ignores client `rolePreview` / self-asserted roles.
   - `createEmulatorPersistenceDriver`: isolated metadata vs private binary persistence driver used by real localhost HTTP multi-session integration tests.
2. **Private HTTP API (`server/attachmentApi.ts` & `server.ts`)**:
   - Mounted at `/api/attachments/*` on Express + Vite server (`port 3000`):
     - `GET /api/attachments/health`
     - `POST /api/attachments/init`
     - `PUT /api/attachments/upload/:attachmentId`
     - `POST /api/attachments/finalize`
     - `GET /api/attachments/list`
     - `GET /api/attachments/:attachmentId/content` (authenticated binary stream with `Cache-Control: private, no-store, max-age=0`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-origin`, `Content-Disposition: inline`, zero public download tokens)
     - `DELETE /api/attachments/:attachmentId`
     - `POST /api/attachments/cleanup-orphans`
   - Returns truthful HTTP `503 shared_storage_unavailable` when staging is not configured.
3. **Staging Firebase Admin Driver (`server/firebaseStagingBackend.ts`)**:
   - Reads only `process.env` (`SAFEQMS_SHARED_ATTACHMENTS_MODE=firebase_staging`, `SAFEQMS_STAGING_PROJECT_ID`, `SAFEQMS_STAGING_FIRESTORE_DATABASE_ID`, `SAFEQMS_STAGING_STORAGE_BUCKET`).
   - Hard-rejects if `SAFEQMS_STAGING_PROJECT_ID === peppy-subset-1mln4`.
4. **Source/Emulator Draft Security Rules (NOT deployed to live)**:
   - `docs/rules-draft/DRAFT_firestore.attachments.rules`
   - `docs/rules-draft/DRAFT_storage.rules`
5. **Client Integration & Safe Local Migration (`src/domain/sharedAttachmentsClient.ts`, `PulseCardDetailModal.tsx`, `DailyBoardPage.tsx`)**:
   - When shared backend is active (`sharedStorageEnabled: true`): uploads via 2-phase server API with clean Retry button, renders private authenticated blobs via revoked `blob:` URLs, preserves existing local IndexedDB pilot images in a dedicated migration box with explicit **Migrate to shared storage** -> confirmed server `status === 'ready'` + matching `sha256Hex` -> explicit **Remove local copy**.
   - When shared backend is unavailable (`disabled_not_provisioned`): shows an honest notice that shared cloud storage is not active yet, keeps local IndexedDB pilot images intact, and never claims local images were saved in the cloud.

### 5.3 Exact Steps to Activate Real Multi-Device Staging Cloud Storage
1. Provision a **separate, user-owned staging Firebase project** (must NOT be `peppy-subset-1mln4`) with Firestore and Firebase Storage enabled (Uniform Bucket-Level Access + Public Access Prevention enabled).
2. Deploy the draft rules to that **staging** project only:
   - Merge `docs/rules-draft/DRAFT_firestore.attachments.rules` into the staging project's `firestore.rules`.
   - Deploy `docs/rules-draft/DRAFT_storage.rules` as the staging bucket's Storage rules.
3. Install `firebase-admin` in the staging runtime and configure Application Default Credentials (ADC) with least-privilege IAM:
   - `roles/datastore.user` on the staging Firestore database
   - `roles/storage.objectAdmin` scoped strictly to the staging private bucket
4. Set environment variables (see `.env.example`):
   - `SAFEQMS_SHARED_ATTACHMENTS_MODE=firebase_staging`
   - `SAFEQMS_STAGING_PROJECT_ID=<separate-staging-project-id>`
   - `SAFEQMS_STAGING_FIRESTORE_DATABASE_ID=(default)` (or staging named DB ID)
   - `SAFEQMS_STAGING_STORAGE_BUCKET=<staging-private-bucket>`
5. Configure Cloud Storage lifecycle rule + scheduled `POST /api/attachments/cleanup-orphans` and add asynchronous malware scan / raster CDR before promoting from staging to production.

