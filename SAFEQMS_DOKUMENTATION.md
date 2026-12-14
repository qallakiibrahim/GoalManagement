# SafeQMS Goal Management — Komplett System- och Produktdokumentation

**Dokumentversion:** 2.0  
**Språkstöd i applikationen:** Svenska (standard) & Engelska  
**Plattform:** Webbapplikation (React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + Firebase Auth & Cloud Firestore)

---

## 1. Sammanfattning & Syfte

**SafeQMS Goal Management** är en komplett, modulär plattform för målstyrning, operativ daglig styrning, Hoshin Kanri och ISO-efterlevnad (ISO 9001, ISO 14001 och ISO 45001).

Applikationen förenar snabb daglig användbarhet med full revisionsspårbarhet i en och samma realtidsdatabas:

- **Snabb i vardagen:** Användare landar direkt i **Mitt fokus** och arbetar i ett avskalat **Snabbläge (Fokus)** med snabb KPI-inmatning, allt-i-ett-registrering (**+ Snabbskapa**) och tydliga att-göra-kort.
- **Skalbar efter mognad:** Administratören styr exakt vilka av 7 valfria moduler som ska vara påslagna via 3 färdiga paketnivåer (**Bas**, **Hoshin**, **Enterprise ISO**) eller individuella reglage. Avstängda moduler försvinner ur menyer, vyer, SOP och startguider.
- **Full spårbarhet:** När Hoshin- och ISO-stöd är aktiverat kopplas mål, X-Matrix, Catchball, formella godkännanden, Project A3/5-Why, Daily Board, PDCA-beslut och revisionsbevis ihop automatiskt via den inbyggda synkroniseringsmotorn.

---

## 2. Användarupplevelse & Arbetslägen

### 2.1 Två arbetslägen
1. **Snabbläge (Fokus) — Standardläge:** Avskalad meny med **Mitt fokus**, **Mål & KPI**, **Initiativ & Åtgärder**, **Daily Board** *(om aktiv)*, **PDCA-genomgångar** *(om aktiv)*, **Strategi & Styrning** *(samlad flik-hubb för aktiva Hoshin-/ISO-moduler)*, **Användarguide (SOP)** och **Inställningar** *(för administratörer)*.
2. **Fullt läge (Hoshin / ISO):** Full grupperad navigationsstruktur med direktlänkar till Översikt, Pelare, Kaskad, X-Matrix, Strategi-A3, KPI-tavla (Bowling Chart), CSV-import, Catchball, Godkännanden, ISO-efterlevnad, Revisionsbevis, Ledningens genomgång och Starta från noll.

### 2.2 Startvy: Mitt fokus
- Snabbåtgärder (**+ Snabbskapa**, Mål & KPI, Daily Board, PDCA).
- Inline KPI-uppdatering (stöder både svenskt kommatecken `72,5` och punkt `72.5`).
- Öppna projektaktiviteter och Daily Board-pulskort som kan bockas av direkt.
- Röda signaler och eskalerade hinder (Blockers) samlade på ett ställe.

### 2.3 Allt-i-ett: + Snabbskapa (Quick Create Drawer)
Skapar och kopplar i ett enda steg:
1. **Mål** (med automatiskt förvalt överordnat mål och stöd för svenska decimaler).
2. **Kopplad KPI** (ny KPI med målbana eller koppling till befintlig KPI).
3. **Första initiativ & första aktivitet** (med SQDC-fokus och automatisk X-Matrix-koppling).

---

## 3. Paketnivåer, Modulstyrning & 30-sekunders Startval

### 3.1 Kärnmoduler (alltid aktiva)
Mitt fokus, Översikt, Mål & KPI (inkl. Kaskad, Pelare, Bowling Chart, CSV-import), Initiativ / Project A3 / 5-Why / Uppgifter, + Snabbskapa, Adaptiv SOP-guide och Starta från noll.

### 3.2 Paketnivåer
| Paketnivå | Beskrivning | Ingående valbara moduler |
| :--- | :--- | :--- |
| **Bas** | Snabb målstyrning & daglig puls för agila team | Daily Board & Safety Cross, PDCA-genomgångar |
| **Hoshin** | Strategisk nedbrytning & tvärfunktionell förankring | Allt i Bas + X-Matrix, Strategi-A3, Catchball |
| **Enterprise ISO** | Full ledningsstyrning, godkännanden & ISO-revision | Allt i Hoshin + Formella godkännanden, ISO 9001/14001/45001, Revisionsbevis & Ledningens genomgång |
| **Anpassad** | Valfri egen kombination | Sätts automatiskt när enskilda moduler slås av/på |

### 3.3 De 7 valfria modulerna
1. **Daily Board & Safety Cross**
2. **PDCA-genomgångar & Avvikelsekö**
3. **X-Matrix (Hoshin-kopplingar)**
4. **Strategi-A3**
5. **Catchball-förankring**
6. **Formella godkännanden**
7. **ISO-efterlevnad, Revisionsbevis & Ledningens genomgång**

### 3.4 30-sekunders startval (4 branschmallar)
- **Tillverkning & OEE** (OEE, kassation, OTD, SMED-initiativ, pulskort)
- **Tjänst & Leverans** (CSAT, SLA-uppfyllnad, ledtid, ärendepuls)
- **Kvalitet & ISO 9001** (Kundreklamationer PPM, CAPA i tid, internrevisioner, PDCA-genomgång)
- **Helt tom arbetsyta** (0 demoposter, redo för + Snabbskapa)

---

## 4. Rollmodell & Behörigheter (RBAC)

Upprätthålls i både gränssnitt och Firestore Security Rules:
- **Administratör:** Full åtkomst, modulstyrning, arbetsytor, teammedlemmar, rollförhandsvisning, backup/återställning.
- **General director:** Skapar/redigerar mål på alla nivåer, skapar KPI:er, godkänner mål/Catchball, leder PDCA och Ledningens genomgång.
- **Department director:** Skapar/redigerar mål på sin avdelning, driver initiativ/A3, rapporterar KPI:er, deltar i Catchball, Daily Board och PDCA.
- **QMS auditor:** Kvalitetssamordnare med ledningsbehörighet för mål, KPI, godkännanden, ISO-register, revisionsbevis och PDCA.
- **Auditor:** Strikt läsläge för intern- och externrevision med full åtkomst till historik och export av bevis.
- **Basic user:** Operativ vardag på tilldelad avdelning (egna uppgifter, Daily Board och Safety Cross).

---

## 5. Automatisk Synkroniseringsmotor (Sync Engine)

- **KPI -> Målstatus:** Sparade utfall räknar automatiskt om målstatus (*On track / At risk / Off track / Not measured*).
- **Mål -> KPI-målbana:** Ändrat målvärde uppdaterar kopplad KPI-målbana.
- **Uppgifter -> Projekt -> Initiativ:** Avbockade uppgifter rullar upp framsteg i procent till projekt och initiativ.
- **Daily Board -> Blocker -> PDCA -> Stängning:** Eskalerade kort skapar hinder i PDCA-avvikelsekön; när kopplat PDCA-beslut markeras klart stängs både hinder och pulskort.
- **Godkännande -> Versionslåsning:** Ändring av ett godkänt mål arkiverar tidigare version (`goalRevision`) och ökar revisionsnumret.

---

## 6. Teknisk Arkitektur & Datamodell

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, Motion.
- **Backend / Moln:** Firebase Authentication (Google Sign-In med verifierad e-post) och Cloud Firestore med realtidsuppdatering (`onSnapshot`).
- **Firestore-struktur:**
  - `/users/{uid}`
  - `/workspaces/{workspaceId}` (med `packageTier`, `enabledModules`, `memberUids`, ISO-register)
  - Underkollektioner: `members`, `plans`, `goals`, `kpis`, `initiatives`, `projects`, `tasks`, `relations`, `kpiOwners`, `pulseCards`, `safetyCross`, `blockers`, `reviews`, `catchballs`, `approvals`, `activities`.
- **Säkerhet:** Default-deny i `firestore.rules`, strikt fält- och längdvalidering (`hasOnly`), oföränderliga systemfält (`createdAt`, `ownerUid`, `workspaceId`) och rollkontroll per kollektion.
- **Export & Dokumentation:** Nedladdning av komplett systemdokumentation (`.html` för webbläsare/PDF/Word och `.md`) samt fullständig JSON-säkerhetskopia direkt från **Inställningar** och **Användarguide (SOP)**.
