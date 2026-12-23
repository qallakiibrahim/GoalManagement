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

### Latest Automated Verification Totals (72 / 72 Passed — Phase 9B Acceptance Fix)
- `node --test tests/hierarchy-emulator/hierarchy.domain.test.mjs`: **3/3 passed**
- `tsx --test tests/hierarchy-emulator/hierarchy.mainapp.test.tsx`: **13/13 passed** (`MA-1` through `MA-13`, restored using isolated test-harness controls while verifying zero production demo UI controls)
- `tsx --test tests/hierarchy-emulator/xmatrix.suite.test.tsx`: **39/39 passed** (`XM-1` through `XM-39`)
- `tsx --test tests/hierarchy-emulator/phase9.integration.test.tsx`: **12/12 passed** (`P9-1` through `P9-5`, `P9B-1` through `P9B-4`, plus acceptance regression tests `P9B-5` through `P9B-7`)
- `tsx --test tests/hierarchy-emulator/production.session.test.tsx`: **5/5 passed** (`PROD-1` through `PROD-5`)
- **Failed:** **0**
- **Unrun / Blocked:** Firestore emulator suites (`test:emulator`, `test:integration`, `test:realviews`, including Test 8) — Java JDK 11+ is not installed in this container. Live headless Chromium visual verification across SV/EN, light/dark, and 320–1366 px — Chromium/Chrome is not installed in this container.

## Phase 9B — Read-Only X-Matrix Bridge & Acceptance Fixes (2026-12-23)

- **Scope & safety:** Connected `src/domain/sharedHierarchyBridge.ts` into the real logged-in shared workspace view (`XMatrixPage.tsx` + `XMatrixEditorPanel.tsx`) in strict **read-only mode** (`matrixPlanningWriteEnabled === false`, zero new writes, zero live Firebase/rules/blueprint edits, zero demo UI restored).
- **Visible in `SafeQMS · Nordic Operations` (plan year `2029`, 14 goals):**
  - Header button `Planeringspanel (läsläge)` / `Plan Panel (Read-only)` and clickable `Kontroller & avvikelser` / `Completeness & Exception Checks` strip powered by `buildReadOnlyMatrixChecks` strictly over role- and scope-filtered records.
  - Multi-year strategic goals (`G-001`, `G-005`, `G-008`, `G-009` with `'2027–2029'`) separated into the South strategic quadrant (`Strategiskt (2027–2029)`) and never compared against single-year stepped KPI plans (`syncEngine.ts`, `reportingPeriod.ts`).
  - `K-003` (`h`) vs `G-012` (`stops/wk`) strictly blocked from numeric comparison across Overview, Strategy pages (Pillars/Cascade/Strategy A3), X-Matrix Chain View, Inspector, and Panel Step 4 via shared `evaluateGoalKpiComparison` / `hasStrictUnitMismatch`.
  - Shared KPIs (`K-001`, `K-006`, `K-007`) in X-Matrix Chain View and Inspector are explicitly labeled as `Gemensam KPI-serie (ej enhetsspecifik)` / `Shared KPI series (not unit-specific)` rather than each goal's own KPI plan or deviation, and historical `2027` annual goals remain traceable without being evaluated as `2029` annual goals.
  - Read-only `XMatrixEditorPanel` and `XMatrixPage` Inspector copy cleaned in SV & EN (replaced `Direct edit`/`Direktredigera`, `Saving edits to an approved goal...`, and one-click matrix strength hints with accurate read-only inspection text).
  - Inspectable right-hand `XMatrixEditorPanel` (Steps 1–5 + Catchball & Approval tab) with read-only goal switcher, honest legacy scope disclosure (`Enhets-ID ej tilldelat ännu`), 12-month preview padding unrecorded months as `—` (never `0`), and `ApprovalSnapshotDiff` / `HistoricalApprovalMeta` showing `Ej dokumenterat` on legacy approvals (`AP-001..AP-007`).

## Files Added & Modified

- **New (Phases 0–9B):** `src/domain/reportingPeriod.ts`, `src/domain/planningModel.ts`, `src/domain/sharedHierarchyBridge.ts`, `src/components/ui/XMatrixEditorPanel.tsx`, `tests/hierarchy-emulator/xmatrix.suite.test.tsx`, `tests/hierarchy-emulator/nordicOpsFixture.mjs`, `tests/hierarchy-emulator/phase9.integration.test.tsx`, `tests/hierarchy-emulator/production.session.test.tsx`, `docs/XMATRIX-IMPLEMENTATION.md`, `docs/NORDIC-OPS-INTEGRATION-REPORT.md`, `docs/SafeQMS_Gemini_Masterplan.txt`.
- **Modified (including Phase 9B acceptance fixes):** `src/domain/reportingPeriod.ts`, `src/domain/syncEngine.ts`, `src/domain/sharedHierarchyBridge.ts`, `src/components/pages/OverviewPage.tsx`, `src/components/pages/StrategyPages.tsx`, `src/components/pages/XMatrixPage.tsx`, `src/components/ui/XMatrixEditorPanel.tsx`, `tests/hierarchy-emulator/hierarchy.mainapp.test.tsx`, `tests/hierarchy-emulator/phase9.integration.test.tsx`, `docs/XMATRIX-IMPLEMENTATION.md` (plus Phase 0–9 files listed above).

## Proposed Future Decisions (Shared Firestore Workspaces)

Before enabling new X-Matrix / Catchball / approval writes in shared Firestore workspaces (see full 7-item list in `docs/NORDIC-OPS-INTEGRATION-REPORT.md`):
1. Resolve `K-003` unit mismatch (`h` on `G-004` vs `stops/wk` on `G-012`), shared KPI splits (`K-001`, `K-006`, `K-007`), and `K-005` unit label (`index` vs `kWh/unit index`).
2. Assign explicit sites for `Safety Cross` (`Department: Production`), explicit `assigneeUid` for `T-001..T-016`, and explicit `assignedUnitIds` / `contextAncestorUnitIds` for real workspace members.
3. Run the isolated Firestore emulator suites (`test:emulator`, `test:integration`, `test:realviews`) with Java 11+ installed, and verify SV/EN mobile & desktop views in a real browser (320–1366 px).
4. Review and deploy updated live `firestore.rules` + `firebase-blueprint.json` in a separate approved change after backup, dry-run staging verification, and feature-flagged pilot rollout.
