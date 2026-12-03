import { DashboardPage } from './pages/DashboardPage';
import { collectAxeAuditFindings, collectFocusIndicators, collectMotion, record } from './support/audit';
import { journeys } from './support/audit-journeys';
import { focusIndicatorFindings, reducedMotionFindings } from './support/audit-rules';
import { test } from './support/fixtures';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

// v2.0 M5-1b audit harness, part 2b: the user-preference media features. Reduced motion blocks since M5-6c; forced colors stays advisory.
//  - prefers-reduced-motion: reduce. Every element's computed transition and animation must stop moving things (WCAG 2.3.3); an
//    infinite animation (a spinner, a pulse) or a movement transition that still runs is a finding.
//  - forced-colors: active (Chromium only; WebKit cannot emulate it). The focus indicator of each Tab stop must be an outline or a border,
//    because forced colors drop box-shadow; axe runs again; and a screenshot per state goes to audit-results/ for the owner to look at
//    (review images, never baselines).

test.describe('audit media: reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  for (const journey of journeys) {
    test.describe(journey.name, () => {
      test.use({ firstRun: journey.firstRun ?? false });
      test(`reduced motion: ${journey.name}`, async ({ page, problems }, testInfo) => {
        void problems;
        await journey.run({
          page,
          home: new DashboardPage(page),
          visit: async (route, state, exclude = []) => {
            await page.waitForLoadState('networkidle').catch(() => undefined);
            record(testInfo, route, state, 'reduced-motion', reducedMotionFindings(await collectMotion(page, exclude)));
          },
        });
      });
    });
  }
});

test.describe('audit media: forced colors', () => {
  test.setTimeout(90_000); // many states per journey, each with axe, a Tab walk and a screenshot
  test.use({ forcedColors: 'active' });
  test.skip(({ browserName }) => browserName !== 'chromium', 'forced colors can be emulated in Chromium only');
  for (const journey of journeys) {
    test.describe(journey.name, () => {
      test.use({ firstRun: journey.firstRun ?? false });
      test(`forced colors: ${journey.name}`, async ({ page, problems }, testInfo) => {
        void problems;
        await journey.run({
          page,
          home: new DashboardPage(page),
          visit: async (route, state, exclude = []) => {
            await page.waitForLoadState('networkidle').catch(() => undefined);
            record(testInfo, route, state, 'forced-colors-axe', await collectAxeAuditFindings(page, exclude));
            // Focus moves, so this runs last; the dialog (if any) keeps focus inside, so the stops are the sheet's own.
            record(testInfo, route, state, 'forced-colors-focus', focusIndicatorFindings(await collectFocusIndicators(page)));
            const dir = join(process.cwd(), 'audit-results', testInfo.project.name, 'screenshots');
            mkdirSync(dir, { recursive: true });
            const name = `${route.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'root'}--${state}.png`;
            await page.screenshot({ path: join(dir, name), fullPage: false });
          },
        });
      });
    });
  }
});
