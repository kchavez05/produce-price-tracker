import { expect, test } from '@playwright/test';

// v2.0 M5-5d (#872): /data used to jump when its data arrived. A one-line "Loading" status was replaced by the 97 px "Demonstration"
// notice, pushing the chart heading and card down 81 px (CLS 0.286, limit 0.1). Layout shift is a Chromium API (WebKit does not report
// it), so this runs in the iPhone Chromium project only, one page load, Tier 3. It uses the plain Playwright test, not the shared
// fixtures: they stub the clock and routes, which changes when the data arrives and hides the shift (as the perf spec found).

test.describe('data explorer layout shift', { tag: '@tier3' }, () => {
  // A tall screen puts the page's fine print inside the viewport while the data loads, which is where its shift shows.
  test.use({ viewport: { width: 390, height: 1100 } });

  test('the page does not move when its data arrives', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone-chromium', 'layout-shift is reported by Chromium only; one project is enough');
    await page.addInitScript(() => {
      const w = window as unknown as { __shift: number };
      w.__shift = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as Array<{ value: number; hadRecentInput: boolean }>) if (!e.hadRecentInput) w.__shift += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    // Hold the data back so the loading state is always painted before the answer arrives (a fast local server can win the race and hide the shift).
    await page.route('**/api/data/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 800));
      await route.continue();
    });
    await page.goto('/data');
    await expect(page.getByText('Deterministic example store prices.').first()).toBeVisible();
    await expect(page.getByRole('button', { name: /View underlying rows/ })).toBeVisible();
    await page.waitForTimeout(1_000);
    const shift = await page.evaluate(() => (window as unknown as { __shift: number }).__shift);
    expect(shift, 'cumulative layout shift on /data').toBeLessThanOrEqual(0.01);
  });
});
