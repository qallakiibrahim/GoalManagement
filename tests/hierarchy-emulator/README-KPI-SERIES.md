# Goal Management – Kombinerat sluttest (månadslagring & Firestore-regler)

Denna svit verifierar de **kombinerade reglerna (`/firestore.rules`)** och den **gemensamma månadslagringsadaptern (`src/domain/kpiMonthlyStorageFirestoreAdapter.ts`)** mot en **offline lokal Firebase Firestore Emulator** (`demo-safeqms-kpi-series`, `127.0.0.1:8089`).

## Säkerhetsgarantier

- Rör **aldrig** skarp Firestore, Nordic Operations eller live-data.
- Aktiveringsflaggan (`VITE_ENABLE_KPI_MONTHLY_STORAGE` / `SAFEQMS_ENABLE_KPI_MONTHLY_STORAGE`) är **AV som standard** tills sluttestet är godkänt.
- Vid rollback (flagga AV) stoppas alla KPI-skrivningar medan **redan sparade månadsvärden fortsätter att visas skrivskyddade** (ingen återgång till skrivbar legacy-modell).
- Äldre `values` och `targets` på `kpis/{kpiId}` är skrivskyddade vid `update`, radering är förbjuden och etablerad klassificering (`ownerUnitId` / `isSharedAcrossScopes`) låses.

## Körning i miljö med Java 17/21

```bash
npm --prefix tests/hierarchy-emulator run lint:combined-rules
npm --prefix tests/hierarchy-emulator run test:combined-rules
npm --prefix tests/hierarchy-emulator run test:kpi-series-rules
npm --prefix tests/hierarchy-emulator run test:kpi-series-firestore
```

Eller alla kombinerade kontroller i ett steg:

```bash
npm --prefix tests/hierarchy-emulator run test:kpi-series-all
```

## Ingående testsviter

1. `tests/hierarchy-emulator/combined.firestore.rules.test.mjs` (`COMB-01`–`COMB-07`) — Verifierar kombinerade `/firestore.rules` (skrivskydd på `values`/`targets`, spärr mot `deleteDoc`/`setDoc`-överskrivning, klassificeringslås, fail-closed för oklassificerade KPI:er, skrivskyddat `series/{år}`, O(1) `months/{01..12}`, revokerade medlemmar, tenant-isolering och befintliga kärnsamlingar).
2. `tests/hierarchy-emulator/kpiMonthlyStorage.rules.test.mjs` (`EMU-MON-01`–`EMU-MON-05`) — O(1) månadsregler och full 12-månadersbatch.
3. `tests/hierarchy-emulator/kpiMonthlyStorage.firestore.integration.test.mjs` (`EMU-MON-INT-01`–`EMU-MON-INT-07`) — Riktig integration mot `/firestore.rules`, inklusive skrivskyddad rollback efter riktig månadsskrivning och `classification_conflict`-skydd.
4. `tests/hierarchy-emulator/kpiMonthlyStorage.realviews.test.tsx` (`MON-VIEW-01`–`MON-VIEW-04`) — Verkliga React-vyer (`ScopeBar`, `DailyBoardPage`, `KpisPage`, `GoalsKpisHubPage`) inklusive skrivskyddat rollback-läge.
