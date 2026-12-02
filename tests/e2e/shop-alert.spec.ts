import type { Route } from '@playwright/test';
import type { DashboardPayload, ScoredCommodity } from '../../src/types/domain';
import { DashboardPage } from './pages/DashboardPage';
import { expect, test } from './support/fixtures';

// The Stock-Up Alert on the Shop (#879). Browser runs render the curated weekly baseline with no live circular fetch, and
// whether that data carries an alert is not something a test should depend on. So this spec adds one to the real
// /api/dashboard response after a ZIP change (the first page is rendered on the server, so only refetches can be changed).

const DISCOUNT = 55;

function withAlert(payload: DashboardPayload): { payload: DashboardPayload; alert: ScoredCommodity } {
  const base = payload.commodities[0];
  const alert: ScoredCommodity = {
    ...base,
    isSplurgeAlert: true,
    discountVsRegularPct: DISCOUNT,
    arbitragePrompt: {
      eligible: true, label: 'Buy 2: Prep 1, Freeze 1', recommendedFreezeQty: 1,
      unit: base.ingredient.standardUnit === 'doz' ? 'doz' : 'lb', freezeCostBasis: 4, futureWeekSavings: 3.5,
    },
  };
  return { payload: { ...payload, splurgeAlerts: [alert] }, alert };
}

test('a Stock-Up Alert shows its card, with 44 px actions, and pins from it', async ({ page, problems }, testInfo) => {
  test.skip(!['iphone-webkit', 'ipad-webkit'].includes(testInfo.project.name), 'data behavior and target size: the two Tier 2 projects are enough');
  void problems;
  const home = new DashboardPage(page);
  await home.goto();

  let injected: ScoredCommodity | undefined;
  const requested: string[] = [];
  await page.route('**/api/dashboard?*', async (route: Route) => {
    requested.push(route.request().url());
    const response = await route.fetch();
    const result = withAlert(await response.json() as DashboardPayload);
    injected = result.alert;
    await route.fulfill({ response, json: result.payload });
  });

  await home.openSettings();
  await home.locationRow.click();
  await page.getByRole('button', { name: 'Denver, CO (80202)' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Location' })).toBeHidden();
  await expect(page.getByText('Denver, CO 80202')).toBeVisible();
  await home.tab('Shop').click();

  const card = page.getByRole('region', { name: 'Stock-Up Alert' });
  await expect(card).toBeVisible();
  const { ingredient } = injected!;
  await expect(card).toContainText(`Deepest stock-up deal: ${ingredient.name}`);
  await expect(card).toContainText(`-${DISCOUNT}% off`);

  const pin = card.getByRole('button', { name: 'Pin to Prep' });
  const stockUp = card.getByRole('button', { name: 'Buy 2: Prep 1, Freeze 1 (Save $3.50)' });
  for (const button of [pin, stockUp]) {
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height, 'target height').toBeGreaterThanOrEqual(44);
    expect(box!.width, 'target width').toBeGreaterThanOrEqual(44);
  }

  const before = requested.length;
  await pin.click();
  await expect(card.getByRole('button', { name: 'Pinned' })).toBeVisible();
  // The pin is the app's own, not only the card's: the next dashboard request carries it.
  await expect.poll(() => requested.slice(before).some((url) => decodeURIComponent(url).includes(ingredient.id))).toBe(true);
  // Let a response that is still being rewritten finish, so the handler does not outlive the page.
  await page.unrouteAll({ behavior: 'wait' });
});
