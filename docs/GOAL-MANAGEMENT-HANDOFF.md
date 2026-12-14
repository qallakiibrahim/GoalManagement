# SafeQMS Goal Management — Tekniskt överlämningsunderlag (ID-hierarki & Målmodul)

Detta dokument beskriver hur den ID-baserade organisationshierarkin (`Koncern → anläggning → avdelning`) är integrerad i huvudappen SafeQMS Goal Management, hur den testas lokalt, hur den visas direkt från ordinarie Preview samt vilket datamodells- och API-kontrakt som rekommenderas vid överföring till en egen backend (t.ex. Django + React).

> **Viktigt om avgränsning:** Detta projekt innehåller inga hemligheter, inga riktiga användaruppgifter och gör inga anrop mot externa produktionssystem. Befintlig demoarbetsyta (*Nordic Operations*) och driftsatta Firestore-regler har lämnats oförändrade.

---

## 1. Startkommandon & lokal verifiering

Kör från projektroten:

```bash
# 1. Installera beroenden (huvudapp)
npm install

# 2. Starta utvecklingsserver (port 3000)
npm run dev

# 3. Typkontroll (TypeScript)
npm run lint

# 4. Produktionsbygge (Vite)
npm run build
```

### Testsviter i `tests/hierarchy-emulator/`

```bash
# Installera testpaketets beroenden (behövs en gång)
npm --prefix tests/hierarchy-emulator install

# Regel-syntaxcheck för fristående regelutkast
npm --prefix tests/hierarchy-emulator run lint:rules

# Domäntester (ID-hierarki, delade KPI:er, rollup utan dubbelräkning)
npm --prefix tests/hierarchy-emulator run test:domain

# Huvudappens integrerade vy- & flödestester (AppShell, Mitt arbete, Min avdelning, Koncernöversikt, Catchball, Auditor, Reset)
npm --prefix tests/hierarchy-emulator run test:mainapp

# Riktiga Firestore-emulatortester (kräver Java 21 + lokal emulator mot demo-safeqms-hierarchy)
npm --prefix tests/hierarchy-emulator run test:emulator
npm --prefix tests/hierarchy-emulator run test:integration
npm --prefix tests/hierarchy-emulator run test:realviews
```

### Tydlig avgränsning av testnivåer

| Testnivå | Skript | Vad som bevisas |
|---|---|---|
| Domänpolicy | `test:domain` | Deterministisk ID-hierarki, noll dubbelräkning, 0 tilldelningar = 0 åtkomst, delad KPI-definition med separata serier (`manual_only`). |
| Lokal Firestore-emulator | `test:emulator` | Faktiska säkerhetsregler (`firestore.hierarchy.rules`) för separata autentiserade testidentiteter mot loopback-projektet `demo-safeqms-hierarchy` (inkl. nekade läsningar/skrivningar). |
| Integrerad emulator + React | `test:integration`, `test:realviews` | Riktiga `BasicWorkPage` och `GoalsKpisHubPage` kopplade mot lokal Firestore-emulator, inkl. omladdning från datalager och isolerade KPI-utfall mellan Uppsala och Falkenberg. |
| Huvudapp i minnet | `test:mainapp` | Ordinarie `AppShell`, `MyFocusPage`, `BasicWorkPage`, `GoalsKpisHubPage`, `OverviewPage` och `CatchballDetailPage` via `localHierarchyWorkspace` + `sessionStorage`-persistens och återställning (0 Firebase-anrop). |
| Skarp backend / Nordic Operations | *Ej ändrad* | Rörs inte av någon testsvit och inte av den lokala exempelarbetsytan. |

---

## 2. Arkitektur & filkarta

Målmodulen använder en ren lagerindelning där affärs- och behörighetslogik hålls fri från backend-specifik kod (Firebase/Django):

1. **Domänlager (backend-oberoende, 0 Firebase-importer)**
   - `src/domain/orgHierarchy.ts` — `OrgUnit`, `buildOrgHierarchyIndex`, `getUnitBreadcrumb`, `resolvePrincipalUnitAccess`, `selectSeparatedUnitGoals`, `canReadUnitGoal`, `canReadUnitTask`, `canWriteUnitTask`, `canReadUnitPulseCard`, `canWriteUnitKpiSeries`, `rollupOrgGoalsWithoutDoubleCount`.
   - `src/domain/hierarchyDevFlag.ts` — Aktiveringsvillkor för ID-hierarkiläge (`source: 'workspace-id-model'` för riktiga/lokala ID-arbetsytor; `source: 'emulator'` begränsat till lokalt testläge).
   - `src/domain/localHierarchyWorkspace.ts` — Inbyggd lokal exempelarbetsyta (`ws_local_id_hierarchy`) med ren syntetisk data, 7 syntetiska roller/personer, `sessionStorage`-persistens och återställning.

2. **Datagränssnitt & adapter**
   - `src/context/WorkspaceDataContext.tsx` — Backend-oberoende React-kontext och typer (`InjectedHierarchyData`, `WorkspaceContextValue`). Komponenter läser härifrån i stället för direkt från Firestore.
   - `src/context/WorkspaceContext.tsx` — Kopplar ordinarie Firestore-arbetsytor (oförändrat legacy-beteende) samt den helt isolerade lokala ID-hierarkiarbetsytan utan korskoppling.

3. **Ordinarie vyer (inga parallella demokopior)**
   - `src/components/layout/AppShell.tsx` — Ordinarie startsida/inloggningskort (med direktknapp *"Öppna lokal exempelarbetsyta"*), 1-klicksgenväg i sidomeny och kontomeny även i inloggat läge, rollanpassade menyetiketter (*Mitt arbete* / *Min avdelning* / *Koncernöversikt*) samt lokal persona-/återställningslist när exempelarbetsytan är aktiv.
   - `src/components/pages/BasicWorkPage.tsx` — Medarbetarens *Mitt arbete* där *Att göra nu* enbart visar egna öppna uppgifter och aktuella pulskort. Kollegors skrivskyddade uppgifter ligger i en hopfälld sekundär lista utanför *Att göra nu*, och efter **Klarmarkera** visas en tydlig bekräftelse samt listan **Klara uppgifter**.
   - `src/components/pages/MyFocusPage.tsx` — Avdelningschefens *Min avdelning* med tre direkta åtgärder överst: **Rapportera utfall** (med tydlig period, avdelning och spara-bekräftelse), **Svara på förslag** (öppnar `CatchballDetailPage`) och **Hantera hinder** (åtgärda/återöppna + uppföljning), samt *Fördjupning · Mål* tydligt avgränsat nedanför.
   - `src/components/pages/GoalsKpisHubPage.tsx` — *Mina mål* / *Mål & KPI* med vardagligt språk (*Mål för din avdelning* och *Överordnade mål*), separata nyckeltal per anläggning och avdelning samt strikt läsläge för **Revisor**.
   - `src/components/pages/OverviewPage.tsx` — VD:s *Koncernöversikt* med exakt räkning av unika mål (9 st utan dubbelräkning), sektionen **Välj anläggning eller avdelning** (`selectSeparatedUnitGoals`) och tabell över nyckeltal per anläggning och avdelning.
   - `src/components/pages/AlignmentPages.tsx` — Riktig `CatchballDetailPage` som används direkt när avdelningschefen öppnar förslag från *Min avdelning*.

4. **Testpaket (fristående under `tests/hierarchy-emulator/`)**
   - `firestore.hierarchy.rules` — Referensregler för ID-hierarki (används endast i lokal emulator).
   - `hierarchy.domain.test.mjs`, `hierarchy.rules.test.mjs`, `hierarchy.integration.test.tsx`, `hierarchy.realviews.test.tsx`, `hierarchy.mainapp.test.tsx`.

---

## 3. Datamodell & REST/API-kontrakt (Django / React)

För en egen backend (t.ex. Django + Django REST Framework + PostgreSQL) rekommenderas följande backend-oberoende domänkontrakt:

### Kärnentiteter

```json
// OrgUnit (stabila ID:n — namn får dupliceras, t.ex. "Produktion" i Uppsala & Falkenberg)
{
  "id": "dept_uppsala_prod",
  "workspaceId": "ws_001",
  "kind": "department",          // "organization" | "site" | "department"
  "name": "Produktion",
  "parentId": "site_uppsala",
  "breadcrumb": "Koncern › Uppsala › Produktion",
  "isActive": true
}

// WorkspaceMembership (flera explicita tilldelningar per användare)
{
  "userId": "usr_sara",
  "workspaceId": "ws_001",
  "role": "Basic user",          // En av de 6 befintliga SafeQMS-rollerna
  "assignedUnitIds": ["dept_uppsala_prod", "dept_falkenberg_prod"]
}

// Goal (kopplat till exakt en unitId; parentGoalId för kaskad)
{
  "id": "G_UPP_PROD_APP",
  "unitId": "dept_uppsala_prod",
  "parentGoalId": "G_UPP_SITE",
  "title": "Uppsala Produktion · Minska ställtid",
  "approval": "Approved",        // "Draft" | "In review" | "Approved" | "Changes requested"
  "isPrivate": false,
  "kpiDefinitionId": "kdef_oee"
}

// KpiDefinition (delad definition — äger INTE målvärden eller utfall)
{
  "id": "kdef_oee",
  "code": "KPI-OEE",
  "name": "Overall Equipment Effectiveness (OEE)",
  "unit": "%",
  "direction": "higher",         // "higher" | "lower"
  "tolerance": 2,
  "aggregationRule": "manual_only" // Aggregera ALDRIG automatiskt mellan enheter utan uttrycklig regel
}

// KpiSeries (separata målvärden och utfall per enhet och år)
{
  "id": "kser_oee_uppsala_prod_2027",
  "definitionId": "kdef_oee",
  "unitId": "dept_uppsala_prod",
  "year": "2027",
  "isPrivate": false,
  "targets": [70, 71, 72, 73, 74, 75, 75, 75, 75, 75, 75, 75],
  "values": [69, 71, null, null, null, null, null, null, null, null, null, null]
}

// Task (kopplad till unitId + explicit assigneeUserId — gissa aldrig ägare från rollnamn)
{
  "id": "T_UPP_OWN",
  "unitId": "dept_uppsala_prod",
  "assigneeUserId": "usr_anna",
  "title": "Kalibrera verktygsvagn Linje 1 (Uppsala)",
  "status": "Open",              // "Open" | "In progress" | "Done"
  "due": "2027-02-12"
}
```

### Rekommenderade REST-endpoints (servern filtrerar alltid efter `assignedUnitIds`)

| Endpoint | Syfte & serverregel |
|---|---|
| `GET /api/workspaces/{wsId}/hierarchy/` | Returnerar `orgUnits`, aktuell användares `membership` (`role`, `assignedUnitIds`) samt härledda läsbara `unitIds`. |
| `GET /api/workspaces/{wsId}/goals/?unitId=...` | Returnerar separerade listor `{ ownGoals, parentContextGoals, childGoals, uniqueTotalCount }`. Räknar varje unikt `goal.id` exakt en gång. |
| `GET /api/workspaces/{wsId}/tasks/` | Returnerar enbart uppgifter vars `unitId` ingår i användarens tilldelade enheter (0 tilldelningar ⇒ `[]`). |
| `PATCH /api/workspaces/{wsId}/tasks/{taskId}/` | För `Basic user`: tillåt **enbart** statusändring (`status`) när `task.assigneeUserId == request.user.id` och `task.unitId in assignedUnitIds`. Returnera `403` annars. |
| `GET /api/workspaces/{wsId}/pulse-cards/` | Enhetsskopad lista. Att öppna ett pulskort (`GET .../pulse-cards/{id}/`) får aldrig ändra status. |
| `GET /api/workspaces/{wsId}/kpi-series/` | Returnerar `kpiDefinitions` + enhetsskopade `kpiSeries`. |
| `PATCH /api/workspaces/{wsId}/kpi-series/{seriesId}/actuals/` | Kontrollera att `role` har skrivbehörighet och att `series.unitId` ingår i tilldelade enheter (eller koncernroll). `Auditor` och `Basic user` får alltid `403`. |
| `GET/PATCH /api/workspaces/{wsId}/catchballs/{id}/` | Enhetsskopad Catchball-dialog (`Awaiting department` → `Aligned` / `Awaiting director` / `Changes requested`). |
| `GET/PATCH /api/workspaces/{wsId}/blockers/{id}/` | Enhetsskopad hinderhantering (`Open` ↔ `Resolved`) kopplad till mål och PDCA. |

---

## 4. Behörighetsmatris (6 befintliga roller)

Inga nya roller införs. Server/regler måste alltid verifiera både **roll** och **enhets-ID (`assignedUnitIds`)**:

| Roll | Omfattning (`unitId`) | Mål | Uppgifter | Pulskort | KPI-utfall | Catchball & Hinder |
|---|---|---|---|---|---|---|
| **Basic user** (Medarbetare) | Endast `assignedUnitIds` (+ godkända överordnade mål som sammanhang) | Läsa godkända egna + sammanhang (ej privata/utkast) | Läsa inom tilldelning; **klarmarkera endast egen uppgift** | Läsa inom tilldelning (öppna kort ändrar ej status) | Ingen skrivning | Ingen åtkomst till Catchball |
| **Department director** (Avdelningschef) | `assignedUnitIds` (+ överordnade mål som sammanhang) | Läsa & hantera egna avdelningens mål | Läsa & hantera inom tilldelade enheter | Läsa & hantera inom tilldelade enheter | **Rapportera utfall endast för tilldelad enhet** | **Svara på förslag & hantera hinder för tilldelad enhet** |
| **General director** (VD) | Hela koncernen (alla `unitId`) | Läsa alla unika mål (ingen dubbelräkning) + nedborrning | Läsa alla | Läsa alla | Läsa alla serier separat per enhet / skriva koncern | Full insyn & godkännande |
| **Administrator** | Hela arbetsytan | Full läs-/skrivbehörighet | Full läs-/skrivbehörighet | Full läs-/skrivbehörighet | Full läs-/skrivbehörighet | Full läs-/skrivbehörighet + tilldelningar |
| **QMS auditor** | Koncern / styrsystem enligt uppdrag | Läsa alla + granska/godkänna ISO | Läsa | Läsa | Läsa | Granska & godkänna |
| **Auditor** | Strikt begränsad till `assignedUnitIds` | **Strikt skrivskyddad** | **Strikt skrivskyddad** | **Strikt skrivskyddad** | **Strikt skrivskyddad** | **Strikt skrivskyddad** |

### Två absoluta säkerhetsgarantier

1. **Tom tilldelning (`assignedUnitIds: []`) för icke-koncernroll ger 0 poster** — får aldrig falla tillbaka på koncernvy.
2. **Samma avdelningsnamn på två anläggningar** (t.ex. `Produktion` i Uppsala och Falkenberg) skiljs alltid med unika `unitId` och visas med full sökväg (`Koncern › Uppsala › Produktion` vs `Koncern › Falkenberg › Produktion`).

---

## 5. Migrering, backup & återställning

- **Ingen tvångsmigrering av legacydata:** Arbetsytor som saknar `orgUnits`/ID-modell öppnas som tidigare i legacyläge utan automatiska skrivningar.
- **Deterministisk mappning endast:** Om befintliga data ska migreras i framtiden:
  - Mappa bara poster som har entydig koppling till enhet.
  - **Gissa aldrig** anläggning/site för `Safety Cross`-poster som saknar platskoppling.
  - **Gissa aldrig** uppgiftsägare (`assigneeUserId`) utifrån ett rollnamn som *"Team Leader"*. Lämna oklara poster orörda och flagga dem för administratörsbeslut.
  - Separera delade KPI:er till en `KpiDefinition` och en `KpiSeries` per enhet utan automatisk omräkning.
- **Backup & återställning före produktionsinförande:**
  1. Exportera fullständig databasbackup (snapshot/dump) före migrering.
  2. Kör skrivskyddad kartläggningsrapport (entydiga / manuellt beslut / saknar koppling).
  3. Verifiera behörigheter med separata testkonton i staging innan produktion aktiveras.
  4. Behåll `legacyScopeKey` på `OrgUnit` under övergångsperioden så att återställning eller parallell verifiering är möjlig utan dataförlust.

---

## 6. Gångordning för visning till programmerarna (direkt från ordinarie Preview)

1. Öppna appens ordinarie startsida (`/`). Klicka på **Öppna lokal exempelarbetsyta** (eller använd knappen **Öppna exempelarbetsyta** i sidomenyn / kontomenyn om du redan är inloggad).
2. **Medarbetare · Uppsala Produktion** (startläge):
   - Visa korta menyn (*Mitt arbete*, *Mina mål*, *Hjälp*).
   - Visa att **Att göra nu** bara innehåller medarbetarens egen uppgift och pulskortet — kollegors läsposter ligger hopfällda under *Kollegors öppna uppgifter i din avdelning (endast läsning)*.
   - Klicka **Klarmarkera** på egen uppgift → visa bekräftelsen och **Klara uppgifter** nedanför; ladda om sidan (`F5`) och visa att ändringen finns kvar.
   - Visa att **Öppna pulskort** visar detaljer utan att ändra status, och att *Mina mål* skiljer på *Mål för din avdelning* och *Överordnade mål*.
3. **Byt i "Visa som"**:
   - **Medarbetare · Falkenberg Produktion**: Samma avdelningsnamn (*Produktion*), helt separat data (`Koncern › Falkenberg › Produktion`), inga Uppsala-poster.
   - **Medarbetare · Uppsala & Falkenberg**: Ser båda anläggningarna samtidigt med fullständiga sökvägar.
   - **Medarbetare · Utan tilldelning**: Explicit spärrvy, 0 poster, ingen koncernåtkomst.
4. **Avdelningschef · Uppsala Produktion**:
   - Landar i **Min avdelning** med tre direkta åtgärder: **Rapportera utfall** (tydlig period `Februari 2027`, avdelning och bekräftelse när t.ex. `74` % sparas), **Svara på förslag** (öppnar riktig Catchball-sida) och **Hantera hinder** (markera åtgärdat), med *Fördjupning · Mål* tydligt avgränsat nedanför.
5. **VD · Koncern**:
   - Landar i **Koncernöversikt** med **9 unika mål** utan dubbelräkning, klicka i **Välj anläggning eller avdelning** (*Egna mål* vs *Överordnade mål*) och visa att Uppsala OEE (`74 %`) och Falkenberg OEE (`76 %`) hålls helt isär.
6. **Revisor · Uppsala Produktion** & **Återställ**:
   - Visa strikt läsläge (`Revisor · endast läsläge`, inga inmatningsfält eller spara-knappar, ingen Falkenberg-data).
   - Klicka **Återställ exempeldata** i övre listen för att nollställa sessionen inför nästa visning.

---

## 7. Exportera fullständig källkod som ZIP (utan hemligheter)

### Alternativ A — Direkt i AI Studio
Använd AI Studios inbyggda **Download / Export project (ZIP)**-funktion i verktygsfältet. Kontrollera före delning att ingen lokal `.env`-fil med nycklar följer med (projektet använder endast `.env.example` som mall).

### Alternativ B — Skapa rent källkodsarkiv från terminal i projektroten
Om du vill paketera en ren ZIP (eller tar.gz) utan `node_modules`, `dist`, `.git` eller lokala miljöfiler:

```bash
# Skapa ren zip-fil av källkoden
zip -r safeqms-goal-management-source.zip . \
  -x "node_modules/*" \
  -x "tests/hierarchy-emulator/node_modules/*" \
  -x "dist/*" \
  -x ".git/*" \
  -x ".env" \
  -x ".env.local" \
  -x "*.log"
```

Om `zip` inte finns installerat fungerar `tar` överallt på Linux/macOS:

```bash
tar --exclude='node_modules' \
    --exclude='tests/hierarchy-emulator/node_modules' \
    --exclude='dist' \
    --exclude='.git' \
    --exclude='.env' \
    --exclude='.env.local' \
    -czf safeqms-goal-management-source.tar.gz .
```
