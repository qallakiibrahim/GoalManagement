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

## Final Verification Results (2026-12-23 · Post-Review P1/P2/P3 Fixes)

- `node --test tests/hierarchy-emulator/hierarchy.domain.test.mjs`: **3/3 passed**
- `node --import tsx --test tests/hierarchy-emulator/hierarchy.mainapp.test.tsx`: **13/13 passed** (MA-1 through MA-13)
- `node --import tsx --test tests/hierarchy-emulator/xmatrix.suite.test.tsx`: **17/17 passed** (XM-1 through XM-17)
- `compile_applet` (production build): **Passed**
- `lint_applet` (`tsc --noEmit`): **0 errors in `src/` and `tests/hierarchy-emulator/xmatrix.suite.test.tsx`**; only the 4 pre-existing `@firebase/rules-unit-testing` missing-module errors in `hierarchy.{integration,realviews}.test.tsx` remain.
- Firestore emulator (`test:emulator`, `test:integration`, `test:realviews`): **Unverified — Java runtime is not installed in this container.**
- Real Chromium visual & pixel-width pass (320 / 360 / 390 px mobile & desktop): **Not run in this container** (responsive overflow guards were applied in code; please verify visually in Chromium after pulling).

## Review Follow-up Fixes (GitHub Commit `11ec493` Findings)

- **P1 — Approved goal protection & revision history**: Editing an already-approved goal keeps the active approved target/revision (`Rev 1`) untouched, stores `approvedSnapshot`, creates a `pendingRevision` draft (`Rev 2`), supersedes older pending approvals, promotes changes only on formal approval, and leaves Rev 1 untouched on rejection (`src/domain/localHierarchyWorkspace.ts`, `src/types/safeqms.ts`, `src/components/ui/XMatrixEditorPanel.tsx`).
- **P1 — Stale/superseded approval guard & collision-free IDs**: `applyLocalDecideApproval` rejects non-`Pending` (including `Superseded`) approvals and checks revision mismatch against `pendingRevision?.revision ?? revision`. All local IDs (`APR_LOC`, `APR_REV`, `G_LOC`, `GREV`, `INIT_LOC`, `kdef`, `kser`, `KCOR`, `MSG`, `NTF`) now use monotonic `nextLocalId(...)`.
- **P1 — Department director editing own SMED goal**: Included ancestor units (`contextAncestorUnitIds` / `getUnitAncestors`) in `authorizedReadableUnitIds` so department directors can keep parent links when proposing changes to their own goals, while upstream parent goals are clearly marked read-only (`Överordnat mål (skrivskyddat)`) without Edit/Catchball buttons in `XMatrixPage.tsx`.
- **P1 — Independent scenario persistence**: Switched local storage to `safeqms_local_hierarchy_ws_v2` bundle (`default_9` and `oee_smed` stored independently with v1 migration) so saved edits persist across scenario switches.
- **P2 — Mobile overflow guards**: Applied `overflow-x-clip`, `min-w-0`, responsive select truncation, and horizontally scrollable matrix containers across `AppShell.tsx` and `XMatrixPage.tsx`.
- **P2 — Local PDCA & Management Review actions**: Wired `createReview`, `convertToPdcaDecision`, and `prepareManagementReview` to real role-guarded local handlers in `localHierarchyWorkspace.ts` and `WorkspaceContext.tsx`.
- **P2 — Connected Hoshin chain view**: Upgraded `xmatrix-chain-view` to show parent support links, contributing initiatives from child goals, pending draft badges, owner, KPI status, and clear `Nästa steg` / `Next action` guidance.
- **P3 — Technical ID cleanup & masterplan relocation**: Removed raw technical IDs from end-user UI copy and moved `SafeQMS_Gemini_Masterplan_6e0b43a4.txt` from `public/assets/aistudio/` to `docs/SafeQMS_Gemini_Masterplan.txt` so it is excluded from `dist/` builds.

## Files Added & Modified

- **New**: `src/domain/reportingPeriod.ts`, `src/domain/planningModel.ts`, `src/components/ui/XMatrixEditorPanel.tsx`, `tests/hierarchy-emulator/xmatrix.suite.test.tsx`, `docs/XMATRIX-IMPLEMENTATION.md`, `docs/SafeQMS_Gemini_Masterplan.txt`.
- **Modified**: `src/types/safeqms.ts`, `src/context/WorkspaceDataContext.tsx`, `src/context/WorkspaceContext.tsx`, `src/domain/localHierarchyWorkspace.ts`, `src/domain/syncEngine.ts`, `src/components/ui/Badge.tsx`, `src/components/pages/XMatrixPage.tsx`, `src/components/layout/AppShell.tsx`, `src/components/pages/MyFocusPage.tsx`, `src/components/pages/GoalsKpisHubPage.tsx`, `src/components/pages/PerformancePages.tsx`.

## Proposed Future Decisions (Shared Firestore Workspaces)

Before enabling new X-Matrix / Catchball / approval writes in shared Firestore workspaces:
1. Approve Firestore rules updates for `horizon`, `alignedStrategyGoalId`, `originUnitId`, `recipientUnitId`, `revision`, and `approvedSnapshot` fields (strictly scoped by `unitId` membership and role).
2. Decide whether legacy flat goals without `unitId` should be mapped manually via the read-only legacy mapping auditor or left read-only.
3. Decide whether stale-revision conflicts on Catchball/approvals and missing primary owners should become server-enforced blocking rules in Firestore.
4. Run the Firestore emulator suites (`test:emulator`, `test:integration`, `test:realviews`) in an environment with Java installed, and verify desktop + mobile (320–390 px) visually in a real browser.


