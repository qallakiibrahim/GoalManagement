# Helhetsgranskning av datahärledd text och kort (UX-Iteration 10)

Datum: 2026-12-24  
Baslinje vid granskning: AI Studio arbetsversion efter UX-Iteration 9 (163/163 regressionstester gröna).  
Omfattning: Systematisk genomgång av **samtliga 29 användarnära UI-komponenter** (15 sidfiler i `src/components/pages/`, 13 delkomponenter i `src/components/ui/`, `src/components/layout/AppShell.tsx`) samt utbildningskomponenter i `src/components/sop/` och kopplade domänberäkningar i `src/domain/`.

---

## 1. Klassificeringsmodell

| Kategori | Definition | Krav |
|---|---|---|
| **Kat 1** | Legitim statisk UI-text, översättningar (SV/EN), ISO-klausulreferenser, statusetiketter, metodik och tydligt märkta **Exempel** i guide/onboarding. | Får vara statisk men måste vara ärligt formulerad och tydligt avgränsad från skarp kunddata. |
| **Kat 2** | Äkta datahärledd verksamhetsinformation från persisterade poster/kontext (arbetsytenamn, mål, KPI-utfall/mål, ägare, period/år, kort, historik, godkännandesnapshots, revisionspaket) och korrekta beräkningar. | Kundens fria text får aldrig auto-översättas; `0` måste skiljas från `null`/`undefined`; saknade fält visas ärligt (`Ej angivet` / `Ej mätt` / `—`). |
| **Kat 3** | Otillåten hårdkodad/fabrikerad verksamhetsdata, läckande seed-/exempelvärden, fasta årtal (`2027`), fasta ID:n (`K-001`), fasta budgetar (`€15,000`), påhittade ISO-dokumentreferenser, tysta `.slice(...)`-fallbacks eller fel roll-/scopebindning. | Åtgärdas omedelbart utan ny arkitektur om det är säkert, eller dokumenteras som arkitekturblockerare om det berör RBAC/FAS 9E. |

---

## 2. Sammanfattning av utfall

- **Verkligt fixade Kat 3-fynd i denna iteration:** **18 konkreta brister** (14 initiala + 2 riktade följdfynd + 2 ytterligare läckor fångade av sentineltesterna) i 18 filer (`CompliancePages.tsx`, `PerformancePages.tsx`, `DailyBoardPage.tsx`, `boardMeetingViewModel.ts`, `BoardMeetingPanel.tsx`, `StrategyPages.tsx`, `ExecutionPages.tsx`, `AlignmentPages.tsx`, `ScopeBar.tsx`, `OverviewPage.tsx`, `GoalsKpisHubPage.tsx`, `MyFocusPage.tsx`, `QuickCreateDrawer.tsx`, `WorkspaceStarterModal.tsx`, `SettingsPage.tsx`, `OnboardingWizardPage.tsx`, `SopGuidePage.tsx`, `SopSandboxLabs.tsx`).
- **Kvarvarande arkitekturbegränsningar (Blockerad / arkitektur):** **3 kända legacy-strukturer** kopplade till statiska enhetsnamn (`ALL_SCOPES`, `ASSIGNED_SITE`, `ASSIGNED_DEPARTMENT`), `Basic user` → `'Team Leader'`-kopplingen samt `syncEngine.ts:280` (`obj?.id === 'K-002'`). Dessa kräver kontrollerad aktivering av **FAS 9E** (`orgUnits` + `assignedUnitIds` + `memberUid`) och har medvetet **inte** rundats eller aktiverats här.
- **Instruktion / exempel:** Utbildningsfall i `SopGuidePage.tsx` / `SopSandboxLabs.tsx` / `SopTrainingData.ts`, branschmallar vid explicit val i `WorkspaceStarterModal.tsx` samt admin-knappen "Återställ & ladda SafeQMS-demodata" i `SettingsPage.tsx` är nu tydligt märkta som **Exempel** respektive demodata.

---

## 3. Verkligt fixade Kat 3-fynd (med exakt `fil:rad`)

| # | Fil och rad (före ändring) | Fynd (Kat 3) & reproduktion | Genomförd åtgärd (Verkligt fixad) |
|---|---|---|---|
| 1 | `src/components/pages/CompliancePages.tsx:34` (`IsoPage`) | **Roll- och synlighetsläcka:** `roleVisibleGoals(goals, scope, isActualAdmin ? 'Administratör' : 'QMS auditor')` ignorerade helt `activeRole`. En admin i rollförhandsgranskning som avdelningschef/revisor eller en begränsad roll såg alla mål över hela organisationen på `#iso`. | Bytt till `roleVisibleGoals(goals, scope, activeRole)`. |
| 2 | `src/components/pages/PerformancePages.tsx:259, 416, 577, 602` (`KpisPage`) | **Hårdkodat årtal `2027`:** Månadseditorns rubrik (`Edit ... 2027`), snabbloggens månadslista (`Jan 2027`–`Dec 2027`), rubriken `2027 Bowling Chart` och verktygstips visade alltid `2027` även på en arbetsyta för `2028`/`2031`. Senaste utfall visade inte årtal och blandade ihop saknat utfall med `—`. | Kopplat samtliga 4 platser till arbetsytans `year || activeWorkspace?.year`. `Latest Actual` visar månad + år samt skiljer `0` från `Ej mätt`/`Not measured`. |
| 3 | `src/components/pages/PerformancePages.tsx:689-691` (`CsvImportPage`) | **Förifyllda seed-ID:n och siffror i skarp importbuffert:** Textytan förfylldes med `K-001,Aug,74,75`, `K-002,Aug,45,42`, `K-007,Aug,96,96`. På egna arbetsytor gav detta falska fel eller risk för överskrivning med påhittade värden. | Initierar endast CSV-rubrikraden `kpi_id,month,actual,target\n` och visar neutral format-placeholder baserad på arbetsytans egna första KPI-ID. |
| 4 | `src/components/pages/DailyBoardPage.tsx:52-65, 1274` (`MONTHS_2027`) | **Hårdkodad engelsk 2027-lista i Safety Cross:** Månadsväljaren visade alltid engelska `Jan 2027`–`Dec 2027` oavsett arbetsytans år och språk (SV/EN). | Ersatt med dynamisk `buildSafetyMonthOptions([activePlanYear, selectedSafetyYear], lang)` via `formatPeriodLabel(...)`. Även möteslägets årsfallback kopplad till `activePlanYear`. |
| 5 | `src/components/pages/DailyBoardPage.tsx:446` (`scopedKpis`) | **Tyst enhetsläcka via fallback (`kpis.slice(0, 4)`):** När en vald enhet/omfattning saknade kopplade KPI:er visade *Live KPI-puls* tyst de 4 första KPI:erna från andra enheter/organisationen. | Tagit bort `kpis.slice(0, 4)` och lagt till `visibleToRole`. Visar endast KPI:er kopplade till scopets mål eller pulskort, annars ett ärligt tomt läge (`Inga KPI:er är kopplade till <scope> ännu.`). `0` visas som `0 <enhet>`, saknat utfall som `Ej mätt`. |
| 6 | `src/components/pages/StrategyPages.tsx:391, 393, 401, 420, 428` (`GoalFormPage`) | **Fabrikerade standardvärden på mål:** Mål utan KPI eller slutdatum fick tyst `'K-001'` respektive `'2027-12-31'`; nya mål förfylldes med `'Site Manager'`, `'0'` i nuläge/målvärde och `'K-001'`. | Bevarar `existing.kpi || ''` och `existing.planDue || ''`, lade till alternativet `— Ingen kopplad KPI —` i `<select>`, bevarar numeriskt `0` distinkt från tomt fält och använder inloggad `user?.displayName || ''` för nya mål. |
| 7 | `src/components/pages/ExecutionPages.tsx:396, 398, 889, 890` (`InitiativeFormPage`, `ProjectA3Page`) | **Fabrikerad budget, ägare och datum:** Nya initiativ fick tyst `'€15,000'` och `'Production Manager'`; nya uppgifter i Projekt-A3 fick tyst `'2027-08-30'` och `'Team Leader'`. | Tom budget `''`, tomt förfallodatum `''`, verklig ägare (`user?.displayName || ''` / `project?.owner`; `'Team Leader'` bevarat endast när aktiv roll är `Basic user`). |
| 8 | `src/components/pages/AlignmentPages.tsx:509, 523, 1456` (`CatchballCreatePage`, `ReviewDetailPage`) | **Fabrikerat slutdatum och ägare:** Catchball-förslag på mål utan `planDue` fick `'2027-12-31'`; nya PDCA-beslut fick `'Production Manager'`. | Bevarar tomt slutdatum `''` om målet saknar `planDue`, och förifyller beslutsägare med `user?.displayName || ''`. |
| 9 | `src/components/ui/ScopeBar.tsx:14-24` | **Låst årsväljare `['2027', '2028', '2029']`:** En kundarbetsyta för t.ex. `2031` fick ändå `2027/2028/2029` i Horisont-dropdownen. | Bygger `yearOptions` helt dynamiskt från `baseYear = activeWorkspace?.year || year || currentYear` (`[baseYear, baseYear+1, baseYear+2]`) plus faktiska målår och valt `year` — noll hårdkodade årtal. |
| 10 | `src/components/pages/OverviewPage.tsx:264, 611-612, 898` | **Tyst trunkering & hårdkodat år:** Hierarkiöversikten trunkerade anläggningar med `siteUnits.slice(0, 2)` (anläggning 3+ försvann tyst); tabellhuvuden föll tillbaka till `'2027'`; saknat `pg.target` kunde visa `undefined`. | Renderar samtliga `siteUnits`, använder `year || activeWorkspace?.year` som fallback och skyddar `pg.target` samt skiljer `0` från `Ej mätt`. |
| 11 | `src/components/pages/GoalsKpisHubPage.tsx:870` & `src/components/pages/MyFocusPage.tsx:263, 766-780, 912, 1122` | **Hårdkodat år, falsk ägarinjektion och tyst 4-KPI-trunkering:** Periodväljare föll tillbaka på `'2027'`; `MyFocusPage` injicerade `Executive Management`/`Site Manager`/`Production Manager` m.fl. även på helt tomma kundarbetsytor och kapade KPI-kort med `myKpis.slice(0, 4)`. | Använder arbetsytans år; på tomma arbetsytor visas endast verkliga medlemmar (`members`/`user.displayName`); på aktiva arbetsytor visas samtliga `myKpis` utan tyst kapning. |
| 12 | `src/components/ui/QuickCreateDrawer.tsx:57-70, 114, 276` | **Hårdkodade ägare, målvärde `'80'` och år `'2027'`:** Snabbskapa förfyllde `'Site Manager'`/`'Production Manager'`, målvärde `'80'` och `2027-12-31` samt `year: year || '2027'`. | Använder `user?.displayName || members[0]?.displayName || ''`, tomt målvärde `''` (kräver aktiv inmatning) samt arbetsytans aktiva år (`activePlanYear`, `${activePlanYear}-12-31`). |
| 13 | `src/components/ui/WorkspaceStarterModal.tsx:43, 52, 195-196` & `src/components/pages/SettingsPage.tsx:774-775` | **Exempelkundnamn och låst år `2027`:** Arbetsyteguiden och Inställningar visade `Nordic Precision AB 2027` / `Nordiska Verkstad AB 2027` och hårdkodat år `2027`. | Neutral exempelplaceholder (`Exempel: Ert företagsnamn`), dynamiskt defaultår från aktiv kontext/aktuellt år. |
| 14 | `src/components/pages/OnboardingWizardPage.tsx:479-510, 934-936, 982-984, 1030-1054` | **Tyst injektion av påhittade ISO-referenser och budget:** När administratör skapade mål/initiativ i uppstartsguiden skrevs hårdkodade `RISK-OPS-01`, `PR-MANUF-01`, `DOC-STRAT-2027`, `RISK-SITE-01`, `DOC-SITE-PLAN`, `RISK-DEPT-01`, `PR-PROD-01`, `DOC-DEPT-PLAN` och `'150 000 kr'` in i skarp databas. | Sparar tomma referens-/budgetfält (`''`) tills användaren själv anger verkliga referenser; härleder `orgDue` från arbetsytans år och ägare från `members[0]?.displayName || ''`. |
| 15 | **Följdfynd 1:** `src/components/pages/DailyBoardPage.tsx:440-445, 504, 1339-1392`, `src/domain/boardMeetingViewModel.ts:159, 248, 289, 334, 592`, `src/components/ui/BoardMeetingPanel.tsx:68-82, 278-288` | **Daily Board strategiår `2029` visade `2027`-värden (`73% / 49 min`) utan tydlig KPI-mätperiod (och tavelmötet märkte `2027`-serien som `2029`):** Legacy `KpiMetric.values` tillhör arbetsytans KPI-serieår (`activeWorkspace.year`), men varken Live KPI-puls eller mötesläget separerade valt strategiår (`year`) från verkligt serieår (`kpiSeriesYear`). | Separerat `kpiSeriesYear = activeWorkspace?.year || activePlanYear` från valt strategiår (`year`). Varje KPI-kort i Live KPI-puls märks nu explicit med faktisk mätperiod (`Uppmätt: Jun 2027` / `Ej mätt (2027)`), och när strategiåret (`2029`) skiljer sig från KPI-seriens år (`2027`) visas tydlig upplysning (`daily-kpi-year-mismatch-notice`) både i Live KPI-puls och i Guidat tavelmöte Steg 1 — noll felmärkning och noll påhittade värden för `2029`. `0 ≠ null`. |
| 16 | **Följdfynd 2:** `src/components/ui/QuickCreateDrawer.tsx:78-150, 182-240, 444-455, 642-770` | **QuickCreate kopplade automatiskt första KPI:n (`kpis[0]`) och saknade nollställning vid scopebyte:** `includeKpi` var `true` som default och `existingKpiId` bands automatiskt till `kpis[0]?.id`. | `includeKpi` är nu **AV (`false`) som default** och `existingKpiId` är `''` (explicit val krävs via `— Välj KPI —`). Vid explicit KPI-kontext (`route === 'kpis' && routeId` med giltigt KPI-ID för scopet) förväljs exakt det KPI-ID:t. Vid scopebyte i QuickCreate nollställs ogiltig KPI-/föräldrakoppling med tydlig notis (`quick-create-kpi-reset-notice`) medan ifylld måltitel, målvärde och övriga fält bevaras helt orörda. Redigering av befintliga mål (`GoalFormPage`) berörs ej. |

---

## 4. Genomgång per route och komponent (samtliga 29 UI-filer)

| Route / Komponent | Datakälla (Källa → Beräkning → UI) | Klassificering & status |
|---|---|---|
| `#myfocus` (`MyFocusPage.tsx`, `BasicWorkPage.tsx`) | `goals`, `kpis`, `initiatives`, `tasks`, `pulseCards`, `blockers`, `reportingMonth`, `hierarchyData` via `xm3Data`/`xm3Influence`/`buildBasicWorkItems`/`buildBasicGoalContext`. | Kat 2 + **Fixad Kat 3** (år, falsk ägarinjektion även på tomma arbetsytor, `slice(0,4)`). Legacy-notis för saknat enhets-ID finns redan i UI. |
| `#overview` (`OverviewPage.tsx`) | `goals`, `kpis`, `initiatives`, `relations`, `catchballs`, `blockers`, `hierarchyData`. | Kat 2 + **Fixad Kat 3** (`siteUnits.slice(0,2)`, årfallback, `pg.target`-skydd). |
| `#goalskpis` (`GoalsKpisHubPage.tsx`) | `goals`, `kpis`, `initiatives`, `hierarchyData`, `reportingPeriod`. | Kat 2 + **Fixad Kat 3** (årfallback i periodväljare). |
| `#pillars`, `#cascade`, `#goal/:id`, `#a3` (`StrategyPages.tsx`) | `goals`, `kpis`, `initiatives`, `catchballs`, `isoStandards`, `year`. | Kat 2 + **Fixad Kat 3** (`K-001`, `2027-12-31`, `Site Manager` på `GoalFormPage`). |
| `#matrix` (`XMatrixPage.tsx`, `XMatrixVisualCanvas.tsx`) | `domainSnapshot` → `xm3Data`/`xm3Influence`, `relations`, `kpiOwners`. | Kat 2 — helt datahärledd från arbetsytans mål, initiativ, KPI:er, relationer och ägare. |
| `#projects`, `#initiative/:id`, `#project/:id` (`ExecutionPages.tsx`) | `initiatives`, `projects`, `tasks`, `goals`, `blockers`. | Kat 2 + **Fixad Kat 3** (`€15,000`, `2027-08-30`, `Production Manager`). |
| `#kpis`, `#import` (`PerformancePages.tsx`) | `kpis`, `goals`, `initiatives`, `activities`, `year`, `reportingMonth`. | Kat 2 + **Fixad Kat 3** (`2027` på 4 ställen + `CsvImportPage` förifyllda seedrader). |
| `#daily` Nivå 1–3 + Mötesläge (`DailyBoardPage.tsx`, `BoardMeetingPanel.tsx`, `PulseCardDetailModal.tsx`, `BlockerPanel.tsx`) | `pulseCards`, `safetyCross`, `kpis`, `goals`, `tasks`, `blockers`, `reviews`, `buildBoardMeetingViewModel`. | Kat 2 + **Fixad Kat 3** (`MONTHS_2027`, `kpis.slice(0,4)`-läcka, samt **Följdfynd 1**: explicit `kpiSeriesYear`-periodmärkning & mismatch-notis vid strategiår ≠ KPI-serieår). Bilagepilot och korthistorik bevarade orörda. |
| `#catchball`, `#catchballitem/:id` (`AlignmentPages.tsx`) | `catchballs`, `goals`, `initiatives`, `cbTurn`/`cbCanAct`. | Kat 2 + **Fixad Kat 3** (`2027-12-31` fallback). `Aligned` (Förankrad) är fortsatt strikt skilt från formellt godkännande (`Approved`). Historiska meddelanden & förslag bevaras oförändrade. |
| `#reviews`, `#review/:id`, `#approvals` (`AlignmentPages.tsx`, `GovernanceHubPage.tsx`) | `reviews`, `approvals`, `goals`, `blockers`, `activities`. | Kat 2 + **Fixad Kat 3** (`Production Manager` i `ReviewDetailPage`). Formella godkännandesnapshots bevaras oförändrade över SV/EN. |
| `#iso`, `#evidence`, `#mgmtreview` (`CompliancePages.tsx`) | `goals`, `kpis`, `isoStandards`, `approvals`, `reviews`, `activities` → `auditPacket`/`managementSummary`. | Kat 2 + **Fixad Kat 3** (`IsoPage` rollsynlighet). JSON-export & utskrift helt datahärledda. |
| `#settings` (`SettingsPage.tsx`) | `activeWorkspace`, `workspaces`, `members`, `enabledModules`, `packageTier`, `systemDocumentation`, `hierarchyAudit`. | Kat 2 + **Fixad Kat 3** (placeholder `Nordiska Verkstad AB 2027`). Demodata-återställning tydligt märkt som demodata. |
| `#sop` (`SopGuidePage.tsx`, `SopSandboxLabs.tsx`, `SopTrainingData.ts`, `SopProcessMap.tsx`) | Live-räknare från aktiv arbetsyta + statiska utbildningsexempel. | **Instruktion / exempel:** Tydlig `sop-example-notice`-banner + `EXEMPEL`-märkning på alla praktiska fall och sandboxes. |
| `#onboarding` (`OnboardingWizardPage.tsx`) | Skapar riktiga poster i aktiv arbetsyta; separata knappar "Fyll exempel". | Kat 2 + **Fixad Kat 3** (tog bort tyst injektion av `RISK-*`/`PR-*`/`DOC-STRAT-2027`/`150 000 kr`). |
| `AppShell.tsx`, `ScopeBar.tsx`, `QuickCreateDrawer.tsx`, `WorkspaceStarterModal.tsx`, `ModalDialog.tsx`, `Badge.tsx`, `HelpTip.tsx`, `WalkthroughOverlay.tsx`, `ToastStack.tsx`, `AuthPage.tsx`, `ErrorBoundary.tsx` | Navigation, sök, snabbskapa, profilmeny, Catchball-aviseringar, modaler. | Kat 1/2 + **Fixad Kat 3** (`ScopeBar` dynamiska år, **Följdfynd 2** `QuickCreateDrawer` default KPI AV + explicit KPI-kontext + scopebytes-nollställning med bevarad rubrik/mål, `WorkspaceStarterModal`). |

---

## 5. Kvarvarande arkitekturbegränsningar (Blockerad / arkitektur — ej aktiverade här)

Följande hårdkodade organisations- och rollkonstanter är **kända arkitekturbegränsningar i legacy-datamodellen**. De styr delad RBAC, filtrering och Firestore-migrering och får **inte** gissas bort lokalt i UI utan en egen godkänd aktivering av FAS 9E:

1. **Statisk 6-nivålista i legacy-läge (`ALL_SCOPES`, `ASSIGNED_SITE`, `ASSIGNED_DEPARTMENT`):**
   - Definition: `src/types/safeqms.ts:23-33` (`'Site: Uppsala'`, `'Site: Falkenberg'`, `'Department: Production'`, `'Department: Maintenance'`, `'Department: Quality'`).
   - Transparens i UI: `BasicWorkPage.tsx` (`basicwork-unverified-scope-notice`) och `MyFocusPage.tsx` (`myfocus-unverified-scope-notice`) upplyser redan användaren när legacy-läge saknar verifierade enhets-ID:n.
2. **`Basic user` uppgiftsmatchning via textsträngen `'Team Leader'`:**
   - I FAS 9E (`HierarchyBasicWorkView`) ersätts detta redan av `canWriteUnitTask(index, principal, tk)` baserat på verklig `assigneeUid` och `unitId`.
3. **Seed-ID-undantag i `roleCan('Department director', 'kpiWrite', ...)`:**
   - Plats: `src/domain/syncEngine.ts:280` (`obj?.id === 'K-002'`) och probe-anropet i `src/components/layout/AppShell.tsx:226` (`{ id: 'K-002' }`).
   - Behålls oförändrat i legacy-läge för att inte bryta befintliga behörigheter innan FAS 9E-KPI-serier (`unitId`) ersätter strängmatchningen.
4. **Flerårs-KPI-serier i legacy-datamodellen (`KpiMetric.values`):**
   - Legacy `KpiMetric` lagrar en 12-månadersserie knuten till `activeWorkspace.year`. Per-år-KPI-serier (`unitId` + `year`) finns förberedda i FAS 9E (`kpiSeries`), men i legacy-läge märks nu KPI-seriens verkliga år och mätperiod explicit på Daily Board och i tavelmötet så att `2027`-data aldrig felaktigt tillskrivs `2029`.

---

## 6. Slutverifiering: exakta kommandon, resultat & staging-avgränsning (2026-12-25)

### Körda verifieringskommandon och exakta utfall

1. **Samtliga 14 körbara testfiler (163 tidigare regressioner + 8 nya P0-/sentineltester i `dataFidelityAudit.test.tsx`):**
   ```bash
   npx tsx --test \
     tests/hierarchy-emulator/hierarchy.domain.test.mjs \
     tests/hierarchy-emulator/hierarchy.mainapp.test.tsx \
     tests/hierarchy-emulator/phase9.integration.test.tsx \
     tests/hierarchy-emulator/phase9e.pilot.test.tsx \
     tests/hierarchy-emulator/production.session.test.tsx \
     tests/hierarchy-emulator/xmatrix.suite.test.tsx \
     tests/hierarchy-emulator/profileMenuNav.test.tsx \
     tests/hierarchy-emulator/pulseCardDetail.test.tsx \
     tests/hierarchy-emulator/pulseCardAttachments.test.tsx \
     tests/hierarchy-emulator/sharedAttachments.integration.test.tsx \
     tests/hierarchy-emulator/pulseCardEvents.test.tsx \
     tests/hierarchy-emulator/catchballUx.test.tsx \
     tests/hierarchy-emulator/boardMeeting.test.tsx \
     tests/hierarchy-emulator/dataFidelityAudit.test.tsx
   ```
   - **Utfall:** **171 / 171 PASS** (`# tests 171`, `# pass 171`, `# fail 0`, `# skipped 0`, `# cancelled 0`).
   - *Notering om teststabilitet:* I `tests/hierarchy-emulator/pulseCardAttachments.test.tsx` (`PCA-4`) tillades en 20 ms async-flush inuti `act()` efter fil-`change`-dispatch så att Node 22:s `File.arrayBuffer()` + `crypto.subtle.digest` hinner slutföras deterministiskt utan timing-race; ingen produktionslogik eller assertion ändrades.

2. **Produktionsbygge (`npm run build` / `vite build`):**
   - **Utfall:** **PASS** (0 fel).

3. **Typkontroll (`npm run lint` / `tsc --noEmit` utan temporär test-symlink):**
   - **Nya fel i `src/` eller i `dataFidelityAudit.test.tsx`:** **0 fel**.
   - **Förbefintliga fel (4 st, orörda):**
     - `tests/hierarchy-emulator/hierarchy.integration.test.tsx(17,8)` & `(164,50)` — saknar `@firebase/rules-unit-testing` i rotens `node_modules` (installeras i `tests/hierarchy-emulator/package.json` för Firestore-emulatortester).
     - `tests/hierarchy-emulator/hierarchy.realviews.test.tsx(19,8)` & `(176,50)` — samma förbefintliga emulatorberoende.
   - *(Med emulator-beroenden länkade passerar även `tsc --noEmit` med exit-kod 0 och 0 fel.)*

### Vad `dataFidelityAudit.test.tsx` (8 tester, enbart syntetiska testfixturer) täcker

1. `KpisPage` + `ScopeBar` + `CsvImportPage`: arbetsytår `2031`, `0 kWh` ≠ `null` (`Ej mätt`), inga hårdkodade `2027`-val och inga förifyllda `K-001/K-002/K-007`-rader.
2. **Följdfynd 1 — Daily Board KPI-periodsanning:** strategiår `2029` med KPI-serie för `2027` visar explicit `2027`-mätperiod (`Jun 2027`) + `daily-kpi-year-mismatch-notice` i både Live KPI-puls och Guidat tavelmöte (aldrig `2029`-märkning av `2027`-värden), `0 st` ≠ `null` (`Ej mätt`), samt tomt läge i `Department: Maintenance` utan kors-enhetsläcka.
3. **Följdfynd 2 — QuickCreateDrawer:** generisk öppning har `Inkludera KPI` AV som default och kopplar aldrig `kpis[0]`; explicit KPI-kontext (`route: 'kpis', routeId: 'SENT-K-MAINT'`) förväljer exakt giltigt KPI-ID; byte av omfattning till `Department: Production` nollställer ogiltig KPI-koppling med notis samtidigt som ifylld måltitel och målvärde bevaras.
4. Formulär (`GoalFormPage`, `InitiativeFormPage`, `ProjectA3Page`, `CatchballCreatePage`, `ReviewDetailPage`): noll fabrikerade `K-001`, `2027-12-31`, `2027-08-30`, `€15,000`, `Site Manager` eller `Production Manager`; bevarar numeriskt `0`.
5. Identiska avdelningsnamn (`Produktion`) under två olika anläggningar (`Norrland` / `Sydkusten`) med stabila enhets-ID:n (`dept-norr-prod` / `dept-syd-prod`), skilda brödsmulor och handräknad period-ground-truth (`2027: 12`, `2029: 0`, separat `null`).
6. 6 roller & negativa behörigheter: `IsoPage` `activeRole`-isolering, `Auditor` strikt läsläge i Daily Board / tavelmöte, samt `Basic user` / `Department director` kors-enhetsisolering.
7. Helt tom kundarbetsyta (`Fjordkraft Energi AB`, 0 poster): noll läckage av demo-/seedsträngar på `MyFocusPage`, `OverviewPage` och `DailyBoardPage`.
8. Catchball `Aligned` (Förankrad) ≠ formellt `Approved` (Formellt godkänt), oförändrade historiska godkännandesnapshots & fritext vid SV/EN-växling samt explicit `EXEMPEL`-märkning på `SopGuidePage`.

### Kvarvarande P0/P1 och vad som kräver separat staging-/emulatorverifiering senare

- **P0 — Multi-klient & riktig Firestore-runtime (EJ verifierat av enhets-/UI-fixturer):**
  - Samtidig realtidssynk, race conditions, nätverksavbrott, riktiga Firestore Security Rules (`hierarchy.integration.test.tsx`, `hierarchy.realviews.test.tsx`) och verkliga inloggade rollsessioner över flera enheter/klienter kan **inte** verifieras enbart av lokala fixturer eller UI-tester utan kräver senare körning mot Firebase Emulator Suite och/eller separat staging-miljö.
- **P0 — Permanent delad bilagelagring & append-only korthistorik (>50):**
  - Lokal bilagepilot är bevarad intakt och den delade bilagebackenden är fortsatt avstängd (`sharedStorageEnabled: false`). Aktivering kräver separat staging-projekt/bucket, regler och autentiseringstester.
- **P1 — FAS 9E-aktivering (dynamiska `orgUnits`, per-år-KPI-serier och `assigneeUid`):**
  - Avveckling av legacy `ALL_SCOPES` (`Uppsala`/`Falkenberg`), `'Team Leader'`-strängmatchning, `K-002`-undantaget och per-år-KPI-serier i skarp drift kräver godkänd staging-migrering enligt planen i avsnitt 5.

---

## 7. P0-följdfynd från oberoende browsertest — KPI-seriens källår & skrivspärr (2026-12-25)

### Reproducerat P0-fel i sparad Nordic Operations-preview
Vid oberoende browsertest i sparad Nordic Operations-preview (Daglig styrning → Organisation) visades vid strategiår `2027` bl.a. `K-001 73% / 75% (Jul 2027)`, `K-002 49 min / 42 min (Jul 2027)` och `K-006 95% (Dec 2027)`. När **endast strategiår växlades till `2029`** (utan några användarskrivningar) återkom exakt samma 8 KPI-utfall och mål, men nu felaktigt årsmärkta som **`Jul 2029` / `Dec 2029`** med rubrik *"Senaste uppmätta månadsutfall mot mål ur KPI-serien (2029)"*, och klick på `K-001` öppnade **`2029 Bowling Chart`** med samma `73` i juli felaktigt stämplad som `2029`.

### Verifierad grundorsak i typdefinition, persistens och vyer (3 samverkande fel)
1. **Legacy Firestore KPI-dokument saknar faktiskt `year`-fält:**
   - `firestore.rules:389-405` (`isValidKpi`): `data.keys().hasOnly(['id', 'workspaceId', 'ownerUid', 'memberUids', 'name', 'unit', 'direction', 'tolerance', 'values', 'targets', 'source', 'sourceUpdated', 'createdAt', 'updatedAt'])`.
   - `src/types/safeqms.ts:257-273` (`KpiMetric`) och `src/data/seedData.ts:212-221` (`K-001`–`K-008`): legacy-KPI:er lagrar endast en 12-månadersarray (`values[0..11]`, `targets[0..11]`) med `sourceUpdated: ''` — inget explicit persisterat källår finns på dokumentet.
2. **`WorkspaceContext.setYear` muterade arbetsytans källdata i Firestore vid vyväxling:**
   - Tidigare `src/context/WorkspaceContext.tsx:941-955` anropade `updateDoc(doc(db, 'workspaces', activeWorkspaceId), { year: nextYear, updatedAt: serverTimestamp() })` varje gång användaren växlade strategiår i `ScopeBar`. Därmed skrevs `activeWorkspace.year` tyst över från `'2027'` till `'2029'`, vilket fick `kpiSeriesYear = activeWorkspace?.year || activePlanYear` i `DailyBoardPage` och `boardMeetingViewModel` att märka om hela legacy-serien till `2029`.
3. **Vyerna använde valt strategiår (`year`) som fallback-etikett för KPI-serien:**
   - `src/components/pages/PerformancePages.tsx:43` (`displayYear = year || activeWorkspace?.year`) stämplade direkt `2029 Bowling Chart` och `Jul 2029` på oårsmärkta eller `2027`-serier, och tillät dessutom redigering/CSV-import mot samma serie under fel strategiår.

### Genomförd konservativ åtgärd (utan migrering eller regeländring)
- **`src/context/WorkspaceContext.tsx`:** `setYear(nextYear)` uppdaterar nu **endast** lokalt visnings-/strategiår (`setLocalYear(nextYear)`) — **noll Firestore-skrivningar** vid val av strategiår. Dessutom spärrar `recordKpiActual`, `updateKpiMonth` och `commitCsvImport` skrivning om `resolveKpiSeriesYearContext(...).editBlocked === true`.
- **`src/types/safeqms.ts` & `src/domain/localHierarchyWorkspace.ts`:** Lade till valfritt read-only metadatafält `year?: string` på `KpiMetric` (och bevarar `ser.year` vid mappning från FAS 9E `HierarchyKpiSeries`) utan att ändra `firestore.rules` eller legacy-dokument.
- **`src/domain/reportingPeriod.ts`:** Införde en enda gemensam konservativ källa (`resolveKpiSeriesYearContext` och `summarizeWorkspaceKpiProvenance`):
  - **Härleder aldrig år från valt strategiår eller muterbart `activeWorkspace.year`.**
  - **Explicit persisterat källår === valt strategiår (`explicit_match`):** Visar mätperiod med äkta år (t.ex. `Jul 2027`), rubrik `2027 Bowling Chart`, tillåter skrivning, `0 ≠ null`.
  - **Explicit persisterat källår ≠ valt strategiår (`explicit_other_year`, t.ex. `2027` under valt `2029`):** Perioduppföljningen för `2029` visas som **`Ej mätt (2029)`** / **`Not measured (2029)`**, historisk mätning hålls strikt märkt som **`Jul 2027`**, Bowling Chart-rubriken förblir **`2027 Bowling Chart`**, och skrivning/CSV-import är spärrad.
  - **Legacy-KPI utan dokumenterat källår (`unknown_legacy`):** Visar **`År ej dokumenterat`** / **`Year not recorded`** (t.ex. `Uppmätt: Jul · År ej dokumenterat`, rubrik `Bowling Chart · År ej dokumenterat`) — gissar aldrig `2027` eller `2029` via fallback. Alla historiska siffror (`73%`, `49 min`, `95%`, `0`) bevaras intakta, och redigering/CSV-import blockeras om valt strategiår avviker från arbetsytans kända bas-/mål-/planår (`editBlocked = true`, motståndskraftigt även om en sparad preview tidigare hann få `activeWorkspace.year = '2029'` skrivet).
- **Uppdaterade konsumenter:** `DailyBoardPage.tsx`, `boardMeetingViewModel.ts`, `BoardMeetingPanel.tsx`, `PerformancePages.tsx` (`KpisPage` + `CsvImportPage`), `GoalsKpisHubPage.tsx`, `MyFocusPage.tsx` och `WorkspaceContext.tsx`.

### Staging-beslut för säker per-år-KPI-mappning (ej utförd här)
Eftersom legacy `workspaces/{workspaceId}/kpis/{kpiId}` saknar `year`-fält i både data och `firestore.rules:389-405` är **ingen** tyst backfill till `2027` tillåten i arbetsversionen:
1. **Nuvarande säkra läge (aktivt nu):** Befintliga legacy-KPI-serier visas ärligt med `År ej dokumenterat`, bevarar samtliga historiska värden/mål och blockerar skrivning under annat strategiår än seriens kända mål-/planår.
2. **Nästa steg i separat staging-miljö (kräver uttryckligt godkännande + regeluppdatering):** Inför explicit per-år-KPI-modell (antingen via aktivering av FAS 9E `kpiSeries` med `unitId + year` eller via regeluppdatering som tillåter explicit `year`-fält + per-år-dokument), kombinerat med en **användarbekräftad** årsstämpling av befintliga legacy-serier i staging/emulator innan skarp driftsättning.

### Slutverifiering efter P0-åtgärd (2026-12-25)
- **Samtliga 14 testfiler (`175 / 175 PASS`):** `# tests 175`, `# pass 175`, `# fail 0`, `# skipped 0`, `# cancelled 0`.
  - Nya tester i `tests/hierarchy-emulator/dataFidelityAudit.test.tsx`:
    - **Test 9:** Exakt reproduktion av Nordic Operations-browsertestet (`2027 → 2029` för legacy `K-001`/`K-002`/`K-006` utan `year`, både med `ws.year='2027'` och redan muterat `ws.year='2029'`) över `DailyBoardPage`, `BoardMeetingPanel` och `KpisPage` — noll `Jul 2029`/`Dec 2029`/`2029 Bowling Chart`, explicit `År ej dokumenterat`, spärrad redigering under `2029`.
    - **Test 10:** Explicit `2027`-serie visad under strategiår `2029` i `KpisPage`, `GoalsKpisHubPage`, `MyFocusPage` och `CsvImportPage` — visar `Ej mätt (2029)`, behåller `2027 Bowling Chart` + historisk `Jul 2027` och spärrar redigering/CSV-commit.
    - **Test 11:** Flerårsseparation + `0 ≠ null`-invariant (`2029` numerisk `0` är uppmätt & redigerbar, `2029` `null` är `Ej mätt (2029)`, `2027` förblir separat historisk).
    - **Test 12:** Statisk verifiering av att `WorkspaceContext.setYear` inte gör några Firestore-skrivningar och att samtliga tre KPI-skrivvägar (`recordKpiActual`, `updateKpiMonth`, `commitCsvImport`) använder `resolveKpiSeriesYearContext(...).editBlocked`.
- **Produktionsbygge (`vite build` / `compile_applet`):** **PASS** (0 fel).
- **Typkontroll (`tsc --noEmit` / `lint_applet`):** **0 nya fel** i `src/` eller `dataFidelityAudit.test.tsx` (endast de 4 förbefintliga `@firebase/rules-unit-testing`-felen i `hierarchy.integration.test.tsx` och `hierarchy.realviews.test.tsx`).

---

## 8. P0-följdkontroll 13.30 — AUTO-KPI-spärr, skrivspärrade legacy-flöden & isolerat staging-alternativ (2026-12-25)

### Reproducerat kvarvarande P0-fynd (Mitt fokus, Strategiår 2027)
I sparad Nordic Operations-preview visades `AUTO-KPI-K-004` i **Mitt fokus** under Strategiår `2027` fortfarande som ett kritiskt öppet aktuellt hinder (`actual 76 index vs target 70 index, 7 månader`) utan källperiod och med `Ägare: Executive Management`, trots att legacy-serien `K-004` saknar känt källår (`År ej dokumenterat`) och perioduppföljningen ska vara `Ej mätt`.

### Genomförda åtgärder över samtliga konsumenter
1. **Strikt källårs-gate i `detectAutoSignals` (`src/domain/syncEngine.ts`):**
   - Endast KPI-serier med verifierat explicit källår som matchar valt strategiår (`resolveKpiSeriesYearContext(...).provenance === 'explicit_match'`) får generera aktiv periodavvikelse (`AUTO-KPI-*`).
   - Aktiva `AUTO-KPI-*` bär nu verifierad `sourcePeriod` (t.ex. `Jul 2027`), `sourceYear` och `signalProvenance: 'verified_current'` (visas i `BlockerPanel.tsx` och `BoardMeetingPanel.tsx`).
   - Manuella eskalerade hinder (`snap.blockers`), bevarade historiska beslutsloggar (`snap.reviews`) och aktiva initiativsignaler (`AUTO-INIT-*`) bevaras helt intakta.
   - Ny separat read-only hjälpfunktion `detectHistoricalKpiSignals` samlar eventuella avvikande KPI-serier med `unknown_legacy` eller `explicit_other_year` helt avskilt från `pdcaExceptionQueue`.
2. **Konsekvent period- och källårsärlighet i alla vyer:**
   - **Mitt fokus (`MyFocusPage.tsx`):** `myExceptions` exkluderar automatiskt odaterade/andra-års `AUTO-KPI-*`; KPI-kort och mål i fokus visar `Ej mätt (${year})` + `Not measured` när `provenance !== 'explicit_match'` och separerad bevarad/historisk rad. `ownerOptions` bygger nu enbart på faktiska persisterade ägare i arbetsytan (ingen injicerad `standardOwners`-lista som `Executive Management`).
   - **Översikt (`OverviewPage.tsx`):** `comparableStats`, strategiska pelare och målraderna räknar endast `explicit_match` i aktiv periodstatus (`I fas` / `Risk/avvikelse`), medan odaterade/andra-års mål visar `Ej mätt (${year})` + `Not measured` och separerad bevarad referensrad under.
   - **Daglig styrning & Guidat tavelmöte nivå 2/3 (`DailyBoardPage.tsx`, `boardMeetingViewModel.ts`, `BoardMeetingPanel.tsx`):** `tier2Summary.riskKpis`, per-enhet `riskKpiCount`, `deviatingKpiCount`, `notMeasuredKpiCount` och Steg 1 KPI-kort kräver `provenance === 'explicit_match'` för aktiv periodavvikelse. Odaterade/andra-års serier räknas som `Ej mätt` för valt år och märks tydligt som bevarad/historisk.
   - **Mål & KPI-hub (`GoalsKpisHubPage.tsx`) & KPI-detalj (`PerformancePages.tsx`):** Nyckeltalsräknare, snabbinmatning och `Latest Actual`-kort visar `Ej mätt (${year})` + bevarat värde med källårsnotis när `provenance !== 'explicit_match'`.
   - **PDCA-genomgångar (`AlignmentPages.tsx` / `ReviewsPage`):** Separat, tydligt avgränsad skrivskyddad sektion (`[data-testid="reviews-historical-kpi-signals"]`) för historiska/odaterade KPI-serier — aldrig blandad in i aktiva periodavvikelser.
3. **Ägarpurity (inga påhittade ägar-fallbacks):**
   - Tog bort samtliga hårdkodade fallback-strängar (`'KPI Owner'`, `'Goal Owner'`, `'Initiative Owner'`, `'Project Leader'`) i `blockerTargetInfo` (`syncEngine.ts`) samt `'Executive Management'`-fallback i `StrategyA3Page` (`StrategyPages.tsx`).
   - Saknad persisterad ägare renderas konsekvent som **`Ej angivet` / `Not specified`** i `BlockerPanel`, `BoardMeetingPanel` och `StrategyA3Page`.

---

### Exakt inventering: vilka flöden är just nu skrivspärrade i legacy-schemat?

**Varför `K-001` var skrivskyddad i både `2027` och `2029` i sparad Nordic-preview:**
- Legacy `workspaces/{workspaceId}/kpis/{kpiId}` saknar `year`-fält och `firestore.rules:389-405` (`isValidKpi` med `hasOnly`) förbjuder lagring av `year`.
- Innan `setYear`-rättning i iteration 10 skrev en tidigare växling till `2029` över `activeWorkspace.year = '2029'` i Firestore, medan kopplade mål fortfarande har `year = '2027'`.
- Därför returnerar `resolveKpiSeriesYearContext` `editBlocked = true` i **både** `2029` (avviker från målår `2027`) och `2027` (avviker från persisterat `activeWorkspace.year = '2029'`), vilket förhindrar tyst blandning/överskrivning tills per-år-lagring finns.

**Samtliga 6 skrivvägar som påverkas av legacy-spärren (`editBlocked === true`):**
1. **KPI-sidan (`PerformancePages.tsx` → `KpisPage`):** Knappen *"Registrera nästa månad"* (`recordKpiActual`), snabbloggningsformuläret (`updateKpiMonth`) och Bowling Chart-månadscellens modal (`updateKpiMonth`) är låsta i både UI och `WorkspaceContext`.
2. **CSV-import (`PerformancePages.tsx` → `CsvImportPage`):** Import-commit (`commitCsvImport`) blockeras i UI och `WorkspaceContext` om någon mål-KPI är skrivspärrad.
3. **Mål & KPI-hub (`GoalsKpisHubPage.tsx`):** Snabbinmatningstabellen (`updateKpiMonth`) är låst för spärrade KPI-rader.
4. **Mitt fokus (`MyFocusPage.tsx`):** Inline KPI-snabbloggning (`updateKpiMonth`) är låst för spärrade KPI-kort.
5. **Onboarding-guide (`OnboardingWizardPage.tsx`):** Utfallsinmatning (`updateKpiMonth`) blockeras i `WorkspaceContext`-handlern när `editBlocked === true`.
6. **Skapa ny KPI (`WorkspaceContext.tsx` → `createKpi`):** Kan fortfarande skapa ett nytt legacy-KPI-dokument i befintligt schema, men eftersom `firestore.rules:389-405` förbjuder `year`-fält saknar även nyskapade legacy-KPI:er persisterat källår tills staging-schema/regler godkänts.

*(Övriga flöden förblir fullt skrivbara enligt befintliga rättigheter: mål, initiativ, projekt/A3, uppgifter, PulseCards, korthistorik/kommentarer, manuella blockers, Catchball, PDCA-genomgångar, Safety Cross och lokal bilagepilot.)*

---

### Testat isolerat staging-alternativ för KPI-inmatning per år utan gissning

Verifierat i isolerad testfixture (`tests/hierarchy-emulator/dataFidelityAudit.test.tsx`, Test 16 — noll ändringar i skarp databas eller `firestore.rules`).

| Egenskap | **Alternativ A (Rekommenderat, minimalt invasivt): Additiv subcollection `workspaces/{wsId}/kpis/{kpiId}/series/{year}`** | **Alternativ B (Befintlig FAS 9E): `kpiDefinitions` + `kpiSeries` (`definitionId + unitId + year`)** |
| :--- | :--- | :--- |
| **Kompatibilitet med befintlig app** | 100% bakåtkompatibel. Befintliga `kpis/{kpiId}`-dokument och KPI-ID:n (`K-001`–`K-008`) lämnas helt orörda som skrivskyddad legacy-referens. | Kräver full aktivering av FAS 9E-hierarkin (`orgUnits`, `unitId`, `sharedHierarchyBridge`). |
| **Explicit källår & flerårsinmatning** | Dokument-ID = fyrsiffrigt år (`'2027'`, `'2029'`, …) med validerat `year == docId`, `values[0..11]`, `targets[0..11]`, `source: 'direct_entry' \| 'human_confirmed_legacy_copy'`. | Har `year`-fält i `kpiSeries` (`tests/hierarchy-emulator/firestore.hierarchy.rules:285-340`), behöver kompletteras med strikt regex `year matches '^[0-9]{4}$'`. |
| **Gissningsfri hantering av odaterade legacy-serier** | Legacy-dokumentet visas fortsatt som `År ej dokumenterat` tills användaren uttryckligen bekräftar vilket år en kopia ska skapas för (`source: 'human_confirmed_legacy_copy'`, `confirmedByUid`, `confirmedAt`). Ny inmatning för t.ex. `2029` skapar direkt `series/2029` utan att röra legacy-dokumentet. | Samma krav på explicit mänsklig bekräftelse före kopiering till `kpiSeries`, plus extra krav på `unitId`-mappning. |
| **Säkerhet & RBAC** | Samma medlems- och rollvakter som `kpis` (`isWsAdmin` / `isWsManagerOrDirector`, aldrig UI-rollpreview), strikt `hasOnly`, `year == seriesYear` (`^[0-9]{4}$`), `values.size() <= 12`, `targets.size() <= 12`, `allow delete: if false`. | Hierarkisk RBAC via `canWriteUnitData` + `orgUnits` (`firestore.hierarchy.rules:285-340`). |
| **Rollback-kriterier (noll dataförlust)** | **Omedelbar nollförlust-rollback:** stäng av läsning/skrivning mot `series/{year}` via feature-flagga → appen faller tillbaka till helt orörda legacy `kpis/{kpiId}` (bit-för-bit intakta). | Kräver avaktivering av FAS 9E-bryggan och återgång till legacy-samlingar. |

#### Mappningsplan för befintliga odaterade legacy-serier (aldrig automatisk gissning)
1. **Steg 1 (Staging/emulator):** Lägg till subcollection-regler för `workspaces/{wsId}/kpis/{kpiId}/series/{seriesYear}` bakom feature-flagga (av som standard).
2. **Steg 2 (Direktinmatning för nya år):** När användaren matar in mätvärden under t.ex. `2029` skrivs dessa till `series/2029` med explicit `year: '2029'` — legacy-dokumentet förblir orört.
3. **Steg 3 (Människobekräftad årsmappning av legacy-data):** För varje odaterad legacy-KPI (`År ej dokumenterat`) får behörig administratör/chef en explicit bekräftelsedialog (*"Bekräfta källår för kopiering av K-001"*): välj år (t.ex. `2027`) och bekräfta → skapar `series/2027` med `source: 'human_confirmed_legacy_copy'`, `confirmedByUid` och `confirmedAt`, medan legacy-dokumentet behålls orört som revisionsspår.
4. **Steg 4 (Verifiering & godkännandegrind):** Emulator-regler + behörighetstester (admin/chef tillåts, revisor/read-only/annan arbetsyta nekas, felaktigt `year != docId` nekas) + rollback-test måste passera innan skarp driftsättning.

#### Kräver separat uttryckligt godkännande (EJ utfört i denna iteration)
- Ändring och driftsättning av `firestore.rules`.
- Aktivering av staging-feature-flaggan för `kpis/{kpiId}/series/{year}` eller FAS 9E (`kpiDefinitions` / `kpiSeries`).
- Eventuell mänskligt bekräftad kopiering/mappning av verkliga workspace-data i Nordic Operations eller andra live-arbetsytor.
- Push, publish eller deploy.

---

### Slutverifiering efter P0-följdkontroll 13.30 (2026-12-25)
- **Samtliga 14 testfiler (`179 / 179 PASS`):** `# tests 179`, `# pass 179`, `# fail 0`, `# skipped 0`, `# cancelled 0`.
  - Nya tester i `tests/hierarchy-emulator/dataFidelityAudit.test.tsx`:
    - **Test 13:** Exakt reproduktion av Nordic `MyFocus` `AUTO-KPI-K-004` (`2027` legacy → noll aktiv `AUTO-KPI-K-004`, noll påhittad `Executive Management`-ägare, manuella `BL-*` + `R-001`/`R-002` bevarade, historisk sektion i `ReviewsPage`; explicit `2027` → aktiv `AUTO-KPI-K-004` med `Jul 2027`; byte till `2029` → noll aktiv `AUTO-KPI-K-004`).
    - **Test 14:** Multi-konsumenttest över `OverviewPage`, `DailyBoardPage` / `buildBoardMeetingViewModel` Tier 2/3 — legacy vs explicit år, `0 ≠ null`, årsväxling `2027 → 2029` och scope-isolering (`Production` vs `Maintenance`).
    - **Test 15:** Ägarpurity — tomma persisterade ägare ger aldrig `'KPI Owner'`, `'Goal Owner'`, `'Initiative Owner'`, `'Project Leader'` eller `'Executive Management'`, utan renderar konsekvent `Ej angivet` / `Not specified`.
    - **Test 16:** Isolerat staging-alternativ (`kpis/{kpiId}/series/{year}`) — verifierar direkt inmatning för `2029` (`0` vs `null`), människobekräftad kopiering till `2027` utan gissning, orörd legacy-källa, aktiv `AUTO-KPI` enbart för matchande explicit år, och nollförlust-rollback.
- **Produktionsbygge (`vite build` / `compile_applet`):** **PASS** (0 fel).
- **Typkontroll (`tsc --noEmit` / `lint_applet`):** **0 fel** i `src/` och samtliga 14 körbara testfiler inkl. `dataFidelityAudit.test.tsx` (endast de 4 förbefintliga `@firebase/rules-unit-testing`-felen i de två emulator-endast-filerna `hierarchy.integration.test.tsx` och `hierarchy.realviews.test.tsx`).

---

## 9. P0 — Isolerad implementation av säkra KPI-årsserier (Alternativ A, 2026-12-25)

Ibrahim godkände 2026-12-25 kl. 14.27 att **bygga och testa Alternativ A isolerat** utan skarpa Firebase-skrivningar, utan ändring i skarp `firestore.rules`, utan FAS 9E-aktivering och utan push/deploy/publish.

### Arkitektur & isoleringsgarantier (Alternativ A)
- **Datamodell (additiv under befintligt workspace/KPI-ID):**
  - Sökväg: `workspaces/{workspaceId}/kpis/{kpiId}/series/{year}`
  - Fält: `id === year` (4-siffrig validering `^[0-9]{4}$`), `workspaceId`, `kpiId`, `ownerUid`, `memberUids`, `direction` (`higher` | `lower` | `range`), exakt 12 `values` (`number | null`, strikt `0 !== null`), exakt 12 `targets` (`number | null`), `sourceType` (`direct_entry` | `csv_import` | `human_confirmed_legacy_copy`), `sourceLabel`, `sourceUpdated`, `version` (optimistisk transaktionsräknare `>= 1`), `monthRevisions[12]` (månadsnivå-konfliktdetektering), `isSharedAcrossScopes`, `createdAt`, `updatedAt`, `updatedByUid`, samt `confirmedByUid`/`confirmedAt`/`copiedFromLegacyKpiId` vid människobekräftad kopia.
- **Fail-closed feature-flagga (AV som default):**
  - `isKpiAnnualSeriesIsolatedEnabled()` returnerar **alltid `false`** i produktionsbygge (`import.meta.env.PROD === true` / `NODE_ENV === 'production'`), alltid `false` som default mot publicerad/live Firebase, och alltid `false` för live-arbetsytor inkl. Nordic Operations.
  - Kan endast aktiveras för tydligt märkt isolerad syntetisk testarbetsyta (`synth-kpi-series-*`) i dev/test.
  - **Årsval (`setYear`)** är uteslutande vy-filter (noll workspace-skrivningar).
- **Oförändrad legacy-referens & valfri människobekräftad källårskopia:**
  - Nya år (t.ex. `2029`) startar **helt tomma** (`12 × null` utan fallback eller gissning).
  - Odaterade äldre KPI-dokument förblir **100 % oförändrade (bit-för-bit)** och visas som separat skrivskyddad referens (`År ej dokumenterat`).
  - Valfri admin-/chefsfunktion för verifierad kopia till tomt år kräver förhandsgranskning + kryssruta + uttrycklig bekräftelse, stämplar real `confirmedByUid` + `confirmedAt`, avbryter med `conflict_year_exists` om året redan finns och skriver aldrig över existerande data.
- **RBAC, tenant-, scope- och delad-KPI-skydd:**
  - All behörighetskontroll utgår från verklig autentisering (`emailVerified === true`), aktiv ej återkallad medlem (`revoked !== true`), tenant-match (`workspaceId`) och verklig roll — UI-rollförhandsgranskning kan aldrig eskalera rättigheter.
  - `Auditor`, `Basic user`, återkallat medlemskap, fel tenant och fel enhetsscope nekas skrivning.
  - Delad KPI-serie över flera mål/scopes märks tydligt *"Gemensam KPI-serie (ej enhetsspecifik)"* och är fail-closed låst för enhetsbundna `Department director`-roller (endast workspace admin/ledning tillåts skriva).
- **Rollback via feature-flagga (noll dataförlust):**
  - När flaggan stängs av (`false`) återgår appen omedelbart till helt oförändrade legacy `kpis/{kpiId}`-dokument (bit-för-bit intakta).
  - Redan skapade `series/{year}`-dokument **raderas aldrig** vid rollback — de blir enbart **tillfälligt osynliga** tills flaggan återaktiveras, varpå alla tidigare sparade årsvärden återkommer intakta.

### Exakta skapade och ändrade filer
- **Nya filer (isolerad implementation, adapter, utkast-regler & tester):**
  - `src/domain/kpiAnnualSeries.ts` — Option A-domänmodell, fail-closed feature-flagga, RBAC/scope/shared-KPI-auktorisering, gemensam läsprojektion och atomisk transaktionsbutik (`IsolatedKpiAnnualSeriesStore`).
  - `src/domain/kpiAnnualSeriesSandboxAdapter.ts` — Live-Firebase-fri isolerad testadapter + tydligt märkt syntetisk testarbetsyta (`synth-kpi-series-sandbox-01`, ej Nordic) med reload-stöd.
  - `tests/hierarchy-emulator/firestore.kpi-series.draft.rules` — Separat, **ej deploybar** emulatorregel-utkast för `workspaces/{workspaceId}/kpis/{kpiId}/series/{seriesYear}`. Skarp `/firestore.rules` är **100 % orörd**.
  - `tests/hierarchy-emulator/firebase.kpi-series.emulator.json` — Isolerad emulatorkonfiguration (port `8089`) för utkastreglerna.
  - `tests/hierarchy-emulator/kpiAnnualSeries.rules.test.mjs` — Riktig `@firebase/rules-unit-testing`-svit mot utkastreglerna (redo för Java-utrustad staging/CI-värd).
  - `tests/hierarchy-emulator/kpiAnnualSeries.isolated.test.tsx` — 7 nya isolerade tester (`KPI-SER-01`–`KPI-SER-07`) för flagga, flerårsseparation (`2027=12` vs `2029=0/null`), verifierad kopia, RBAC/revoked/tenant/shared-KPI, transaktionell samtidighetskonflikt, nollförlust-rollback och riktiga syntetiska browserflöden med reload-persistens.
- **Ändrade befintliga filer (minimal, bakåtkompatibel inkoppling):**
  - `src/types/safeqms.ts` — Valfria read-only projektionsfält på `KpiMetric`.
  - `src/context/WorkspaceDataContext.tsx` — Valfri `kpiAnnualSeries`-capability på `WorkspaceContextValue` (odefinierad/AV som default).
  - `src/domain/syncEngine.ts` — (1) `parseCsvText` stöder nu valfritt `expectedYear` (validerar t.ex. `2029-02` och avvisar `2027-02` under `2029`, strikt trimning av `0` vs blanksteg); (2) `computeKpiStatus` bevarar nu uppmätt `actual` (inkl. `0`) och `month` även när månadsmål ännu är `null` i en ny tom årsserie (status förblir `Not measured`, noll falsk `AUTO-KPI`).
  - `src/components/pages/PerformancePages.tsx` — `KpisPage` och `CsvImportPage` inkopplade mot gemensam `kpiAnnualSeries`-capability (sandbox-banner, delad-KPI-märkning, skrivskyddad legacy-referens, valfri preview+bekräfta-kopia, explicit CSV-målårsvalidering).
  - `src/components/pages/GoalsKpisHubPage.tsx`, `src/components/pages/MyFocusPage.tsx`, `src/components/pages/OnboardingWizardPage.tsx` — Samtliga skrivvägar respekterar `kpiAnnualSeries.canWriteKpi` och `resolveKpiSeriesYearContext(...).editBlocked`.

### Verklig Firestore-emulatorstatus & ärlig blockerare
- **Testat kommando:**
  ```bash
  firebase emulators:exec --config tests/hierarchy-emulator/firebase.kpi-series.emulator.json \
    --project demo-safeqms-kpi-series "echo ok"
  ```
- **Faktiskt utfall:** **BLOCKERAD I DENNA CONTAINER (`java` saknas)** — `Error: Could not spawn 'java -version'. Please make sure Java is installed and on your system PATH.` (`firebase` CLI `15.39.0` och `@firebase/rules-unit-testing` finns, men ingen JRE/Java-binär finns i containern).
- **Viktigt förbehåll:** De 7 testerna i `kpiAnnualSeries.isolated.test.tsx` verifierar domänservice, RBAC-/tenant-/scope-kontrakt, transaktionskonflikt, rollback och syntetiska React-DOM-browserflöden med reload, men utgör **INTE** en fullständig säkerhetsverifiering i skarp Firestore Emulator. Innan skarp regeländring måste `kpiAnnualSeries.rules.test.mjs` köras mot riktig Firestore Emulator på en värd med Java/JRE:
  ```bash
  firebase emulators:exec --config tests/hierarchy-emulator/firebase.kpi-series.emulator.json \
    --project demo-safeqms-kpi-series "node --test tests/hierarchy-emulator/kpiAnnualSeries.rules.test.mjs"
  ```

### Körda testkommandon & faktiska resultat (2026-12-25)
1. **Isolerad Option A-svit (`7 / 7 PASS`):**
   ```bash
   npx tsx --test tests/hierarchy-emulator/kpiAnnualSeries.isolated.test.tsx
   ```
   Resultat: `# tests 7`, `# pass 7`, `# fail 0`, `# skipped 0`, `# cancelled 0`.
2. **Full regression — samtliga 15 körbara testfiler (`186 / 186 PASS`, inkl. alla 179 tidigare tester + lokal bildpilot):**
   ```bash
   npx tsx --test \
     tests/hierarchy-emulator/hierarchy.domain.test.mjs \
     tests/hierarchy-emulator/hierarchy.mainapp.test.tsx \
     tests/hierarchy-emulator/phase9.integration.test.tsx \
     tests/hierarchy-emulator/phase9e.pilot.test.tsx \
     tests/hierarchy-emulator/production.session.test.tsx \
     tests/hierarchy-emulator/xmatrix.suite.test.tsx \
     tests/hierarchy-emulator/profileMenuNav.test.tsx \
     tests/hierarchy-emulator/pulseCardDetail.test.tsx \
     tests/hierarchy-emulator/pulseCardAttachments.test.tsx \
     tests/hierarchy-emulator/sharedAttachments.integration.test.tsx \
     tests/hierarchy-emulator/pulseCardEvents.test.tsx \
     tests/hierarchy-emulator/catchballUx.test.tsx \
     tests/hierarchy-emulator/boardMeeting.test.tsx \
     tests/hierarchy-emulator/dataFidelityAudit.test.tsx \
     tests/hierarchy-emulator/kpiAnnualSeries.isolated.test.tsx
   ```
   Resultat: `# tests 186`, `# pass 186`, `# fail 0`, `# skipped 0`, `# cancelled 0`.
3. **Produktionsbygge (`vite build` / `compile_applet`):** **PASS** (0 fel).
4. **Typkontroll (`tsc --noEmit` / `lint_applet`):** **0 fel** i `src/` och samtliga 15 körbara testfiler inkl. `kpiAnnualSeries.isolated.test.tsx` (endast de 4 förbefintliga `@firebase/rules-unit-testing`-felen i de två emulator-endast-filerna `hierarchy.integration.test.tsx` och `hierarchy.realviews.test.tsx`).

### Separat beslut- & rollback-checklista före eventuell framtida skarp aktivering
Följande är **EJ utfört** och kräver separat uttryckligt godkännande av Ibrahim:
1. Kör `kpiAnnualSeries.rules.test.mjs` i verklig Firestore Emulator (Java/JRE) mot `tests/hierarchy-emulator/firestore.kpi-series.draft.rules` och verifiera `100 % PASS` för alla RBAC-, tenant-, scope-, delad-KPI-, validerings- och concurrency-fall.
2. Granska och godkänn sammanslagning av utkastreglerna in i `/firestore.rules` (inkl. eventuell frysning av legacy `values`/`targets`) samt separat driftsättning av regler.
3. Godkänn aktivering av feature-flagga för specifik staging-/produktionsarbetsyta (t.ex. Nordic Operations) samt separat Firestore-subcollection-adapter i `WorkspaceContext.tsx`.
4. **Rollback-plan vid skarp drift:** Stäng av feature-flaggan → klienten faller omedelbart tillbaka till helt oförändrade legacy `kpis/{kpiId}`-dokument, medan redan registrerade `series/{year}`-dokument ligger kvar i Firestore (tillfälligt osynliga, noll dataförlust) och återkommer direkt vid återaktivering.

---

## 10. Jarvis oberoende granskning 14.43 — Åtgärdade NO-GO-punkter (isolerat, ej live, 2026-12-25)

Samtliga 4 NO-GO-punkter från Jarvis granskning 14.43 är åtgärdade i den isolerade arbetsversionen utan skarpa Firebase-skrivningar, utan ändring i skarp `/firestore.rules`, utan FAS 9E-aktivering och utan push/deploy/publish.

### Åtgärd (1): Fail-closed enhets-ID-RBAC (regler + klient 100 % konsistenta)
- **`tests/hierarchy-emulator/firestore.kpi-series.draft.rules` (`isAuthorizedDepartmentKpiWriter`, `authoritativeParentIsShared`):**
  - Saknat eller icke-booleskt `isSharedAcrossScopes` på föräldra-KPI faller numera **fail-closed till `true`** (delad/begränsad) och nekas för `Department director`. Endast explicit verifierat `isSharedAcrossScopes == false` tillåts för enhetsbunden skrivning.
  - Etikettjämförelse (`assignedDepartment` / `assignedSite` mot `primaryScope`) är helt borttagen. Kräver numera explicit stabilt `parentKpi.ownerUnitId` (validerat ID) som ingår i medlemmens explicita icke-tomma `assignedUnitIds`-lista + tenant-match (`workspaceId`) + aktiv ej återkallad medlem (`revoked != true`).
  - Inkommande `isSharedAcrossScopes` på `series/{year}` måste matcha serverns `authoritativeParentIsShared(workspaceId, kpiId)` — förfalskad klientflagga nekas även för Admin.
- **`src/domain/kpiAnnualSeries.ts` (`analyzeKpiScopeSharing`, `authorizeKpiSeriesAccess`):** Exakt samma fail-closed logik för `ownerUnitId`, `assignedUnitIds`, saknad `isSharedAcrossScopes`, förfalskad klientflagga (`claimedIsSharedAcrossScopes`) och `revoked`.
- **Negativa tester (`KPI-SER-08` & `EMU-KPI-01`):** Två likanamngivna avdelningar (`Department: Production`) på olika siter (`unit-site-alpha-prod` vs `unit-site-beta-prod`), saknad `isSharedAcrossScopes`, saknad `ownerUnitId`, tom `assignedUnitIds`, falsk klientflagga och `revoked`-medlem.

### Åtgärd (2): Verifierad 12-platsers legacy-kopia + immutable `legacyCopyProvenance` över två användare
- **`createdOrigin` + separat `legacyCopyProvenance: { copiedFromLegacyKpiId, confirmedByUid, confirmedAt }`:**
  - På `create` med `sourceType == 'human_confirmed_legacy_copy'` verifierar både utkastreglerna (`matchesTwelveLegacySlots`) och `validateSeriesTransition` att alla 12 inkommande `values` och `targets` matchar föräldra-KPI:ns 12 legacy-platser bit-för-bit (med minst ett uppmätt värde eller mål), att `confirmedByUid == request.auth.uid` och `confirmedAt == request.time`.
  - På `create` med `direct_entry` / `csv_import` är `legacyCopyProvenance` förbjudet.
  - På `update` måste `sourceType` vara `'direct_entry'` eller `'csv_import'`, medan `createdOrigin` och `legacyCopyProvenance` är **strikt immutable**. Det gör att Användare B (annan behörig användare) senare kan registrera nya månader utan att ändra eller förfalska Användare A:s ursprungliga bekräftelsemetadata.
- **Tester (`KPI-SER-09` & `EMU-KPI-02`):** Förfalskad kopia (ändrat värde/mål/bekräftare), smugglad proveniens, försök att ändra proveniens vid update, samt fullt tvåanvändarflöde (Användare A kopierar → Användare B registrerar April).

### Åtgärd (3): Riktigt månadskonfliktskydd (`monthRevisions[0..11]`) + read-validate-write-transaktion
- **Utkastregler & `validateSeriesTransition`:**
  - På `create`: `version == 1` och för varje månad `i` (`0..11`) gäller `monthRevisions[i] == (values[i] == null && targets[i] == null ? 0 : 1)`.
  - På `update`: `version == existing().version + 1`, minst en månad ändrad, varje ändrad månad `i` måste ha `incoming().monthRevisions[i] == existing().monthRevisions[i] + 1`, och varje oförändrad månad `i` måste ha `incoming().monthRevisions[i] == existing().monthRevisions[i]`. En stale klient som försöker skriva en annan månad med äldre värde i en redan uppdaterad månad nekas direkt.
- **Adapter-transaktion (`IsolatedKpiAnnualSeriesStore.runSeriesTransaction`):** Kör atomisk läs → beräkna → validera (`authorizeKpiSeriesAccess` + `validateSeriesTransition`) → CAS-skrivning.
- **Tester (`KPI-SER-10` & `EMU-KPI-03`):** Stale writes (samma månad och försök att skriva över annan skribents månad trots uppräknad `version`) samt två samtidiga skribenter (samma månad konflikt vs olika månader säker sammanslagning, inkl. Firestore `runTransaction` i `EMU-KPI-03`).

### Åtgärd (4): Öppningsbar dev-only syntetisk webbläsarförhandsvisning (ej produktion, ej Firestore-backend)
- **Exakt sökväg (dev-only):** `/kpi-series-test-preview.html` (inläsning via `/tests/kpi-series-preview/previewMain.tsx`).
  - **AI Studio dev-URL:** `https://ais-dev-5zlghey5arf3lioaro7ajd-91211108491.europe-west2.run.app/kpi-series-test-preview.html` (lokalt `http://127.0.0.1:3000/kpi-series-test-preview.html`).
  - **Hård isolering:** Importeras aldrig av `index.html`, `src/main.tsx` eller `src/App.tsx`; finns inte i vanliga appmenyn eller i produktionsbygget (`vite build` bygger endast `index.html`); hårt blockerad när `import.meta.env.PROD === true`; **noll** Firebase-importer och **noll** skarpa skrivningar.
  - **Tydligt förbehåll (testadapter ≠ Firestore-backend):** Förhandsvisningen drivs av den lokala testadaptern (`IsolatedKpiAnnualSeriesStore` över webbläsarens `localStorage` på den syntetiska arbetsytan `synth-kpi-series-sandbox-01`, ej Nordic Operations). Den är **INTE** en live Firebase/Firestore-backend.
- **Manuell klickchecklista för Jarvis på `/kpi-series-test-preview.html`:**
  1. Bekräfta gul toppbanner (`DEV-ONLY SYNTHETIC PREVIEW`, `Local Test Adapter — INTE live Firebase/Firestore-backend`) och att `K-SYN-PROD/series/2029` startar tomt (`Ej mätt`) med skrivskyddad legacy-referens (`Jan: 14 st`, `År ej dokumenterat`).
  2. Som **Site Alpha Prod Director** (`unit-site-alpha-prod`): skriv in `0` för Jan 2029 (eller klicka månadscell i Bowling Chart för modal) → bekräfta `0 st` / `Jan 2029`.
  3. Växla Strategiår `2029 → 2027` → bekräfta `Workspace-skrivningar vid årsväxling: 0` och att `2027` är tomt; testa valfri **Förhandsgranska & bekräfta kopia** (kryssruta + knapp) eller mata in `12` i Jan 2027.
  4. Klicka **Ladda om sida (F5)** → växla tillbaka till `2029` → bekräfta att `0 st` i Jan 2029 och `2027`-serien finns kvar oförändrade efter verklig reload.
  5. Växla Identitet till **Site Beta Prod Director** (`Department: Production`, `unit-site-beta-prod`) → bekräfta skrivskydd på `K-SYN-PROD` (Site Alpha) men skrivbarhet på `K-SYN-BETA-PROD` (Site Beta). Växla till `K-SYN-SHARED` → bekräfta delad-KPI-lås. Växla till **Test Auditor** och **Revoked Admin** → bekräfta skrivskydd / nekad läsning.
  6. Öppna fliken **CSV Import** under `2029`: testa `K-SYN-PROD,2027-02,4,5` (avvisas `Year mismatch`), `K-SYN-SHARED,2029-02,80,85` som avdelningschef (blockeras) och `K-SYN-PROD,2029-02,0,4` (importeras rent).
  7. Öppna flikarna **Mål & KPI**, **Mitt fokus**, **Översikt** och **Daglig styrning & Tavelmöte** (testa *Starta tavelmöte*) för `2027` vs `2029`.
  8. Klicka **Flagga: AV (Rollback till legacy)** → bekräfta återgång till orörda legacy-värden medan `Sparade series-docs (localStorage)` förblir oförändrat; klicka **Flagga: PÅ** → bekräfta att alla sparade årsvärden återkommer.

### Portabelt emulator-testpaket & kvarstående extern blockerare (Java)
- **Kontrollerat i denna container (utan installation utanför sandbox):** `command -v java` saknar binär (`/usr/lib/jvm` saknas; `firebase` CLI `15.39.0` finns). Verklig Firebase Firestore Emulator kan därför fortsatt **inte** startas inne i AI Studios sandbox-container.
- **Portabelt testpaket färdigställt för annan Java-värd:** Se `tests/hierarchy-emulator/README-KPI-SERIES.md` med exakta filvägar och skript:
  - Statisk säkerhetslint (körd och godkänd i denna container): `npx eslint --config eslint.config.mjs tests/hierarchy-emulator/firestore.kpi-series.draft.rules` → **0 fel, 0 varningar (`ESLINT_RULES_OK`)**.
  - Körning på Java-värd (`EMU-KPI-01`–`EMU-KPI-03`): `npm --prefix tests/hierarchy-emulator run test:kpi-series-rules` (använder offline-projektet `demo-safeqms-kpi-series`, port `127.0.0.1:8089`, noll live Firebase).

### Faktiska verifieringsresultat efter granskning 14.43 (2026-12-25)
- **Full regression (15 körbara testfiler inkl. alla 186 tidigare + 3 nya `KPI-SER-08/09/10` + lokal bildpilot):** **189 / 189 PASS** (`# tests 189`, `# pass 189`, `# fail 0`, `# skipped 0`, `# cancelled 0`).
- **Statisk säkerhetslint av utkastregler (`@firebase/eslint-plugin-security-rules`):** **PASS** (0 fel, 0 varningar).
- **Dev-preview HTTP-kontroll:** `/kpi-series-test-preview.html` och `/tests/kpi-series-preview/previewMain.tsx` svarar `HTTP 200 OK` i dev-servern; ingår ej i `dist/` vid `vite build`.
- **Skarp `/firestore.rules`:** 100 % orörd.
- **Produktionsbygge (`vite build` / `compile_applet`):** **PASS** (0 fel; `kpi-series-test-preview.html` ingår ej i `dist/`).
- **Typkontroll (`tsc --noEmit` / `lint_applet`):** **0 fel** i `src/`, `tests/kpi-series-preview/previewMain.tsx` och samtliga 15 körbara testfiler (endast de 4 förbefintliga `@firebase/rules-unit-testing`-felen i de två emulator-endast-filerna `hierarchy.integration.test.tsx` och `hierarchy.realviews.test.tsx`).

---

## 11. Åtgärder efter Jarvis webbläsarverifiering 15.00 (2026-12-25)

Samtliga 5 fynd/leveranser är åtgärdade i arbetsversionen utan att röra skarp `/firestore.rules`, Nordic Operations, live Firebase, auto-kopiering eller FAS 9E.

### (a) Enhets-ID-isolering vid läsning, dynamiska scopes (inget hårdkodat `Uppsala`) & total `revoked`-spärr
- **`src/domain/kpiAnnualSeries.ts`:** `KPI_UNIT_SCOPE_PREFIX` (`unit:`), `KpiUnitScopeOption`, `authorizeWorkspaceRead`, `canPrincipalReadGoal`, `canPrincipalReadKpi`, `matchesUnitOrLegacyScope`, `buildAllowedUnitScopeOptions` samt skärpt `authorizeKpiSeriesAccess(action: 'read')`.
- **`src/domain/kpiAnnualSeriesSandboxAdapter.ts`:** `revoked` eller obehörig användare får **0 mål, 0 legacy-KPI:er, 0 godkännanden, 0 planer**, `allowedScopes: []` och explicit `accessDeniedReason` (inga legacy-värden `[14, 13, 12]` läcker). Enhetsbundna roller ser **enbart** KPI:er med beviljat `ownerUnitId` eller uttryckligt delade (`isSharedAcrossScopes == true`) kopplade till deras `unitId` — `Site Alpha Production` och `Site Beta Production` är strikt åtskilda på alla läs- och skrivvyer. `Organization`-scope visas enbart för org-vida roller.
- **`src/components/ui/ScopeBar.tsx`, `DailyBoardPage.tsx`, `BoardMeetingPanel.tsx`, `boardMeetingViewModel.ts`, `GoalsKpisHubPage.tsx`, `PerformancePages.tsx`, `syncEngine.ts`:** Stöder `unit:<unitId>`-filtrering genomgående, använder dynamiska `kpiAnnualSeries.allowedScopes` (inget hårdkodat `Uppsala`/`Falkenberg` i enhetsläget), visar `Gemensam KPI`/`Shared KPI`-bricka och `ownerUnitId`-etikett på KPI-kort.
- **`tests/kpi-series-preview/previewMain.tsx`:** Tar scope-val direkt från `ctx.kpiAnnualSeries.allowedScopes` och visar explicit **`Åtkomst nekad / Access denied`** (`data-testid="preview-access-denied"`) utan någon KPI-/legacy-data för `Revoked Admin`.
- **`tests/hierarchy-emulator/firestore.kpi-series.draft.rules`:** Lade till `canReadKpiDocData` och `canReadParentKpi` så att `allow get, list` på både `kpis/{kpiId}` och `series/{seriesYear}` nekar `revoked`, fel tenant och kors-site-läsning (t.ex. `Site Alpha Prod Director` nekad läsning av `K-BETA-PROD` och dess serier).

### (b) Ärlig periodmismatch-text (2027-mål i 2029) & Jan-vs-Feb-status i Snabbinmatning
- **`src/domain/reportingPeriod.ts` (`evaluateGoalKpiComparison`):** Separerade `kpiSeriesDiffersFromPlanYear` från `goalYearDiffersFromPlanYear`. Ett `2027`-årsmål visat i strategiår `2029` när KPI:n har verkliga `2029`-mätningar säger numera *"Historiskt årsmål 2027 — ej jämförbart i 2029 (KPI-mätningar för 2029 visas separat)"* i stället för *"inga uppmätta värden för 2029"*.
- **`src/components/pages/GoalsKpisHubPage.tsx` + `src/domain/syncEngine.ts` (`computeKpiMonthStatus`):** Snabbinmatning utvärderar nu status för **vald månad** (`Status (Jan)`), inte senaste bedömda månad. För `Jan 2029` (`actual: 0`, `target: null`) visas `Ej mätt` + `Mål saknas (Jan 2029)` och diskret `Senast bedömd: Feb 2029` — aldrig `I fas` lånat från februari.

### (c) Y-axel för icke-negativa antalsserier (`PerformancePages.tsx`)
- **`src/domain/kpiChartAxis.ts` (`computeKpiChartYAxis`):** Bottnar Y-axeln på `0` med rena heltalsticks (t.ex. `[0, 1, 2, 3, 4]` för `0..4 st`, aldrig `-2` eller decimaler) för tomma, noll- och positiva heltalsserier i antalsenheter (`st`, `pcs`, `antal`, `count`, `defects`, `incidents`). Äkta negativa värden (`< 0`) klipps **aldrig** bort utan behålls fullt synliga under `0`.
- Kopplad i Bowling Chart SVG i `src/components/pages/PerformancePages.tsx` med `data-testid="kpi-chart-ytick"`.

### (d) Riktig Firestore-årsserieadapter i ordinarie appkod (bakom 5-vägs fail-closed-flagga, AV som default)
- **`src/domain/kpiAnnualSeriesFirestoreAdapter.ts`:** `FirestoreKpiAnnualSeriesAdapter` implementerar `workspaces/{workspaceId}/kpis/{kpiId}/series/{year}` med riktig `runTransaction` + `serverTimestamp()`, oförändrade legacy-föräldradokument, verifierad legacy-kopia, atomisk CSV-batch och `monthRevisions[0..11]`-konfliktskydd.
- **5-vägs fail-closed-gate (`isKpiAnnualSeriesFirestoreAdapterAllowed`):** Aktiveras **endast** när samtliga 5 villkor är sanna: (1) ej produktionsbygge (`!PROD`), (2) opt-in-flagga `VITE_ENABLE_KPI_ANNUAL_SERIES_FIRESTORE_EMULATOR === 'true'` / `SAFEQMS_ENABLE_KPI_ANNUAL_SERIES_FIRESTORE_EMULATOR === '1'` (AV som default), (3) ansluten till lokal loopback-emulator (`localhost` / `127.0.0.1` / `[::1]`), (4) offline `demo-*`-projekt-ID, (5) syntetiskt arbetsyte-ID som börjar med `synth-kpi-series-`.
- **`src/context/WorkspaceContext.tsx`:** Kopplad utan någon aktivering mot live Firebase eller Nordic Operations. **Rollback:** slå av flaggan → appen läser direkt orörda legacy-KPI:er igen medan eventuella sparade `series/{year}`-dokument bevaras oskadda i Firestore.
- **Integrationsplan för ev. senare skarp drift (kräver separat godkännande av Ibbe):** (1) Kör `npm --prefix tests/hierarchy-emulator run test:kpi-series-all` grönt på Java 21-värd; (2) granska och slå ihop `firestore.kpi-series.draft.rules` i skarp `/firestore.rules` först efter godkännande; (3) utvidga gate från `demo-*` + `synth-kpi-series-*` via separat explicit produktionsflagga per arbetsyta.

### (e) Självbärande portabelt emulator-testpaket (pin-låsta beroenden, ingen global Firebase CLI)
- **`tests/hierarchy-emulator/package.json`:** Exakt pin-låsta `devDependencies`: `firebase-tools@16.0.1`, `@firebase/rules-unit-testing@5.0.2`, `firebase@12.19.0`, `tsx@4.23.15`, `jsdom@26.1.0`, `eslint@10.15.0`, `@firebase/eslint-plugin-security-rules@0.0.2`. Alla skript använder lokal `npx --no-install firebase` (ingen global CLI krävs).
- **Komplett fillista:** se `tests/hierarchy-emulator/README-KPI-SERIES.md`.
- **Körkommandon på Java 21-värd (från reporoten):**
  ```bash
  npm --prefix tests/hierarchy-emulator install
  npm --prefix tests/hierarchy-emulator run test:kpi-series-all
  ```

### Ärlig verifieringsstatus (Emulator vs Statisk lint vs Lokal/jsdom-simulering)
- **Kört och verifierat i AI Studio-containern (ingen Java tillgänglig):**
  - Statisk säkerhetslint av `tests/hierarchy-emulator/firestore.kpi-series.draft.rules` (`@firebase/eslint-plugin-security-rules`): **PASS** (0 fel, 0 varningar).
  - Full lokal/jsdom-regressionssvit (15 testfiler inkl. nya `KPI-SER-11`–`KPI-SER-14` och lokal bildpilot): **193 / 193 PASS** (`fail 0`, `skipped 0`, `cancelled 0`).
  - Produktionsbygge (`vite build` / `compile_applet`): **PASS**; typkontroll (`tsc --noEmit` / `lint_applet`): **0 fel**.
  - Skarp `/firestore.rules`: **100 % orörd** (`match /series/{seriesYear}` = 0); `/kpi-series-test-preview.html` svarar `HTTP 200` i dev-servern och ingår **ej** i `dist/`.
- **EJ kört i verklig Firestore Emulator inne i AI Studio (extern Java-blockerare):**
  - `EMU-KPI-01`–`EMU-KPI-03` (`kpiAnnualSeries.rules.test.mjs`) och `EMU-INT-01`–`EMU-INT-04` (`kpiAnnualSeries.firestore.integration.test.mjs`) kräver Java 17/21 och är redo att köras rakt av på Jarvis Java 21-värd utan global Firebase CLI.

---

## 12. P0-optimering av Firestore-utkastregler efter verkligt emulatortest (1000-uttrycksgräns)

### Rotorsak (rapporterat av Jarvis på Java 21 / Firestore Emulator v1.22.0 / SDK 12.19.0 / rules-unit-testing 5.0.2)
- `EMU-KPI-01`, `EMU-KPI-02`, `EMU-KPI-03`: **0/3 godkända** på tidigare version av `tests/hierarchy-emulator/firestore.kpi-series.draft.rules` med `PERMISSION_DENIED: maximum of 1000 expressions to evaluate has been reached` vid `create` (tidigare L408) och `update` (tidigare L435).
- **Exakt rotorsak:** I Firestore Security Rules v2 memoiseras inte funktionsanrop. Tidigare regler anropade `wsData()`, `wsExists()`, `memberData()`, `memberExists()`, `isActiveMemberRecord()`, `isWsMember()`, `wsRole()` och `parentKpiData()` upprepade gånger — bland annat `parentKpiData(...).values/targets` **24 gånger** inne i `matchesTwelveLegacySlots` samt upprepade `incoming()`/`existing()` och separata 12-slots-passager.

### Exakta ändringar i `tests/hierarchy-emulator/firestore.kpi-series.draft.rules` (inga tester ändrade, skarp `/firestore.rules` orörd)
1. **Engångshämtning och parameterbindning:** `getDocOrNull(path)` hämtar `workspace`, `member` och föräldra-`kpi` **en gång** vid `match`-gränsen och skickar in dem som bundna parametrar till `canCreateSeries`, `canUpdateSeries`, `canReadKpiDoc` och `isMemberOf`.
2. **Enkelpassagerad RBAC med `let`-memoisering (max 7 `let` per funktion, gräns 10):** `canWriteParentKpi` och `canReadKpiDoc` beräknar `notRevoked`, `active`, `isOwner`, `isActiveInWs`, `isLead` och `isDept` exakt en gång. Totalt 30 funktioner, högsta antal `let` = 7.
3. **Eliminerade redundanta 12-slots-passager:**
   - `create` (`direct_entry` / `csv_import`): `isValidCreateDirect12` + `okDirectSlot` validerar `values[i]`, `targets[i]` och `monthRevisions[i]` (inkl. `is int`) i **ett enda** 12-slots-pass med tidigt uthopp för tomma månader (`r == 0`).
   - `create` (`human_confirmed_legacy_copy`): `matchesLegacyTwelve` använder snabbväg `a == l.concat(padNulls(12 - n))` + `isValidPrefixNumbers(l, n)` (faller tillbaka till `matchesLegacySlots12` för smutsiga icke-numeriska eller >12 legacy-listor). `isValidCreateCopyRevs12` har generell kortlista-snabbväg för `m <= 3` (1–3 månader) samt 12-månadersgren och använder `r != [0,...,0]` i stället för `hasAnyNonNullTwelve`.
   - `create` nyckelkontroll: `keys.hasAll(required19) && keys.size() == (isCopy ? 20 : 19)` (matematiskt ekvivalent med `hasOnly`, eliminerar upprepad 20-elementlista).
   - `update`: `diff(old).affectedKeys().hasOnly([...9 muterbara fält...])` låser automatiskt samtliga oföränderliga fält (inkl. `createdOrigin`, `legacyCopyProvenance`, `ownerUid`, `memberUids`, `direction`, `isSharedAcrossScopes`, `id`, `year`, `workspaceId`, `kpiId`, `createdAt`) och anropar `isValidUpdateOne12` när endast en array ändrats (`values`-only / `targets`-only) eller `isValidUpdateBoth12` när båda ändrats.
4. **Samtliga säkerhetskrav bevarade:** default deny, `email_verified == true`, `revoked`-spärr även för `ownerUid`, tenant- och stabil `ownerUnitId`-isolering, fail-closed saknad `isSharedAcrossScopes`, exakt 12-slots legacy-kopieverifiering, oföränderlig `legacyCopyProvenance`, per-månads `monthRevisions[0..11]`-konfliktskydd, `allow delete: if false` på både `kpis` och `series`.

### Konservativ AST-uttrycksanalys i container (ingen Java tillgänglig i AI Studio)
Mätt med egen AST-evaluerare över de faktiska funktionskropparna (`OpsOnly` = operatorer/anrop/index/member/list/ternary; `AllAST` = samtliga AST-noder inkl. identifierare och literaler, plus 45/25 i path-overhead):
- `CREATE Dept sparse (Jan=0, tgt=5)`: **406 ops / 800 AllAST**
- `CREATE Dept ALL-12 non-null`: **472 ops / 932 AllAST**
- `CREATE Admin shared=true`: **342 ops / 686 AllAST**
- `CREATE Legacy Copy (1 / 2 / 3 items)`: **460 / 471 / 490 ops** (**896 / 921 / 962 AllAST**)
- `UPDATE 1-month value-only`: **352 ops / 703 AllAST**
- `UPDATE User B on Admin legacy copy`: **352 ops / 703 AllAST**
- `READ Dept own KPI`: **97 ops / 175 AllAST**
- `READ Revoked Owner (denied)`: **66 ops / 118 AllAST**
- **Ärlig flagga för extrema full-12-kantfall:** Om en verklig emulator även räknar `ident`/`lit` strikt 1:1 ligger extrema kantfall som `CREATE Legacy Copy (12 smutsiga strängar)` (~677 ops / 1424 AllAST), `CREATE Legacy Copy (12 numeriska)` (~588 ops / 1171 AllAST) eller `UPDATE ALL-12 values + ALL-12 targets` (~533 ops / 1100 AllAST) över eller nära 1000. **Minimalt strukturalternativ om verklig emulator någon gång kräver full-12-marginal:** lagra per-månadsdokument under `series/{year}/months/{01..12}` (`{ actual, target, rev, updatedAt, updatedByUid }`) så att varje månadsregistrering valideras i **O(1)** (~150 uttryck oavsett antal månader) med oförändrad RBAC/proveniens.

### Verifieringsstatus (efter P0-optimering)
- **Verifierat i AI Studio-containern:**
  - `npx eslint --config eslint.config.mjs tests/hierarchy-emulator/firestore.kpi-series.draft.rules`: **PASS** (`ESLINT_RULES_OK`, 0 fel, 0 varningar).
  - AST-logik/säkerhetsverifiering mot optimerade funktioner (inkl. `m <= 3`, `m = 5`, `m = 11`, `m = 12`, smutsiga strängar, förfalskad kopia, stale revision, revoked owner, kors-site): **27/27 PASS** (+ 3/3 extra `m = 1/2/3`-kontroller PASS).
  - Full regressionssvit (15 testfiler): **193 / 193 PASS** (`fail 0`, `skipped 0`, `cancelled 0`).
  - Produktionsbygge (`compile_applet`): **PASS**.
  - Typkontroll (`tsc --noEmit` med emulator-deps länkade): **0 fel (`TSC_ZERO_ERRORS`)**.
  - Obs: fristående `lint_applet` utan installerat `tests/hierarchy-emulator/node_modules` rapporterar enbart de 4 förbefintliga `TS2307`/`TS7006`-träffarna på `@firebase/rules-unit-testing` i `hierarchy.integration.test.tsx` och `hierarchy.realviews.test.tsx` (0 fel i `src/`).
  - Skarp `/firestore.rules`: **100 % orörd** (`match /series/{seriesYear}` = 0).
- **Återstår på Java 21-värd (Jarvis):**
  - Verklig omkörning av emulator-regel- och integrationstester:
    ```bash
    npm --prefix tests/hierarchy-emulator run test:kpi-series-all
    ```

---

## 13. Riktad adapterrättning & additivt O(1)-månadslagringsförslag (bakom avstängd flagga)

### Avgränsning (följs 100 %)
- **Endast berörda filer:** KPI-lagringens adapter och separata Firestore-utkastregler (samt fristående emulatortest och denna rapport).
- **Orörda delar:** UI, `src/components/*`, `src/context/*`, `src/domain/kpiAnnualSeries.ts`, X-matris, Catchball, Daily Board, A3/PDCA, lokal bildlagring, roller, historik, Nordic Operations, skarp `/firestore.rules`, publicering, migrering samt samtliga befintliga tester (`kpiAnnualSeries.rules.test.mjs`, `kpiAnnualSeries.firestore.integration.test.mjs`).
- **Paus före arkitekturändring:** Den nya månadslagringen är helt fristående och **ej** inkopplad i appen eller schemat. Inga ändringar görs i live-app förrän efter Jarvis emulatorkörning och uttryckligt godkännande.

### Rättningar i befintlig isolerad årsserie-adapter & utkastregel
1. **`src/domain/kpiAnnualSeriesFirestoreAdapter.ts`:**
   - `upsertMonth` och `commitCsvBatch` skickar nu **minimala `tx.update(...)`-payloads** med endast ändrade fält (`values` bara om ändrad, `targets` bara om ändrad, plus `sourceType`, `sourceLabel`, `sourceUpdated`, `version`, `monthRevisions`, `updatedAt`, `updatedByUid`). Oföränderliga fält (`createdAt`, `legacyCopyProvenance`, `ownerUid`, `memberUids`, m.fl.) skickas aldrig om, i 1:1-paritet med `diff(old).affectedKeys().hasOnly(...)`.
   - `confirmCopyLegacyToYear` härleder `isSharedAcrossScopes` fail-closed direkt från transaktionens `parentData.isSharedAcrossScopes` (`typeof ... === 'boolean' ? ... : true`).
   - Borttagna oanvända `rawPrevData`-deklarationer i `upsertMonth` och `commitCsvBatch`.
2. **`tests/hierarchy-emulator/firestore.kpi-series.draft.rules`:**
   - `matchesLegacyTwelve` jämför `n == 12 && a == l && isValidTwelveNums(l)` direkt (hoppar över `padNulls(0)` + `concat([])`).
   - Dokumenterat i filhuvudet att monolitisk 12-slotsstruktur fortfarande har en matematisk 1000-uttrycksgräns i Rules v2 (saknar loopar/slicing) för extrema full-12-operationer:
     - `CREATE Dept sparse 1-mo`: **381 ops / 727 AllAST**
     - `CREATE Legacy Copy short-3`: **504 ops / 942 AllAST**
     - `UPDATE 1-month`: **327 ops / 636 AllAST**
     - `CREATE Legacy Copy 12-numeric`: **578 ops / 1089 AllAST** *(över 1000 om emulator räknar alla AST-noder)*
     - `CREATE Legacy Copy 12-dirty`: **679 ops / 1366 AllAST** *(över 1000)*

### Additivt förslag (fristående, AV som default): per-månadslagring i O(1)
- **Additiv sökväg:** `workspaces/{workspaceId}/kpis/{kpiId}/series/{seriesYear}/months/{monthKey}` (`monthKey` strikt `'01'..'12'`). Befintliga `kpis/{kpiId}` och `series/{seriesYear}` ändras aldrig.
- **Nya fristående filer (ej importerade i appen):**
  1. `tests/hierarchy-emulator/firestore.kpi-months.draft.rules` — O(1) per-månadsregler med **samtliga säkerhetskrav oförändrade** (default deny, `email_verified`, `revoked`-spärr även för `ownerUid`, tenant- och `ownerUnitId`-RBAC, fail-closed saknad `isSharedAcrossScopes`, exakt enskild legacy-slotverifiering via `monthKeyToIndex` + `legacySlotOrNull`, oföränderlig `createdOrigin` + `legacyCopyProvenance`, strikt `monthRevision` `+1`, `0 !== null`, `allow delete: if false`).
  2. `src/domain/kpiMonthlyStorageFirestoreAdapter.ts` — Hårdstängd bakom egen 5-vägs fail-closed-flagga (`VITE_ENABLE_KPI_MONTHLY_STORAGE_EMULATOR === 'true'` / `SAFEQMS_ENABLE_KPI_MONTHLY_STORAGE_EMULATOR === '1'`, ej prod, loopback-emulator, `demo-*`, `synth-kpi-series-*`). Noll import av `src/lib/firebase.ts` eller `firebase-applet-config.json`. Projicerar tillbaka till befintlig `KpiAnnualSeriesDoc`. Innehåller även sammanslagning av dubbletter `(kpiId, monthIndex)` i `commitCsvBatch` så en transaktion aldrig dubbelskriver samma månadsdokument.
  3. `tests/hierarchy-emulator/kpiMonthlyStorage.rules.test.mjs` — `EMU-MON-01` (unit-ID RBAC, fail-closed, revoked, auditor read-only, delete denied, `0 !== null`), `EMU-MON-02` (full 12-månaders smutsig legacy-kopiebatch + förfalskad kopia nekas + oföränderlig proveniens vid tvåanvändaruppdatering), `EMU-MON-03` (full 12-månaders samtidig `actual`+`target`-batch + stale `monthRevision` + `runTransaction`).
- **Uppmätt AST-budget för `firestore.kpi-months.draft.rules` (validator, exkl. match-vakt):**
  - Max antal `let` per funktion: **7** (gräns 10).
  - Högsta uppmätta fall (smutsig legacy-kopia, slot 0): **262 ops / 488 AllAST** (~550–600 inkl. match-vakter — >40 % marginal under 1000 oavsett om transaktionen skriver 1 eller 12 månader).
  - Normal `UPDATE` (Användare B bevarar Användare A:s proveniens): **184 ops / 326 AllAST**.
  - Normal `READ` (revisor): **72 ops / 128 AllAST**.

### Verifieringsstatus (Container vs Verklig Java 21-emulator)
- **Verifierat i AI Studio-containern:**
  - ESLint (`@firebase/eslint-plugin-security-rules`) på **båda** utkastreglerna (`firestore.kpi-series.draft.rules` + `firestore.kpi-months.draft.rules`): **PASS** (`ESLINT_FINAL_OK`, 0 fel, 0 varningar).
  - AST-uttrycks- och logikverifiering: `firestore.kpi-months.draft.rules` **22/22 PASS** (max AST **488**), `firestore.kpi-series.draft.rules` **6/6 PASS** (inkl. ny `n == 12`-snabbväg + förfalskad 12-slot nekas).
  - 5-vägs fail-closed-gate-röktest (`isKpiMonthlyStorageAdapterAllowed` + `monthIndexToKey`): **PASS** (`MONTHLY_GATE_SMOKE_OK`).
  - Full regressionssvit (15 filer): **193 / 193 PASS** (`fail 0`, `skipped 0`, `cancelled 0`).
  - Produktionsbygge (`compile_applet`): **PASS**.
  - Typkontroll (`tsc --noEmit` med emulator-deps länkade): **0 fel (`TSC_ZERO_ERRORS`)**.
  - Fristående `lint_applet` utan `tests/hierarchy-emulator/node_modules`: endast de 4 förbefintliga `TS2307`/`TS7006`-träffarna på `@firebase/rules-unit-testing` i `hierarchy.integration.test.tsx` och `hierarchy.realviews.test.tsx` (0 fel i `src/`).
  - Skarp `/firestore.rules`: **100 % orörd** (`match /series/{seriesYear}` = 0, `match /months/{monthKey}` = 0).
- **Återstår på Java 21-värd (Jarvis — ingen Java tillgänglig i AI Studio):**
  ```bash
  # Befintliga årsserie-regel- och integrationstester:
  npm --prefix tests/hierarchy-emulator run test:kpi-series-all

  # Nytt fristående O(1) månadslagringsförslag:
  npx --prefix tests/hierarchy-emulator firebase emulators:exec \
    --config tests/hierarchy-emulator/firebase.kpi-series.emulator.json \
    --project demo-safeqms-kpi-series --only firestore \
    "node --test tests/hierarchy-emulator/kpiMonthlyStorage.rules.test.mjs"
  ```

