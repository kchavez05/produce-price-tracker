import type { Page } from '@playwright/test';
import { DashboardPage } from './pages/DashboardPage';
import { collectAxeAuditFindings, record } from './support/audit';
import { journeys } from './support/audit-journeys';
import { test } from './support/fixtures';

// v2.0 M5-1b audit harness, part 2a (blocking since M5-6c): axe over every journey state and sheet, in the light and the dark theme, at every impact
// (not only serious and critical) with the WCAG 2.2 AA tag set added (axe-core 4.14.1 has wcag22aa; its one rule is target-size at 24 px).
// The Tier 2 journeys check the same tags and impacts on their screens. The theme is switched through the system color scheme, as a device does.

const SCHEMES = ['light', 'dark'] as const;

async function setScheme(page: Page, scheme: (typeof SCHEMES)[number]): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme });
  await page.waitForFunction((expected) => document.documentElement.getAttribute('data-theme') === expected, scheme);
}

test.setTimeout(90_000); // many states per journey, each scanned in two themes

for (const journey of journeys) {
  test.describe(`audit axe: ${journey.name}`, () => {
    test.use({ firstRun: journey.firstRun ?? false });
    test(journey.name, async ({ page, problems }, testInfo) => {
      void problems;
      await journey.run({
        page,
        home: new DashboardPage(page),
        visit: async (route, state, exclude = []) => {
          await page.waitForLoadState('networkidle').catch(() => undefined);
          for (const scheme of SCHEMES) {
            await setScheme(page, scheme);
            record(testInfo, route, state, `axe-${scheme}`, await collectAxeAuditFindings(page, exclude));
          }
          await setScheme(page, 'light');
        },
      });
    });
  });
}
