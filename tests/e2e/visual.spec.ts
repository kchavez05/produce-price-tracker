import type { Locator, Page } from '@playwright/test';
import { DashboardPage } from './pages/DashboardPage';
import { expect, test } from './support/fixtures';

// Visual snapshots (M2 item 4, spec section 6; extended in M5-4) at iPhone portrait, iPad portrait and iPad landscape. Light
// theme, plus the Shop and the design guide in dark.
// Baselines are generated only by CI (ubuntu-latest), never accepted from a developer machine:
// see the "Visual Baselines" workflow. The server clock is pinned; request timestamps are masked.
//
// Most screens are reached inside a journey, by moving around the app, rather than with a page load each: every load costs the
// server a /api/sync request, and the three projects run against one server with a limit of 60 a minute. Snapshots are soft
// assertions, so one difference does not hide the ones after it in the same journey.
//
// Not covered, on purpose: the signed-in AI Chef states (the tests run without an account), the Price data, USDA and Weekly
// Digest sheets (data dates and generated text), and /docs and /api-docs (third-party Swagger markup, with the API version).

/**
 * Text that changes on every request or refresh, never with the layout: server timestamps with
 * seconds and data-source periods. Date-driven content (planning cycle, history windows, the
 * explorer's date range, the weekly plan) is not masked, because the visual server's clock is pinned
 * (see playwright.config.ts), so it is the same whenever CI runs.
 */
const DYNAMIC_TEXT = /Planning cycle|Refresh attempted|Page generated|USDA source|week ending|updated|Updated|\bago\b/;

function dynamicRegions(page: Page): Locator[] {
  // An empty date input shows the browser's own date as its placeholder, which the server's pinned clock does not reach.
  return [page.locator('p, span, time, td, dd').filter({ hasText: DYNAMIC_TEXT }), page.locator('input[type="date"]:not([value]), input[type="date"][value=""]')];
}

async function snapshot(page: Page, name: string): Promise<void> {
  await expect.soft(page).toHaveScreenshot(`${name}.png`, { mask: dynamicRegions(page), maskColor: '#9ca3af' });
}

/**
 * Open a sheet from its trigger, snapshot it, and close it again. The image is the sheet itself: masks are painted over the
 * whole page whatever is on top, so a masked line behind the sheet would hide part of it.
 */
async function snapshotSheet(page: Page, trigger: Locator, title: string, name: string): Promise<void> {
  await trigger.click();
  const sheet = page.getByRole('dialog', { name: title });
  await expect(sheet).toBeVisible();
  await expect.soft(sheet).toHaveScreenshot(`${name}.png`);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
}

test.describe('visual: dashboard', () => {
  test('shop: deals, filters, a deal, the trip and the radar', async ({ page, problems }) => {
    void problems;
    const home = new DashboardPage(page);
    await home.goto();
    await expect(home.heading).toBeVisible();
    await snapshot(page, 'shop-home');
    await snapshotSheet(page, page.getByRole('button', { name: /^Filters/ }), 'Filters', 'sheet-filters');

    await page.locator('a[href^="/shop/deal/"]').first().click();
    await expect.poll(() => home.pathname).toMatch(/^\/shop\/deal\//);
    await expect(page.getByRole('heading', { level: 2 }).filter({ visible: true }).first()).toBeVisible();
    await snapshot(page, 'deal-detail');

    await home.openShopView('Trip');
    await expect(page.getByRole('heading', { level: 2, name: 'Best plan' })).toBeVisible();
    await snapshot(page, 'shop-trip');
    await home.openShopView('Radar');
    await expect(page.getByRole('heading', { level: 2, name: 'Stock-Up Alerts' })).toBeVisible();
    await snapshot(page, 'shop-radar');
  });

  test('shop home, dark', async ({ page, problems }) => {
    void problems;
    await page.emulateMedia({ colorScheme: 'dark' });
    const home = new DashboardPage(page);
    await home.goto();
    await expect(home.heading).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await snapshot(page, 'shop-home-dark');
  });

  test('pantry empty and with items', async ({ page, problems }) => {
    void problems;
    const home = new DashboardPage(page);
    await home.goto();
    await home.openPantry();
    await expect(page.getByText(/Saved on this device/)).toBeVisible();
    await snapshot(page, 'pantry-empty');

    for (const [query, label] of [['olive', 'Add Olive oil'], ['salt', 'Add Salt']] as const) {
      await page.getByPlaceholder('Try lentils, garlic, or rice').fill(query);
      await page.getByRole('button', { name: label }).click();
    }
    await expect.poll(() => home.pantryCount()).toBe(2);
    await snapshot(page, 'pantry-with-items');

    await page.getByRole('link', { name: 'Olive oil' }).click();
    await expect.poll(() => home.pathname).toMatch(/^\/pantry\/item\//);
    await expect(page.getByRole('heading', { name: 'Olive oil' }).filter({ visible: true }).first()).toBeVisible();
    await snapshot(page, 'ingredient-detail');
  });

  test('meal plan: the plan, preferences, a dish and the AI card', async ({ page, problems }) => {
    void problems;
    const home = new DashboardPage(page);
    await home.goto();
    await home.tab('Plan').click();
    await expect(page.getByRole('heading', { level: 2, name: /Your 3-Dish Weekend Meal Prep Plan/ })).toBeVisible();
    await snapshot(page, 'meal-plan');
    await snapshotSheet(page, page.getByRole('button', { name: /Edit preferences/ }), 'Preferences', 'sheet-preferences');

    await page.getByRole('link', { name: /^View dish/ }).first().click();
    await expect.poll(() => home.pathname).toMatch(/^\/plan\/dish\//);
    await expect(page.getByRole('region', { name: 'Dish detail' }).getByRole('heading').first()).toBeVisible();
    await snapshot(page, 'dish-detail');

    // The AI Chef card as a guest sees it. It sits below the fold, so the card itself is the image. Back through the tab: below
    // 1024 px the open dish has its own "Plan" back link as well.
    await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Plan', exact: true }).click();
    await expect.poll(() => home.pathname).toBe('/plan');
    const card = page.getByRole('region', { name: 'AI meal plan' });
    await expect(card.getByRole('button', { name: 'Sign in to use' })).toBeVisible();
    // Centered first: left at the bottom edge, the card would sit under the fixed tab bar on a phone.
    await card.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    await expect.soft(card).toHaveScreenshot('ai-chef-signed-out.png');
  });

  test('settings: the page, location and stores', async ({ page, problems }) => {
    void problems;
    const home = new DashboardPage(page);
    await home.goto();
    await home.openSettings();
    await snapshot(page, 'settings');
    await snapshotSheet(page, home.locationRow, 'Location', 'sheet-location');
    await snapshotSheet(page, page.getByRole('button', { name: /^My Stores/ }), 'My Stores', 'sheet-my-stores');
  });

  test('account panel', async ({ page, problems }) => {
    void problems;
    const home = new DashboardPage(page);
    await home.goto();
    await home.openSettings();
    await home.signInButton.click();
    await expect(page.getByRole('heading', { name: 'Sign In to Sync Your Virtual Pantry & Preferences' })).toBeVisible();
    await snapshot(page, 'account-panel');
  });
});

test.describe('visual: data explorer', () => {
  test('explorer landing', async ({ page, problems }) => {
    void problems;
    await page.goto('/data');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    await snapshot(page, 'data-explorer');
  });
});

// The legal pages, first viewport only: long static text.
test.describe('visual: legal pages', () => {
  test('privacy and terms', async ({ page, problems }) => {
    void problems;
    for (const [path, name] of [['/privacy', 'privacy'], ['/terms', 'terms']] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      await snapshot(page, name);
    }
  });
});

// The design system's own page, in both themes (full page: it is long, and nothing on it depends on
// the clock or the data, so it is the most stable snapshot we have). Needs the E2E_DESIGN_GUIDE=1
// build. Intentional primitive or token changes re-baseline these.
test.describe('visual: design guide', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`design guide, ${scheme}`, async ({ page, problems }, testInfo) => {
      test.skip(testInfo.project.name === 'visual-ipad-landscape', 'long full-page images that add little at a third width');
      void problems;
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('/design');
      await expect(page.getByRole('heading', { level: 1, name: 'Design System' })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-ds', '');
      await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
      await expect(page).toHaveScreenshot(`design-guide-${scheme}.png`, { fullPage: true });
    });
  }
});

// The first-run setup on a device that has never been set up (M4-2b; every other test starts set up, see fixtures).
test.describe('visual: welcome setup', () => {
  test.use({ firstRun: true });
  test('both steps', async ({ page, problems }) => {
    void problems;
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Where Do You Shop?' })).toBeVisible();
    await snapshot(page, 'welcome-step-1');
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Any Food Preferences?' })).toBeVisible();
    await snapshot(page, 'welcome-step-2');
  });
});
