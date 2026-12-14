// Standalone browser entry for /hierarchy-test-preview.html.
// NEVER imported by index.html, src/main.tsx, or src/App.tsx.
// NEVER imports src/lib/firebase.ts or firebase-applet-config.json.
// Refuses any non-loopback host, non-demo-* project ID, or mock fallback.

import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { LanguageProvider } from '../../src/context/LanguageContext';
import { isHierarchyDevTestModeAllowed } from '../../src/domain/hierarchyDevFlag';
import { ALLOWED_EMULATOR_PROJECT_ID } from './emulatorDataClient';

const EMULATOR_ORIGIN = 'http://127.0.0.1:8088';

const PreviewGateApp: React.FC = () => {
  const flagAllowed = isHierarchyDevTestModeAllowed();
  const [probeState, setProbeState] = useState<'flag_off' | 'checking' | 'unreachable' | 'reachable'>(
    flagAllowed ? 'checking' : 'flag_off'
  );

  useEffect(() => {
    if (!flagAllowed) return;
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 1500);

    fetch(EMULATOR_ORIGIN, { mode: 'no-cors', signal: controller.signal })
      .then(() => {
        if (active) setProbeState('reachable');
      })
      .catch(() => {
        if (active) setProbeState('unreachable');
      })
      .finally(() => window.clearTimeout(timer));

    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [flagAllowed]);

  return (
    <LanguageProvider>
      <main className="min-h-screen bg-[var(--bg)] text-[var(--ink)] p-6">
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-5 space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-amber-800">
              SafeQMS · Isolerad testförhandsvisning (offline demo-emulator)
            </div>
            <h1 className="text-xl font-bold text-slate-900">
              Hierarkitest utan koppling till arbetsytans live-Firebase
            </h1>
            <p className="text-sm text-slate-700">
              Denna sida är helt separerad från den ordinarie appstarten (<code>src/main.tsx</code>) och importerar varken <code>src/lib/firebase.ts</code> eller <code>firebase-applet-config.json</code>. Den kräver uttrycklig lokal utvecklingsflagga (<code>VITE_ENABLE_HIERARCHY_DEV_TEST=true</code>) och lokal loopback-emulator (<code>127.0.0.1:8088</code>, <code>{ALLOWED_EMULATOR_PROJECT_ID}</code>).
            </p>
          </div>

          {probeState === 'flag_off' && (
            <div className="rounded-xl border border-slate-300 bg-slate-50 p-5 space-y-2 text-sm text-slate-900">
              <h2 className="font-bold">Utvecklings-/testläget är avstängt (standard)</h2>
              <p>
                Flaggat hierarkiläge är av som standard och otillgängligt i produktionsbygget. Ingen live-Firebase laddas och ingen fallback till ordinarie data sker.
              </p>
              <pre className="rounded-lg bg-slate-900 text-slate-100 p-3 text-xs overflow-x-auto">
{`npm --prefix tests/hierarchy-emulator run test:realviews`}
              </pre>
            </div>
          )}

          {probeState === 'checking' && (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 text-sm text-[var(--muted)]">
              Kontrollerar lokal Firestore-emulator på <code>{EMULATOR_ORIGIN}</code>...
            </div>
          )}

          {probeState === 'unreachable' && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 p-5 space-y-3 text-sm text-rose-950">
              <h2 className="font-bold">Ingen lokal Firestore-emulator nås på 127.0.0.1:8088</h2>
              <p>
                I AI Studios fjärrförhandsvisning i webbläsaren exponeras inte containerns lokala loopback-emulator (<code>127.0.0.1:8088</code>), och mockad rollväxling är avsiktligt avstängd eftersom den inte bevisar riktiga säkerhetsregler.
              </p>
              <p className="text-xs text-rose-900">
                Kör det kompletta integrerade vy-till-emulator-testet (med separata autentiserade identiteter och riktiga <code>firestore.hierarchy.rules</code>) lokalt via:
              </p>
              <pre className="rounded-lg bg-slate-900 text-slate-100 p-3 text-xs overflow-x-auto">
{`npm --prefix tests/hierarchy-emulator run lint:rules
npm --prefix tests/hierarchy-emulator run test:domain
npm --prefix tests/hierarchy-emulator run test:emulator
npm --prefix tests/hierarchy-emulator run test:integration`}
              </pre>
            </div>
          )}

          {probeState === 'reachable' && (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-5 space-y-2 text-sm text-emerald-950">
              <h2 className="font-bold">Lokal Firestore-emulator svarar på 127.0.0.1:8088</h2>
              <p>
                Regelutkastet (<code>firestore.hierarchy.rules</code>) kräver verifierade Firebase Auth-token (<code>email_verified == true</code>). För fullständig verifiering med separata autentiserade identiteter utan mock, kör:
              </p>
              <pre className="rounded-lg bg-slate-900 text-slate-100 p-3 text-xs overflow-x-auto">
{`npm --prefix tests/hierarchy-emulator run test:integration`}
              </pre>
            </div>
          )}
        </div>
      </main>
    </LanguageProvider>
  );
};

createRoot(document.getElementById('root')!).render(<PreviewGateApp />);
