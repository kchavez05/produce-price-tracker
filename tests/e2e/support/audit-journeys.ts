import type { Locator, Page } from '@playwright/test';
import { DashboardPage } from '../pages/DashboardPage';
import { expect } from './fixtures';
import { clearUnreachable, recordUnreachable } from './audit';

// v2.0 M5-1a/1b: the screens and states the audit visits, defined once. A journey opens states in order, as a user would, and
// calls `visit` on each; the spec decides what is measured (layout in audit.spec.ts, axe in audit-axe.spec.ts, motion and forced
// colors in audit-media.spec.ts). Every sheet reachable without signing in is visited too. The delete-account sheet needs a
// signed-in session and the Sync status row is inert for a guest, so neither is reachable keyless.

export interface AuditContext {
  page: Page;
  home: DashboardPage;
  /** Measure the state the page is in now. `exclude` leaves out third-party markup (Swagger UI). */
  visit(route: string, state: string, exclude?: string[]): Promise<void>;
}

export interface Journey {
  name: string;
  /** Start on a device that has never been set up (the welcome setup). */
  firstRun?: boolean;
  run(ctx: AuditContext): Promise<void>;
}

const SWAGGER_UI = '.swagger-ui';

/** Open a sheet from `trigger`, visit it, close it with Escape. A trigger that cannot be clicked is recorded (and fails the test), not thrown, so the journey goes on. */
async function visitSheet(ctx: AuditContext, route: string, name: string, trigger: Locator): Promise<void> {
  clearUnreachable(route, `sheet-${name}`);
  try {
    await trigger.click({ timeout: 5_000 });
    await expect(ctx.page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });
  } catch (error) {
    recordUnreachable(route, `sheet-${name}`, `sheet "${name}" trigger`, error);
    return;
  }
  await ctx.visit(route, `sheet-${name}`);
  await ctx.page.keyboard.press('Escape');
  await expect(ctx.page.getByRole('dialog')).toBeHidden({ timeout: 5_000 }).catch(() => undefined);
}

/** Open a Shop view. At a width or height where the link cannot be clicked, record that as a finding and go on. */
async function openView(ctx: AuditContext, view: 'Trip' | 'Radar'): Promise<boolean> {
  const { home } = ctx;
  clearUnreachable('/shop', view.toLowerCase());
  try {
    if (!(await home.tab(view).isVisible())) await home.tab('Shop').click({ timeout: 5_000 });
    await home.tab(view).click({ timeout: 5_000 });
    return true;
  } catch (error) {
    recordUnreachable('/shop', view.toLowerCase(), `link "${view}"`, error);
    return false;
  }
}

export const journeys: Journey[] = [
  {
    name: 'shop',
    async run(ctx) {
      const { page, home } = ctx;
      await home.goto();
      await expect(home.heading).toBeVisible();
      await ctx.visit('/shop', 'deals');
      await visitSheet(ctx, '/shop', 'filters', page.getByRole('button', { name: /^Filters/ }));
      await visitSheet(ctx, '/shop', 'price-data', page.getByRole('button', { name: 'Details', exact: true }));
      const deal = page.locator('a[href^="/shop/deal/"]').first();
      clearUnreachable('/shop/deal/[id]', 'detail');
      if ((await deal.count()) > 0) {
        try {
          await deal.click({ timeout: 10_000 });
          await expect.poll(() => home.pathname, { timeout: 10_000 }).toMatch(/^\/shop\/deal\//);
          await ctx.visit('/shop/deal/[id]', 'detail');
        } catch (error) {
          recordUnreachable('/shop/deal/[id]', 'detail', 'link to a deal', error);
        }
      } else {
        recordUnreachable('/shop/deal/[id]', 'detail', 'link to a deal', 'no link to a deal detail found on the deals view');
      }
      if (await openView(ctx, 'Trip')) await ctx.visit('/shop', 'trip');
      if (await openView(ctx, 'Radar')) {
        await ctx.visit('/shop', 'radar');
        // The Radar renders this row twice (inline below 1024 px, in the pane from 1024 px); only one is visible at a time.
        const usda = page.getByText('USDA movers and data status').filter({ visible: true }).first().locator('..').getByRole('button', { name: 'Details' });
        await visitSheet(ctx, '/shop', 'usda', usda);
      }
    },
  },
  {
    name: 'pantry',
    async run(ctx) {
      const { page, home } = ctx;
      await home.goto();
      await home.openPantry();
      await ctx.visit('/pantry', 'empty');
      await page.getByPlaceholder('Try lentils, garlic, or rice').fill('olive');
      await page.getByRole('button', { name: 'Add Olive oil' }).click();
      await expect(page.getByText('Olive oil marked Yes.')).toBeVisible();
      await ctx.visit('/pantry', 'with-item');
      await page.getByRole('link', { name: 'Olive oil' }).click();
      await expect.poll(() => home.pathname).toMatch(/^\/pantry\/item\//);
      await ctx.visit('/pantry/item/[id]', 'detail');
    },
  },
  {
    name: 'plan',
    async run(ctx) {
      const { page, home } = ctx;
      await home.goto();
      await home.tab('Plan').click();
      await expect(home.planHeading).toBeVisible();
      await ctx.visit('/plan', 'plan');
      await visitSheet(ctx, '/plan', 'preferences', page.getByRole('button', { name: /Edit preferences/ }));
      await page.getByRole('link', { name: /^View dish/ }).first().click();
      await expect.poll(() => home.pathname).toMatch(/^\/plan\/dish\//);
      await ctx.visit('/plan/dish/[id]', 'detail');
    },
  },
  {
    name: 'settings',
    async run(ctx) {
      const { page, home } = ctx;
      await home.goto();
      await home.openSettings();
      await ctx.visit('/settings', 'settings');
      await visitSheet(ctx, '/settings', 'location', page.getByRole('button', { name: /^Location/ }));
      await visitSheet(ctx, '/settings', 'my-stores', page.getByRole('button', { name: /^My Stores/ }));
      await visitSheet(ctx, '/settings', 'weekly-digest', page.getByRole('button', { name: /^Weekly Digest/ }));
      await visitSheet(ctx, '/settings', 'sign-in', page.getByRole('region', { name: 'Your account' }).getByRole('button', { name: 'Sign In', exact: true }));
    },
  },
  {
    name: 'welcome',
    firstRun: true,
    async run(ctx) {
      const { page } = ctx;
      await page.goto('/');
      await expect.poll(() => new URL(page.url()).pathname).toBe('/welcome');
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await ctx.visit('/welcome', 'welcome');
    },
  },
  ...[
    { path: '/privacy', exclude: [] as string[] },
    { path: '/terms', exclude: [] as string[] },
    { path: '/data', exclude: [] as string[] },
    // Swagger UI is third-party and renders in stages: only the page chrome we write is measured, as in the axe checks.
    { path: '/docs', exclude: [SWAGGER_UI] },
  ].map(({ path, exclude }): Journey => ({
    name: `static ${path}`,
    async run(ctx) {
      const response = await ctx.page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(ctx.page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await ctx.visit(path, 'page', exclude);
    },
  })),
];
