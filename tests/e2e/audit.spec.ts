import type { Page } from '@playwright/test';
import { DashboardPage } from './pages/DashboardPage';
import {
  applyTextSpacing, collectClippedFindings, collectHorizontalScroll, collectTargetFindings, collectViewportFindings, record,
} from './support/audit';
import { journeys } from './support/audit-journeys';
import { TEXT_SPACING_CSS } from './support/audit-rules';
import { test } from './support/fixtures';

// v2.0 M5-1a audit harness, part 1 (advisory). One pass over every redesigned screen, its detail states and its sheets (the journeys in
// support/audit-journeys.ts) at the audit widths (599, 600, 756, 810, 1023, 1024, 1080, the short 844x390 and the 320 reflow width; see the
// audit-* projects in playwright.config.ts). For each state it records, without failing: horizontal page scroll (and so the 320 px reflow,
// WCAG 1.4.10), content clipped by overflow:hidden, and touch targets under 44 px. At 320 and 600 it repeats the clipping and scroll checks
// with the WCAG 1.4.12 text spacing override, removed again before the next state. The zoom guard (WCAG 1.4.4) is checked once per project.
// Findings go to audit-results/ and become issues sorted by the severity policy (M5 plan decision 18); nothing blocks until M5-6.

const SPACING_PROJECTS = new Set(['audit-320', 'audit-600']);

async function measure(page: Page, project: string, route: string, state: string, exclude: string[]): Promise<void> {
  const info = test.info();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  record(info, route, state, 'horizontal-scroll', await collectHorizontalScroll(page));
  record(info, route, state, 'target-size', await collectTargetFindings(page, exclude));
  record(info, route, state, 'clipped-content', await collectClippedFindings(page, exclude));
  if (SPACING_PROJECTS.has(project)) {
    const remove = await applyTextSpacing(page, TEXT_SPACING_CSS);
    record(info, route, state, 'text-spacing-scroll', await collectHorizontalScroll(page));
    record(info, route, state, 'text-spacing-clipped', await collectClippedFindings(page, exclude));
    await remove();
  }
}

test('audit: viewport allows zoom', async ({ page, problems }, testInfo) => {
  void problems;
  await new DashboardPage(page).goto();
  record(testInfo, '/shop', 'viewport', 'viewport-zoom', await collectViewportFindings(page));
});

for (const journey of journeys) {
  test.describe(`audit: ${journey.name}`, () => {
    test.use({ firstRun: journey.firstRun ?? false });
    test(journey.name, async ({ page, problems }, testInfo) => {
      void problems;
      await journey.run({
        page,
        home: new DashboardPage(page),
        visit: (route, state, exclude = []) => measure(page, testInfo.project.name, route, state, exclude),
      });
    });
  });
}
