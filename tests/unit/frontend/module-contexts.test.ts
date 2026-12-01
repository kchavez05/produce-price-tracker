// @vitest-environment jsdom
// Tests that the Shop, Plan, Shell and Pantry components render on their own from the AppProvider contexts, with no props and no dashboard
// shell around them (v2.0 M3 Phases B.2a to B.2d, #701). The goldens pin that the shell's markup is unchanged; these pin the
// new contract: each component reads its state and calls its actions through the context hooks.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import {
  aliceSync, createDashboardHarness, keylessPayload, type DashboardHarness, type FetchHandler,
} from 'tests/helpers/dashboard-harness';
import AppProvider from '@/modules/shell/AppProvider';
import { TestRouter } from 'tests/helpers/app-under-test';
import {
  useAccountContext, useDashboardContext, useLocationContext, usePlanContext, usePreferencesContext, useShellContext,
  useShopContext,
} from '@/modules/shell/app-context';
import BoardAlerts from '@/modules/shop/BoardAlerts';
import BoardControls from '@/modules/shop/BoardControls';
import BoardLeaderboard, { DEALS_PAGE_SIZE } from '@/modules/shop/BoardLeaderboard';
import RadarSection from '@/modules/shop/RadarSection';
import TripSection from '@/modules/shop/TripSection';
import PlanBlueprints from '@/modules/plan/PlanBlueprints';
import PlanDishes from '@/modules/plan/PlanDishes';
import PlanHeader from '@/modules/plan/PlanHeader';
import PantryDrawer from '@/modules/pantry/PantryDrawer';
import SignInHost from '@/modules/shell/SignInHost';
import FreshnessDetails from '@/modules/shop/FreshnessDetails';
import HeaderPrimary, { describeSync } from '@/modules/shell/HeaderPrimary';
import { BottomNavigation, SideNavigation } from '@/modules/shell/PrimaryNavigation';
import ShopViewNav from '@/modules/shop/ShopViewNav';
import ShopFilters from '@/modules/shop/ShopFilters';
import { DigestSheet, LocationSheet, StoresSheet } from '@/modules/settings/ShoppingSheets';
import { ALL_STORE_CHAINS, resolveStoreBanner } from '@/data/store-registry';
import type { UserSyncPayload, WeeklySyncCronResult } from '@/types/domain';

// Other tests leave portal sheets behind, so look for the sign-in sheet by its titles, not for "the" dialog.
const signInText = () => [...document.querySelectorAll('[role="dialog"]')].map((d) => d.textContent ?? '').filter((t) => t.includes('Sign In to Sync') || t.includes('Sign in to access AI')).join('');
const payload = keylessPayload();
let harness: DashboardHarness | undefined;
let onFetch: FetchHandler | undefined;
let sync: UserSyncPayload | undefined;
let accountId: string | null = null;
/** Every path the in-memory router was asked to open, in order. */
let pushes: string[] = [];
afterEach(async () => { await harness?.teardown(); harness = undefined; onFetch = undefined; sync = undefined; accountId = null; pushes = []; vi.restoreAllMocks(); });

interface Seen {
  dashboard: ReturnType<typeof useDashboardContext>;
  preferences: ReturnType<typeof usePreferencesContext>;
  shop: ReturnType<typeof useShopContext>;
  shell: ReturnType<typeof useShellContext>;
  plan: ReturnType<typeof usePlanContext>;
  account: ReturnType<typeof useAccountContext>;
  location: ReturnType<typeof useLocationContext>;
}
let seen: Seen;
function Probe() {
  seen = { dashboard: useDashboardContext(), preferences: usePreferencesContext(), shop: useShopContext(), shell: useShellContext(), plan: usePlanContext(), account: useAccountContext(), location: useLocationContext() };
  return null;
}

/** Render only the given module components inside the provider (plus the context probe), with no shell. */
async function mountModules(...components: Array<() => ReturnType<typeof createElement>>) {
  harness = await createDashboardHarness({ payload, onFetch, sync });
  await act(async () => {
    harness!.root.render(createElement(TestRouter, { onPush: (path) => pushes.push(path) }, createElement(AppProvider, { initialData: payload, initialAccountId: accountId },
      createElement(Probe), ...components.map((component, index) => createElement('div', { key: index, 'data-module': index }, component())))));
    await harness!.settle();
  });
  return harness;
}
const buttons = (h: DashboardHarness) => [...h.container.querySelectorAll('button')];
/** Links (the tab strip, the header Pantry link and the plan header's shopping-list link) are <a href> since B.3c. */
const links = (h: DashboardHarness) => [...h.container.querySelectorAll('a')];
const clickLink = (h: DashboardHarness, find: (a: HTMLAnchorElement) => boolean) =>
  act(async () => { links(h).find(find)!.click(); await h.settle(); });
const text = (h: DashboardHarness) => h.container.textContent ?? '';

describe('Shop components on the contexts, without the shell', () => {
  it('BoardControls reads and writes the Shop context', async () => {
    const h = await mountModules(() => createElement(BoardControls));
    expect(seen.shop.categoryFilter).toBe('ALL');
    expect(buttons(h).find((b) => b.textContent === 'All')!.getAttribute('aria-pressed')).toBe('true');
    await act(async () => { buttons(h).find((b) => b.textContent === 'Produce')!.click(); await h.settle(); });
    expect(seen.shop.categoryFilter).toBe('PRODUCE');
    expect(buttons(h).find((b) => b.textContent === 'Produce')!.getAttribute('aria-pressed')).toBe('true');
    expect(buttons(h).find((b) => b.textContent === 'All')!.getAttribute('aria-pressed')).toBe('false');
    // The sort order is no longer here: it is in the Filters sheet (ShopFilters, tested below).
    expect(h.container.querySelector('select')).toBeNull();
  });

  it('BoardLeaderboard lists the dashboard context\'s commodities and pins through the Preferences context', async () => {
    const h = await mountModules(() => createElement(BoardLeaderboard));
    const pinButtons = () => buttons(h).filter((b) => /Pin to Prep/.test(b.textContent ?? ''));
    expect(pinButtons().length).toBe(Math.min(DEALS_PAGE_SIZE, seen.dashboard.filteredCommodities.length));
    expect(seen.preferences.pinnedIds).toEqual([]);
    await act(async () => { pinButtons()[0].click(); await h.settle(); });
    expect(seen.preferences.pinnedIds).toHaveLength(1);
    expect(text(h)).toContain('Pinned');
  });

  it('BoardLeaderboard opens the Pantry module for a grouped deal', async () => {
    const h = await mountModules(() => createElement(BoardLeaderboard));
    expect(seen.shell.module).toBe('shop');
    await act(async () => {
      buttons(h).find((b) => /^Have it$/.test(b.textContent ?? ''))!.click();
      await h.settle();
    });
    expect(seen.shell.module).toBe('pantry');
    expect(seen.shell.arbitrageToast).toContain('Choose the specific ingredient');
  });

  it('BoardAlerts shows the alerts and pins through the Preferences context', async () => {
    const [first, ...rest] = payload.commodities;
    const alertPayload = { ...payload, splurgeAlerts: [first], commodities: [first, ...rest] };
    harness = await createDashboardHarness({ payload: alertPayload });
    await act(async () => {
      harness!.root.render(createElement(TestRouter, null, createElement(AppProvider, { initialData: alertPayload, initialAccountId: null },
        createElement(Probe), createElement(BoardAlerts))));
      await harness!.settle();
    });
    expect(buttons(harness).some((b) => /Pin to Prep/.test(b.textContent ?? ''))).toBe(true);
    expect(text(harness)).not.toContain('Pinned');
    await act(async () => { buttons(harness!).find((b) => /Pin to Prep/.test(b.textContent ?? ''))!.click(); await harness!.settle(); });
    expect(seen.preferences.pinnedIds).toEqual([first.ingredient.id]);
    expect(text(harness)).toContain('Pinned');
  });

  it('RadarSection renders from the dashboard context and pins a swap through the Preferences context', async () => {
    const [first, second, ...rest] = payload.commodities;
    const peak = {
      ...second,
      cycleSignal: {
        status: 'CYCLE_PEAK_WAIT' as const, badgeLabel: 'Peak', sixWeekLow: 1, sixWeekHigh: 2, sixWeekMedian: 1.5, pctVsSixWeekLow: 40,
        substitutionSuggestion: {
          substituteIngredientId: first.ingredient.id, substituteName: 'Substitute Pick', substitutePrice: 1, substituteStore: 'KING_SOOPERS' as const,
          savingsPerUnit: 0.5, reason: 'Cheaper this week',
        },
      },
    };
    const radarPayload = { ...payload, commodities: [first, peak, ...rest], marketRadar: { ...payload.marketRadar, cyclePeakWaitList: [peak] } };
    harness = await createDashboardHarness({ payload: radarPayload });
    await act(async () => {
      harness!.root.render(createElement(TestRouter, null, createElement(AppProvider, { initialData: radarPayload, initialAccountId: null },
        createElement(Probe), createElement(RadarSection))));
      await harness!.settle();
    });
    expect(text(harness)).toContain('Stock-Up Alerts');
    expect(text(harness)).toContain('Cheaper this week');
    await act(async () => { buttons(harness!).find((b) => b.textContent === 'Pin swap')!.click(); await harness!.settle(); });
    expect(seen.preferences.pinnedIds).toEqual([first.ingredient.id]);
  });

  it('TripSection builds the shopping list from the dashboard context and toggles the Shop context', async () => {
    const h = await mountModules(() => createElement(TripSection));
    const toggles = () => [...h.container.querySelectorAll<HTMLInputElement>('input[type="checkbox"][id^="trip-"]')];
    expect(toggles().length).toBeGreaterThan(0);
    expect(seen.shop.checkedItems).toEqual({});
    await act(async () => { toggles()[0].click(); await h.settle(); });
    expect(Object.values(seen.shop.checkedItems)).toEqual([true]);
    expect(seen.dashboard.resolvedShoppingItems.length).toBeGreaterThan(0);
    await act(async () => { buttons(h).find((b) => /lowest 1-stop/.test(b.textContent ?? ''))!.click(); await h.settle(); });
    expect(seen.shop.tripMode).not.toBe('SPLIT');
    await act(async () => { buttons(h).find((b) => b.textContent === 'Preview Slip')!.click(); await h.settle(); });
    expect(seen.shop.showPrintSlipModal).toBe(true);
    expect(text(h)).toContain('Hide Slip');
  });

  it('TripSection marks availability through the Shell actions', async () => {
    const h = await mountModules(() => createElement(TripSection));
    const toggles = () => buttons(h).filter((b) => b.textContent === 'Have it' && b.hasAttribute('aria-pressed'));
    expect(toggles().length).toBeGreaterThan(0);
    for (let index = 0; index < 4; index += 1) await act(async () => { toggles()[index].click(); await h.settle(); });
    // Grouped deals explain themselves with a toast and open the Pantry module; they are never sent to the stock-up review.
    expect(seen.shell.arbitrageToast).toContain('Choose the specific ingredient');
    expect(seen.shell.module).toBe('pantry');
  });
});

describe('Plan components on the contexts, without the shell', () => {
  const titles = (h: DashboardHarness) => [...h.container.querySelectorAll('h3')].map((el) => el.textContent ?? '')
    .filter((title) => payload.allRankedDishes.some((dish) => dish.title === title));

  it('PlanHeader shows the dashboard totals and writes preferences through the Preferences context', async () => {
    const h = await mountModules(() => createElement(PlanHeader));
    expect(text(h)).toContain(`(${seen.dashboard.trioTotals.totalServings} Total Meals)`);
    expect(text(h)).toContain(`$${seen.dashboard.trioTotals.avgPerServing}`);
    await act(async () => { h.container.querySelector<HTMLInputElement>('[role="radiogroup"][aria-label="Servings per dish"] input[value="8"]')!.click(); await h.settle(); });
    expect(seen.preferences.targetServings).toBe(8);
    // The macro goal, dietary rules and cookware are in the Preferences sheet, opened from the summary chip.
    await act(async () => { buttons(h).find((b) => b.textContent?.includes('Edit preferences'))!.click(); await h.settle(); });
    const sheet = () => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')];
    await act(async () => { sheet().find((b) => b.textContent?.includes('High-Protein'))!.click(); await h.settle(); });
    expect(seen.preferences.macroGoal).toBe('HIGH_PROTEIN');
    await act(async () => { sheet().find((b) => b.textContent?.includes('Gluten-Free'))!.click(); await h.settle(); });
    expect(seen.preferences.dietaryConstraints).toContain('GLUTEN_FREE');
    await act(async () => { sheet().find((b) => b.textContent === 'Clear Profile Filters')!.click(); await h.settle(); });
    expect(seen.preferences.macroGoal).toBe('ANY');
    expect(seen.preferences.dietaryConstraints).toEqual([]);
  });

  it('PlanHeader opens the shopping list through the Shell context and runs the AI controls through the Plan context', async () => {
    const h = await mountModules(() => createElement(PlanHeader));
    await act(async () => { seen.shell.navigateTo({ module: 'plan' }); await h.settle(); });
    expect(seen.shell.module).toBe('plan');
    expect(pushes).toEqual(['/plan']);
    await clickLink(h, (a) => a.textContent?.includes('Open Shopping List') === true);
    expect(seen.shell.module).toBe('shop');
    expect(seen.shop.shopView).toBe('SHOPPING_LIST');
    expect(pushes).toEqual(['/plan', '/shop']);
    await h.type(h.container.querySelector<HTMLInputElement>('input[aria-label="Optional AI meal-plan request"]')!, 'soup');
    expect(seen.plan.customPrompt).toBe('soup');
    expect(seen.account.canUseAi).toBe(false);
    await act(async () => { buttons(h).find((b) => b.textContent?.includes('Sign in to use'))!.click(); await h.settle(); });
    expect(seen.shell.showAccountModal).toBe(true);
    expect(seen.shell.accountIntent).toBe('ai');
    await act(async () => { buttons(h).find((b) => b.textContent?.includes('Use standard suggestions'))!.click(); await h.settle(); });
    expect(seen.plan.aiBannerMessage).toBe('Using standard meal-prep suggestions.');
    expect(text(h)).toContain('Using standard meal-prep suggestions.');
  });

  it('PlanDishes lists the dashboard active trio, links each dish to its detail and saves a recipe', async () => {
    onFetch = (input, init) => (input === '/api/saved-recipes' && init?.method === 'POST' ? Response.json({ ok: true }) : undefined);
    const h = await mountModules(() => createElement(PlanDishes));
    expect(titles(h)).toEqual(seen.dashboard.activeTrio.map((dish) => dish.title));
    // View dish is a link to the dish's own screen (M4-5b), not an in-place expansion.
    const links = [...h.container.querySelectorAll<HTMLAnchorElement>('a')].filter((a) => a.textContent === 'View dish');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(seen.dashboard.activeTrio.map((dish) => `/plan/dish/${encodeURIComponent(dish.id)}`));
    await act(async () => { buttons(h).find((b) => b.textContent === 'Save')!.click(); await h.settle(); });
    expect(h.requests.some((r) => r.url === '/api/saved-recipes' && r.method === 'POST')).toBe(true);
    // The saved recipe is shown as saved, from the Account context's saved ids.
    await h.waitUntil(() => buttons(h).some((b) => b.textContent === 'Saved'));
  });

  it('PlanBlueprints lists and promotes through the Plan context', async () => {
    vi.stubGlobal('scrollTo', vi.fn());
    const h = await mountModules(() => createElement(PlanBlueprints));
    expect(text(h)).toContain(`Browse All ${seen.dashboard.data.allRankedDishes.length} Cost-Ranked Blueprints`);
    expect(seen.plan.showAllBlueprints).toBe(false);
    await act(async () => { buttons(h).find((b) => /^Show All \d+ Dishes$/.test(b.textContent ?? ''))!.click(); await h.settle(); });
    expect(seen.plan.showAllBlueprints).toBe(true);
    const promote = buttons(h).filter((b) => b.textContent === 'Promote to Top 3');
    expect(promote.length).toBeGreaterThan(0);
    const chosen = promote[promote.length - 1];
    const title = chosen.parentElement?.querySelector('h4')?.textContent ?? '';
    await act(async () => { chosen.click(); await h.settle(); });
    expect(seen.dashboard.activeTrio[0].title).toBe(title);
    vi.unstubAllGlobals();
  });
});

describe('Shell components on the contexts, without the shell', () => {
  const click = (h: DashboardHarness, find: (b: HTMLButtonElement) => boolean) =>
    act(async () => { buttons(h).find(find)!.click(); await h.settle(); });
  const digest = {
    ok: true, cycle: 'preview_digest', executedAtIso: '2026-11-17T12:00:00.000Z', syncedOffersCount: 0,
    refreshStatus: 'estimates_only', auditStorage: 'preview', dataSources: { flippLive: false, krogerLive: false, usdaLive: false },
    smartPushNotifications: [{ id: 'push-1', triggerType: 'FRIDAY_PREP_DIGEST', scheduledWindowLabel: 'Friday 4 PM', title: 'Weekend prep digest',
      subtitle: 'Three dishes', body: 'Your weekend trio is ready.', deepLinkPath: '/', badgeText: 'Digest', priority: 'normal' }],
    fridayWeekendDigest: { generatedAtIso: '2026-11-17T12:00:00.000Z', adCycleLabel: 'This week', zipCode: '80542', topValueCommodities: [],
      splurgeAlerts: [], recommendedWeekendTrio: [], markdownDigest: '# Weekend digest' },
    recentSyncRuns: [],
  } as unknown as WeeklySyncCronResult;

  it('HeaderPrimary is the brand and the account avatar, a link straight to Settings', async () => {
    const guest = await mountModules(() => createElement(HeaderPrimary));
    expect(text(guest)).toContain('PantryBot');
    expect(guest.container.querySelector('h1')).toBeNull(); // the screen name is the h1 (AppShell), not the brand
    const avatar = () => links(guest).find((a) => a.getAttribute('aria-label') === 'Account and settings')!;
    expect(avatar().getAttribute('href')).toBe('/settings');
    expect(avatar().title).toContain('Sign in with Google or Apple');
    expect(avatar().getAttribute('aria-current')).toBeNull();
    expect(buttons(guest).length).toBe(0); // no ZIP, alerts, Pantry or Sign In control in the header any more
    await clickLink(guest, (a) => a.getAttribute('aria-label') === 'Account and settings');
    expect(seen.shell.module).toBe('settings');
    expect(pushes).toEqual(['/settings']);
    expect(avatar().getAttribute('aria-current')).toBe('page');
  });

  it('HeaderPrimary names the signed-in account in the avatar title and shows its sync status', async () => {
    sync = aliceSync;
    accountId = 'alice';
    const h = await mountModules(() => createElement(HeaderPrimary));
    const avatar = () => links(h).find((a) => a.getAttribute('aria-label') === 'Account and settings')!;
    await h.waitUntil(() => avatar().title.includes('Signed in as Alice'));
    expect(avatar().textContent).toBe('A');
    expect(h.container.querySelector('[data-sync-status]')).not.toBeNull();
    // The status is not colour-only: the avatar is described by a visually hidden sentence (review of #829).
    const describedBy = avatar().getAttribute('aria-describedby')!;
    expect(h.container.querySelector(`#${describedBy}`)?.textContent).toContain('synced');
    expect(h.container.querySelector(`#${describedBy}`)?.className).toContain('sr-only');
  });

  it.each([
    ['ERROR', 'Sync failed'],
    ['SYNCING', 'Syncing'],
    ['OFFLINE_QUEUED', 'queued'],
    ['SYNCED', 'synced'],
    ['IDLE', 'synced'],
  ] as const)('describeSync words the %s sync status for assistive technology', (status, expected) => {
    expect(describeSync(status)).toContain(expected);
  });

  it('ShopFilters filters by store through the Preferences context (and the trip) and sorts through the Shop context', async () => {
    const h = await mountModules(() => createElement(ShopFilters));
    expect(text(h)).toContain('Filters');
    await click(h, (b) => b.textContent?.includes('Filters') === true);
    const field = (label: string) => {
      const l = [...document.querySelectorAll('label')].find((el) => el.textContent === label)!;
      return document.querySelector<HTMLSelectElement>(`#${l.htmlFor}`)!;
    };
    const choose = async (element: HTMLSelectElement, value: string) => act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(element, value);
      element.dispatchEvent(new Event('change', { bubbles: true }));
      await h.settle();
    });
    await choose(field('Store'), 'ALDI');
    expect(seen.preferences.storeFilter).toBe('ALDI');
    expect(seen.shop.tripMode).toBe('ALDI');
    await choose(field('Store'), 'ALL');
    expect(seen.preferences.storeFilter).toBe('ALL');
    expect(seen.shop.tripMode).toBe('SPLIT');
    await choose(field('Sort by'), 'BIGGEST_DISCOUNT');
    expect(seen.shop.sortMode).toBe('BIGGEST_DISCOUNT');
  });

  it('FreshnessDetails shows the dashboard freshness details', async () => {
    const h = await mountModules(() => createElement(FreshnessDetails));
    const { freshness } = seen.dashboard.data;
    expect(freshness).toBeDefined();
    expect(text(h)).toContain(`${freshness!.usableLiveOffers} verified live prices`);
    expect(text(h)).toContain(`Planning cycle: ${seen.dashboard.data.adCycleLabel}.`);
  });

  it('the Shop view links read the Shop context and switch views through the Shell context', async () => {
    const h = await mountModules(() => createElement(ShopViewNav));
    expect([seen.shell.module, seen.shop.shopView]).toEqual(['shop', 'BOARD']);
    expect(links(h).find((a) => a.textContent?.includes('Radar'))!.getAttribute('href')).toBe('/shop');
    expect(links(h).filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.textContent?.replace(/\d+$/, ''))).toEqual(['Deals']);
    await clickLink(h, (a) => a.textContent?.includes('Radar') === true);
    expect([seen.shell.module, seen.shop.shopView]).toEqual(['shop', 'RADAR']);
    await clickLink(h, (a) => a.textContent?.includes('Trip') === true);
    expect([seen.shell.module, seen.shop.shopView]).toEqual(['shop', 'SHOPPING_LIST']);
    // Moving between Shop views changes no URL.
    expect(pushes).toEqual([]);
  });

  // v2.0 M4-10a: the old drawers are sheets now (a portal outside the container), each open while its context flag is set.
  // Found by title: an earlier test in this file can leave another sheet (Preferences) in the document.
  let title = '';
  const sheet = () => [...document.querySelectorAll('[role="dialog"]')]
    .find((dialog) => document.getElementById(dialog.getAttribute('aria-labelledby') ?? '')?.textContent === title) ?? null;
  const sheetText = () => sheet()?.textContent ?? '';
  const sheetButton = (find: (b: HTMLButtonElement) => boolean) => [...(sheet()?.querySelectorAll('button') ?? [])].find(find)!;
  const press = async (h: DashboardHarness, find: (b: HTMLButtonElement) => boolean) => {
    await act(async () => { sheetButton(find).click(); await h.settle(); });
  };

  it('LocationSheet edits and submits the ZIP through the Location context and closes through it', async () => {
    title = 'Location';
    const h = await mountModules(() => createElement(LocationSheet));
    expect(sheet()).toBeNull();
    const input = () => sheet()!.querySelector<HTMLInputElement>('input[maxlength="5"]')!;
    await act(async () => { seen.location.setShowZipModal(true); seen.location.setZipError('stale'); await h.settle(); });
    expect(sheet()!.getAttribute('aria-modal')).toBe('true');
    await h.type(input(), '80a30b1');
    expect(seen.location.zipInput).toBe('80301');
    expect(seen.location.zipError).toBeNull();
    await h.type(input(), '');
    await press(h, (b) => b.textContent?.includes('Update Location') === true);
    await h.waitUntil(() => seen.location.zipError !== null);
    expect(sheetText()).toContain('Please enter a valid 5-digit US ZIP code.');
    expect(input().getAttribute('aria-invalid')).toBe('true');
    await press(h, (b) => b.getAttribute('aria-label') === 'Close location');
    expect(seen.location.showZipModal).toBe(false);
    expect(sheet()).toBeNull();
  });

  it('StoresSheet toggles and selects stores through the Preferences and Shell contexts', async () => {
    title = 'My Stores';
    const h = await mountModules(() => createElement(StoresSheet));
    await act(async () => { seen.shell.setShowStoresModal(true); await h.settle(); });
    const boxes = () => [...sheet()!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    const all = seen.preferences.activeStores.length;
    expect(sheetText()).toContain(`${all} of ${ALL_STORE_CHAINS.length} selected in ${seen.dashboard.data.cityLabel}`);
    expect(boxes().map((box) => box.checked)).toEqual(ALL_STORE_CHAINS.map((chain) => seen.preferences.activeStores.includes(chain)));
    // Each checkbox is named by its store and described by its kind of pricing.
    expect(boxes()[0].labels?.[0]?.textContent).toContain(resolveStoreBanner(ALL_STORE_CHAINS[0], '80542'));
    expect(document.getElementById(boxes()[0].getAttribute('aria-describedby')!)?.textContent).toBeTruthy();
    await act(async () => { boxes()[0].click(); await h.settle(); });
    expect(seen.preferences.activeStores).toHaveLength(all - 1);
    expect(boxes()[0].checked).toBe(false);
    expect(sheetText()).toContain(`${all - 1} of ${ALL_STORE_CHAINS.length} selected`);
    await press(h, (b) => b.textContent === 'Select All');
    expect(seen.preferences.activeStores).toHaveLength(all);
    await press(h, (b) => b.textContent === 'Done');
    expect(seen.shell.showStoresModal).toBe(false);
    expect(sheet()).toBeNull();
  });

  it('DigestSheet shows the Shell context\'s digest and runs the weekly sync and the digest copy through it', async () => {
    const writeText = vi.fn();
    onFetch = (input, init) => (input === '/api/cron/weekly-sync' && init?.method === 'POST' ? Response.json(digest) : undefined);
    title = 'Weekly digest';
    const h = await mountModules(() => createElement(DigestSheet));
    Object.assign(navigator, { clipboard: { writeText } });
    await act(async () => { seen.shell.setShowAlertsModal(true); await h.settle(); });
    expect(sheetText()).not.toContain('Weekend prep digest');
    expect(sheetButton((b) => b.textContent === 'Copy Friday Markdown Digest').disabled).toBe(true);
    await act(async () => { seen.shell.setCronSyncResult(digest); await h.settle(); });
    expect(sheetText()).toContain('Weekend prep digest');
    await press(h, (b) => b.textContent?.includes('Copy Friday Markdown Digest') === true);
    expect(writeText).toHaveBeenCalledWith('# Weekend digest');
    expect(seen.shell.copiedDigest).toBe(true);
    const before = h.requests.length;
    await press(h, (b) => b.textContent?.includes('Run Weekly Sync Now') === true);
    await h.waitUntil(() => h.requests.slice(before).some((r) => r.url === '/api/cron/weekly-sync' && r.method === 'POST'));
    expect(JSON.parse(h.requests.slice(before).find((r) => r.url === '/api/cron/weekly-sync')!.body!)).toEqual({ cycle: 'manual_sync', zipCode: '80542' });
    await press(h, (b) => b.getAttribute('aria-label') === 'Close weekly digest');
    expect(seen.shell.showAlertsModal).toBe(false);
  });
});

describe('PrimaryNavigation (M4-1a)', () => {
  const entry = { id: 'oil', ingredientId: 'olive-oil', displayName: 'Olive oil', available: true, revision: 1, updatedAtIso: '' };
  const navs = (h: DashboardHarness) => [...h.container.querySelectorAll('nav')];
  const mountNav = () => mountModules(() => createElement('div', null, createElement(SideNavigation), createElement(BottomNavigation)));

  it('renders the three tabs in the order Shop, Pantry, Plan for every width, as links with the current one marked', async () => {
    const h = await mountNav();
    // An icon rail, a sidebar and a tab bar; CSS shows one of them at a time.
    expect(navs(h).map((nav) => nav.getAttribute('aria-label'))).toEqual(['Primary', 'Primary', 'Primary']);
    for (const nav of navs(h)) {
      const links = [...nav.querySelectorAll('a')];
      expect(links.map((a) => a.textContent?.replace(/\(\d+\)/, '').trim())).toEqual(['Shop', 'Pantry', 'Plan']);
      expect(links.map((a) => a.getAttribute('href'))).toEqual(['/shop', '/pantry', '/plan']);
      expect(links.map((a) => a.getAttribute('aria-current'))).toEqual(['page', null, null]);
    }
    expect(navs(h)[0].parentElement!.className).toContain('medium:block');
    expect(navs(h)[1].parentElement!.parentElement!.className).toContain('wide:block');
    expect(navs(h)[2].parentElement!.className).toContain('medium:hidden');
  });

  it('moves between modules through the Shell context and marks the current module', async () => {
    const h = await mountNav();
    const tab = (nav: number, name: string) => [...navs(h)[nav].querySelectorAll('a')].find((a) => a.textContent?.startsWith(name))!;
    await act(async () => { tab(2, 'Plan').click(); await h.settle(); });
    expect(seen.shell.module).toBe('plan');
    expect([...navs(h)[2].querySelectorAll('a')].map((a) => a.getAttribute('aria-current'))).toEqual([null, null, 'page']);
    await act(async () => { tab(0, 'Pantry').click(); await h.settle(); });
    expect(seen.shell.module).toBe('pantry');
  });

  it('returns to the Shop view the user left, and shows the Pantry count from the Account context', async () => {
    sync = aliceSync;
    accountId = 'alice';
    onFetch = (input, init) => (input === '/api/pantry' && (init?.method ?? 'GET') === 'GET'
      ? Response.json({ owner: 'account:alice', entries: [entry], legacyMigrationVersion: 1, needsCatalogMatch: [], acceptedCatalogIds: [] }) : undefined);
    const h = await mountNav();
    await h.waitUntil(() => text(h).includes('Pantry(1)'));
    await act(async () => { seen.shell.navigateTo({ module: 'shop', view: 'RADAR' }); await h.settle(); });
    await act(async () => { seen.shell.navigateTo({ module: 'plan' }); await h.settle(); });
    const shopTab = [...navs(h)[2].querySelectorAll('a')].find((a) => a.textContent === 'Shop')!;
    await act(async () => { shopTab.click(); await h.settle(); });
    expect([seen.shell.module, seen.shop.shopView]).toEqual(['shop', 'RADAR']);
  });
});

describe('Pantry drawer and account dialog on the contexts, without the shell', () => {
  const click = (h: DashboardHarness, find: (b: HTMLButtonElement) => boolean) =>
    act(async () => { buttons(h).find(find)!.click(); await h.settle(); });
  const entry = { id: 'oil', ingredientId: 'olive-oil', displayName: 'Olive oil', available: true, revision: 1, updatedAtIso: '' };
  const pantryResponse = (owner: string) => Response.json({ owner, entries: [entry], legacyMigrationVersion: 1, needsCatalogMatch: [], acceptedCatalogIds: [] });

  it('PantryDrawer shows the account pantry and has no Close button (the Pantry is a tab)', async () => {
    sync = aliceSync;
    accountId = 'alice';
    onFetch = (input, init) => (input === '/api/pantry' && (init?.method ?? 'GET') === 'GET' ? pantryResponse('account:alice') : undefined);
    const h = await mountModules(() => createElement(PantryDrawer));
    await act(async () => { seen.shell.navigateTo({ module: 'plan' }); await h.settle(); });
    await act(async () => { seen.shell.navigateTo({ module: 'pantry' }); await h.settle(); });
    expect(h.container.querySelector('#virtual-pantry-title')).not.toBeNull();
    expect(seen.shell.module).toBe('pantry');
    await h.waitUntil(() => text(h).includes('Olive oil'));
    expect(text(h)).toContain('Speak pantry ingredients (experimental)');
    expect(buttons(h).some((b) => b.getAttribute('aria-label') === 'Close Virtual Pantry')).toBe(false);
    expect(seen.shell.module).toBe('pantry');
  });

  it('PantryDrawer sends a signed-out visitor to the AI sign-in through the Shell context', async () => {
    const h = await mountModules(() => createElement(PantryDrawer));
    await click(h, (b) => b.textContent?.includes('Sign in for experimental speech entry') === true);
    expect(seen.shell.showAccountModal).toBe(true);
    expect(seen.shell.accountIntent).toBe('ai');
  });

  it('PantryDrawer remounts when the pantry owner settles, so a half-typed search never carries over', async () => {
    let release: (response: Response) => void = () => undefined;
    const gate = new Promise<Response>((resolve) => { release = resolve; });
    sync = aliceSync;
    accountId = 'alice';
    onFetch = (input, init) => (input === '/api/pantry' && (init?.method ?? 'GET') === 'GET' ? gate : undefined);
    const h = await mountModules(() => createElement(PantryDrawer));
    const search = () => h.container.querySelector<HTMLInputElement>('input[type="search"]')!;
    await h.type(search(), 'rice');
    expect(search().value).toBe('rice');
    expect(seen.account.pantry.owner).toBeNull();
    release(pantryResponse('account:alice'));
    await h.waitUntil(() => seen.account.pantry.owner !== null);
    expect(search().value).toBe('');
  });

  it('SignInHost opens and closes the sign-in sheet through the Shell context, for the account intent and the AI intent', async () => {
    const h = await mountModules(() => createElement(SignInHost));
    expect(signInText()).toBe('');
    await act(async () => { seen.shell.setShowAccountModal(true); await h.settle(); });
    expect(signInText()).toContain('Sign In to Sync Your Virtual Pantry & Preferences');
    await act(async () => { document.querySelector<HTMLButtonElement>('[role="dialog"] button[aria-label="Close sign-in"]')!.click(); await h.settle(); });
    expect(seen.shell.showAccountModal).toBe(false);
    expect(signInText()).toBe('');
    await act(async () => { seen.shell.showAiSignIn(); await h.settle(); });
    expect(signInText()).toContain('Sign in to access AI features');
    await act(async () => { seen.shell.setShowAccountModal(false); await h.settle(); });
    expect(signInText()).toBe('');
  });

  it('SignInHost is for a signed-out visitor, and for the AI intent when the account cannot use AI; a signed-in account manages itself instead', async () => {
    sync = aliceSync;
    accountId = 'alice';
    onFetch = (input, init) => (input === '/api/pantry' && (init?.method ?? 'GET') === 'GET' ? pantryResponse('account:alice') : undefined);
    const h = await mountModules(() => createElement(SignInHost));
    await h.waitUntil(() => seen.account.userSync.authenticated);
    await act(async () => { seen.shell.setShowAccountModal(true); await h.settle(); });
    expect(signInText()).toBe('');
    await act(async () => { seen.shell.showAiSignIn(); await h.settle(); });
    expect(signInText()).toContain('Sign in to access AI features');
  });
});
