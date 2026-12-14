# Isolerat hierarki- och emulatortestpaket (`tests/hierarchy-emulator`)

Detta är ett **fristående, isolerat testpaket** som inte importeras av den aktiva appen och aldrig ansluter till arbetsytans riktiga Firebase-projekt. All körning använder offline-projektet `demo-safeqms-hierarchy` mot lokal Firestore-emulator på `127.0.0.1:8088`.

## Filer i paketet
- `firebase.emulator.json` – lokal emulatorinställning (endast Firestore på port `8088`, ingen live-koppling).
- `firestore.hierarchy.rules` – fristående utkast till säkerhetsregler med stabila enhets-ID:n (`unitId`), explicita tilldelningar (`assignedUnitIds`), oförändrade 6 roller och separata `kpiDefinitions` / `kpiSeries`.
- `syntheticFixtures.mjs` – 100 % syntetiska poster (`Koncern › Uppsala › Produktion` och `Koncern › Falkenberg › Produktion`).
- `hierarchy.rules.test.mjs` – riktiga Firestore-regeltester via `@firebase/rules-unit-testing` och lokal emulator (7 testsviter för läs- och skrivgränser).
- `hierarchy.domain.test.mjs` – rena datastrukturtester för brödsmulor, dubbelräkningsskydd och delad KPI-definition (ersätter **inte** emulatortestet).
- `package.json` – isolerad paketdefinition för testmappen.

## Förutsättningar för att köra emulatortestet lokalt
- Node.js 22+
- Java Runtime (JRE/JDK 21+, krävs av Firebase Firestore Emulator)
- Firebase CLI (`firebase-tools`)

## Körning
```bash
cd tests/hierarchy-emulator
npm install
npm run lint:rules
npm run test:domain
npm run test:emulator
```
