# SafeQMS X-Matrix & Goal Module Implementation Log

Revision: 1 · Date: 2026-12-23 · Scope: Existing SafeQMS Goal Management project only

## Boundaries & Safety Rules

- Source of truth: current AI Studio workspace files (no Git repository initialized in container; no reset or patch replay).
- Recoverable pre-edit checkpoint: `/tmp/safeqms-baseline-20261223/source-checkpoint.tar` (excludes `node_modules`, `dist`, `.git`, `.env*`, `*.log`).
- No GitHub push, merge, Vercel deploy, Firebase deploy, or edits to `firestore.rules`, `firebase-blueprint.json`, auth, credentials, or live workspace records.
- New matrix, linking, Catchball, and approval mutations are enabled **only** in the local synthetic example workspace (`ws_local_id_hierarchy`) and isolated tests/emulators. Shared Firestore workspaces keep their existing safe behavior with honest read-only messaging where new hierarchy rules are not yet deployed.
- Selectable OEE/SMED scenario lives inside the local example workspace alongside the intact 9-goal fixture (2 group, 4 Uppsala, 3 Falkenberg).

## Phase 0 — Baseline Audit

### Architecture Trace

| Area | Entry / Module | Mode / Status at Baseline |
| --- | --- | --- |
| App shell & routing | `src/App.tsx`, `src/components/layout/AppShell.tsx` | Routes all 4 roles cleanly; no prominent `X-matris · Målsättning` entry in Focus mode; mobile header risks overflow at 320–390 px. |
| Auth & workspace context | `src/context/WorkspaceContext.tsx`, `src/context/WorkspaceDataContext.tsx` | Local example workspace uses ID-based projection for goals/tasks/pulse/KPIs/catchballs/blockers, but **most planning handlers were `localNoopAsync` / `localNoopNullAsync`** (`saveGoal`, `submitGoal`, `decideApproval`, `recordKpiActual`, `updateKpiMonth`, `createKpi`, `cycleMatrixRelation`, `setMatrixRelationStrength`, `editMatrixNote`, `cycleKpiOwner`, `setKpiOwnerStrength`, `editKpiOwnerNote`, `createInitiative`, `updateInitiativeFocus`, `createProjectA3`, `saveProjectA3`, `addProjectTask`, `createCatchball`, `sendCatchball`, `submitCatchballForApproval`, `decideCatchballApproval`). |
| Domain & hierarchy | `src/domain/orgHierarchy.ts`, `src/domain/syncEngine.ts`, `src/domain/moduleConfig.ts`, `src/types/safeqms.ts` | Strong ID-based hierarchy (`org_koncern` → `site_*` → `dept_*`) and read-only mapping auditor exist, plus `xm3*`/`cb*`/`goalPlanCheck`. Missing explicit separation of `horizon` (`strategic` vs `annual`), `alignedStrategyGoalId`, cycle/dangling link validators, and clickable completeness checks without leaking restricted records. |
| Local example workspace | `src/domain/localHierarchyWorkspace.ts` | 9 goals (2 group, 4 Uppsala, 3 Falkenberg), 7 bilingual personas, tasks, pulse cards, 1 KPI definition (OEE), 3 separate unit series, 2 catchballs, 2 blockers, 1 review. Missing initiatives, matrix relations, KPI owners, A3 project, approvals, correction history, notification intent log, and selectable OEE/SMED scenario. |
| Period selection & KPI reporting | `src/components/pages/MyFocusPage.tsx`, `GoalsKpisHubPage.tsx`, `PerformancePages.tsx` | Conflicting period defaults: `MyFocusPage` hardcoded February (`values[1]`, Swedish label literals), while `GoalsKpisHubPage` and `KpisPage` defaulted to `new Date().getMonth()`. No shared reporting period service or isolated draft keys. |
| X-Matrix UI | `src/components/pages/XMatrixPage.tsx` | Renders 5-zone matrix + basic inspector + relationship tables. Missing guided/direct editor side panel, clickable completeness checks, mobile/keyboard readable chain view, Catchball shortcut, shared period selector, persisted selection/scroll, and automatic clearing of inaccessible selections on role/scope switch. |

### Protected Baseline Behaviors (Verified Before Edits)

- All 7 bilingual sample personas (`LOCAL_HIERARCHY_PERSONAS`)
- Swedish route labels (`Daglig styrning`, `Mitt fokus`, `Målkaskad`, `Nyckeltal & KPI-tavla`, `Revisionsbevis`)
- Skip-to-content link, Escape close + focus return for mobile drawer and pulse detail, 44 px mobile touch targets, reset confirmation banner, 1-click jump to completed tasks, Enter-to-save KPI forms, blocker resolve/reopen feedback, clickable VD plant cards, strict Auditor read-only view (`0` inputs/buttons in KPI content area)

### Baseline Test Results

- `node --test tests/hierarchy-emulator/hierarchy.domain.test.mjs`: **3/3 passed**
- `node --import tsx --test tests/hierarchy-emulator/hierarchy.mainapp.test.tsx`: **13/13 passed** (using isolated `/tmp/hierarchy-test-deps/node_modules` symlink, cleaned after run)
- Firestore emulator (`test:emulator`, `test:integration`, `test:realviews`): **Unverified — Java runtime is not installed in this container** (`firebase` CLI is present, `java` is missing).

### Pre-Existing Issues Recorded Separately

- 4 pre-existing `tsc --noEmit` errors in `tests/hierarchy-emulator/hierarchy.integration.test.tsx` and `hierarchy.realviews.test.tsx` because `@firebase/rules-unit-testing` is intentionally not installed in workspace root.
- Mobile header right-hand controls can overflow horizontally at 360–390 px viewports.

## Phase Progress Log

- [x] **Phase 0**: Recoverable backup created, architecture traced, no-ops mapped, baseline tests recorded (`3/3` domain, `13/13` main-app).
- [x] **Phase 1**: Local example workspace Hoshin data + real local ID-scoped mutations + selectable OEE/SMED scenario (`default_9` kept intact at 9 goals alongside `oee_smed`).
- [x] **Phase 2**: Separate organizational ownership (`unitId`), time horizon (`strategic` / `annual`), cascade (`parentGoalId`) vs strategic alignment (`alignedStrategyGoalId`), influence (`0|0.5|1|2`), accountability (`0|1|2`), explicit unit-bound KPI binding, and read-only legacy mapping report (`src/domain/planningModel.ts`).
- [x] **Phase 3**: X-Matrix at center of planning (`X-matris · Målsättning` / `X-Matrix · Goal planning` in Focus & Full Hoshin modes, Both/Matrix/Chain views, single-click/keyboard controls, `sessionStorage` UI persistence cleared on inaccessible selection).
- [x] **Phase 4**: Reusable editor side panel (`src/components/ui/XMatrixEditorPanel.tsx`) with 5-step guided + direct edit modes, unsaved-changes guard on Escape/close, focus return, and clickable completeness checks.
- [x] **Phase 5**: Catchball negotiation & formal approval integration with counterproposal, revision checks, and local notification intent log (`local only`).
- [x] **Phase 6**: Unified reporting period service (`src/domain/reportingPeriod.ts`), decimal comma/point parsing, isolated KPI draft keys, `higher`/`lower`/`range` evaluation, `null` vs `0` handling, correction history, and A3/blocker shortcuts.
- [x] **Phase 7**: Role & package simplification (hidden for `Basic user` and when `xMatrix: false`), honest read-only messaging for shared workspaces & Auditor (`0` inputs/buttons), mobile header overflow fix (320–390 px), light/dark + SV/EN accessibility.
- [x] **Phase 8**: Full regression suites, TypeScript check, production build, and handoff documentation.

## Final Verification Results (2026-12-23 · Phase 8 Final Correction, KPI Domain Seal & Hoshin Methodology)

### Passed Tests (55 / 55)
- `node --test tests/hierarchy-emulator/hierarchy.domain.test.mjs`: **3/3 passed**
- `node --import tsx --test tests/hierarchy-emulator/hierarchy.mainapp.test.tsx`: **13/13 passed** (`MA-1` through `MA-13`)
- `node --import tsx --test tests/hierarchy-emulator/xmatrix.suite.test.tsx`: **39/39 passed** (`XM-1` through `XM-39`)

### Failed Tests
- **0 failed** across all executed automated suites.

### Build & TypeScript Check
- `compile_applet` (production build): **Passed** (verified again after Phase 8 edits).
- `lint_applet` (`tsc --noEmit`): **0 errors in `src/` and `tests/hierarchy-emulator/xmatrix.suite.test.tsx`**; 4 pre-existing `@firebase/rules-unit-testing` missing-module errors remain in `tests/hierarchy-emulator/hierarchy.integration.test.tsx` and `hierarchy.realviews.test.tsx`.

### Unrun Checks (Explicitly Not Counted as Passed)
- **Firestore emulator suites** (`test:emulator`, `test:integration`, `test:realviews`): **Blocked / Not run** — `firebase` CLI is installed (`/usr/local/bin/firebase`), but **Java runtime is not installed** in this container.
- **New visual Chromium pass** for the updated `ApprovalSnapshotDiff`, `HistoricalApprovalMeta`, KPI plan review card, and conflicting shared-KPI displays (note: document overflow at 320 / 360 / 390 / 768 / 1366 px was verified in Chromium on an earlier commit `663bf84`, but not re-captured visually after the Phase 8 and KPI-plan domain-seal additions).
- **Live Firebase / shared workspace writes / deployment / GitHub push**: **Intentionally not run** (out of scope per safety boundaries).

### Exact Prerequisites for Isolated Firestore Emulator Verification
To run the isolated emulator suites against the offline `demo-safeqms-hierarchy` project (never live Firebase):
1. Install **Java JDK 11+** (recommended: Java 17 or 21) and confirm `java -version` succeeds.
2. Confirm `firebase --version` is available (already present as `firebase-tools` in standard CI/local dev).
3. Install isolated test dependencies inside `tests/hierarchy-emulator/` (keeps workspace root clean):
   ```bash
   cd tests/hierarchy-emulator && npm install
   ```
4. Verify `tests/hierarchy-emulator/firebase.emulator.json` targets only the demo project (`demo-safeqms-hierarchy`) and local ports.
5. Run:
   ```bash
   npm run test:emulator
   npm run test:integration
   npm run test:realviews
   ```

## Review Follow-up Fixes (Post-`11ec493` through Phase 8)

- **P1 — Approved goal protection & revision history (`663bf84`)**: Editing an approved goal preserves the active approved target/revision (`Rev 1`), stores `approvedSnapshot`, creates a `pendingRevision` draft (`Rev 2`), supersedes older pending approvals, promotes changes only on formal approval, and leaves `Rev 1` untouched on rejection.
- **P1 — Stale/superseded approval guard & collision-free IDs (`663bf84`)**: `applyLocalDecideApproval` rejects non-`Pending` (including `Superseded`) approvals and checks revision mismatch against `pendingRevision?.revision ?? revision`. All local IDs use monotonic `nextLocalId(...)`.
- **P1 — Immutable `proposedSnapshot`, conflict reconciliation & monotonic revisions (`5af60be`, `XM-18..22`)**: Every formal approval freezes an immutable `proposedSnapshot`. Conflicting pending drafts and Catchball proposals require explicit reconciliation instead of silently merging (e.g., draft `44` vs Catchball `32`). Approved Catchball changes increment `revision` monotonically (`30 min rev 1 → 32 min rev 2`) and archive prior snapshots in `approvedHistory`.
- **P1 — Department director editing own SMED goal (`663bf84`, `XM-14`)**: Included ancestor units (`contextAncestorUnitIds` / `getUnitAncestors`) in `authorizedReadableUnitIds` so department directors can preserve parent links when proposing changes to their own goals, while upstream parent goals remain read-only without Edit/Catchball buttons.
- **P1 — Independent scenario persistence (`663bf84`, `XM-15`)**: Switched local storage to `safeqms_local_hierarchy_ws_v2` bundle (`default_9` and `oee_smed` stored independently with v1 migration).
- **Phase 8 — Complete 17-field `ApprovalSnapshotDiff` & honest historical metadata (`XM-23..25`)**: Displays Current vs Proposed across all approval-controlled fields (`title`, `target`, `baseline`, `unit`, `ownerName`, `resources`, `planWhat`, `planDue`, `evaluation`, `horizon`, `year`, `endYear`, `parentGoalId`, `alignedStrategyGoalId`, `kpiSeriesId`, `kpiDefinitionId`, `isPrivate`). Never fabricates `approvedBy` or `approvedAt` from ownership, due dates, or current date; missing values show `Ej dokumenterat` / `Not recorded` with explicit `provenance`.
- **Phase 8 — Strict per-snapshot unit isolation & legacy incomplete snapshots (`XM-27..28`)**:
  - `target` and `baseline` strictly use their own snapshot's unit (`30 min → 1800 s`, reverse `1800 s → 30 min`, never mixing units or leaking a live `fallbackUnit` onto an incomplete snapshot). Incomplete snapshots without unit display `enhet ej dokumenterad` / `unit not recorded`.
  - Legacy approval records without a full `proposedSnapshot` display a legacy notice banner and mark missing fields as `not_recorded` (`Ej dokumenterat`) instead of `removed` (`Borttagen`), and no longer spread `currentSnapshot` over `proposed` across `XMatrixEditorPanel.tsx`, `AlignmentPages.tsx`, and `OnboardingWizardPage.tsx`.
  - Already-decided legacy approvals without `currentSnapshot` no longer substitute the live post-approval goal as the pre-approval baseline.
- **Phase 8 — End-to-end OEE/SMED acceptance test (`XM-26`, `XM-29`)**: Verified full chain `85 %` OEE strategy → `75 %` Uppsala annual goal → `45 → 30 min` SMED → lower-is-better KPI & primary owner → Catchball counterproposal `32 min` → formal approval (`rev 1 → rev 2`, `approvedHistory` preserves `rev 1`, `goalRevisions` strictly append-only) → off-track result (`38 min` vs `32 min`) → PDCA review & blocker conversion + linked A3 project → verified effect (`29 min` → `On track`) → bundle reload roundtrip → intact `default_9` (**9 unique goals**: 2 group, 4 Uppsala, 3 Falkenberg). Verified cross-unit isolation (Uppsala director cannot see Falkenberg private records), `Basic user` & `Auditor` write blocks, and SV/EN localization.
- **P2/P3 — Mobile overflow guards, local PDCA handlers, connected chain view, ID cleanup & masterplan relocation (`663bf84`)**: Applied responsive guards across `AppShell.tsx` and `XMatrixPage.tsx`, wired local `createReview` / `convertToPdcaDecision` / `prepareManagementReview`, upgraded `xmatrix-chain-view`, hid raw technical IDs, and moved masterplan to `docs/SafeQMS_Gemini_Masterplan.txt`.

- **Approved annual goal vs. monthly KPI plan & domain seal (`XM-30..37`)**:
  - The formally approved goal target (`goal.target` / `goal.unit`) is now the single authoritative source for **Godkänt årsmål / Year target** in `XMatrixPage` (chain view + inspector), `GoalsKpisHubPage` (director, auditor, executive), and `MyFocusPage`.
  - Monthly KPI targets (`Periodmål` and `KPI-plan (årsslut)`) are displayed separately. When Catchball formally approves `30 min → 32 min`, the approved annual goal updates immediately (`32 min · Rev 2`) without silently overwriting historical KPI targets, actuals, or other goals sharing the KPI series.
  - Added shared `analyzeGoalKpiTargetAlignment` and order-independent `resolveSeriesAnnualTargetContext` (`src/domain/reportingPeriod.ts`), role/unit-guarded `applyLocalAlignKpiFutureTargets` (`src/domain/localHierarchyWorkspace.ts`), and an inline **Granska KPI-plan** review card in `XMatrixEditorPanel` Step 4.
  - **Domain seal (`XM-35..37`)**:
    1. `applyLocalAlignKpiFutureTargets` strictly rejects any `newTarget` differing from the formally approved `goal.target` (`code: 'target_mismatch'`), as well as invalid numbers (`code: 'invalid_target'`), without touching KPI targets (`XM-35`).
    2. For a shared KPI series with conflicting approved goal targets or units, `resolveSeriesAnnualTargetContext` returns `mode: 'conflict'` (order-independent); `XMatrixPage`, `GoalsKpisHubPage` (including read-only Auditor with `0` inputs / `0` buttons), and `MyFocusPage` show **Olika godkända årsmål / Multiple approved targets** and list every goal with its own target and unit instead of picking the first goal arbitrarily (`XM-36`).
    3. Passed months (`i < state.reportingMonth`) are strictly protected even when they have **no recorded actual (`null`)**, both inside `applyLocalAlignKpiFutureTargets` / `analyzeGoalKpiTargetAlignment` and as disabled `passerad · skyddad` options in the Step 4 `fromMonthIndex` selector (`XM-37`).
  - Verified both directions (`lower` and `higher`, relaxing and tightening), approval and rejection (`goal_not_approved` guard), historical/measured period protection, `unit_mismatch` block, explicit confirmation for shared KPI series (other goals stay untouched), permission boundaries (`Basic user`, `Auditor`, cross-unit), append-only `kpiCorrectionHistory`/`goalRevisions`, and intact `default_9` (**9 unique goals**).

- **Hoshin methodology correction — stepped plans & strategic horizons (`XM-38..39`)**:
  - **Stepped annual plans (`XM-38`)**: An annual goal is now evaluated as the **year-end target**, not a flat requirement for every month. Uppsala's stepped OEE plan (`67..75 %` reaching `75 %` in Dec) displays as **I synk / Aligned** with no mismatch warning and no mass-update button in X-Matrix chain view or Step 4 editor. Direct blind mass updates against an already-aligned stepped plan are blocked with `code: 'already_aligned'`. When an annual goal changes (e.g., `75 → 78 %`), owners can select specific future unmeasured periods and adjust them while preserving progression (`buildProgressedPeriodTargets`) and protecting passed/measured periods; setting December away from the approved annual goal is still rejected (`target_mismatch`).
  - **Strategic / multi-year horizon separation (`XM-39`)**: Multi-year strategic goals such as `G_SMED_ORG` (`85 %`, `2027–2029`) are excluded from `resolveSeriesAnnualTargetContext` annual targets and never labeled `Godkänt årsmål` / `Årsmål` or compared directly against a single year's (`2027`) KPI plan across `XMatrixPage`, `XMatrixEditorPanel`, `GoalsKpisHubPage`, and `MyFocusPage`. Instead they display their true horizon (`Strategiskt mål (2027–2029): 85 %`) and linked annual goal (`Uppsala · Årsmål OEE 75 %`). Domain updates using strategic/multi-year goals (`horizon_mismatch`) or wrong-year annual goals (`year_mismatch`) are blocked.

## Remaining Deviations vs Masterplan Phases 0–8

| Phase | Deviation / Remaining Item | Reason & Recommended Next Step |
| --- | --- | --- |
| Phases 0–8 (Backend / Rules) | New X-Matrix, Catchball, `horizon`, `alignedStrategyGoalId`, `revision`, `proposedSnapshot`, `approvedSnapshot`, and future KPI target alignment writes are **active only in the local synthetic example workspace**. Shared Firestore workspaces remain read-only for the new hierarchy fields. | Intentional safety boundary (`firestore.rules` and `firebase-blueprint.json` untouched). Review and deploy rules updates separately before enabling shared writes. |
| Phase 5 (KPI target sync) | **Resolved, domain-sealed, and Hoshin-corrected locally (`XM-30..39`).** Stepped plans reaching the year-end target show aligned, progression is preserved on selective future adjustments, strategic multi-year goals keep their true horizon, and erroneous mass updates are blocked. | Shared Firestore rules/mutation path remains to be enabled together with Phase 5 backend rollout. |
| Phase 7 (Visual Browser QA) | Latest `ApprovalSnapshotDiff`, `HistoricalApprovalMeta`, KPI plan review card, and conflicting shared-KPI displays have automated jsdom + SV/EN coverage, but no new real Chromium screenshot pass after Phase 8 / domain-seal edits. | Run a quick visual check on desktop + 320/360/390 px mobile in Preview/Chromium (light/dark, SV/EN). |
| Phase 8 (Emulator) | `test:emulator`, `test:integration`, and `test:realviews` were not executed here, and `tsc --noEmit` still reports 4 missing `@firebase/rules-unit-testing` imports in those emulator test files. | Run in an environment with Java 11+ and `tests/hierarchy-emulator` dependencies installed (commands above). |
| Phase 8 (Delivery / Handoff) | No Git repository initialized inside this container; no screenshots exported; no GitHub push, deploy, or publish performed. | Review changed files and commit/test in external repo & CI before any release. |

## Phase 9 — Integration Preparation for `SafeQMS · Nordic Operations` (2026-12-23)

Full read-only discrepancy analysis, integration plan, and dry-run migration safeguards are documented in **`docs/NORDIC-OPS-INTEGRATION-REPORT.md`**.

- **Boundaries honored:** Zero writes to Nordic Operations production data; zero edits to live `/firestore.rules` or `/firebase-blueprint.json`; zero automatic migration on page load; `matrixPlanningWriteEnabled` remains **`false`** for shared Firestore workspaces; no GitHub push, deploy, or publish.
- **New pure read/bridge module:** `src/domain/sharedHierarchyBridge.ts` — extends `auditWorkspaceHierarchyMapping` with:
  - strict KPI unit mismatch detection (catches `K-003` `h` vs `G-012` `stops/wk`) and label variance (`K-005` `index` vs `G-006` `kWh/unit index`),
  - shared-KPI target conflict detection (`K-001`, `K-006`, `K-007`),
  - multi-year string horizon read parser (`parseLegacyGoalHorizon` handling `'2027–2029'` / `'2027-2029'` without mutating source docs),
  - incomplete 7-month KPI array & legacy approval snapshot detection (`AP-001..AP-007`),
  - dry-run migration planner (`createDryRunMigrationPlan`) with deterministic `idempotencyKey`, deep `backupSnapshot`, manual-decision blocking (`unresolved_manual_decisions`), checksum verification (`checksum_mismatch`), double-run rejection (`already_migrated`), and lossless rollback (`rollbackMigrationInMemory`).
- **Isolated draft rules & synthetic fixtures (`demo-safeqms-hierarchy` only):**
  - Extended `tests/hierarchy-emulator/firestore.hierarchy.rules` to cover `initiatives`, `projects`, `relations`, `kpiOwners`, `reviews`, `blockers`, `catchballs` (optimistic `revision` increment + no Director `'Approved'`), `approvals` (immutable `proposedSnapshot`/`currentSnapshot`, terminal lock, separation of duties preventing self-approval), and strictly append-only `activities`, plus monotonic `revision` & `approvedSnapshot` guards on `goals`.
  - Added `tests/hierarchy-emulator/nordicOpsFixture.mjs` and Test 8 in `tests/hierarchy-emulator/hierarchy.rules.test.mjs` (**unrun here — Java missing**).
  - Added `tests/hierarchy-emulator/phase9.integration.test.tsx` (**5/5 passed** without Java).

### Latest Automated Verification Totals (84 / 84 Passed — Phase 9C Hardened Synthetic Pilot)
- `node --test tests/hierarchy-emulator/hierarchy.domain.test.mjs`: **3/3 passed**
- `tsx --test tests/hierarchy-emulator/hierarchy.mainapp.test.tsx`: **13/13 passed** (`MA-1` through `MA-13`)
- `tsx --test tests/hierarchy-emulator/xmatrix.suite.test.tsx`: **39/39 passed** (`XM-1` through `XM-39`, **0 React duplicate-key warnings**)
- `tsx --test tests/hierarchy-emulator/phase9.integration.test.tsx`: **24/24 passed** (`P9-1..P9-5`, `P9B-1..P9B-7`, FAS 9C pilot suites `P9C-1..P9C-6`, and independent audit negative security suites `P9C-7..P9C-12`)
- `tsx --test tests/hierarchy-emulator/production.session.test.tsx`: **5/5 passed** (`PROD-1` through `PROD-5`)
- **Failed:** **0**
- **Unrun / Blocked in this container:** Firestore emulator suites (`test:emulator`, `test:integration`, `test:realviews` — Java JDK 11+ is not installed here; executable in Jarvis's Java 25 + Firebase CLI environment). Live Chromium visual pass — Chromium/Chrome is not installed in this container.

## Phase 9B — Read-Only X-Matrix Bridge & Acceptance Fixes (2026-12-23)

- **Scope & safety:** Connected `src/domain/sharedHierarchyBridge.ts` into the real logged-in shared workspace view (`XMatrixPage.tsx` + `XMatrixEditorPanel.tsx`) in strict **read-only mode** (`matrixPlanningWriteEnabled === false`, zero new writes, zero live Firebase/rules/blueprint edits, zero demo UI restored).
- **Visible in `SafeQMS · Nordic Operations` (plan year `2029`, 14 goals):**
  - Header button `Planeringspanel (läsläge)` / `Plan Panel (Read-only)` and clickable `Kontroller & avvikelser` / `Completeness & Exception Checks` strip powered by `buildReadOnlyMatrixChecks` strictly over role- and scope-filtered records.
  - Multi-year strategic goals (`G-001`, `G-005`, `G-008`, `G-009` with `'2027–2029'`) separated into the South strategic quadrant (`Strategiskt (2027–2029)`) and never compared against single-year stepped KPI plans (`syncEngine.ts`, `reportingPeriod.ts`).
  - `K-003` (`h`) vs `G-012` (`stops/wk`) strictly blocked from numeric comparison across Overview, Strategy pages (Pillars/Cascade/Strategy A3), X-Matrix Chain View, Inspector, and Panel Step 4 via shared `evaluateGoalKpiComparison` / `hasStrictUnitMismatch`.
  - Shared KPIs (`K-001`, `K-006`, `K-007`) in X-Matrix Chain View and Inspector are explicitly labeled as `Gemensam KPI-serie (ej enhetsspecifik)` / `Shared KPI series (not unit-specific)` rather than each goal's own KPI plan or deviation, and historical `2027` annual goals remain traceable without being evaluated as `2029` annual goals.
  - Read-only `XMatrixEditorPanel` and `XMatrixPage` Inspector copy cleaned in SV & EN (replaced `Direct edit`/`Direktredigera`, `Saving edits to an approved goal...`, and one-click matrix strength hints with accurate read-only inspection text).
  - Inspectable right-hand `XMatrixEditorPanel` (Steps 1–5 + Catchball & Approval tab) with read-only goal switcher, honest legacy scope disclosure (`Enhets-ID ej tilldelat ännu`), 12-month preview padding unrecorded months as `—` (never `0`), and `ApprovalSnapshotDiff` / `HistoricalApprovalMeta` showing `Ej dokumenterat` on legacy approvals (`AP-001..AP-007`).

## Phase 9C — Isolated Runnable Synthetic Data-Link Pilot, Duplicate-Key Fix & Audit Hardening (2026-12-23)

Full 7-decision classification matrix, pilot outcomes, independent audit hardening, and pre-live verification gates are documented in **`docs/NORDIC-OPS-INTEGRATION-REPORT.md` (Section 7)**.

- **Boundaries honored:** Zero changes to live `SafeQMS · Nordic Operations` data, live Firebase, `/firestore.rules`, `/firebase-blueprint.json`, normal production UI, or existing role permissions; zero GitHub push/publish; demo workspace remains excluded from user flow.
- **Runnable synthetic pilot (`P9C-1..P9C-5`):**
  - `K-003` (`h`) remains on `G-004` (`dept_uppsala_maint`); `G-012` gets dedicated `K-003-MICRO` (`stops/wk`) with 12 `null` actuals and zero copied hours.
  - `K-001`, `K-006`, and `K-007` split into per-unit/year series starting with 12 `null` actuals while preserving exact unclipped/unpadded shared historical series in `archivedSharedKpiSeries` with explicit provenance (`preserve_shared_archive_unknown_split`); missing owner disposition strictly blocks migration (NO-GO).
  - `K-005` (`index` vs `kWh/unit index`) requires `confirmedNoNumericConversion: true` and verified compatible label variants, preserves source data and `legacyUnit`, and performs zero guessed numeric conversion.
  - Ambiguous `Safety Cross` (`Department: Production`), `T-001..T-016` assignees, and `members` use strictly fictional test identities (`NORDIC_OPS_PILOT_SYNTH_MEMBERS`) inside test fixtures; missing/invalid decisions block migration and fail closed in RBAC.
  - Preserves 14 unique goals (`4` strategic `2027–2029` + `10` annual `2027`), all original IDs/revisions/statuses/relations/activities, `AP-001..AP-007` as `Ej dokumenterat` / `Not recorded`, and resolves audit + UI (`XMatrixPage` & `OverviewPage`) discrepancies with zero double-counting.
  - Verifies deterministic/atomic dry-run, canonical full-snapshot checksum drift rejection (`checksum_mismatch`), plan/backup tamper rejection (`plan_integrity_failed`), double-run & new-plan-on-migrated-snapshot rejection (`already_migrated`), bit-for-bit rollback (`rollbackMigrationInMemory`), and separate fail-closed RBAC/site isolation checks.
- **Duplicate React key warning fixed (`P9C-6`):**
  - Root cause: `runMatrixCompletenessChecks` in `src/domain/planningModel.ts` emitted series-level checks (`chk-owner-*`, `chk-multiowner-*`, `chk-dev-*`) per goal rather than per unique KPI series, causing `chk-dev-kser_smed_changeover_upp_prod_2027` duplicate keys in `XM-33`/`XM-36`.
  - Fix: Deduplicated series-level checks with `checkedSeriesIds = new Set<string>()`. Verified zero duplicate-key warnings across all 84 tests plus dedicated regression test `P9C-6`.
- **Independent Audit Hardening (`P9C-7..P9C-12` — 5 Critical NO-GO Groups):**
  - Group 1 (`P9C-7`): Canonical full-snapshot + `orgUnits` 128-bit checksum (`goal.title`, `task.title`, `activity.payload`, `approval.approvedSnapshot`, `member.contextAncestorUnitIds` drift all rejected), `planIntegrityHash` tamper detection, full independent re-validation in `applyMigrationPlanInMemory`, and `already_migrated` guard blocking new plans on already-migrated snapshots.
  - Group 2 (`P9C-8`, `P9-3`): Removed `acknowledgedDiscrepancyIds` bypass completely so acknowledgements can never resolve any structural blocker.
  - Group 3 (`P9C-9`, `P9C-12`): Global unique `newSeriesId` & surviving/archived legacy ID collision checks, shared `newDefinitionId` compatibility (`sourceKpiId`, `unit`, `direction`, `tolerance`), same-unit/same-period split guard, direction/tolerance preservation, and rejection of invalid/extra decisions even on unambiguous records.
  - Group 4 (`P9C-10`): Strict 12-entry `monthlyTargets` validation (December must equal `goal.target` on annual goals when numeric; stepped plans & `null` gaps preserved; numeric plans rejected on strategic multi-year goals), strict unit validation on ALL split units, and `K-005` standardization restricted strictly to verified compatible label variants.
  - Group 5 (`P9C-11`, `P9C-12`): Structural `orgUnits` cycle/parent & `unitOverrides` validation across all collections, strictly genuine ancestors on `contextAncestorUnitIds`, task assignee unit + non-`Auditor` write-capable role validation, clean `resolveAuthorizedKpiAccess` preventing legacy cross-unit `ownerUid`/`memberUids` leakage on split series, exact unclipped/unpadded `archivedSharedKpiSeries` preservation + `kpi_array_overflow` guard on surviving >12 KPIs, and full `verifyMigratedSnapshotIntegrity` post-dry-run gate prior to granting GO.

## Files Added & Modified

- **New (Phases 0–9B):** `src/domain/reportingPeriod.ts`, `src/domain/planningModel.ts`, `src/domain/sharedHierarchyBridge.ts`, `src/components/ui/XMatrixEditorPanel.tsx`, `tests/hierarchy-emulator/xmatrix.suite.test.tsx`, `tests/hierarchy-emulator/nordicOpsFixture.mjs`, `tests/hierarchy-emulator/phase9.integration.test.tsx`, `tests/hierarchy-emulator/production.session.test.tsx`, `docs/XMATRIX-IMPLEMENTATION.md`, `docs/NORDIC-OPS-INTEGRATION-REPORT.md`, `docs/SafeQMS_Gemini_Masterplan.txt`.
- **Modified in Phase 9C:** `src/domain/planningModel.ts`, `src/domain/orgHierarchy.ts`, `src/domain/sharedHierarchyBridge.ts`, `tests/hierarchy-emulator/nordicOpsFixture.mjs`, `tests/hierarchy-emulator/phase9.integration.test.tsx`, `docs/NORDIC-OPS-INTEGRATION-REPORT.md`, `docs/XMATRIX-IMPLEMENTATION.md`.
- **Modified in Phase 9C Audit Hardening Pass:** `src/domain/sharedHierarchyBridge.ts`, `tests/hierarchy-emulator/phase9.integration.test.tsx`, `docs/NORDIC-OPS-INTEGRATION-REPORT.md`, `docs/XMATRIX-IMPLEMENTATION.md`.
- **Modified in Phase 9D (Customer-UX Release & Final Acceptance Pass):** `src/components/ui/Badge.tsx`, `src/domain/basicWorkView.ts`, `src/domain/defaultLandingRoute.ts` (new), `src/components/pages/BasicWorkPage.tsx`, `src/components/pages/MyFocusPage.tsx`, `src/components/pages/OnboardingWizardPage.tsx`, `src/App.tsx`, `src/components/layout/AppShell.tsx`, `src/components/pages/SopGuidePage.tsx`, `src/components/pages/XMatrixPage.tsx`, `src/context/WorkspaceContext.tsx`, `tests/hierarchy-emulator/phase9.integration.test.tsx`, `docs/XMATRIX-IMPLEMENTATION.md`.

## Phase 9D — Customer-Ready Simple Goal Module ("Don't Make Me Think", 2026-12-23)

- **Scope & safety:** Focused customer-UX release in existing views only. Preserves all FAS 9C audit hardening untouched (`sharedHierarchyBridge.ts` unmodified), zero live Firebase/rules/blueprint/write activation, zero GitHub push/publish, demo workspace remains excluded.
- **Verified Issues Fixed (Initial Pass + Final Acceptance Pass):**
  1. **Honest 4-Phase Guided Onboarding & Single Primary CTA (`OnboardingWizardPage.tsx`):** Grouped the 12 setup steps into 4 inspectable phases (`Kom igång → Sätt mål → Genomför → Följ upp` / `Get Started → Set Goals → Execute → Follow Up`), per-workspace Step 1 confirmation (`safeqms_onboarding_step1_confirmed_v1` — blank workspaces start at 0% unconfirmed), strictly **one** teal primary confirmation button inside Step 1 (no duplicate header confirm button; secondary jump link only when away from next step), focus jump straight to Step 2's KPI input after confirming Step 1, dynamic established-workspace title (no `"Ny kund"` on Nordic Operations), and separate **Data quality** reporting via `buildReadOnlyMatrixChecks`.
  2. **100% SV/EN Localization on Onboarding & Touched Views:** Connected `OnboardingWizardPage.tsx` to `useLanguage()` and localized all labels, CTAs (including `"Daglig styrning"` in `MyFocusPage.tsx`), status badges, and notices cleanly in SV and EN.
  3. **Real Mobile 320/390 px Overflow Fix (`Badge.tsx`, `OnboardingWizardPage.tsx`, `MyFocusPage.tsx`, `BasicWorkPage.tsx`):** Removed `shrink-0` / `whitespace-nowrap` overflow traps, added `min-w-0 max-w-full overflow-x-clip`, collapsible mobile step list, and `40–44px` touch targets.
  4. **Period-Exact KPI Evaluation, Comparability & Legacy Scope Honesty (`basicWorkView.ts`, `BasicWorkPage.tsx`, `MyFocusPage.tsx`):** Replaced `computeKpiStatus` (last measured month) in `basicWorkView.ts` with explicit-month `getKpiPeriodSummary` / `evaluateKpiAtMonth` + `evaluateGoalKpiComparison`, wired `LegacyBasicWorkView` to `reportingMonth` (never `new Date().getMonth()`), ensured `null` renders as `Ej mätt` / `Not measured`, `0` evaluates as a genuine measurement, and no-KPI goals display neutral `Ingen KPI kopplad` / `No KPI linked` (never stale legacy colored performance). Legacy `BasicWorkPage` now discloses unverified unit-ID scope honestly (matching `Department director`'s notice) instead of claiming verified `"Production · Uppsala"`, while `HierarchyBasicWorkView` continues to show verified `orgUnits` breadcrumbs without broadening access.
  5. **Strict Auditor Read-Only CTAs, Admin Role Preview Parity & Role-Aware Initial Landing (`MyFocusPage.tsx`, `AppShell.tsx`, `SopGuidePage.tsx`, `App.tsx`, `defaultLandingRoute.ts`, `WorkspaceContext.tsx`):** Real `Auditor` sees strictly read-only review wording (`Granska KPI →` / `Review KPIs →`, `Granska daglig styrning →`, `Granska PDCA →`, zero writable inputs/task toggle buttons); Admin Role Preview hides `Kom igång` whenever `activeRole !== 'Administratör'` while retaining the actual `isActualAdmin` route guard and preview exit bar; empty-hash first open resolves role-appropriate landing (`overview` for VD/Auditor, `onboarding` for blank-workspace Admin, `myfocus` for Basic user/Department director/established Admin) strictly after `members`/`goals`/`kpis` snapshots hydrate and without overriding explicit URL hashes or changing data access.
- **Automated Verification (`P9D-1..P9D-9`):** 9 real-component & domain regression tests covering blank/established onboarding, single primary CTA + focus transition, SV/EN parity, period-exact `G-003/K-002` evaluation (`Jan null`, `Feb 50`, `Dec 100`, `0`, no-KPI neutral, reportingMonth switching), `G-012` comparability, Auditor read-only CTAs, Admin role preview gating, initial landing routes, and X-Matrix Focus mode.

## Commercial Multi-Customer Readiness Gap (Hardcoded Legacy Scopes)

The current shared-workspace runtime is suitable for **demonstrating the Nordic Operations structure**, but is **not yet multi-customer production-ready for arbitrary new organizations** until legacy hardcoded scopes are replaced by persisted `orgUnits` and member unit-ID assignments:
- **Where legacy Nordic scopes are still hardcoded:**
  - `src/types/safeqms.ts`: `ALL_SCOPES` (`Uppsala`, `Falkenberg`, `Production`, `Maintenance`, `Quality`), `ASSIGNED_SITE = 'Site: Uppsala'`, `ASSIGNED_DEPARTMENT = 'Department: Production'`.
  - `src/domain/syncEngine.ts`: `visibleToRole`, `roleCan`, `blockerMatchesScope`, and Catchball/PDCA filters compare against `ASSIGNED_SITE` / `ASSIGNED_DEPARTMENT` and `'K-002'`.
  - `src/context/WorkspaceContext.tsx`: default scope fallback validates against `ALL_SCOPES` / `'Site: Uppsala'`.
  - `src/components/pages/OnboardingWizardPage.tsx` (Steps 1 & 4) & `SettingsPage.tsx`: scope selectors iterate `ALL_SCOPES` and default to `Site: Uppsala` / `Department: Production`.
- **What is required in staging/production to onboard arbitrary new customers with custom sites, departments, and member unit-IDs:**
  1. **Persisted `orgUnits` per workspace (`workspaces/{wsId}/orgUnits`)** created during customer setup (group root + arbitrary customer sites & departments with stable unit IDs, never string names).
  2. **Member unit-ID assignment (`assignedUnitIds` & `contextAncestorUnitIds`)** managed in `SettingsPage` / member invitations and enforced fail-closed in `firestore.rules` (isolated draft rules already verified 8/8 in emulator, NOT yet activated in live production).
  3. **Migrate UI & domain scope selectors** (`OnboardingWizardPage`, `SettingsPage`, `WorkspaceContext`, `syncEngine`) from static `ALL_SCOPES`/`ASSIGNED_*` constants to workspace-loaded `orgUnits` using `orgHierarchy.ts` (`canReadUnitGoal`, `canWriteUnitGoal`, `canWriteUnitTask`, `getUnitBreadcrumb`), preserving fail-closed zero-assignment behavior.
  4. **Staging pilot & cutover:** Fresh backup, dry-run + rollback verification via `sharedHierarchyBridge.ts`, Java Firestore emulator validation (`test:emulator`, `test:integration`, `test:realviews`), and explicit owner approval before updating live `firestore.rules` / `firebase-blueprint.json`.

## Phase 9E — Isolated Multi-Customer New-Tenant Pilot (No Live Demo Changes)

To verify arbitrary customer onboarding without altering the published Vercel demo (`SafeQMS · Nordic Operations`, main `1d8058f0`) or enabling live writes, Phase 9E adds a strictly isolated multi-tenant pilot and handoff package:
- **Isolated Pilot Domain (`src/domain/customerOrgPilot.ts`):** Pure, zero-Firebase domain engine for creating/validating arbitrary customer org trees from blank state (small single-unit/direct-department companies and multi-site groups with identical department names across different sites, stable IDs on rename, cycle/sibling/cross-workspace validation), synthetic member assignment with real computed `contextAncestorUnitIds`, 6-role fail-closed RBAC with **strict cross-tenant isolation** (even Tenant A's `Administratör`/`General director` is denied on Tenant B), blank-to-active Hoshin planning (`null` initial KPI actuals, Catchball, formal approval with immutable snapshot, explicit `null` vs genuine `0`), in-memory save/reload & lossless backup/rollback, and `InjectedHierarchyData` projection for real unmodified UI pages.
- **Synthetic Fixtures & Positive/Negative Suite (`tests/hierarchy-emulator/customerPilotFixture.ts`, `tests/hierarchy-emulator/phase9e.pilot.test.tsx`):** Proves two isolated synthetic customers (`Skåne Precision AB`: Malmö/Lund + `Mellansverige Teknik AB`: Örebro/Västerås, both with `Produktion` under separate sites) plus a small company (`Liten Verkstad AB`) across `P9E-1..P9E-16`, including real DOM mounts of unmodified `BasicWorkPage`, `MyFocusPage`, `OverviewPage`, and `XMatrixPage` plus adversarial fail-closed hardening for inactive-unit write blocks, strict approval transitions, unique 1-to-1 goal-KPI series binding, finite numeric targets/actuals, backup envelope workspace binding, complete 11-collection/workspaceId/reference validation, forged ancestry rejection, and zero foreign pulse-card leakage.
- **Programmer Handoff (`docs/MULTI-CUSTOMER-HANDOFF.md`):** Exact file-by-file replacement map for `ALL_SCOPES`/`ASSIGNED_SITE`/`ASSIGNED_DEPARTMENT`, Firestore schema & atomic transaction contracts, open FAS 9C Nordic owner decisions, staging verification steps, and explicit GO/NO-GO release gates.

## Proposed Future Decisions (Shared Firestore Workspaces)

Before enabling new X-Matrix / Catchball / approval writes in shared Firestore workspaces (see full 7-decision matrix in `docs/NORDIC-OPS-INTEGRATION-REPORT.md` Section 7.2):
1. Confirm owner decisions for `K-003`/`G-012`, shared KPI historical archival & monthly plans (`K-001`, `K-006`, `K-007`), and `K-005` unit standardization without numeric conversion.
2. Assign explicit real sites for `Safety Cross` (`Department: Production`), explicit real `assigneeUid` for `T-001..T-016`, explicit `assignedUnitIds`/`contextAncestorUnitIds` for real workspace members, and confirm strategic `2027–2029` horizons.
3. Run the isolated Firestore emulator suites (`test:emulator`, `test:integration`, `test:realviews`) in a Java 11+/25 environment, and verify SV/EN mobile & desktop views in a real browser (320/390/1366 px, light & dark).
4. Review and deploy updated live `firestore.rules` + `firebase-blueprint.json` in a separate approved change after fresh backup, staging dry-run + rollback verification, and feature-flagged pilot rollout.

