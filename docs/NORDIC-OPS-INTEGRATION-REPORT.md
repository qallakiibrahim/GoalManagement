# SafeQMS · Nordic Operations — Skrivskyddad avvikelserapport & integrationsplan (Fas 9)

Datum: 2026-12-23 · Referens: `SafeQMS · Nordic Operations` (delad arbetsyta, nuvarande modell i `firestore.rules`, `firebase-blueprint.json` och `src/domain/seedData.ts`)  
Status: **Strikt skrivskyddad analys — inga ändringar i produktionsdata, skarp `/firestore.rules` eller `/firebase-blueprint.json`.**

---

## 1. Syfte och säkerhetsgränser

Denna rapport kartlägger skillnaderna mellan den befintliga delade arbetsytans datamodell (**SafeQMS · Nordic Operations**) och den nya Hoshin-/hierarkimodellen som idag endast körs i den lokala exempelarbetsytan (`ws_local_id_hierarchy`) och det isolerade emulatorprojektet (`demo-safeqms-hierarchy`).

Principer:
- **Gissa aldrig en relation:** Tvetydiga avdelningsnamn, delade KPI:er, enhetskonflikter, uppgiftsägare (rolltext) och historiska godkännanden lämnas som uttryckliga manuella beslut.
- **Ingen automatisk migrering vid sidladdning:** All migrering sker separat via granskad torrköra-plan (dry-run), backup, kontrollsumma och idempotensskydd.
- **Skarpa skrivningar förblir låsta:** `matrixPlanningWriteEnabled` förblir `false` för delade Firestore-arbetsytor tills isolerade emulatortester, regelgranskning och ägarbeslut är klara.
- **Alla befintliga ID:n bevaras:** `G-001..G-014`, `K-001..K-008`, `I-001..I-007`, `P-001..P-004`, `T-001..T-016`, `PL-001..PL-003`, `CB-001..CB-003`, `AP-001..AP-007` osv. behålls oförändrade.

---

## 2. Fält- och datamodellskillnader (nuvarande delad modell vs ny hierarkimodell)

| Samling | Nuvarande delad modell (`firestore.rules` / `firebase-blueprint.json`) | Ny Hoshin-/hierarkimodell | Konkret gap i skarp `firestore.rules` |
| --- | --- | --- | --- |
| `members/{uid}` | Fritext `assignedSite`, `assignedDepartment`, 6 roller (`Administratör`, `General director`, `Department director`, `QMS auditor`, `Auditor`, `Basic user`). | Stabila listor `assignedUnitIds[]` och `contextAncestorUnitIds[]` (tom lista = noll åtkomst). | Skarpa regler saknar `assignedUnitIds` / `contextAncestorUnitIds` och tillåter workspace-bred läsning/skrivning för ledningsroller utan enhetsisolering. |
| `orgUnits/{unitId}` | Finns **inte** som samling (enbart strängar i `ALL_SCOPES`). | Träd med stabila ID:n (`org_koncern`, `site_uppsala`, `site_falkenberg`, `dept_*`). | Saknas helt i skarp `firestore.rules`. |
| `goals/{goalId}` | Fritext `level` (`Organization`, `Site: Uppsala`, `Department: Production`, …) och `parent`. `year` kan vara strängintervall `'2027–2029'`. `revision` max 999. | `unitId`, `parentGoalId`, `alignedStrategyGoalId`, `horizon` (`strategic` \| `annual`), `endYear`, `kpiDefinitionId`, `kpiSeriesId`, `isPrivate`, `approvedSnapshot`, `approvedHistory`, `pendingRevision`. | Skarp `hasOnly(...)`-allowlist avvisar alla nya Hoshin- och snapshot-fält. Ingen `unitId`-isolering eller `isPrivate`-kontroll. |
| `kpis/{kpiId}` | **En platt samling** där definition (`name`, `unit`, `direction`, `tolerance`), målkurva (`targets[]`) och utfall (`values[]`) ligger i samma dokument. | Uppdelad i delad `kpiDefinitions/{defId}` + enhetsbunden `kpiSeries/{seriesId}` (per `unitId` + `year`). | `kpiDefinitions` och `kpiSeries` saknas i skarp `firestore.rules`. Delade KPI:er blandar mål och utfall över olika enheter. |
| `initiatives`, `projects`, `tasks`, `pulseCards`, `safetyCross`, `blockers`, `reviews` | Kopplas via fritext `scope` eller föräldra-ID. `tasks.owner` är ofta rolltext (`Process Engineer`, `Team Leader`). | Kopplas via stabil `unitId`; uppgifter via `assigneeUid`. `Safety Cross` kräver uttrycklig enhetskoppling. | Skarpa regler saknar `unitId`-isolering och `Department director` kan redigera andra avdelningars poster. |
| `relations`, `kpiOwners` | `from`/`to` (`G-002__I-001`) resp. `kpi`/`owner` (rolltext). | Samma ID-format kan behållas, men `kpiOwners.kpi` bör peka på entydig `kpiSeriesId` och roll/ägare kopplas tydligt. | Saknar kontroll av enhetstillhörighet vid länkning. |
| `catchballs/{id}` | `origin`, `recipientScope`, `recipientRole`, `proposal`, `messages`. | Lägger till `originUnitId`, `recipientUnitId`, `revision` för optimistisk samtidighetskontroll. | Skarp `hasOnly(...)`-allowlist avvisar `originUnitId`, `recipientUnitId` och `revision`. |
| `approvals/{id}` | `proposedTarget`, `proposedResources`, `approvedBy`, `resolvedAt`. Status: `Pending`, `Approved`, `Changes requested`, `Superseded`. | Lägger till oföränderlig `proposedSnapshot`, `currentSnapshot`, `approvedSnapshot`, `expectedRevision`/`baseApprovedRevision`, `supersededBy`, `provenance`. | Skarp `hasOnly(...)`-allowlist avvisar snapshot- och revisionsfälten. Ingen regel som hindrar att `Department director` godkänner sitt eget motförslag. |
| `activities/{id}` | `kind` enum: `history`, `cbNotification`, `directorDecision`, `directorNotification`, `goalRevision`, `csvImport`. | Lägger till spårbar `kpiCorrection` och `notificationIntent` (append-only, aldrig `update`/`delete`). | Nya `kind`-värden finns inte i skarp regel-enum än (eller måste mappas säkert). |

---

## 3. Inventering av konkreta avvikelser och tvetydigheter i `SafeQMS · Nordic Operations`

Följande fynd kommer direkt från den skrivskyddade analysen av `createSeedDataset(...)` (motsvarar referensstrukturen för `SafeQMS · Nordic Operations`):

### A. Kritisk enhetskonflikt på delad KPI (Kräver manuellt beslut)
- **`K-003` (`Unplanned downtime`, KPI-enhet: `h`)** delas av:
  - `G-004` (*Reduce unplanned downtime by 20%*, `Department: Maintenance`): mål **`80 h`**
  - `G-012` (*Eliminate Line 2 Micro-stops*, `Department: Production`): mål **`18 stops/wk`**
  - **Allvarlig konflikt:** `h` och `stops/wk` är oförenliga enheter. `G-012` kan **inte** dela mätserie eller utfallsdata med `G-004` utan separat KPI-definition och egen mätserie.

### B. Enhetsetikett-avvikelse på delad KPI (Kräver bekräftelse)
- **`K-005` (`Energy intensity index`, KPI-enhet: `index`)** delas av:
  - `G-009` (*Environmental Sustainability*, `Organization`, `2027–2029`): mål **`85 index`**
  - `G-006` (*Reduce energy intensity by 15%*, `Site: Falkenberg`, `2027`): mål **`85 kWh/unit index`**
  - Kräver beslut om standardiserad enhetsetikett (`index` eller `kWh/unit index`) och om Falkenberg ska ha en egen `kpiSeries`.

### C. Delade KPI:er över olika organisationsnivåer och anläggningar (Kräver manuellt beslut)
I dag lagrar varje KPI endast **en** `targets[]`-kurva och **en** `values[]`-utfallsserie:
1. **`K-001` (OEE `%`)** delas av **3 mål på 3 enheter**:
   - `G-001` (`Organization`, `2027–2029`, mål **`80 %`**)
   - `G-002` (`Site: Uppsala`, `2027`, mål **`75 %`**)
   - `G-011` (`Site: Falkenberg`, `2027`, mål **`74 %`**)
   - Nuvarande `targets[]` når **`75 %`** — kan inte samtidigt representera Falkenbergs `74 %` eller koncernens 3-årsmål `80 %`.
2. **`K-006` (Safety action closure `%`)** delas av:
   - `G-008` (`Organization`, `2027–2029`, mål **`95 %`**)
   - `G-007` (`Site: Uppsala`, `2027`, mål **`95 %`**, status `Pending`)
3. **`K-007` (First-Time-Right Yield `%`)** delas av:
   - `G-010` (`Site: Uppsala`, `2027`, mål **`96 %`**)
   - `G-013` (`Department: Quality`, `2027`, mål **`97 %`**)
   - Olika målvärden (`96 %` vs `97 %`) trots en enda delad `targets[]`-kurva.

### D. Tidshorisonter kodade som fritextintervall
Samtliga 14 mål (`G-001..G-014`) saknar uttryckliga `horizon`- och `endYear`-fält:
- **`G-001`**, **`G-005`**, **`G-008`**, **`G-009`** använder strängintervallet `year: '2027–2029'` (tankstreck). Dessa är **strategiska flerårsmål** och får **inte** märkas som godkända årsmål eller jämföras direkt med 2027 års månadsmål.
- Läsbryggan `parseLegacyGoalHorizon` tolkar `'2027–2029'` och `'2027-2029'` skrivskyddat som `{ horizon: 'strategic', year: '2027', endYear: '2029' }` utan att skriva om källdokumenten.

### E. Ofullständiga tidsserier
- Samtliga `K-001..K-008` har **7 utfallsvärden** (`values.length === 7`, jan–jul) mot **12 målvärden** (`targets.length === 12`). Migreringen ska padda saknade månader med `null` (aldrig `0`).

### F. Enhets- och ägarambiguiteter
- **Dubbla avdelningsnamn mellan anläggningar:** `Department: Production`, `Department: Maintenance` och `Department: Quality` finns på både Uppsala och Falkenberg. Mål (`G-003`, `G-004`, `G-012`, `G-013`, `G-014`), pulskort (`PC-001..PC-004`), hinder (`BL-001..BL-002`) och Catchball (`CB-001..CB-003`) lagrar enbart avdelningsnamn; i engångsrapporten visas härledning endast där föräldramål ger entydig anläggning — aldrig via gissning.
- **`Safety Cross`:** 2 poster har `scope: 'Department: Production'` (`2027-06`, `2027-07`) utan anläggningskoppling. **Anläggning gissas aldrig** — kräver manuellt beslut.
- **Uppgiftsägare (`T-001..T-016`):** Samtliga 16 uppgifter har rolltext som `owner` (`Process Engineer`, `Team Leader`, `Maintenance Engineer`, …) i stället för användar-UID. **Ägare gissas aldrig** — kräver manuell mappning mot faktiska medlemskonto-ID:n.

### G. Historiska godkännandeposter utan fullständiga snapshots
- Samtliga 7 godkännandeposter (`AP-001..AP-007`) saknar `proposedSnapshot`, `currentSnapshot`, `approvedSnapshot` och `provenance`.
- I UI och migrering ska dessa märkas `Ej dokumenterat` / `Not recorded` — aldrig rekonstrueras från `ownerName`, `planDue` eller dagens datum.

---

## 4. Beslut som krävs från verksamheten före skarp migrering

1. **`K-003` (`h` vs `stops/wk`):** Ska mikrostopp på Linje 2 (`G-012`) brytas ut till en ny KPI-definition (t.ex. `K-009: Micro-stop frequency`, enhet `stops/wk`) skild från oplanerade stopptimmar (`K-003`, `h`)?
2. **`K-001`, `K-006`, `K-007` (delade KPI:er):** Bekräfta uppdelning till delad `kpiDefinition` + separata `kpiSeries` per enhet och år (t.ex. Uppsala 75 %, Falkenberg 74 %, Koncern 80 % 2027–2029) och avgör vilken enhet som äger historiska utfallsvärden i `values[0..6]`.
3. **`K-005` (`index` vs `kWh/unit index`):** Bekräfta enhetlig enhetsbeteckning för energiintensitet.
4. **Avdelningskoppling för `Safety Cross`:** Bekräfta vilken anläggning (`site_uppsala` eller `site_falkenberg`) som äger befintliga `Department: Production`-poster för 2027-06 och 2027-07.
5. **Uppgiftsägare (`T-001..T-016`):** Tilldela verkliga användar-UID:n (`assigneeUid`) för varje uppgift som ska visas/uppdateras av `Basic user`.
6. **Medlemstilldelningar (`members`):** Fastställ uttryckliga `assignedUnitIds[]` och `contextAncestorUnitIds[]` för varje verklig användare i `SafeQMS · Nordic Operations`.
7. **Stegvis målplan / `year`:** Bekräfta att `G-001`, `G-005`, `G-008`, `G-009` klassas som `horizon: 'strategic'` (`2027–2029`).

---

## 5. Separat torrköra-migreringsplan (ingen automatisk körning)

Implementerad som ren, skrivskyddad domänmodul i `src/domain/sharedHierarchyBridge.ts` (ej kopplad till sidladdning eller skarp Firestore):

1. **Steg 1 — Skrivskyddad inventering:** `buildSharedWorkspaceDiscrepancyReport(snapshot, units)` kör `auditWorkspaceHierarchyMapping` + kontrollerar KPI-enhetskonflikter, strängintervall (`'2027–2029'`), ofullständiga 7-månadersserier, saknade godkännande-snapshots, lösa referenser och dubbletter.
2. **Steg 2 — Dry-run-plan med kontrollsumma & backup:** `createDryRunMigrationPlan(snapshot, units, explicitDecisions)` skapar:
   - Deterministisk `idempotencyKey` (skydd mot dubbelkörning).
   - Djupklonad `backupSnapshot` (fullständig återställningspunkt i JSON).
   - Lista över `unresolvedBlockers` — `canApply` är **strikt `false`** tills varje tvetydig post och enhetskonflikt har ett uttryckligt ägarbeslut.
   - Deterministisk `operations[]`-logg med alla bevarade original-ID:n.
3. **Steg 3 — Isolerad körning och idempotens:** `applyMigrationPlanInMemory` nekar:
   - plan med olösta blockerare (`unresolved_manual_decisions`),
   - redan migrerad ögonblicksbild (`already_migrated`),
   - manipulerad/utgången kontrollsumma (`checksum_mismatch`).
4. **Steg 4 — Återställning (rollback):** `rollbackMigrationInMemory(backupSnapshot)` återställer exakt ursprungsläget förlustfritt.

---

## 6. Separat aktiveringsplan för produktion (rekommenderas efter godkännande)

1. **Installera Java JDK 11+ i CI / lokal verifieringsmiljö** och kör alla isolerade Firestore-emulatorsviter (`test:emulator`, `test:integration`, `test:realviews`) mot `demo-safeqms-hierarchy` med den utökade `tests/hierarchy-emulator/firestore.hierarchy.rules`.
2. **Visuell verifiering i riktig webbläsare** (svenska & engelska, ljus & mörk, 320 / 360 / 390 / 768 / 1366 px) inklusive `ApprovalSnapshotDiff`, stegvis KPI-plangranskning och delade KPI-konflikter.
3. **Fatta de 7 ägarbesluten i avsnitt 4** utifrån en färsk skrivskyddad export av riktiga `SafeQMS · Nordic Operations`.
4. **Export & verifierad backup** av produktionsdata innan något skrivsteg.
5. **Uppdatera skarp `firestore.rules` och `firebase-blueprint.json`** i en separat, granskad ändring — först när alla emulatortester är gröna.
6. **Kör torrköra-migreringen i staging/kopia** av produktionsdata, verifiera logg, kontrollsumma och rollback.
7. **Stegvis aktivering bakom funktionsflagga** (`matrixPlanningWriteEnabled` per arbetsyta): börja med 1 pilotarbetsyta och följ revisioner/behörigheter innan bred utrullning.

---

## 7. FAS 9C — Körbar isolerad syntetisk testpilot & beslutsmatris (7 beslut)

Baslinje: `main` `199eafd` · Körbar testpilot implementerad i befintlig domänlogik och testpaket (`src/domain/sharedHierarchyBridge.ts`, `src/domain/orgHierarchy.ts`, `src/domain/planningModel.ts`, `tests/hierarchy-emulator/nordicOpsFixture.mjs`, `tests/hierarchy-emulator/phase9.integration.test.tsx`).  
**Säkerhetsgräns:** Noll ändringar i verkliga `SafeQMS · Nordic Operations`-data, skarp Firebase, skarp `/firestore.rules`, `/firebase-blueprint.json`, normal produktions-UI eller befintliga rollbehörigheter.

### 7.1 Vad den körbara testpiloten verifierar (`P9C-1` till `P9C-6`)
1. **`K-003` & `G-012` (enhetsseparation utan datakopiering — `P9C-2`):**
   - `K-003` (`h`) kvarstår för oplanerad stopptid på `G-004` (`dept_uppsala_maint`, mål `80 h`).
   - `G-012` (*Eliminate Line 2 Micro-stops*, `dept_uppsala_prod`) får separat ny KPI-definition och serie (`K-003-MICRO`, enhet `stops/wk`, mål `18 stops/wk`) med **12 `null`-utfall** (`startsEmptyByDesign: true`). Inga timmar kopieras eller konverteras från `K-003`.
2. **Delade KPI:er `K-001` (OEE), `K-006` (Safety closure) & `K-007` (FTR) (`P9C-2`, `P9C-3`):**
   - Separata enhets- och årsbundna KPI-serier skapas per mål med respekt för godkända mål (`G-001` 80 % flerårigt, `G-002` 75 % Uppsala, `G-011` 74 % Falkenberg, `G-008` 95 % flerårigt, `G-007` 95 % `Pending` Uppsala, `G-010` 96 % Uppsala, `G-013` 97 % Kvalitet).
   - Varje gemensam historisk serie har okänd enhetsfördelning och bevaras oförändrad i `archivedSharedKpiSeries` med full proveniens (`disposition: 'preserve_shared_archive_unknown_split'`, exakta ursprungliga `values` och `targets` utan klippning eller fabricerad utfyllnad — t.ex. bevaras 7-månadersserien exakt som 7 värden).
   - Alla nya enhetsspecifika serier startar helt tomma (**12 `null`-utfall**) utan fabricerade utfall eller felaktiga planmål. Om ägardisposition saknas blockeras migreringen (`unresolved_manual_decisions`).
3. **`K-005` energiintensitet (`index` vs `kWh/unit index` — `P9C-1`, `P9C-2`):**
   - Uttrycklig standardisering kräver `confirmedNoNumericConversion: true` och tillåts endast mellan verifierat kompatibla etikettvarianter på samma skala; utan bekräftelse eller med inkompatibel enhet blockeras migreringen (NO-GO).
   - Ingen numerisk omräkning gissas; källvärden bevaras och `legacyUnit` + arkiverad källpost dokumenterar historiken.
4. **Tvetydig `Safety Cross` (`Department: Production`), `T-001..T-016` och `members` (`P9C-1`, `P9C-5`):**
   - Samtliga 9 syntetiska testmedlemmar (`NORDIC_OPS_PILOT_SYNTH_MEMBERS`) använder **enbart fiktiva testidentiteter** i testfixtur (`tests/hierarchy-emulator/nordicOpsFixture.mjs`).
   - Saknat beslut, okänd enhets-ID, okänd användar-UID eller tom `assignedUnitIds` blockerar migreringen (NO-GO) och ger **noll åtkomst** vid behörighetskontroll (fail-closed RBAC).
5. **Tidshorisonter, historiska godkännanden, databevarande & UI-verifiering (`P9C-3`):**
   - Exakt **14 unika mål**: **4 strategiska flerårsmål** (`G-001`, `G-005`, `G-008`, `G-009` med `horizon: 'strategic'`, `year: '2027'`, `endYear: '2029'`, `legacyYear: '2027–2029'`) och **10 årsmål** (`2027`).
   - Samtliga **7 historiska godkännandeposter (`AP-001..AP-007`)** behåller avsaknad av snapshot och presenteras som `Ej dokumenterat` / `Not recorded` (aldrig fabricerad godkännare eller datum).
   - Alla original-ID:n (`G-001..G-014`, `I-001..I-007`, `P-001..P-004`, `T-001..T-016`, `CB-001..CB-003`, `AP-001..AP-007`), målvärden, revisioner, statusar, relationer, aktiviteter och historik bevaras.
   - Efter syntetisk migrering faller alla datakopplingsavvikelser bort (0 kritiska avvikelser, 0 olösta manuella beslut; kvar står endast 7 förväntade informativa `incomplete_approval_snapshot`-poster). Verifierat i både domänrevision (`auditWorkspaceHierarchyMapping` / `buildReadOnlyMatrixChecks`) och verkliga vyer (`XMatrixPage` och `OverviewPage`) utan dubbelräkning.
6. **Dry-run, determinism, idempotens, kontrollsumma, rollback & säkerhetsgränser (`P9C-1`, `P9C-4`, `P9C-5`):**
   - Ofullständiga beslut = **strikt NO-GO** (`canApply: false`, `reason: 'unresolved_manual_decisions'`).
   - Fullständig syntetisk plan är **atomisk** och **deterministisk/reproducerbar** (`nowIso`-styrd kanonisk kontrollsumma, `planIntegrityHash` och `idempotencyKey`).
   - Andra körningen och ny plan mot redan migrerad snapshot avvisas (`already_migrated`); ändring i valfritt fält i valfri samling eller manipulerad plan/backup ger avslag (`checksum_mismatch` / `plan_integrity_failed`).
   - `rollbackMigrationInMemory` återställer ursprungsläget **bit-för-bit**.
   - Separat säkerhetskontroll (`P9C-5`) verifierar fail-closed åtkomst vid oklar/saknad medlemsidentitet eller enhet, strikt anläggningsisolering (`Site: Uppsala` vs `Site: Falkenberg`), `Basic user` uppgiftsisolering och skrivskyddad `Auditor`.
7. **Rättning av React duplicate key-varning (`chk-dev-kser_smed_changeover_upp_prod_2027` — `P9C-6`):**
   - **Grundorsak:** `runMatrixCompletenessChecks` i `src/domain/planningModel.ts` loopade över `visibleGoals` och emitterade serie-kontroller (`chk-owner-*`, `chk-multiowner-*`, `chk-dev-*`) en gång per mål istället för en gång per unik KPI-serie. När två mål delade en avvikande KPI-serie (reproducerat i `XM-33` och `XM-36`) dubbelräknades kontrollen och gav React-varningen `Encountered two children with the same key, chk-dev-kser_smed_changeover_upp_prod_2027`.
   - **Åtgärd:** Lade till `checkedSeriesIds = new Set<string>()` så varje unik `matchingSeries.id` kontrolleras högst en gång.
   - **Verifiering:** Regressionstest `P9C-6` verifierar strikt unika kontroll-ID:n, exakt 1 avvikelsepost (noll dubbelräkning) och 0 React `console.error`-varningar. Hela 84-testsviten löper med **0 React duplicate-key-varningar**.

### 7.2 Beslutsmatris — De 7 ägarbesluten inför eventuell senare skarp migrering

| # | Beslutsområde | Kan föreslås tekniskt (struktur/schema) | Kräver verkligt ägarbeslut före skarp körning | Måste verifieras före skarp skrivaktivering |
| --- | --- | --- | --- | --- |
| **1** | **`K-003` (`h`) vs `G-012` (`stops/wk`)** | Ny KPI-definition/serie (`K-003-MICRO`, `stops/wk`, startar `null`) skild från `K-003` (`h` för `G-004`). | Verksamhetsägare måste bekräfta KPI-namn, målkurva (månadsvis plan mot 18 `stops/wk`), tolerans och primär KPI-ägare för `G-012`. | Att `G-004` behåller `K-003` (`h`) oförändrad, att `G-012` har noll kopierade timmar och att inga enhetskonflikter kvarstår i Overview/Strategy/X-matris. |
| **2** | **Delade KPI:er (`K-001`, `K-006`, `K-007`)** | Delad `kpiDefinition` + enhets-/årsspecifika `kpiSeries` med `null`-start + arkivering av historisk gemensam serie i `archivedSharedKpiSeries`. | Verksamhetsägare måste avgöra historikdisposition (arkivera som okänd fördelning eller knyta till en utpekad enhet) samt godkänna månatlig målkurva per anläggning/avdelning (`75 %` Uppsala, `74 %` Falkenberg, `96 %`/`97 %` FTR, `95 %` Safety). | Att historiska utfall inte dupliceras/fördelas godtyckligt, att `G-001` (`80 %`, `2027–2029`) och `G-008` (`95 %`, `2027–2029`) förblir strategiska flerårsmål och att `G-007` förblir `Pending`. |
| **3** | **`K-005` energiintensitet (`index` vs `kWh/unit index`)** | Gemensam teknisk standardisering av enhetsetikett med bevarad `legacyUnit` och noll numerisk omräkning. | Verksamhetsägare måste skriftligen bekräfta om `index` och `kWh/unit index` mäter exakt samma skala utan omräkningsfaktor (annars måste serierna delas). | Kontroll av `confirmedNoNumericConversion: true`, att historiska värden är orörda och att både `G-009` och `G-006` visas utan falsk enhetskonflikt. |
| **4** | **`Safety Cross` (`Department: Production`, 2027-06 / 2027-07)** | Schemastöd för uttrycklig `unitId` på `safetyCross`-poster och fail-closed blockering när `unitId` saknas. | Verksamhetsägare måste peka ut faktisk anläggning (`dept_uppsala_prod` eller `dept_falkenberg_prod`) för respektive månadspost i skarp databas. | Verifiera anläggningsisolering i `Safety Cross` så Uppsala och Falkenberg inte ser varandras poster. |
| **5** | **Uppgiftsägare (`T-001..T-016`)** | Schemastöd för `assigneeUid` (parallellt med bevarad rolltext `owner`) med fail-closed kontroll mot kända medlemmar. | Arbetsyteägare måste mappa varje skarp uppgift till verklig användares Firebase-UID (eller explicit markera ej tilldelad). | Verifiera att `Basic user` endast ser/uppdaterar egna tilldelade uppgifter och aldrig får åtkomst via rolltext. |
| **6** | **Medlemstilldelningar (`members`)** | Schemastöd för `assignedUnitIds[]` och `contextAncestorUnitIds[]` där tom lista alltid innebär noll åtkomst. | Administratör/ägare måste fastställa exakta enhets-ID:n och anläggningsscope för varje verkligt konto i `SafeQMS · Nordic Operations`. | Verifiera samtliga 6 roller i Firestore-emulator (`test:emulator` / `test:integration` / `test:realviews`) + skarp regelgranskning innan deploy. |
| **7** | **Tidshorisonter (`G-001`, `G-005`, `G-008`, `G-009`)** | Deterministisk tolkning av `'2027–2029'` → `{ horizon: 'strategic', year: '2027', endYear: '2029', legacyYear: '2027–2029' }`. | Verksamhetsägare måste bekräfta att dessa 4 mål är 3-åriga strategiska mål och att övriga 10 mål är årsmål för `2027` (samt hur planår `2029` ska förhålla sig till `2027`-årsmålen). | Verifiera 4 strategiska + 10 årsmål = 14 unika mål, noll jämförelse mellan flerårsmål och 1-årig KPI-plan, samt korrekt särredovisning av 2027-mål på 2029-vy. |

### 7.3 Exakta verifieringskrav före senare skarp skrivaktivering
1. **Kör Firestore-emulatorsviterna i Java 11+/25-miljö (t.ex. Jarvis miljö):** `npm run test:emulator` (8/8), `npm run test:integration` (7/7), `npm run test:realviews` (7/7) mot `demo-safeqms-hierarchy`.
2. **Färsk skrivskyddad export & verifierad backup** av skarpa `SafeQMS · Nordic Operations` (`ai-studio-safeqmsgoalmanag-64442976-521d-41b0-bb6c-b0b9298b1e20`).
3. **Skriftlig sign-off på alla 7 ägarbeslut** i tabell 7.2 med verkliga användar-UID:n och verifierade anläggningskopplingar.
4. **Torrköra (dry-run) på stagingkopia** av färsk export: verifiera `canApply: true`, 0 olösta blockerare, deterministisk kontrollsumma, avvisad dubbelkörning och bit-för-bit verifierad rollback.
5. **Separat granskad PR för skarpa `/firestore.rules` och `/firebase-blueprint.json`** — först efter att emulatorsviterna och regelrevisionen godkänts.
6. **Visuell acceptanskontroll i riktig webbläsare** (svenska & engelska, ljus & mörk, 320–1366 px) och stegvis aktivering bakom funktionsflaggan `matrixPlanningWriteEnabled`.

### 7.4 FAS 9C Säkerhetshärdning efter oberoende acceptansgranskning (5 kritiska NO-GO-grupper)

Samtliga 5 grupper av falska GO-resultat som reproducerades i den oberoende granskningen har åtgärdats i `src/domain/sharedHierarchyBridge.ts` och täckts med negativa säkerhetstester (`P9C-7`–`P9C-12` i `tests/hierarchy-emulator/phase9.integration.test.tsx`). Testerna `P9C-7`–`P9C-11` kördes **före rättningen** och reproducerade samtliga 5 fel (5/5 röda före fix, 6/6 gröna efter fix):

1. **Grupp 1 — Kanonisk hel-snapshot-checksummning, planintegritet, omvalidering och spärr för redan migrerad snapshot (`P9C-7`):**
   - `computeSnapshotChecksum(snapshot, units)` hashar nu hela den kanoniskt serialiserade snapshoten (samtliga fält i alla 13 samlingar, `migrationMeta`, `archivedSharedKpiSeries` samt `orgUnits`-hierarkin) med 128-bitars deterministisk hash.
   - `DryRunMigrationPlan` binder även `unitsChecksum`, `decisionsChecksum` och `planIntegrityHash`. `applyMigrationPlanInMemory` verifierar planintegritet + snapshotchecksumma + enhetslista och kör fullständig oberoende omvalidering före applicering — manipulerad plan, manipulerad backup eller ändring i `goal.title`, `task.title`, `activity.payload`, `approval.approvedSnapshot` eller `member.contextAncestorUnitIds` avvisas med `checksum_mismatch` / `plan_integrity_failed`.
   - `isSnapshotAlreadyMigrated` blockerar även skapande av en **ny** plan mot redan migrerad snapshot (`already_migrated`).
2. **Grupp 2 — Borttagen `acknowledgedDiscrepancyIds`-kringgåelse (`P9C-8`, `P9-3`):**
   - `acknowledgedDiscrepancyIds` kan aldrig längre lösa någon strukturell blockerare. Endast uttryckliga, fullständigt validerade ägarbeslut kan ge `canApply: true`.
3. **Grupp 3 — Globala unika ID:n, definitionskompatibilitet och ogiltiga/extra/samma-enhet-beslut (`P9C-9`, `P9C-12`):**
   - Globalt krav på unika `newSeriesId` (inklusive kollisionskontroll mot kvardröjande och arkiverade KPI-ID:n).
   - Delade `newDefinitionId` kräver identisk `sourceKpiId`, `unit`, `direction` och `tolerance`.
   - Två delade serier får aldrig skapas för samma `(sourceKpiId, targetUnitId, periodYear)` utan konflikt; felaktig `direction`/`tolerance` och extra/ogiltiga beslut även på entydiga poster avvisas.
4. **Grupp 4 — Strikt `monthlyTargets`-validering, ALLA split-enheter och snäv `K-005`-standardisering (`P9C-10`):**
   - `monthlyTargets` kräver exakt 12 värden (`number | null`); om något numeriskt värde anges för ett årsmål måste december (index 11) exakt matcha det godkända årsmålet (`goal.target`), medan stegvisa planer och `null`-luckor bevaras. Strategiska flerårsmål får aldrig ha numerisk månadsplan.
   - Samtliga split-enheter (inte bara `G-012`) kontrolleras mot godkänd målenhet/källenhet (t.ex. avvisas `G-002.unit = 'h'`).
   - `unitStandardizationDecisions` tillåter endast verifierat kompatibla etikettvarianter (`index` ↔ `kWh/unit index`) med `confirmedNoNumericConversion: true`; godtycklig omskrivning (t.ex. `index` → `h`) avvisas.
5. **Grupp 5 — Strukturella ID-overrides, äkta förfäder, uppgiftsägarens enhet/roll, rena split-UID:n, oklippt arkivering och post-dry-run-verifiering (`P9C-11`, `P9C-12`):**
   - `orgUnits` valideras mot dubbletter, okända `parentId` och cykler; `unitOverrides` validerar existerande post/enhet samt strukturell matchning (inkl. anläggnings-/avdelningsgren för `goals`, `safetyCross`, `initiatives`, `projects`, `tasks`).
   - `memberUnitAssignments.contextAncestorUnitIds` tillåter endast **äkta strikta förfäder** (aldrig egen enhet, syskon eller annan anläggning).
   - `taskAssigneeOverrides` kräver existerande icke-`Auditor`-medlem vars enhetsscope täcker uppgiftens enhet.
   - Nya split-KPI-serier ärver aldrig okända legacy-`ownerUid`/`memberUids` från annan enhet (`resolveAuthorizedKpiAccess`).
   - `archivedSharedKpiSeries` klonar exakta källarrayer (`values`/`targets`) utan att klippa >12 eller fabricera extra `null`-poster vid <12; kvardröjande KPI-serier med >12 poster blockeras via kritisk `kpi_array_overflow`.
   - `verifyMigratedSnapshotIntegrity` kör fullständig efterkontroll i torrköra-steget **innan** `canApply: true` tillåts (och igen vid applicering).


