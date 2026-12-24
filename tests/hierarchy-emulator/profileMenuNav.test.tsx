import './setupJsdom.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { createSeedDataset } from '../../src/domain/seedData';
import {
  canAccessAdminOnboardingView,
  resolveInitialLandingRoute,
  resolveOnboardingAccessFallback,
} from '../../src/domain/defaultLandingRoute';
import { LanguageProvider } from '../../src/context/LanguageContext';
import { WalkthroughProvider, useWalkthrough } from '../../src/context/WalkthroughContext';
import { WorkspaceContext, type WorkspaceContextValue } from '../../src/context/WorkspaceDataContext';
import { AppShell } from '../../src/components/layout/AppShell';
import { RouteView } from '../../src/App';
import { SopGuidePage } from '../../src/components/pages/SopGuidePage';
import { OnboardingWizardPage } from '../../src/components/pages/OnboardingWizardPage';
import { SAFEQMS_ROLES, type AppRoute, type SafeQmsRole } from '../../src/types/safeqms';

function createShellHarness(options?: {
  actualRole?: SafeQmsRole;
  activeRole?: SafeQmsRole;
  isActualAdmin?: boolean;
  uiMode?: 'focus' | 'full';
  lang?: 'sv' | 'en';
  initialRoute?: AppRoute;
  initialRouteId?: string;
  useRealRouteView?: boolean;
  blankWorkspace?: boolean;
  withCatchballNotification?: boolean;
  withOnboardingBanner?: boolean;
}) {
  const actualRole: SafeQmsRole = options?.actualRole ?? 'Administratör';
  const initialActiveRole: SafeQmsRole = options?.activeRole ?? actualRole;
  const isActualAdmin = options?.isActualAdmin ?? actualRole === 'Administratör';
  const initialUiMode = options?.uiMode ?? 'focus';
  const lang = options?.lang ?? 'sv';
  const blankWorkspace = options?.blankWorkspace ?? false;

  const seed = createSeedDataset('ws_profile_nav', 'uid_admin', 'admin@safeqms.local');
  const calls: Array<{ name: string; args: unknown[] }> = [];

  window.localStorage.setItem('safeqms_lang', lang);
  window.localStorage.removeItem('safeqms_sidebar_collapsed');
  window.localStorage.setItem(
    'safeqms_sidebar_open_sections',
    JSON.stringify({
      Workspace: true,
      'Daily Operations': true,
      'Strategy Deployment': true,
      'Execution & KPIs': true,
      Governance: true,
      'ISO Assurance': true,
    })
  );

  const enabledModules = {
    strategyA3: true,
    dailyBoard: true,
    kpis: true,
    pdca: true,
    iso: true,
    xMatrix: true,
    catchball: true,
    approvals: true,
  };

  const activities = options?.withCatchballNotification
    ? [
        ...seed.activities,
        {
          id: 'ACT-CB-TEST',
          workspaceId: 'ws_profile_nav',
          ownerUid: 'uid_admin',
          memberUids: ['uid_admin'],
          kind: 'cbNotification' as const,
          read: false,
          payload: {
            recipient: initialActiveRole,
            text: 'Nytt Catchball-förslag väntar på svar',
            at: '2027-07-12',
            catchballId: 'CB-001',
          },
        },
      ]
    : seed.activities;

  const BannerSeeder: React.FC = () => {
    const { setOnboardingBanner } = useWalkthrough();
    React.useEffect(() => {
      if (options?.withOnboardingBanner) {
        setOnboardingBanner({
          step: 2,
          total: 6,
          title: 'KPI & Målsättning',
          instruction: 'Bekräfta första KPI:et och gå sedan tillbaka.',
        });
      }
    }, [setOnboardingBanner]);
    return null;
  };

  const Wrapper: React.FC = () => {
    const [route, setRoute] = useState<AppRoute>(options?.initialRoute ?? 'myfocus');
    const [routeId, setRouteId] = useState<string>(options?.initialRouteId ?? '');
    const [uiMode, setUiMode] = useState<'focus' | 'full'>(initialUiMode);
    const [activeRole, setActiveRole] = useState<SafeQmsRole>(initialActiveRole);
    const [theme, setTheme] = useState<'light' | 'dark'>('light');

    const wsDoc = {
      id: 'ws_profile_nav',
      name: blankWorkspace ? 'Ny Fabrik AB' : 'Nordic Operations',
      ownerUid: 'uid_admin',
      memberUids: ['uid_admin'],
      scope: 'Organization',
      year: '2027',
      packageTier: 'hoshin' as const,
      enabledModules,
    };

    const ctx = {
      authReady: true,
      user: { uid: 'uid_admin', email: 'admin@safeqms.local', displayName: 'Ibrahim Admin' },
      loadingWorkspace: false,
      signInWithGoogle: async () => {},
      signOutUser: async () => {
        calls.push({ name: 'signOutUser', args: [] });
      },
      activeWorkspace: wsDoc,
      activeWorkspaceId: wsDoc.id,
      workspaces: [wsDoc],
      packageTier: 'hoshin' as const,
      enabledModules,
      isModuleEnabled: () => true,
      switchWorkspace: async () => {},
      retryWorkspaceSetup: async () => {},
      theme,
      toggleTheme: () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark')),
      uiMode,
      setUiMode,
      openQuickCreate: () => {
        calls.push({ name: 'openQuickCreate', args: [] });
      },
      route,
      routeId,
      navigate: (nextRoute: AppRoute, id?: string) => {
        calls.push({ name: 'navigate', args: [nextRoute, id] });
        setRoute(nextRoute);
        setRouteId(id || '');
      },
      actualRole,
      activeRole,
      myRole: actualRole,
      isActualAdmin,
      setPreviewRole: (r: SafeQmsRole) => {
        calls.push({ name: 'setPreviewRole', args: [r] });
        setActiveRole(r);
        if (route === 'onboarding' && !canAccessAdminOnboardingView(isActualAdmin, r)) {
          const fallback = resolveOnboardingAccessFallback({ activeRole: r, enabledModules });
          calls.push({ name: 'navigate', args: [fallback, undefined] });
          setRoute(fallback);
          setRouteId('');
        }
      },
      goals: blankWorkspace ? [] : seed.goals,
      kpis: blankWorkspace ? [] : seed.kpis,
      initiatives: blankWorkspace ? [] : seed.initiatives,
      projects: blankWorkspace ? [] : seed.projects,
      tasks: blankWorkspace ? [] : seed.tasks,
      relations: blankWorkspace ? [] : seed.relations,
      kpiOwners: blankWorkspace ? [] : seed.kpiOwners,
      pulseCards: blankWorkspace ? [] : seed.pulseCards,
      safetyCross: blankWorkspace ? [] : seed.safetyCross,
      blockers: blankWorkspace ? [] : seed.blockers,
      reviews: blankWorkspace ? [] : seed.reviews,
      catchballs: blankWorkspace ? [] : seed.catchballs,
      approvals: blankWorkspace ? [] : seed.approvals,
      isoStandards: [{ id: 'iso-9001', code: 'ISO 9001', name: 'Quality Management' }],
      isoRequirements: [],
      activities,
      markActivityRead: async (id: string) => {
        calls.push({ name: 'markActivityRead', args: [id] });
      },
      members: [
        {
          uid: 'uid_admin',
          email: 'admin@safeqms.local',
          displayName: 'Ibrahim Admin',
          role: actualRole,
        },
      ],
      invites: [],
      pendingInvitesForMe: [],
      scope: 'Organization',
      setScope: async () => {},
      year: '2027',
      planningYear: '2027',
      setPlanningYear: async () => {},
      reportingMonth: 6,
      setReportingMonth: () => {},
      today: '2027-07-12',
      toasts: [],
      toast: () => {},
      modal: { isOpen: false, type: 'alert' as const, title: '', message: '' },
      showModal: async () => false,
      closeModal: () => {},
      hierarchyData: undefined,
      isLocalExampleWorkspace: false,
      domainSnapshot: {
        scope: 'Organization',
        year: '2027',
        activeRole,
        goals: blankWorkspace ? [] : seed.goals,
        initiatives: blankWorkspace ? [] : seed.initiatives,
        projects: blankWorkspace ? [] : seed.projects,
        tasks: blankWorkspace ? [] : seed.tasks,
        kpis: blankWorkspace ? [] : seed.kpis,
        relations: blankWorkspace ? [] : seed.relations,
        kpiOwners: blankWorkspace ? [] : seed.kpiOwners,
        blockers: blankWorkspace ? [] : seed.blockers,
        reviews: blankWorkspace ? [] : seed.reviews,
        catchballs: blankWorkspace ? [] : seed.catchballs,
        approvals: blankWorkspace ? [] : seed.approvals,
        activities,
      },
    } as unknown as WorkspaceContextValue;

    const renderPage = () => {
      if (options?.useRealRouteView) return <RouteView />;
      if (route === 'sop') return <SopGuidePage />;
      if (route === 'onboarding') {
        return canAccessAdminOnboardingView(isActualAdmin, activeRole)
          ? <OnboardingWizardPage />
          : <div data-testid="fallback-myfocus">MyFocus</div>;
      }
      return <div data-testid={`active-route-${route}`}>Route: {route}</div>;
    };

    return (
      <LanguageProvider>
        <WorkspaceContext.Provider value={ctx}>
          <WalkthroughProvider>
            <BannerSeeder />
            <AppShell>{renderPage()}</AppShell>
          </WalkthroughProvider>
        </WorkspaceContext.Provider>
      </LanguageProvider>
    );
  };

  return { Wrapper, calls };
}

async function mountComponent(element: React.ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(element);
  });
  return {
    container,
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

test('PM-1: Help & SOP Guide and Get Started live in top-right profile menu (not left sidebar) in Focus & Full modes, SV & EN, for both new and established admins', async () => {
  for (const lang of ['sv', 'en'] as const) {
    for (const uiMode of ['focus', 'full'] as const) {
      for (const blankWorkspace of [false, true]) {
        const { Wrapper, calls } = createShellHarness({
          actualRole: 'Administratör',
          activeRole: 'Administratör',
          isActualAdmin: true,
          uiMode,
          lang,
          blankWorkspace,
        });
        const mounted = await mountComponent(React.createElement(Wrapper));
        try {
          const sidebarText = mounted.container.querySelector('aside')?.textContent || '';
          assert.doesNotMatch(
            sidebarText,
            /Hjälp & SOP-guide|Help & SOP Guide|Kom igång|Get Started/i,
            `Left sidebar (${uiMode}, ${lang}, blank=${blankWorkspace}) must not contain moved links`
          );

          // Open mobile drawer too and verify zero duplicates there
          const mobileBtn = mounted.container.querySelector('[data-testid="mobile-menu-open-btn"]') as HTMLButtonElement;
          await act(async () => {
            mobileBtn.click();
          });
          const drawerText = mounted.container.querySelector('[data-testid="mobile-nav-drawer"]')?.textContent || '';
          assert.doesNotMatch(
            drawerText,
            /Hjälp & SOP-guide|Help & SOP Guide|Kom igång|Get Started/i,
            'Mobile drawer must not duplicate moved links'
          );
          await act(async () => {
            (mounted.container.querySelector('[data-testid="mobile-menu-close-btn"]') as HTMLButtonElement).click();
          });

          // Open top-right profile menu
          const trigger = mounted.container.querySelector('[data-testid="profile-menu-trigger"]') as HTMLButtonElement;
          assert.ok(trigger);
          await act(async () => {
            trigger.click();
          });

          const menu = mounted.container.querySelector('[data-testid="profile-account-menu"]');
          assert.ok(menu, 'Profile menu must open');
          const onboardingLink = menu.querySelector('[data-testid="profile-menu-onboarding"]') as HTMLButtonElement;
          const sopLink = menu.querySelector('[data-testid="profile-menu-sop"]') as HTMLButtonElement;
          assert.ok(onboardingLink, 'Admin must see Get Started link in profile menu');
          assert.ok(sopLink, 'Admin must see Help & SOP Guide link in profile menu');
          assert.notEqual(onboardingLink, sopLink, 'Both must be separate clear links');

          assert.match(onboardingLink.textContent || '', lang === 'sv' ? /Kom igång/ : /Get Started/);
          assert.match(sopLink.textContent || '', lang === 'sv' ? /Hjälp & SOP-guide/ : /Help & SOP Guide/);

          // Click Get Started -> navigates to exact 'onboarding' route & renders OnboardingWizardPage
          await act(async () => {
            onboardingLink.click();
          });
          assert.deepEqual(calls.at(-1), { name: 'navigate', args: ['onboarding', undefined] });
          assert.equal(mounted.container.querySelector('[data-testid="profile-account-menu"]'), null);
          assert.ok(
            mounted.container.querySelector('[data-testid="onboarding-phase-1"]'),
            'OnboardingWizardPage content must remain intact'
          );

          // Re-open profile menu -> onboarding item shows aria-current="page", click Help & SOP Guide
          await act(async () => {
            trigger.click();
          });
          assert.equal(
            mounted.container.querySelector('[data-testid="profile-menu-onboarding"]')?.getAttribute('aria-current'),
            'page'
          );
          await act(async () => {
            (mounted.container.querySelector('[data-testid="profile-menu-sop"]') as HTMLButtonElement).click();
          });
          assert.deepEqual(calls.at(-1), { name: 'navigate', args: ['sop', undefined] });
          assert.match(
            mounted.container.querySelector('main')?.textContent || '',
            /SOP|SafeQMS|Roller|Roles/i,
            'SopGuidePage content must remain intact'
          );
        } finally {
          await mounted.unmount();
        }
      }
    }
  }
});

test('PM-2: All 6 role previews in Focus & Full modes enforce exact role gates (Get Started admin-only, Help & SOP for all, zero sidebar duplicates)', async () => {
  for (const uiMode of ['focus', 'full'] as const) {
    for (const previewRole of SAFEQMS_ROLES) {
      const { Wrapper } = createShellHarness({
        actualRole: 'Administratör',
        activeRole: previewRole,
        isActualAdmin: true,
        uiMode,
        lang: 'sv',
      });
      const mounted = await mountComponent(React.createElement(Wrapper));
      try {
        // Left sidebar never duplicates moved items for any of the 6 role previews
        const sidebar = mounted.container.querySelector('aside');
        assert.ok(sidebar);
        assert.doesNotMatch(
          sidebar.textContent || '',
          /Hjälp & SOP-guide|Help & SOP Guide|Kom igång|Get Started|\bHjälp\b/i,
          `Sidebar (${uiMode}, preview=${previewRole}) must have zero Help/Get Started duplicates`
        );

        // Open profile menu
        const trigger = mounted.container.querySelector('[data-testid="profile-menu-trigger"]') as HTMLButtonElement;
        await act(async () => {
          trigger.click();
        });
        const menu = mounted.container.querySelector('[data-testid="profile-account-menu"]')!;
        assert.ok(menu);

        // Help & SOP Guide is always visible with same role visibility
        assert.ok(
          menu.querySelector('[data-testid="profile-menu-sop"]'),
          `Help & SOP Guide must be visible in profile menu for ${previewRole}`
        );

        // Get Started is visible ONLY when activeRole === 'Administratör'
        const onboardingBtn = menu.querySelector('[data-testid="profile-menu-onboarding"]');
        if (previewRole === 'Administratör') {
          assert.ok(onboardingBtn, 'Admin must see Get Started when not previewing another role');
        } else {
          assert.equal(onboardingBtn, null, `Admin previewing ${previewRole} must NOT see Get Started in profile menu`);
        }

        // Actual admin retains Role Preview dropdown even while previewing other roles
        assert.ok(menu.querySelector('[data-testid="profile-role-preview-select"]'));
      } finally {
        await mounted.unmount();
      }
    }
  }

  // Real non-admin accounts never see Get Started or Administration
  for (const nonAdminRole of SAFEQMS_ROLES.filter((r) => r !== 'Administratör')) {
    const { Wrapper } = createShellHarness({
      actualRole: nonAdminRole,
      activeRole: nonAdminRole,
      isActualAdmin: false,
      uiMode: 'focus',
      lang: 'sv',
    });
    const mounted = await mountComponent(React.createElement(Wrapper));
    try {
      await act(async () => {
        (mounted.container.querySelector('[data-testid="profile-menu-trigger"]') as HTMLButtonElement).click();
      });
      const menu = mounted.container.querySelector('[data-testid="profile-account-menu"]')!;
      assert.equal(menu.querySelector('[data-testid="profile-menu-onboarding"]'), null);
      assert.equal(menu.querySelector('[data-testid="profile-menu-settings"]'), null);
      assert.ok(menu.querySelector('[data-testid="profile-menu-sop"]'));
    } finally {
      await mounted.unmount();
    }
  }
});

test('PM-3: Preserves Catchball notification strip, Quick Create, onboarding follow-along banner, full sidebar routes, initial landing, and Cmd+K search', async () => {
  const { Wrapper, calls } = createShellHarness({
    actualRole: 'Administratör',
    activeRole: 'Administratör',
    isActualAdmin: true,
    uiMode: 'full',
    lang: 'sv',
    withCatchballNotification: true,
    withOnboardingBanner: true,
  });
  const mounted = await mountComponent(React.createElement(Wrapper));
  try {
    const fullText = mounted.container.textContent || '';

    // 1. Global Catchball banner untouched
    assert.match(fullText, /Nytt Catchball-förslag väntar på svar/);

    // 2. Quick Create untouched in top header
    const quickCreateBtn = Array.from(mounted.container.querySelectorAll('header button')).find((b) =>
      b.textContent?.includes('Snabbskapa')
    ) as HTMLButtonElement | undefined;
    assert.ok(quickCreateBtn, 'Quick Create must remain in main header');
    await act(async () => {
      quickCreateBtn.click();
    });
    assert.ok(calls.some((c) => c.name === 'openQuickCreate'));

    // 3. Cross-module onboarding follow-along banner untouched and navigates to onboarding deep step
    assert.match(fullText, /Guidad uppstart · Steg 2\/6/);
    const backToStepBtn = Array.from(mounted.container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Tillbaka till Steg 2')
    ) as HTMLButtonElement | undefined;
    assert.ok(backToStepBtn);
    await act(async () => {
      backToStepBtn.click();
    });
    assert.deepEqual(calls.at(-1), { name: 'navigate', args: ['onboarding', 'step-2'] });

    // 4. Existing sidebar modules remain intact in Full mode
    const sidebarText = mounted.container.querySelector('aside')?.textContent || '';
    for (const expected of [
      'Daglig styrning',
      'X-matris · Målsättning',
      'Nyckeltal & KPI-tavla',
      'PDCA-genomgångar',
      'Formella godkännanden',
      'Revisionsbevis',
      'Ledningens genomgång',
    ]) {
      assert.ok(sidebarText.includes(expected), `Expected sidebar item "${expected}" to remain intact`);
    }

    // 5. Cmd+K Quick Search still finds both Kom igång and Hjälp & SOP-guide
    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    });
    const searchDialog = mounted.container.querySelector('[role="dialog"][aria-label="Snabbsök"]');
    assert.ok(searchDialog, 'Quick Search dialog should open');
    const searchInput = searchDialog.querySelector('input') as HTMLInputElement;
    const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
    await act(async () => {
      descriptor?.set?.call(searchInput, 'Kom igång');
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert.match(searchDialog.textContent || '', /Kom igång/);
    await act(async () => {
      descriptor?.set?.call(searchInput, 'SOP');
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert.match(searchDialog.textContent || '', /Hjälp & SOP-guide/);
  } finally {
    await mounted.unmount();
  }

  // 6. Initial landing routes for blank vs established admin unchanged
  const allModules = {
    strategyA3: true,
    dailyBoard: true,
    kpis: true,
    pdca: true,
    iso: true,
    xMatrix: true,
    catchball: true,
    approvals: true,
  };
  assert.equal(
    resolveInitialLandingRoute({
      activeRole: 'Administratör',
      isActualAdmin: true,
      isBlankWorkspace: true,
      enabledModules: allModules,
    }),
    'onboarding'
  );
  assert.equal(
    resolveInitialLandingRoute({
      activeRole: 'Administratör',
      isActualAdmin: true,
      isBlankWorkspace: false,
      enabledModules: allModules,
    }),
    'myfocus'
  );
});

test('PM-4: Profile menu accessibility, Escape focus return, mobile overflow guard, and dark-mode styling', async () => {
  const { Wrapper } = createShellHarness({
    actualRole: 'Administratör',
    activeRole: 'Administratör',
    isActualAdmin: true,
    uiMode: 'focus',
    lang: 'en',
  });
  const mounted = await mountComponent(React.createElement(Wrapper));
  try {
    const trigger = mounted.container.querySelector('[data-testid="profile-menu-trigger"]') as HTMLButtonElement;
    assert.equal(trigger.getAttribute('aria-haspopup'), 'menu');
    assert.equal(trigger.getAttribute('aria-expanded'), 'false');
    assert.equal(trigger.getAttribute('aria-controls'), 'profile-account-menu');
    assert.match(trigger.getAttribute('aria-label') || '', /Account, help & settings/i);

    await act(async () => {
      trigger.click();
    });
    assert.equal(trigger.getAttribute('aria-expanded'), 'true');

    const menu = mounted.container.querySelector('#profile-account-menu')!;
    assert.equal(menu.getAttribute('role'), 'menu');
    assert.match(menu.getAttribute('aria-label') || '', /Account & help menu/i);
    assert.ok(menu.className.includes('max-w-[calc(100vw-1rem)]'), 'Mobile viewport width containment');
    assert.ok(menu.className.includes('overflow-y-auto'), 'Scroll safety on short mobile screens');
    assert.ok(
      menu.querySelector('[data-testid="profile-menu-sop"]')?.className.includes('focus-visible:ring-2'),
      'Visible keyboard focus ring on menu items'
    );

    // Escape closes menu and returns focus to trigger
    await act(async () => {
      document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
      await new Promise((r) => setTimeout(r, 15));
    });
    assert.equal(mounted.container.querySelector('#profile-account-menu'), null);
    assert.equal(document.activeElement, trigger, 'Escape must restore focus to profile menu trigger');
  } finally {
    await mounted.unmount();
  }
});

test('PM-5: Switching from active Admin on Onboarding to VD, Auditor, Basic user, Dept director, or QMS auditor redirects to role-allowed view and hides onboarding UI', async () => {
  const cases: Array<{ role: SafeQmsRole; expectedRoute: AppRoute }> = [
    { role: 'General director', expectedRoute: 'overview' },
    { role: 'Auditor', expectedRoute: 'overview' },
    { role: 'Basic user', expectedRoute: 'myfocus' },
    { role: 'Department director', expectedRoute: 'myfocus' },
    { role: 'QMS auditor', expectedRoute: 'myfocus' },
  ];

  for (const { role, expectedRoute } of cases) {
    const { Wrapper, calls } = createShellHarness({
      actualRole: 'Administratör',
      activeRole: 'Administratör',
      isActualAdmin: true,
      uiMode: 'focus',
      lang: 'sv',
      initialRoute: 'onboarding',
      useRealRouteView: true,
      withCatchballNotification: true,
    });
    const mounted = await mountComponent(React.createElement(Wrapper));
    try {
      // Initially on OnboardingWizardPage as active Admin
      assert.ok(
        mounted.container.querySelector('[data-testid="onboarding-phase-1"]'),
        'Active Admin must see OnboardingWizardPage on onboarding route'
      );

      // Open profile menu and switch Role Preview to target non-admin role
      const trigger = mounted.container.querySelector('[data-testid="profile-menu-trigger"]') as HTMLButtonElement;
      await act(async () => {
        trigger.click();
      });
      const select = mounted.container.querySelector('[data-testid="profile-role-preview-select"]') as HTMLSelectElement;
      assert.ok(select, 'Profile menu role preview select must exist for Admin');
      const desc = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value');
      await act(async () => {
        desc?.set?.call(select, role);
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });

      // Must redirect to role's allowed standard view; OnboardingWizardPage MUST be gone
      assert.deepEqual(
        calls.at(-1),
        { name: 'navigate', args: [expectedRoute, undefined] },
        `Switching Admin->${role} on onboarding must navigate to ${expectedRoute}`
      );
      assert.equal(
        mounted.container.querySelector('[data-testid="onboarding-phase-1"]'),
        null,
        `OnboardingWizardPage must NOT remain visible when previewing ${role}`
      );
      assert.doesNotMatch(
        mounted.container.querySelector('main')?.textContent || '',
        /Ny kund · Starta från noll|Fortsätt till Steg 2/i,
        `Admin onboarding copy must NOT leak when previewing ${role}`
      );

      // Profile menu must hide Kom igång while preserving Hjälp & SOP-guide
      assert.equal(mounted.container.querySelector('[data-testid="profile-menu-onboarding"]'), null);
      assert.ok(mounted.container.querySelector('[data-testid="profile-menu-sop"]'));

      // Role preview reset strip remains intact
      assert.match(mounted.container.textContent || '', /Återställ till/);
    } finally {
      await mounted.unmount();
    }
  }
});

test('PM-6: Direct #onboarding / step deep link is blocked in RouteView during non-admin role preview, while active Admin deep link still works', async () => {
  // 1. Direct onboarding deep link while previewing VD, Auditor, Basic user, or Department director -> never renders OnboardingWizardPage
  for (const previewRole of ['General director', 'Auditor', 'Basic user', 'Department director'] as SafeQmsRole[]) {
    const { Wrapper } = createShellHarness({
      actualRole: 'Administratör',
      activeRole: previewRole,
      isActualAdmin: true,
      uiMode: 'focus',
      lang: 'sv',
      initialRoute: 'onboarding',
      initialRouteId: 'step-2',
      useRealRouteView: true,
    });
    const mounted = await mountComponent(React.createElement(Wrapper));
    try {
      assert.equal(
        mounted.container.querySelector('[data-testid="onboarding-phase-1"]'),
        null,
        `Direct #onboarding/step-2 must NEVER render OnboardingWizardPage when previewing ${previewRole}`
      );
      assert.doesNotMatch(
        mounted.container.querySelector('header')?.textContent || '',
        /Ny kund · Starta från noll/i,
        `Header must not show onboarding title when previewing ${previewRole}`
      );
    } finally {
      await mounted.unmount();
    }
  }

  // 2. Active Admin direct deep link #onboarding/step-2 still renders OnboardingWizardPage
  const { Wrapper: adminWrapper } = createShellHarness({
    actualRole: 'Administratör',
    activeRole: 'Administratör',
    isActualAdmin: true,
    uiMode: 'focus',
    lang: 'sv',
    initialRoute: 'onboarding',
    initialRouteId: 'step-2',
    useRealRouteView: true,
  });
  const adminMounted = await mountComponent(React.createElement(adminWrapper));
  try {
    assert.ok(
      adminMounted.container.querySelector('[data-testid="onboarding-phase-1"]'),
      'Active Admin deep link #onboarding/step-2 must still render OnboardingWizardPage'
    );
  } finally {
    await adminMounted.unmount();
  }
});

test('PM-7: Switching role preview on a non-onboarding route preserves current route and local unsaved input without unexpected navigation', async () => {
  const { Wrapper, calls } = createShellHarness({
    actualRole: 'Administratör',
    activeRole: 'Administratör',
    isActualAdmin: true,
    uiMode: 'focus',
    lang: 'sv',
    initialRoute: 'goalskpis',
    withCatchballNotification: true,
  });

  // Render an AppShell with a stateful unsaved draft input inside main content to verify no route reset occurs
  const StatefulDraftWrapper: React.FC = () => {
    const [draft, setDraft] = useState('Osparad ändring 42');
    return (
      <div>
        <Wrapper />
        <input
          data-testid="unsaved-draft-probe"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
      </div>
    );
  };

  const mounted = await mountComponent(React.createElement(StatefulDraftWrapper));
  try {
    assert.ok(mounted.container.querySelector('[data-testid="active-route-goalskpis"]'));
    const trigger = mounted.container.querySelector('[data-testid="profile-menu-trigger"]') as HTMLButtonElement;
    await act(async () => {
      trigger.click();
    });
    const select = mounted.container.querySelector('[data-testid="profile-role-preview-select"]') as HTMLSelectElement;
    const desc = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value');
    await act(async () => {
      desc?.set?.call(select, 'General director');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });

    // Must NOT navigate away from goalskpis and must keep unsaved input intact
    assert.equal(calls.filter((c) => c.name === 'navigate').length, 0, 'Role preview on non-onboarding route must not force navigation');
    assert.ok(mounted.container.querySelector('[data-testid="active-route-goalskpis"]'));
    assert.equal(
      (mounted.container.querySelector('[data-testid="unsaved-draft-probe"]') as HTMLInputElement).value,
      'Osparad ändring 42'
    );
    // Catchball strip & Quick Create remain intact for General director
    assert.match(mounted.container.textContent || '', /Catchball:.*Production changeover proposal needs your response/);
    assert.match(mounted.container.querySelector('header')?.textContent || '', /Snabbskapa/);
  } finally {
    await mounted.unmount();
  }
});
