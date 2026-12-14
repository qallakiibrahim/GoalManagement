import { EnabledModules, PackageTier, WorkspaceDoc } from '../types/safeqms';
import { OPTIONAL_MODULE_META, PACKAGE_TIER_META } from './moduleConfig';

export interface DocumentationContext {
  workspace?: WorkspaceDoc | null;
  packageTier: PackageTier;
  enabledModules: EnabledModules;
  scope: string;
  year: string;
  counts?: {
    goals: number;
    kpis: number;
    initiatives: number;
    projects: number;
    tasks: number;
    pulseCards: number;
    blockers: number;
    reviews: number;
    catchballs: number;
    approvals: number;
    members: number;
  };
}

function tierDisplayName(tier: PackageTier): string {
  switch (tier) {
    case 'base':
      return 'Bas';
    case 'hoshin':
      return 'Hoshin';
    case 'enterprise':
      return 'Enterprise ISO';
    default:
      return 'Anpassad';
  }
}

export function buildSystemDocumentationMarkdown(ctx?: DocumentationContext): string {
  const generatedDate = new Date().toISOString().slice(0, 10);
  const wsName = ctx?.workspace?.name || 'SafeQMS Goal Management';
  const tierName = ctx ? tierDisplayName(ctx.packageTier) : 'Enterprise ISO';

  const activeModulesTable = ctx
    ? OPTIONAL_MODULE_META.map((m) => {
        const isOn = ctx.enabledModules[m.key];
        return `| ${m.labelSv} | ${isOn ? 'Aktiv' : 'Avstängd'} | ${m.descSv} |`;
      }).join('\n')
    : OPTIONAL_MODULE_META.map(
        (m) => `| ${m.labelSv} | Valbar (${m.minTier}) | ${m.descSv} |`
      ).join('\n');

  const countsBlock = ctx?.counts
    ? `
### Aktuellt innehåll i denna arbetsyta (${wsName})
- **Aktiv paketnivå:** ${tierName}
- **Aktiv omfattning & år:** ${ctx.scope} · ${ctx.year}
- **Teammedlemmar:** ${ctx.counts.members}
- **Strategiska mål:** ${ctx.counts.goals}
- **KPI:er:** ${ctx.counts.kpis}
- **Initiativ:** ${ctx.counts.initiatives}
- **Project A3 & åtgärder:** ${ctx.counts.projects} projekt · ${ctx.counts.tasks} aktiviteter
- **Daily Board-pulskort:** ${ctx.counts.pulseCards}
- **Eskalerade hinder (Blockers):** ${ctx.counts.blockers}
- **PDCA-genomgångar:** ${ctx.counts.reviews}
- **Catchball-trådar:** ${ctx.counts.catchballs}
- **Godkännandeposter:** ${ctx.counts.approvals}
`
    : '';

  const tierRows = PACKAGE_TIER_META.map(
    (p) => `| **${p.nameSv}** | ${p.taglineSv} | ${p.highlightsSv.join(' · ')} |`
  ).join('\n');

  return `# SafeQMS Goal Management — Komplett System- och Produktdokumentation

**Dokumentversion:** 2.0  
**Genererad:** ${generatedDate}  
**Arbetsyta:** ${wsName}  
**Språkstöd i applikationen:** Svenska (standard) & Engelska  
**Plattform:** Webbapplikation (React + TypeScript + Vite + Tailwind CSS + Firebase Auth & Cloud Firestore)

---

## 1. Sammanfattning & Syfte

**SafeQMS Goal Management** är en komplett, modulär plattform för målstyrning, operativ daglig styrning, Hoshin Kanri och ISO-efterlevnad (ISO 9001, ISO 14001 och ISO 45001).

Applikationen är byggd för att lösa en klassisk utmaning i moderna verksamheter: lednings- och målstyrningssystem blir ofta för tunga i vardagen, medan enkla uppgiftstavlor saknar röd tråd till strategi och revision. SafeQMS förenar båda världarna i **en och samma realtidsdatabas**:

- **Snabb i vardagen:** Användare landar direkt i **Mitt fokus** och arbetar i ett avskalat **Snabbläge (Fokus)** med snabb KPI-inmatning, allt-i-ett-registrering (**+ Snabbskapa**) och tydliga att-göra-kort.
- **Skalbar efter mognad:** Administratören styr exakt vilka av 7 valfria moduler som ska vara påslagna via 3 färdiga paketnivåer (**Bas**, **Hoshin**, **Enterprise ISO**) eller individuella reglage. Avstängda moduler försvinner helt ur menyer, vyer, SOP och startguider.
- **Full spårbarhet när det behövs:** Vid aktiverat Hoshin- och ISO-stöd kopplas mål, X-Matrix, Catchball, formella godkännanden, Project A3/5-Why, Daily Board, PDCA-beslut och revisionsbevis ihop automatiskt i en synkroniserad motor.
${countsBlock}
---

## 2. Användarupplevelse & Arbetslägen

### 2.1 Två arbetslägen (Lägesväxlare i sidomenyn)
1. **Snabbläge (Fokus) — Standardläge**
   - Visar en ren, avskalad meny med det som behövs varje dag/vecka:
     - **Mitt fokus** (startsida med dagens uppgifter, avvikelser och snabb KPI-uppdatering)
     - **Mål & KPI** (samlad hubb för mål och nyckeltal med inline-inmatning)
     - **Initiativ & Åtgärder** (handlingsplaner, SQDC, projekt och uppgifter)
     - **Daily Board** *(om modulen är aktiv)*
     - **PDCA-genomgångar** *(om modulen är aktiv)*
     - **Strategi & Styrning** *(samlad flik-hubb för aktiva Hoshin-/ISO-moduler)*
     - **Användarguide (SOP)** och **Inställningar** *(för administratörer)*
2. **Fullt läge (Hoshin / ISO)**
   - Visar hela den grupperade navigationsstrukturen med direktlänkar till enskilda vyer såsom Översikt, Pelare, Kaskad, X-Matrix, Strategi-A3, KPI-tavla (Bowling Chart), CSV-import, Catchball, Godkännanden, ISO-efterlevnad, Revisionsbevis, Ledningens genomgång och Starta från noll.

### 2.2 Startvy: Mitt fokus
När användaren öppnar appen landar man på **Mitt fokus** med fyra fokuserade block:
- **Snabbåtgärder:** "+ Snabbskapa (Mål + KPI + Initiativ)", snabb navigering till Mål & KPI, Daily Board eller PDCA.
- **Mina KPI:er att uppdatera:** Visar nyckeltal med aktuell månad, målvärde, status och direkt inline-inmatning (stöder både svenskt kommatecken \`72,5\` och punkt \`72.5\`).
- **Mina öppna uppgifter & pulskort:** Checka av projektuppgifter och Daily Board-kort med ett klick.
- **Röda signaler & hinder:** Lyfter direkt upp KPI:er som ligger efter plan eller eskalerade blockers.

### 2.3 Allt-i-ett: + Snabbskapa (Quick Create Drawer)
Från toppfältet kan behöriga användare öppna en sidopanel som i **ett enda flöde** skapar och kopplar ihop:
1. **Mål** (titel, nivå/omfattning, överordnat mål förvalt automatiskt, ägare, målvärde, enhet, slutdatum samt valfria fält för baslinje, resurser och ISO-krav).
2. **Kopplad KPI** (skapa ny KPI med automatiskt förifyllt namn och målbana, eller koppla en befintlig KPI).
3. **Första initiativ & första aktivitet** (valfritt — skapar initiativ med SQDC-fokus, stark X-Matrix-koppling samt valfri första uppgift).

### 2.4 Språk & Tema
- **Tvåspråkigt gränssnitt:** Växla omedelbart mellan **Svenska (SV)** och **Engelska (EN)** i sidhuvudet.
- **Ljust & mörkt tema:** Fullt stöd för både ljust och mörkt färgtema sparat lokalt i webbläsaren.

---

## 3. Paketnivåer, Modulstyrning & 30-sekunders Startval

### 3.1 Kärnmoduler (alltid aktiva)
Följande utgör basen och är alltid påslagna i varje arbetsyta:
- **Mitt fokus** & **Översikt**
- **Mål & KPI** (inkl. Kaskad, Pelare, Bowling Chart och CSV-import)
- **Initiativ, Project A3 / 5-Why & Aktiviteter**
- **+ Snabbskapa**
- **Användarguide (SOP) & Starta från noll**

### 3.2 Tre färdiga paketnivåer
| Paketnivå | Beskrivning | Ingående moduler |
| :--- | :--- | :--- |
${tierRows}

Om en administratör slår på eller av enskilda moduler så att kombinationen skiljer sig från ett standardpaket märks arbetsytan automatiskt som **Anpassad**.

### 3.3 De 7 valfria modulerna
| Modul | Status | Funktion |
| :--- | :--- | :--- |
${activeModulesTable}

**Spara-flöde för moduler:** I **Inställningar** redigerar administratören valen i ett utkastläge (inklusive snabbknapparna *"Stäng av alla valfria"* och *"Aktivera alla"*), ser exakt hur många ändringar som är osparade, och bekräftar med **Spara ändringar** (eller **Återställ**). Ändringen sparas i Firestore och slår igenom i realtid för alla användare i arbetsytan. Rutt-skydd dirigerar automatiskt bort användare om en öppen modul stängs av.

### 3.4 30-sekunders startval för ny arbetsyta (4 branschmallar)
När en ny arbetsyta skapas via startguiden väljer administratören:
1. **Namn på arbetsytan** (t.ex. företagsnamn och år)
2. **Paketnivå** (Bas, Hoshin eller Enterprise ISO)
3. **Branschmall:**
   - **Tillverkning & OEE:** OEE, kassationsgrad, leveransprecision (OTD), SMED-initiativ och pulskort.
   - **Tjänst & Leverans:** Kundnöjdhet (CSAT), SLA-uppfyllnad, genomsnittlig ledtid och ärendepuls.
   - **Kvalitet & ISO 9001:** Kundreklamationer (PPM), CAPA stängda i tid, internrevisioner och förberedd PDCA-genomgång.
   - **Helt tom arbetsyta:** Noll demoposter — redo att byggas från grunden med + Snabbskapa.

---

## 4. Detaljerad funktionsgenomgång per modul

### 4.1 Mål & KPI-hubb (Kärna)
- **Samlad lista** med filtrering på omfattning, status och söktext.
- **Målhierarki (Kaskad):** Organisation -> Site (t.ex. Site: Uppsala, Site: Falkenberg) -> Avdelning (Produktion, Underhåll, Kvalitet).
- **Målformulär:** Hanterar titel, nivå, överordnat mål, ägare, målvärde, baslinje, enhet, genomförandeplan (*Vad, Resurser, Slutdatum, Utvärdering*), samt ISO-referenser, risk-, process- och bevisreferenser (när ISO-modulen är aktiv).
- **KPI-tavla (Bowling Chart):** 12-månaders rutnät med utfall vs målvärde, färgkodning utifrån riktning (*Högre är bättre*, *Lägre är bättre*, *Intervall*) och toleransgräns, samt snabb modal- eller inline-redigering.
- **CSV-import:** Bulkimport av månadsvisa KPI-utfall med förhandsgranskning och spårbar importlogg.

### 4.2 Initiativ, Project A3, 5-Why & Uppgifter (Kärna)
- **Initiativ:** Kopplas till strategiska mål och betygsätts i **SQDC-matris** (*Safety, Quality, Delivery, Cost*), värdeflöde och flaskhalsmarkering.
- **Eskaleringsnivåer i projekt:** *Direct Fix*, *5-Why* eller *Full A3*.
- **Project A3-blad:** Problembeskrivning, nuläge, målläge, grundorsak, strukturerad 5-Why-kedja, motåtgärder och lärdomar.
- **Aktiviteter (Tasks):** Statusväxling (*Open* -> *In progress* -> *Done*) räknar automatiskt om projektets och initiativets framsteg i procent.

### 4.3 Daily Board & Safety Cross *(Valbar modul)*
- **Dagliga pulskort:** Skapas på sekunder med tre vägar: *Direct fix* (teamåtgärd), *A3* (kräver grundorsaksanalys) eller *Escalate* (skapar automatiskt en eskalerad Blocker i Tier 2/PDCA).
- **Kortdetaljer & kommentarer:** Ändra titel, beskrivning, deadline, KPI-koppling, delegera och markera klar.
- **Safety Cross:** Interaktiv månadskalender (dag 1–31) med färgkodning (*Grön*, *Gul*, *Röd*) per omfattning för daglig säkerhets- och kvalitetsuppföljning.

### 4.4 PDCA-genomgångar & Avvikelsekö *(Valbar modul)*
- **Automatisk Avvikelsekö (Exception Queue):** Samlar automatiskt röda/gula KPI:er, försenade initiativ och öppna eskalerade hinder i aktuell omfattning.
- **PDCA-möten:** Skapa strukturerade genomgångar med mötesanteckningar och beslutslogg (*Beslut, Ansvarig, Slutdatum, Status*).
- **Sluten återkoppling:** När ett PDCA-beslut som är kopplat till en Blocker markeras *Done*, stängs även blockern och dess tillhörande Daily Board-pulskort automatiskt.

### 4.5 Strategi & Styrning-hubb *(Samlad flik-vy för Hoshin & ISO)*
Alla tyngre styrningsverktyg samlas på en enda sida med flikar (endast aktiva moduler visas):
- **X-Matrix:** Interaktiv 360°-matris som kopplar Långsiktiga mål <-> Årsmål <-> Initiativ <-> KPI:er <-> KPI-ägare med styrkor (*Stark ●*, *Medel ○*, *Svag △*) och motiveringar.
- **Strategi-A3:** Utskriftsvänlig ensidesöversikt för vald omfattning med mål, kopplade initiativ, KPI-status och risker.
- **Catchball-förankring:** Tvåvägs förhandlingsflöde mellan ledning och avdelning kring målnivå, resurser och tidsplan med meddelandehistorik och motförslag.
- **Formella godkännanden:** Kö för granskning, godkännande eller begäran om revidering. Redigering av ett redan godkänt mål skapar automatiskt en ny utkastversion (\`v+1\`) och arkiverar föregående godkända version i revisionshistoriken.
- **ISO-efterlevnad, Revisionsbevis & Ledningens genomgång:**
  - Koppling mot **ISO 9001:2015**, **ISO 14001:2015** och **ISO 45001:2018** (kravregister som även kan importeras/anpassas).
  - Automatisk beredskapskontroll (*ISO 6.2 Ready*) som verifierar att mål har *Vad, Resurser, Ansvarig, Slutdatum, Utvärdering* och kopplad KPI.
  - Exportklart **Revisionsbevispaket** och automatiskt förifyllt utkast för **Ledningens genomgång (ISO 9.3)**.

### 4.6 Adaptiv Användarguide (SOP), Sandbox & Starta från noll
- **Användarguide (SOP):** 10 kapitel som automatiskt anpassas efter arbetsytans aktiva moduler (avstängda kapitel döljs men kan förhandsvisas vid behov), komplett med interaktiv processkarta, slutförandechecklistor, rollguide och utskriftsläge.
- **Övnings-sandbox:** 6 säkra interaktiva labbar där användare kan träna utan att påverka riktig data.
- **Interaktiv rundtur (Walkthrough):** Steg-för-steg-guide som följer med användaren direkt inne i appens riktiga vyer.
- **Starta från noll-guide:** Stegvis kunduppstart som leder en ny organisation från tom arbetsyta till första mål, KPI, initiativ, daglig tavla och PDCA-genomgång (anpassar även sina steg efter aktiva moduler).

---

## 5. Rollmodell & Behörigheter (RBAC)

Behörigheter upprätthålls **både i användargränssnittet och på serversidan i Firestore Security Rules**.

| Roll | Omfattning | Huvudsakliga behörigheter |
| :--- | :--- | :--- |
| **Administratör** | Hela arbetsytan | Full åtkomst. Hanterar moduler, paketnivåer, arbetsytor, teammedlemmar, rollförhandsvisning, ISO-register och dataåterställning. |
| **General director** | Hela arbetsytan | Skapar/redigerar mål på alla nivåer, skapar KPI:er, godkänner mål/Catchball, leder PDCA och Ledningens genomgång. |
| **Department director** | Tilldelad site & avdelning | Skapar/redigerar mål på avdelningsnivå, driver initiativ/A3, rapporterar KPI-utfall, förhandlar i Catchball, hanterar Daily Board & PDCA. |
| **QMS auditor** | Hela arbetsytan | Kvalitetssamordnare/ledningssupport med åtkomst till mål, KPI:er, godkännanden, ISO-register, revisionsbevis och PDCA. |
| **Auditor** | Hela arbetsytan (Läsläge) | Strikt läsbehörighet för intern- eller externrevisorer. Kan granska alla mål, revisionsspår, X-Matrix och exportera bevis men inte ändra data. |
| **Basic user** | Tilldelad avdelning | Fokus på operativ vardag: ser sina mål/KPI:er, checkar av egna aktiviteter, skapar och uppdaterar pulskort på Daily Board och Safety Cross. Avancerade styrningsvyer är dolda. |

*Tips:* Administratörer har en inbyggd **Rollförhandsvisning** i gränssnittet för att omedelbart testa exakt hur appen ser ut för valfri annan roll.

---

## 6. Automatisk Synkroniseringsmotor (Sync Engine)

Central affärslogik ligger i \`src/domain/syncEngine.ts\` och \`src/context/WorkspaceContext.tsx\`:

1. **KPI -> Målstatus:** När ett månadsvärde sparas i en KPI beräknas status (*On track*, *At risk*, *Off track*, *Not measured*) utifrån målvärde, riktning och tolerans — och alla kopplade mål uppdateras automatiskt i samma batch.
2. **Mål -> KPI-målbana:** När ett måls målvärde uppdateras synkas den kopplade KPI:ns målbana automatiskt.
3. **Uppgifter -> Projekt -> Initiativ:** När en aktivitet ändrar status (*Open / In progress / Done*) räknas projektets procentuella färdigställande och status om, vilket direkt rullar upp till det överordnade initiativets framsteg.
4. **Daily Board -> Blocker -> PDCA -> Stängning:** Eskalering av ett pulskort skapar en Blocker som hamnar i PDCA:s avvikelsekö. När ett kopplat PDCA-beslut markeras klart löses blockern och pulskortet stängs med loggad kommentar.
5. **Godkännande -> Versionslåsning:** Ändring av ett godkänt mål skapar automatiskt en arkiverad revisionspost (\`goalRevision\`) och stegar upp revisionsnumret.

---

## 7. Teknisk Arkitektur, Datamodell & Säkerhet

### 7.1 Teknikstack
- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide-ikoner, Motion.
- **Autentisering:** Firebase Authentication med Google Sign-In (kräver verifierad e-post).
- **Databas:** Google Cloud Firestore med realtidslyssnare (\`onSnapshot\`) per arbetsyta och underkollektion.
- **Tillståndshantering:** React Context (\`WorkspaceContext\`, \`LanguageContext\`, \`WalkthroughContext\`).

### 7.2 Datamodell i Cloud Firestore
Varje organisation isoleras under en egen arbetsyta (\`/workspaces/{workspaceId}\`) med medlemskontroll via \`memberUids\`:

- \`/users/{uid}\` — Användarprofil och senast valda arbetsyta (\`defaultWorkspaceId\`).
- \`/workspaces/{workspaceId}\` — Arbetsytedokument med namn, ägare, medlemslista (\`memberUids\`), omfattning, år, \`packageTier\`, \`enabledModules\` (7 booleska flaggor) samt ISO-katalog.
- **Underkollektioner under \`/workspaces/{workspaceId}/...\`:**
  - \`members\` — Roll- och avdelningstilldelning per användare.
  - \`plans\` — Strategiramar/årsplaner.
  - \`goals\` — Strategiska mål med hierarki, ISO-krav och revisionsnummer.
  - \`kpis\` — Nyckeltal med 12-månaders utfalls- och målvärdesarrayer.
  - \`initiatives\` — Förbättringsinitiativ med SQDC-matris och framsteg.
  - \`projects\` — Project A3-blad inklusive 5-Why-kedjor.
  - \`tasks\` — Konkreta aktiviteter kopplade till projekt.
  - \`relations\` — X-Matrix-kopplingar (\`from -> to\`, styrka 0–2, motivering).
  - \`kpiOwners\` — Ägar- och stödfördelning per KPI.
  - \`pulseCards\` — Daily Board-kort med kommentarer och eskaleringslänkar.
  - \`safetyCross\` — Månadsvisa Safety Cross-kalendrar.
  - \`blockers\` — Eskalerade hinder och avvikelser.
  - \`reviews\` — PDCA-genomgångar och beslutslistor.
  - \`catchballs\` — Förhandlingstrådar med förslag och historik.
  - \`approvals\` — Formell godkännandekö.
  - \`activities\` — Revisionslogg, historik, målsnapshots och CSV-importspår.

### 7.3 Säkerhet & Datavalidering
- **Default Deny:** Alla sökvägar i \`firestore.rules\` nekas som standard om ingen uttrycklig regel medger åtkomst.
- **Strikt schemavalidering:** Varje skrivning validerar tillåtna fältnamn (\`hasOnly\`), stränglängder, tillåtna statusvärden, oföränderliga fält (\`createdAt\`, \`ownerUid\`, \`workspaceId\`) och rollbehörighet.
- **Tydlig felhantering:** Alla databasoperationer fångar fel strukturerat, visar tydliga felmeddelanden till användaren och stöder svenska decimaler (komma och punkt) i hela gränssnittet.
- **Säkerhetskopiering:** Administratörer kan när som helst exportera hela arbetsytan som komplett JSON-fil i **Inställningar**.

---

## 8. Rekommenderad Införandeplan i Verksamheten

1. **Vecka 1–2 — Starta i Bas-paketet:**
   Skapa arbetsytan via 30-sekunders startval, lägg in 3–5 viktigaste mål och KPI:er med **+ Snabbskapa**, och börja använda **Mitt fokus**, **Daily Board** och **PDCA**.
2. **Månad 2 — Växla upp till Hoshin (vid behov):**
   Slå på **X-Matrix**, **Strategi-A3** och **Catchball** i **Inställningar** när ni vill koppla ihop flera avdelningar och förhandla resurser inför nästa kvartal/år.
3. **Inför revision — Aktivera Enterprise ISO:**
   Slå på **Formella godkännanden** och **ISO-efterlevnad** för att låsa godkända mål, verifiera ISO 6.2-krav och exportera färdigt revisionsbevispaket till **Ledningens genomgång**.
`;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function inlineFormat(text: string): string {
  let out = escapeHtml(text);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return out;
}

function markdownToSimpleHtml(md: string): string {
  const lines = md.split('\n');
  const html: string[] = [];
  let inUl = false;
  let inOl = false;
  let inTable = false;

  const closeLists = () => {
    if (inUl) {
      html.push('</ul>');
      inUl = false;
    }
    if (inOl) {
      html.push('</ol>');
      inOl = false;
    }
  };

  const closeTable = () => {
    if (inTable) {
      html.push('</tbody></table>');
      inTable = false;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();

    if (!line) {
      closeLists();
      closeTable();
      continue;
    }

    if (line === '---') {
      closeLists();
      closeTable();
      html.push('<hr />');
      continue;
    }

    // Markdown table
    if (line.startsWith('|') && line.endsWith('|')) {
      closeLists();
      const cells = line
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim());
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) {
        continue;
      }
      if (!inTable) {
        inTable = true;
        html.push('<table><thead><tr>');
        for (const c of cells) html.push(`<th>${inlineFormat(c)}</th>`);
        html.push('</tr></thead><tbody>');
      } else {
        html.push('<tr>');
        for (const c of cells) html.push(`<td>${inlineFormat(c)}</td>`);
        html.push('</tr>');
      }
      continue;
    } else {
      closeTable();
    }

    if (line.startsWith('# ')) {
      closeLists();
      html.push(`<h1>${inlineFormat(line.slice(2))}</h1>`);
      continue;
    }
    if (line.startsWith('## ')) {
      closeLists();
      html.push(`<h2>${inlineFormat(line.slice(3))}</h2>`);
      continue;
    }
    if (line.startsWith('### ')) {
      closeLists();
      html.push(`<h3>${inlineFormat(line.slice(4))}</h3>`);
      continue;
    }

    if (line.startsWith('- ')) {
      if (inOl) {
        html.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        html.push('<ul>');
        inUl = true;
      }
      html.push(`<li>${inlineFormat(line.slice(2))}</li>`);
      continue;
    }

    const olMatch = line.match(/^\d+\.\s+(.*)$/);
    if (olMatch) {
      if (inUl) {
        html.push('</ul>');
        inUl = false;
      }
      if (!inOl) {
        html.push('<ol>');
        inOl = true;
      }
      html.push(`<li>${inlineFormat(olMatch[1])}</li>`);
      continue;
    }

    closeLists();
    html.push(`<p>${inlineFormat(line)}</p>`);
  }

  closeLists();
  closeTable();
  return html.join('\n');
}

export function buildSystemDocumentationHtml(ctx?: DocumentationContext): string {
  const md = buildSystemDocumentationMarkdown(ctx);
  const body = markdownToSimpleHtml(md);
  const wsName = ctx?.workspace?.name || 'SafeQMS Goal Management';

  return `<!DOCTYPE html>
<html lang="sv">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SafeQMS Goal Management — Systemdokumentation (${escapeHtml(wsName)})</title>
  <style>
    :root {
      --ink: #0f172a;
      --muted: #475569;
      --border: #e2e8f0;
      --accent: #0f766e;
      --surface: #f8fafc;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 40px 24px 72px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, Helvetica, Arial, sans-serif;
      color: var(--ink);
      background: #ffffff;
      line-height: 1.65;
      font-size: 14.5px;
    }
    .doc {
      max-width: 900px;
      margin: 0 auto;
    }
    .toolbar {
      display: flex;
      justify-content: flex-end;
      gap: 10px;
      margin-bottom: 24px;
    }
    .btn {
      appearance: none;
      border: 1px solid #cbd5e1;
      background: #0f766e;
      color: #ffffff;
      font-weight: 600;
      font-size: 13px;
      padding: 8px 14px;
      border-radius: 8px;
      cursor: pointer;
    }
    .btn:hover { background: #115e59; }
    h1 {
      font-size: 28px;
      line-height: 1.25;
      margin: 0 0 14px;
      color: var(--ink);
      border-bottom: 3px solid var(--accent);
      padding-bottom: 12px;
    }
    h2 {
      font-size: 20px;
      margin: 34px 0 12px;
      color: var(--accent);
      border-bottom: 1px solid var(--border);
      padding-bottom: 6px;
      page-break-after: avoid;
    }
    h3 {
      font-size: 15.5px;
      margin: 22px 0 8px;
      color: var(--ink);
      page-break-after: avoid;
    }
    p { margin: 8px 0 12px; }
    ul, ol { margin: 8px 0 14px; padding-left: 22px; }
    li { margin: 5px 0; }
    hr { border: 0; border-top: 1px solid var(--border); margin: 26px 0; }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12.5px;
      background: #f1f5f9;
      padding: 2px 5px;
      border-radius: 4px;
      color: #0f172a;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 14px 0 20px;
      font-size: 13.5px;
      page-break-inside: auto;
    }
    th, td {
      border: 1px solid var(--border);
      padding: 9px 11px;
      text-align: left;
      vertical-align: top;
    }
    th {
      background: var(--surface);
      font-weight: 700;
      color: var(--ink);
    }
    tr { page-break-inside: avoid; }
    @media print {
      body { padding: 0; font-size: 11pt; }
      .toolbar { display: none; }
      a { color: inherit; text-decoration: none; }
    }
  </style>
</head>
<body>
  <div class="doc">
    <div class="toolbar">
      <button class="btn" onclick="window.print()">Skriv ut / Spara som PDF</button>
    </div>
    ${body}
  </div>
</body>
</html>`;
}

export function downloadSystemDocumentation(
  format: 'md' | 'html',
  ctx?: DocumentationContext
): string {
  const dateStr = new Date().toISOString().slice(0, 10);
  const filename =
    format === 'html'
      ? `SafeQMS-Systemdokumentation-${dateStr}.html`
      : `SafeQMS-Systemdokumentation-${dateStr}.md`;
  const content =
    format === 'html'
      ? buildSystemDocumentationHtml(ctx)
      : buildSystemDocumentationMarkdown(ctx);
  const mime =
    format === 'html'
      ? 'text/html;charset=utf-8'
      : 'text/markdown;charset=utf-8';

  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return filename;
}
