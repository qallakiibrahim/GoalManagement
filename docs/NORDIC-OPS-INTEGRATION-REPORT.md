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
