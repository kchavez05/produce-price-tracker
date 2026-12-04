import { DashboardPage } from './pages/DashboardPage';
import { expect, test } from './support/fixtures';

// v2.0 M5-5b (#871): the Shop on narrow phones. The view nav (Deals, Trip, Radar) needs about 221 px, and the Filters button sits
// beside it. Below about 366 px the nav used to spill under the button (Radar could not be tapped at 320), and the location line was
// cut off with an ellipsis. Now the row wraps (Filters drops under the nav) and the line wraps. From 375 px nothing changes: nav and
// Filters stay on one row. The 320 and 360 widths are below any supported phone and are an emulation check (WCAG 1.4.10 reflow).

const NARROW = [320, 360];
const WIDE_ENOUGH = [375, 390];

// One page load per width, and only in the two Tier 2 projects: the layout does not depend on the device, and every extra page load
// counts against the server's API rate limit (a first version ran in all eight Tier 3 projects and pushed two shards into 429s).
for (const width of [...NARROW, ...WIDE_ENOUGH]) {
  test.describe(`shop at ${width} px`, () => {
    test.use({ viewport: { width, height: 700 } });

    test('view links can be tapped, the line is not cut off, nothing scrolls sideways, and Filters sits where it should', async ({ page, problems }, testInfo) => {
      test.skip(!['iphone-webkit', 'ipad-webkit'].includes(testInfo.project.name), 'layout check: the two Tier 2 projects are enough');
      void problems;
      const home = new DashboardPage(page);
      await home.goto();
      await expect(home.heading).toBeVisible();

      // A trial click runs Playwright's actionability checks, including that the link receives the pointer event (nothing on top).
      for (const view of ['Deals', 'Trip', 'Radar'] as const) await home.tab(view).click({ trial: true, timeout: 3_000 });

      const location = page.locator('section[aria-label="Prices"] p').first();
      const { scrollWidth, clientWidth } = await location.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
      expect(scrollWidth, 'the location line is wider than its box, so it is cut off').toBeLessThanOrEqual(clientWidth + 1);

      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);

      const nav = await page.getByRole('navigation', { name: 'Shop views' }).boundingBox();
      const filters = await page.getByRole('button', { name: /^Filters/ }).boundingBox();
      expect(nav).not.toBeNull();
      expect(filters).not.toBeNull();
      if (NARROW.includes(width)) {
        expect(filters!.y, 'Filters starts below the nav').toBeGreaterThanOrEqual(nav!.y + nav!.height - 1);
      } else {
        expect(filters!.y, 'Filters is on the nav row').toBeLessThan(nav!.y + nav!.height);
        expect(filters!.x, 'Filters is to the right of the nav').toBeGreaterThanOrEqual(nav!.x + nav!.width - 1);
      }
    });
  });
}
