# SafeQMS Goal Management — Multi-Customer Production Handoff (FAS 9E)

> **Status & Avgränsning:** Publicerad demo på Vercel (`SafeQMS · Nordic Operations`, main `1d8058f0`) är **100 % orörd**.  
> FAS 9E levererar en **körbar, strikt isolerad flerkundspilot** (`src/domain/customerOrgPilot.ts`, `tests/hierarchy-emulator/customerPilotFixture.ts`, `tests/hierarchy-emulator/phase9e.pilot.test.tsx`) som bevisar att befintliga komponenter och domänmotorer fungerar för godtyckliga nya kunder med egna anläggningar, likadant döpta avdelningar, strikt tenant-isolering och alla 6 roller — **utan** att aktivera skrivningar, ändra live-regler eller störa demon.

---

## 1. Gränsdragning: Verifierad isolerad pilot vs. skarp flerkundsproduktion

| Område | Verifierat i isolerad FAS 9E-pilot | Krävs före skarp flerkundsproduktion |
|---|---|---|
| **Godtycklig organisationsstruktur från blankt** | Småföretag (enbart org eller org + direkt avdelning) och fleranläggningskunder (t.ex. Malmö/Lund, Örebro/Västerås), stabila enhets-ID vid namnbyte, samma avdelningsnamn under olika siter, validering mot cykler/duplicerade syskon/tomma namn/fel nivå. | Persistera `workspaces/{wsId}/orgUnits` via Firestore-transaktioner och ersätt UI-listor som idag itererar `ALL_SCOPES`. |
| **Medlemskoppling & 6-rolls RBAC (fail-closed)** | 0, 1 eller flera tilldelade enheter med beräknade `contextAncestorUnitIds`; 0 tilldelade = 0 poster (aldrig fallback till koncern); **strikt cross-tenant-isolering** där inte ens Kund A:s `Administratör`/`General director`/`QMS auditor` kan läsa/skriva Kund B. | Aktivera granskade `firestore.rules` (utkastet i `tests/hierarchy-emulator/firestore.hierarchy.draft.rules`) i staging efter full backup och emulatorverifiering; uppdatera `SettingsPage` och inbjudningsflödet att skriva `assignedUnitIds` + `contextAncestorUnitIds`. |
| **Blank-till-aktiv Hoshin-planering** | Strategiskt flerårsmål + årsmål per avdelning + separata enhetsbundna KPI-serier (`null` initialt utfall, aldrig fabricerade värden) + Catchball + formellt VD-godkännande med oföränderlig snapshot + äkta `0` kontra `null`. | Koppla live-skrivningar i `WorkspaceContext.tsx` till `orgUnits`, `kpiDefinitions`, `kpiSeries` och `approvals` med server- och regelvalidering. |
| **Befintliga UI-vyer** | Oförändrade `BasicWorkPage`, `MyFocusPage` (Avdelningschef & Revisor), `OverviewPage` (VD) och `XMatrixPage` (VD) verifierade med verkliga DOM-renderingar utan `Uppsala`/`Falkenberg`/`Production`. | Ersätt kvarvarande legacy-fallbacks i `syncEngine.ts` (framför allt `xm3Data`/`visibleToRole` för begränsade roller i `XMatrixPage`), `OnboardingWizardPage`, `SettingsPage`, `ScopeBar`, `DailyBoardPage`, `StrategyPages`, `AlignmentPages` och `QuickCreateDrawer`. |
| **Live-data / Nordic Operations** | Orörd och skyddad. | Kräver ägarbeslut för kvarvarande FAS 9C-punkter (avsnitt 4) samt dry-run + rollback i staging före eventuell migrering av befintliga arbetsytor. |

---

## 2. Exakt ersättningskarta för `ALL_SCOPES`, `ASSIGNED_SITE` och `ASSIGNED_DEPARTMENT`

Samtliga kvarvarande hårdkodade referenser i `src/` (verifierade rad för rad):

| Fil | Nuvarande hårdkodning | Exakt ersättning i staging/produktion |
|---|---|---|
| `src/types/safeqms.ts` (r. 23–33) | `ALL_SCOPES` (`Uppsala`, `Falkenberg`, `Production`, `Maintenance`, `Quality`), `ASSIGNED_SITE`, `ASSIGNED_DEPARTMENT`. | Behåll endast som legacy-kompatibilitetskonstanter för omigrerade arbetsytor bakom explicit `workspace.hierarchyMode === 'legacy'`, eller ta bort helt efter full migrering. Använd `OrgUnit` (`organization` \| `site` \| `department`) för alla nya arbetsytor. |
| `src/context/WorkspaceContext.tsx` (r. 28–30, 600–601, 792–795, 1174–1175, 1317–1318, 3521) | Sätter `assignedSite: ASSIGNED_SITE`, `assignedDepartment: ASSIGNED_DEPARTMENT` vid skapande/inbjudan och faller tillbaka på `'Site: Uppsala'` för `scope`. | Prenumerera på `workspaces/{wsId}/orgUnits`, `kpiDefinitions`, `kpiSeries` samt medlemmens `assignedUnitIds`/`contextAncestorUnitIds`. När `orgUnits.length > 0`, konstruera `hierarchyData` med `source: 'workspace-id-model'` (samma kontrakt som `buildInjectedHierarchyDataForPilot`). Nya medlemmar skapas med `assignedUnitIds: []` (fail-closed) tills admin tilldelar enhet(er); arbetsytans skapare får root-enhetens ID. |
| `src/domain/syncEngine.ts` (r. 2–3, 208–210, 264–280, 562–563, 574, 591, 717, 758, 840) | `visibleToRole`, `roleCan` (inkl. hårdkodat `'K-002'`), `xm3Data`, `blockerMatchesScope`, Catchball/PDCA-filter jämför strängar mot `ASSIGNED_SITE` / `ASSIGNED_DEPARTMENT`. | **Kritisk blockerare för begränsade roller i X-matris:** Låt `xm3Data`, `visibleToRole` och `roleCan` ta emot `OrgHierarchyIndex` + `ScopedPrincipal` (från `src/domain/orgHierarchy.ts`) när `unitId` finns, så `Department director`/`Auditor`/`Basic user` filtreras via `canReadUnitGoal`/`canWriteUnitGoal` i stället för `'Department: Production'`. |
| `src/components/pages/OnboardingWizardPage.tsx` (r. 24, 1791, 2315, 2424) | Steg 1 & 4 visar hårdkodade rullistor från `ALL_SCOPES`. | Lägg till enkelt steg i befintlig onboarding för kundens egna enheter: (a) Enbart organisation / 1 företag, eller (b) lägg till anläggningar och valfria avdelningar med valideringen i `validateCustomerOrgStructure` (`src/domain/customerOrgPilot.ts`). |
| `src/components/pages/SettingsPage.tsx` (r. 20–22, 83–84, 567–613, 680–691) | Medlemshantering väljer `assignedSite`/`assignedDepartment` från `ALL_SCOPES`. | Ersätt med enhetsträd från `workspaces/{wsId}/orgUnits` (multi-select av `assignedUnitIds`), automatisk beräkning av `contextAncestorUnitIds` via `computeContextAncestorUnitIds`, samt säker namnändring (bevarar `id`) och arkivering (`active: false`). |
| `src/components/ui/ScopeBar.tsx` (r. 2, 13) | Begränsar roller till `['Organization', ASSIGNED_SITE, ASSIGNED_DEPARTMENT]` / `ALL_SCOPES`. | Rendera arbetsyte-laddade `orgUnits` med `getUnitBreadcrumb(index, unit.id)` filtrerade via `resolvePrincipalUnitAccess`. |
| `src/components/ui/QuickCreateDrawer.tsx` (r. 13, 52) | Nivåval använder `ASSIGNED_DEPARTMENT` / `ALL_SCOPES`. | Ersätt med skrivbara enhets-ID:n (`canWriteUnitGoal`) för aktiv användare. |
| `src/components/pages/StrategyPages.tsx` (r. 13, 389, 441, 612) | Default-nivå `'Site: Uppsala'` / `ASSIGNED_DEPARTMENT` och `ALL_SCOPES`. | Bind skapade mål till valt `unitId` (validerat mot föräldramålets `unitId`-hierarki). |
| `src/components/pages/DailyBoardPage.tsx` (r. 14, 112, 217, 239–240, 479, 509) | Daglig styrning och pulskort använder `ASSIGNED_SITE` / `ASSIGNED_DEPARTMENT` / `ALL_SCOPES`. | Bind pulskort och Safety Cross explicit till `unitId` och filtrera med `canReadUnitPulseCard`/`canWriteUnitPulseCard`. |
| `src/components/pages/AlignmentPages.tsx` (r. 3, 36, 99) | Catchball använder `ASSIGNED_DEPARTMENT`. | Bind Catchball till `goalId` + `unitId` och använd `canTenantPrincipalActCatchball` / `orgHierarchy.ts`. |
| `src/components/pages/GoalsKpisHubPage.tsx` (r. 32, 88) & `src/domain/basicWorkView.ts` (r. 2–3, 145–146) | Endast legacy-grenen (`LegacyBasicWorkView` / `BasicGoalsPage`) använder konstanterna; hierarkigrenen (`HierarchyGoalsKpisView` / `HierarchyBasicWorkView`) är redan ID-baserad. | När alla nya kunder har `orgUnits` körs automatiskt de redan verifierade ID-baserade vyerna (`isInjectedHierarchyDataActive(hierarchyData) === true`). |

---

## 3. Datamodell, API-kontrakt & atomära Firestore-transaktioner

### 3.1 Samlingar under `workspaces/{workspaceId}`
Varje dokument har `workspaceId` implicit via sökvägen (och bör dessutom lagra `workspaceId` eller valideras av regeln `resource.data` + path match) så cross-tenant-läsning/skrivning aldrig är möjlig.

1. **`workspaces/{wsId}`**: `{ name, ownerUid, planningYear, hierarchyMode: 'id-v1', createdAt }`
2. **`workspaces/{wsId}/orgUnits/{unitId}`**: `{ id, name, kind: 'organization' | 'site' | 'department', parentId: string | null, active: boolean, createdAt, updatedAt }`
   - Exakt en aktiv rot (`kind == 'organization' && parentId == null`).
   - `site` tillåts bara under `organization`; `department` tillåts under `site` eller direkt under `organization` (för småföretag utan siter).
   - Samma `name` tillåts under olika `parentId` (t.ex. `Malmö › Produktion` och `Lund › Produktion`), men **blockeras** under samma `parentId`.
   - Namnbyte ändrar bara `name` och bevarar `id` permanent. Radering ersätts av `active: false` om poster refererar `unitId`.
3. **`workspaces/{wsId}/members/{uid}`**: `{ uid, displayName, email, safeqmsRole, assignedUnitIds: string[], contextAncestorUnitIds: string[], updatedAt }`
   - `assignedUnitIds == []` för begränsad roll ger **0 läsbara och 0 skrivbara dokument** (fail-closed).
   - `contextAncestorUnitIds` får **endast** innehålla äkta förfäder till `assignedUnitIds` (beräknade från `orgUnits`) och ger aldrig skrivbehörighet eller åtkomst till syskonenheter.
4. **`workspaces/{wsId}/kpiDefinitions/{kpiDefId}`**: `{ id, name, unit, direction, tolerance, frequency }`
5. **`workspaces/{wsId}/kpiSeries/{seriesId}`**: `{ id, kpiDefId, unitId, goalId?, year, targets: Array<number|null>(12), values: Array<number|null>(12), owner? }`
   - Initialiseras alltid med 12 explicita `null` i `values` — **aldrig** fabricerade utfall eller `0`.
   - Unik per `(kpiDefId, unitId, year)`.
6. **`workspaces/{wsId}/goals/{goalId}`**: `{ id, title, pillar, horizon: 'strategic' | 'annual', year, endYear?, unitId, parentGoalId?, kpiSeriesId?, owner, createdByUid, target, unit, approval, approvedRevision, approvedAt?, approvedByUid?, approvedSnapshot?, isPrivate? }`
7. **`workspaces/{wsId}/tasks/{taskId}`**, **`pulseCards/{cardId}`**, **`safetyCross/{scId}`**, **`catchballs/{cbId}`**, **`approvals/{apId}`**:
   - Samtliga bär obligatoriskt `unitId` (för `tasks` dessutom `assigneeUid` som riktig UID, aldrig rolltext).

### 3.2 Obligatoriska atomära `writeBatch` / `runTransaction`-flöden
1. **Skapa ny kundarbetsyta (atomär `writeBatch`):** Skapa `workspaces/{wsId}` + rot-enhet `orgUnits/{rootId}` (`kind: 'organization', parentId: null`) + skaparens `members/{ownerUid}` (`safeqmsRole: 'Administratör', assignedUnitIds: [rootId], contextAncestorUnitIds: []`) i **samma batch**. Ingen halvskapad arbetsyta utan rot eller admin får förekomma.
2. **Skapa/byta namn på `orgUnit` (`runTransaction`):** Läs befintliga `orgUnits` under `workspaces/{wsId}`, kör `validateCustomerOrgStructure` (cykelkontroll, nivåkontroll, unik syskonkontroll) och skriv endast om giltig.
3. **Tilldela/ändra medlems enheter (`runTransaction`):** Verifiera att varje `unitId` i `assignedUnitIds` existerar och är `active == true` i samma `workspaceId`, beräkna `contextAncestorUnitIds` deterministiskt, och skriv atomärt till `members/{uid}`.
4. **Formellt målgodkännande (`runTransaction`):** Kontrollera roll (`General director` eller `QMS auditor` i samma `workspaceId`, blockera självgodkännande av eget enhetsmål), kräv tillståndsövergång `Pending -> Approved` (blockera dubbelgodkännande av redan `Approved` mål och direktgodkännande av `Draft`), skriv nytt dokument i `approvals/{apId}` med frusen `approvedSnapshot` och uppdatera `goals/{goalId}` (`approval`, `approvedRevision + 1`, `approvedAt`, `approvedByUid`, `approvedSnapshot`) atomärt — rör aldrig `kpiSeries.values`.
5. **Cross-tenant-spärr i `firestore.rules`:** Varje match-regel under `/workspaces/{wsId}/...` måste kräva `exists(/databases/$(database)/documents/workspaces/$(wsId)/members/$(request.auth.uid))` innan någon rollkontroll (`isOrgWideRole`, `Administratör`, etc.) utvärderas. En `Administratör` i Kund A får aldrig någon rättighet under `/workspaces/{wsB}/**`.

### 3.3 Fail-closed domäninvarianter (verifierade i `customerOrgPilot.ts` & `P9E-11..P9E-16`)
Följande invarianter är nu genomdrivna i den isolerade pilotdomänen och måste motsvaras av Firestore-regler och transaktioner innan produktionsaktivering:
1. **Inaktiva enheter är alltid skrivskyddade:** `active === false` (på enheten själv eller valfri förfader i `orgUnits`) blockerar skrivningar, nya mål, KPI-serier, uppgifter, Catchball, pulskort och nya underenheter för **alla** roller — inklusive `Administratör` och `General director` (`inactive_unit` / `inactive_parent_unit`).
2. **Strikt godkännandemaskin:** Endast `Draft | Rejected -> Pending` och `Pending -> Approved` tillåts. Ett redan godkänt mål (`Approved`) kan aldrig godkännas igen (`already_approved`) eller skickas in på nytt utan ny revideringsprocess.
3. **Unik 1-till-1-bindning mål ↔ KPI-serie:** En redan bunden KPI-serie kan aldrig återbindas till ett andra mål (`kpi_series_already_bound`), och ett mål kan aldrig bindas till mer än en KPI-serie (`goal_already_bound_to_kpi_series`).
4. **Endast ändliga numeriska värden:** `NaN`, `Infinity` och `-Infinity` avvisas i KPI-målkurvor (`invalid_kpi_target`), utfall (`invalid_kpi_actual`), målvärden (`invalid_goal_target`), toleranser (`invalid_kpi_tolerance`) och Catchball-förslag (`invalid_proposed_target`).
5. **Backup-kuvert bundet till arbetsyta + checksum:** `restorePilotBackup` kräver att kuvertets `workspaceId` matchar både den deserialiserade nyttolastens `workspaceId` och eventuell förväntad arbetsyta (`backup_workspace_mismatch`), samt verifierar helhets-checksum (`backup_checksum_mismatch`).
6. **Komplett fail-closed deserialisering & projektion:** `validateCustomerPilotTenantState` och `deserializePilotTenant` kräver samtliga 11 samlingar (`units`, `members`, `goals`, `kpiDefinitions`, `kpiSeries`, `initiatives`, `tasks`, `pulseCards`, `catchballs`, `approvals`, `blockers`), unika ID:n, exakt `workspaceId`-matchning på **varje** post, giltiga `kpiDefId`-referenser utan föräldralösa serier, samt exakt beräknad `contextAncestorUnitIds` för varje medlem. `buildInjectedHierarchyDataForPilot` och `buildPilotXMatrixProjection` returnerar fail-closed (`null` / tom projektion) vid minsta avvikelse, manipulerad förfäderslista eller främmande pulskort/post.

---

## 4. Öppna ägarbeslut från FAS 9C (gäller endast migrering av Nordic Operations)

Nya kunder som skapas från blankt (enligt FAS 9E) påverkas **inte** av Nordic Operations historiska avvikelser. För att migrera befintliga `SafeQMS · Nordic Operations` till ID-modellen krävs dock uttryckliga ägarbeslut på samtliga 7 punkter (se `docs/NORDIC-OPS-INTEGRATION-REPORT.md` och `src/domain/sharedHierarchyBridge.ts`):

1. **`K-003` vs `G-012` (enhetskonflikt `h` vs `stops/wk`):** Bekräfta att `K-003` förblir oplanerad stopptid i `h` för `G-004` och att `G-012` får ny separat mikrostopp-KPI i `stops/wk` (utfall `null` tills mätt — ingen flytt/konvertering av timmar).
2. **Delade KPI:er (`K-001` OEE, `K-006` Safety closure, `K-007` FTR):** Godkänn arkivering av gamla gemensamma serier som historik och fastställ separata månatliga målkurvor per enhet/år (`G-001` 80 % flerårigt, `G-002` 75 %, `G-011` 74 %, `G-010`, `G-013`, `G-007`, `G-014`).
3. **`K-005` / `G-006` enhetsetikett (`index` vs `kWh/unit index`):** Fastställ standardiserad etikett utan numerisk omräkning.
4. **Safety Cross (2 poster på `Department: Production`):** Besluta vilken verklig anläggning (`Uppsala` eller `Falkenberg`) varje historisk post hör till (gissas aldrig).
5. **Uppgifter `T-001..T-016`:** Mappa varje rolltext-ägare till verklig `assigneeUid` (gissas aldrig).
6. **Befintliga medlemmar:** Tilldela verkliga `assignedUnitIds` + beräknade `contextAncestorUnitIds` för varje medlem i arbetsytan.
7. **Flerårsmål (`G-001`, `G-005`, `G-008`, `G-009`):** Bekräfta `horizon: 'strategic'`, `year: '2027'`, `endYear: '2029'`.

---

## 5. Staging-verifiering & GO / NO-GO-kriterier före produktionssättning

### Staging-checklista (måste köras i ordning)
1. **Backup:** Ta komplett Firestore-export före regel- eller dataändring och verifiera återläsning.
2. **Firestore-regler i Java-emulator (JDK 11+/25 + Firebase CLI):**
   - Kör befintliga sviter: `8/8` draft-regeltester (`firestore.hierarchy.draft.rules`), `7/7` integrationstester, `7/7` realviews.
   - Lägg till och kör **cross-tenant-regeltester i riktig Firestore-emulator** som bevisar att Kund A:s `Administratör`/`General director` får `PERMISSION_DENIED` på Kund B:s `orgUnits`, `members`, `goals`, `kpiSeries`, `tasks`, `catchballs` och `approvals`.
3. **Migreringsverifiering (endast om befintlig arbetsyta migreras):**
   - Kör `createDryRunMigrationPlan` + `applyMigrationPlanInMemory` + `rollbackMigrationInMemory` mot färsk staging-kopia och verifiera oförändrade kontrollsummor och 0 olösta blockers.
4. **Kund-UX i riktig Chromium (320 px, 390 px, 1366 px · SV & EN · ljust & mörkt tema):**
   - Skapa helt ny kund från blankt (småföretag + fleranläggning med likadant döpta avdelningar), tilldela testanvändare i alla 6 roller + 0-tilldelad användare, verifiera 0 JS-fel, 0 horisontell overflow, 0 `Uppsala`/`Falkenberg`/`Production`-läckage, och periodexakt KPI (`null` = `Ej mätt`, `0` = äkta värde).

### Explicit GO / NO-GO-grind
- **NO-GO** om någon av följande punkter brister:
  - Minst ett kvarvarande `ALL_SCOPES`/`ASSIGNED_SITE`/`ASSIGNED_DEPARTMENT`-beroende i aktiv skarp flerkundskodväg (inkl. begränsad roll i `XMatrixPage`).
  - Cross-tenant-test i riktig Firestore-emulator misslyckas för någon roll (särskilt `Administratör` eller `General director`).
  - Otilldelad användare (`assignedUnitIds: []`) ser minst en post i något fönster eller via direkt Firestore-läsning.
  - Saknad verifierad backup eller utebliven rollback-övning i staging.
  - Fabricerade KPI-utfall (icke-`null` värden som aldrig registrerats) eller hopblandning mellan två likadant döpta avdelningar.
- **GO** först när samtliga staging-steg ovan är gröna med noll fel, samtliga offline- och emulatorsviter passerar 100 %, och separat beslut fattats om produktionsaktivering.
