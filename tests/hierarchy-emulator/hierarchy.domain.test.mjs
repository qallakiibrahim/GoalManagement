// Pure data-structure assertions ONLY (breadcrumbs, unique org goal rollup, shared KPI series separation).
// NOTE: This file does NOT mock Firestore security rules and is NEVER a substitute for hierarchy.rules.test.mjs on the Firestore Emulator.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SYNTH_GOALS,
  SYNTH_KPI_DEFINITIONS,
  SYNTH_KPI_SERIES,
  SYNTH_ORG_UNITS,
  buildBreadcrumb,
  summarizeOrgGoalsWithoutDoubleCounting,
} from './syntheticFixtures.mjs';

test('Distinct unit IDs keep identical department names (Produktion) separated with full breadcrumb paths', () => {
  assert.equal(buildBreadcrumb(SYNTH_ORG_UNITS, 'org_koncern'), 'Koncern');
  assert.equal(buildBreadcrumb(SYNTH_ORG_UNITS, 'dept_uppsala_prod'), 'Koncern › Uppsala › Produktion');
  assert.equal(buildBreadcrumb(SYNTH_ORG_UNITS, 'dept_falkenberg_prod'), 'Koncern › Falkenberg › Produktion');
  assert.notEqual('dept_uppsala_prod', 'dept_falkenberg_prod');
});

test('Organization rollup counts shared org goals once without double-counting into site totals', () => {
  const summary = summarizeOrgGoalsWithoutDoubleCounting(SYNTH_ORG_UNITS, SYNTH_GOALS);
  assert.equal(summary.orgDirectCount, 2);
  assert.equal(summary.totalUniqueGoals, 9);

  const uppsala = summary.sites.find((s) => s.siteId === 'site_uppsala');
  const falkenberg = summary.sites.find((s) => s.siteId === 'site_falkenberg');
  assert.equal(uppsala.siteOwnTotal, 4);
  assert.equal(uppsala.sharedOrgContextCount, 2);
  assert.equal(falkenberg.siteOwnTotal, 3);
  assert.equal(falkenberg.sharedOrgContextCount, 2);
  assert.equal(
    summary.orgDirectCount + uppsala.siteOwnTotal + falkenberg.siteOwnTotal,
    summary.totalUniqueGoals
  );
});

test('Shared KPI definition links cleanly to separate per-unit target/actual series without mixing values', () => {
  assert.equal(SYNTH_KPI_DEFINITIONS.length, 1);
  const def = SYNTH_KPI_DEFINITIONS[0];
  const linkedSeries = SYNTH_KPI_SERIES.filter((s) => s.definitionId === def.id);
  assert.equal(linkedSeries.length, 3);

  const unitIds = new Set(linkedSeries.map((s) => s.unitId));
  assert.deepEqual([...unitIds].sort(), ['dept_falkenberg_prod', 'dept_uppsala_prod', 'org_koncern']);

  const upp = linkedSeries.find((s) => s.unitId === 'dept_uppsala_prod');
  const fal = linkedSeries.find((s) => s.unitId === 'dept_falkenberg_prod');
  const org = linkedSeries.find((s) => s.unitId === 'org_koncern');

  assert.equal(org.targets[11], 80);
  assert.equal(upp.targets[11], 75);
  assert.equal(fal.targets[11], 74);
  assert.notEqual(upp.values[1], fal.values[1]);
});
