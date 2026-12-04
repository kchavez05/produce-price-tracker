// @vitest-environment jsdom
// What survives a page change (#892). Next mounts a new page for each path, so anything the user set that should still be there
// afterwards lives in the app provider, and a message must be on the screen the user is looking at.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { guestPantryKey } from '@/lib/pantry/client-cache';
import { pantryViewFor } from '@/modules/shell/hooks/useShellUi';
import { createDashboardHarness, keylessPayload, type DashboardHarness, type FetchHandler } from 'tests/helpers/dashboard-harness';
import { expectNoA11yViolations } from 'tests/helpers/render';
import type { PantryEntry } from '@/types/pantry';

const payload = keylessPayload();
let harness: DashboardHarness | undefined;
afterEach(async () => { await harness?.teardown(); harness = undefined; vi.restoreAllMocks(); });

const entry = (id: string, displayName: string, available: boolean): PantryEntry =>
  ({ id, displayName, ingredientId: id, available, revision: 1, updatedAtIso: '' });
const seeded = { owner: 'guest:test', legacyMigrationVersion: 1, needsCatalogMatch: [], legacySource: { owner: 'guest:test', freezerItems: [], onHandIngredientIds: [] },
  entries: [entry('olive-oil', 'Olive oil', true), entry('salt', 'Salt', true), entry('basmati-rice-dry', 'Dry basmati rice', false)] };

async function start(path: string, options: { storage?: Record<string, string>; onFetch?: FetchHandler } = {}) {
  harness = await createDashboardHarness({ payload, ...options });
  await harness.mount({ initialPath: path });
  return harness;
}
const link = (root: ParentNode, label: string) => [...root.querySelectorAll('a')].find((a) => a.textContent === label)!;
const region = (h: DashboardHarness, label: string) => h.container.querySelector<HTMLElement>(`section[aria-label="${label}"]`)!;

describe('a failed recipe save on Dish Detail', () => {
  async function failSave() {
    const h = await start(`/plan/dish/${encodeURIComponent(payload.recommendedTrio[0].id)}`, {
      onFetch: (url) => (url.startsWith('/api/saved-recipes') ? new Response('{}', { status: 500 }) : undefined),
    });
    const pane = region(h, 'Dish detail');
    await h.click([...pane.querySelectorAll('button')].find((b) => b.textContent === 'Save')!);
    return { h, pane: () => region(h, 'Dish detail') };
  }

  it('is announced on the dish itself, which is the whole screen below the wide breakpoint', async () => {
    const { h, pane } = await failSave();
    const alert = pane().querySelector('[role=alert]')!;
    expect(alert.textContent).toContain('Recipe not saved');
    expect(alert.textContent).toContain('Unable to update your saved recipes. Please try again.');
    // From the wide breakpoint the Plan column beside it already shows the same message, so this copy is hidden there.
    expect(alert.closest('[data-testid="dish-save-error"]')!.className).toContain('wide:hidden');
    await expectNoA11yViolations(h.container.querySelector('main')!);
  });

  it('goes away when the save is tried again and works', async () => {
    let attempts = 0;
    const h = await start(`/plan/dish/${encodeURIComponent(payload.recommendedTrio[0].id)}`, {
      onFetch: (url) => (url.startsWith('/api/saved-recipes') ? new Response('{}', { status: (attempts += 1) === 1 ? 500 : 200 }) : undefined),
    });
    const save = () => [...region(h, 'Dish detail').querySelectorAll('button')].find((b) => b.getAttribute('aria-pressed') !== null)!;
    await h.click(save());
    expect(region(h, 'Dish detail').textContent).toContain('Recipe not saved');
    await h.click(save());
    expect(attempts).toBe(2);
    expect(h.container.textContent).not.toContain('Unable to update your saved recipes');
  });

  it('can be dismissed', async () => {
    const { h, pane } = await failSave();
    await h.click([...pane().querySelectorAll('button')].find((b) => b.textContent === 'Dismiss')!);
    expect(pane().textContent).not.toContain('Unable to update your saved recipes');
  });
});

describe('the Pantry search and filter', () => {
  it('are still there after opening an ingredient and coming back', async () => {
    const h = await start('/pantry', { storage: { [guestPantryKey]: JSON.stringify(seeded) } });
    await h.waitUntil(() => h.container.querySelector('[role="group"][aria-label="Show"]') !== null);
    const chip = (label: string) => [...h.container.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Show"] button')].find((b) => b.textContent === label)!;
    const search = () => h.container.querySelector<HTMLInputElement>('input[type=search]')!;
    await h.click(chip('Have'));
    await h.type(search(), 'salt');
    await h.click(h.container.querySelector<HTMLElement>('li p a[href="/pantry/item/salt"]')!);
    expect(h.path()).toBe('/pantry/item/salt');
    expect(search().value).toBe('salt');
    await h.click(link(region(h, 'Ingredient detail'), 'Pantry'));
    expect(h.path()).toBe('/pantry');
    expect(search().value).toBe('salt');
    expect(chip('Have').getAttribute('aria-pressed')).toBe('true');
  });

  it('belong to one pantry owner: another owner starts clean', () => {
    const mine = { owner: 'account:alice', query: 'salt', filter: 'OUT' as const };
    expect(pantryViewFor(mine, 'account:alice')).toBe(mine);
    expect(pantryViewFor(mine, 'account:bob')).toEqual({ owner: 'account:bob', query: '', filter: 'ALL' });
    expect(pantryViewFor(mine, null)).toEqual({ owner: null, query: '', filter: 'ALL' });
  });
});

describe('the Plan pantry hint', () => {
  it('stays dismissed after opening a dish and coming back', async () => {
    const h = await start('/plan');
    const hint = () => h.container.textContent!.includes('Mark what you have in Pantry');
    await h.waitUntil(hint);
    await act(async () => { h.container.querySelector<HTMLButtonElement>('button[aria-label="Hide hint"]')!.click(); });
    expect(hint()).toBe(false);
    await h.click([...h.container.querySelectorAll('a')].find((a) => a.textContent === 'View dish')!);
    expect(h.path()).toMatch(/^\/plan\/dish\//);
    await h.click(link(region(h, 'Dish detail'), 'Plan'));
    expect(h.path()).toBe('/plan');
    expect(hint()).toBe(false);
  });
});
