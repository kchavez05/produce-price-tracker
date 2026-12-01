import type { Page } from '@playwright/test';
import { DashboardPage } from './pages/DashboardPage';
import {
  applyTextSpacing, collectClippedFindings, collectHorizontalScroll, collectTargetFindings, collectViewportFindings, record,
} from './support/audit';
import { TEXT_SPACING_CSS } from './support/audit-rules';
import { expect, test } from './support/fixtures';

// v2.0 M5-1a audit harness, part 1 (advisory). One pass over every redesigned screen and its detail states at the audit widths
// (599, 600, 756, 810, 1023, 1024, 1080, the short 844x390 and the 320 reflow width; see the audit-* projects in playwright.config.ts).
// For each state it records, without failing: horizontal page scroll (and so the 320 px reflow, WCAG 1.4.10), content clipped by
// overflow:hidden, and touch targets under 44 px. At 320 and 600 it repeats the clipping and scroll checks with the WCAG 1.4.12
// text spacing override. The zoom guard (WCAG 1.4.4) is checked once per project. Findings go to audit-results/ and become issues
// sorted by the severity policy (M5 plan decision 18); nothing blocks until M5-6.

const SPACING_PROJECTS = new Set(['audit-320', 'audit-600']);
const SWAGGER_UI = '.swagger-ui';

async function audit(page: Page, project: string, route: string, state: string, exclude: string[] = []): Promise<void> {
  const info = test.info();
  await page.waitForLoadState('networkidle').catch(() => undefined);
  record(info, route, state, 'horizontal-scroll', await collectHorizontalScroll(page));
  record(info, route, state, 'target-size', await collectTargetFindings(page, exclude));
  record(info, route, state, 'clipped-content', await collectClippedFindings(page, exclude));
  if (SPACING_PROJECTS.has(project)) {
    await applyTextSpacing(page, TEXT_SPACING_CSS);
    record(info, route, state, 'text-spacing-scroll', await collectHorizontalScroll(page));
    record(info, route, state, 'text-spacing-clipped', await collectClippedFindings(page, exclude));
  }
}

/** The first line of a Playwright click failure plus the reason it gave (an element in the way, outside the viewport). */
function describeClickFailure(error: unknown): string {
  const lines = String(error instanceof Error ? error.message : error).replace(/\u001b\[[0-9;]*m/g, '').split('\n').map((line) => line.trim());
  const reason = lines.find((line) => /intercepts pointer events|outside of the viewport|not visible|not stable/.test(line));
  return [lines[0], reason].filter(Boolean).join(' — ');
}

/** Open a Shop view. At a width or height where the link cannot be clicked, record that as a finding instead of failing. */
async function openView(page: Page, home: DashboardPage, view: 'Trip' | 'Radar', route: string): Promise<boolean> {
  try {
    if (!(await home.tab(view).isVisible())) await home.tab('Shop').click({ timeout: 5_000 });
    await home.tab(view).click({ timeout: 5_000 });
    return true;
  } catch (error) {
    record(test.info(), route, view.toLowerCase(), 'unreachable', [
      { rule: 'unreachable', target: `link "${view}"`, detail: describeClickFailure(error) },
    ]);
    return false;
  }
}

test.describe('audit: shop', () => {
  test('viewport allows zoom', async ({ page, problems }, testInfo) => {
    void problems;
    const home = new DashboardPage(page);
    await home.goto();
    record(testInfo, '/shop', 'viewport', 'viewport-zoom', await collectViewportFindings(page));
  });

  test('deals, deal detail', async ({ page, problems }, testInfo) => {
    void problems;
    const home = new DashboardPage(page);
    await home.goto();
    await expect(home.heading).toBeVisible();
    await audit(page, testInfo.project.name, '/shop', 'deals');
    const deal = page.locator('a[href^="/shop/deal/"]').first();
    if ((await deal.count()) === 0) {
      testInfo.annotations.push({ type: 'audit:skipped', description: 'no link to a deal detail found on the deals view' });
      return;
    }
    await deal.click();
    await expect.poll(() => home.pathname).toMatch(/^\/shop\/deal\//);
    await audit(page, testInfo.project.name, '/shop/deal/[id]', 'detail');
  });

  test('trip and radar', async ({ page, problems }, testInfo) => {
    void problems;
    const home = new DashboardPage(page);
    await home.goto();
    if (await openView(page, home, 'Trip', '/shop')) await audit(page, testInfo.project.name, '/shop', 'trip');
    if (await openView(page, home, 'Radar', '/shop')) await audit(page, testInfo.project.name, '/shop', 'radar');
  });
});

test.describe('audit: pantry', () => {
  test('pantry with an item, ingredient detail', async ({ page, problems }, testInfo) => {
    void problems;
    const home = new DashboardPage(page);
    await home.goto();
    await home.openPantry();
    await audit(page, testInfo.project.name, '/pantry', 'empty');
    await page.getByPlaceholder('Try lentils, garlic, or rice').fill('olive');
    await page.getByRole('button', { name: 'Add Olive oil' }).click();
    await expect(page.getByText('Olive oil marked Yes.')).toBeVisible();
    await audit(page, testInfo.project.name, '/pantry', 'with-item');
    await page.getByRole('link', { name: 'Olive oil' }).click();
    await expect.poll(() => home.pathname).toMatch(/^\/pantry\/item\//);
    await audit(page, testInfo.project.name, '/pantry/item/[id]', 'detail');
  });
});

test.describe('audit: plan', () => {
  test('plan, dish detail', async ({ page, problems }, testInfo) => {
    void problems;
    const home = new DashboardPage(page);
    await home.goto();
    await home.tab('Plan').click();
    await expect(home.planHeading).toBeVisible();
    await audit(page, testInfo.project.name, '/plan', 'plan');
    await page.getByRole('link', { name: /^View dish/ }).first().click();
    await expect.poll(() => home.pathname).toMatch(/^\/plan\/dish\//);
    await audit(page, testInfo.project.name, '/plan/dish/[id]', 'detail');
  });
});

test.describe('audit: settings', () => {
  test('settings', async ({ page, problems }, testInfo) => {
    void problems;
    const home = new DashboardPage(page);
    await home.goto();
    await home.openSettings();
    await audit(page, testInfo.project.name, '/settings', 'settings');
  });
});

test.describe('audit: welcome', () => {
  test.use({ firstRun: true });
  test('first-run setup', async ({ page, problems }, testInfo) => {
    void problems;
    await page.goto('/');
    await expect.poll(() => new URL(page.url()).pathname).toBe('/welcome');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await audit(page, testInfo.project.name, '/welcome', 'welcome');
  });
});

test.describe('audit: static pages', () => {
  for (const { path, exclude } of [
    { path: '/privacy', exclude: [] },
    { path: '/terms', exclude: [] },
    { path: '/data', exclude: [] },
    // Swagger UI is third-party and renders in stages: only the page chrome we write is measured, as in the axe checks.
    { path: '/docs', exclude: [SWAGGER_UI] },
  ]) {
    test(`${path}`, async ({ page, problems }, testInfo) => {
      void problems;
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await audit(page, testInfo.project.name, path, 'page', exclude);
    });
  }
});
