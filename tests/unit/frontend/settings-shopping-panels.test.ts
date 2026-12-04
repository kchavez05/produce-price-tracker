// @vitest-environment jsdom
// v2.0 M4-10a: characterization of the Settings Location and My Stores panels before they move into sheets. Written against the
// panels drawn in place, through the harness helpers that find a panel either in place or in a sheet, so the same tests pin the
// behavior across the change: a quick-select ZIP submits that ZIP and closes the panel, and My Stores' Done closes it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDashboardHarness, keylessPayload, type DashboardHarness } from 'tests/helpers/dashboard-harness';

let harness: DashboardHarness | undefined;
beforeEach(() => { document.cookie = 'pantrybot_last_module=; Max-Age=0; Path=/'; });
afterEach(async () => { await harness?.teardown(); harness = undefined; vi.restoreAllMocks(); });

const dashboardRequests = (h: DashboardHarness) =>
  h.requests.filter((r) => r.url.startsWith('/api/dashboard?')).map((r) => new URL(r.url, 'http://localhost'));
async function start() {
  harness = await createDashboardHarness({ payload: keylessPayload() });
  await harness.mount({ initialPath: '/settings' });
  await harness.settle();
  return harness;
}

describe('Location panel', () => {
  it('submits a quick-select ZIP, saves it, refetches for it and closes', async () => {
    const h = await start();
    await h.openSettingsPanel('Location');
    expect(h.zipField()?.value).toBe('80542');
    await h.click(h.button('(80202)'));
    await h.waitUntil(() => h.zipField() === null);
    expect(localStorage.getItem('pantrybot_user_zip')).toBe('80202');
    expect(dashboardRequests(h).at(-1)!.searchParams.get('zip')).toBe('80202');
    expect(h.state().zip).toBe('80202');
  });

  it('offers every quick-select area', async () => {
    const h = await start();
    await h.openSettingsPanel('Location');
    for (const zip of ['80542', '80501', '80202', '80302', '80525', '90210', '75001', '98101', '60601']) {
      expect(h.button(`(${zip})`)).toBeTruthy();
    }
  });
});

describe('My Stores panel', () => {
  it('lists one toggle per store and closes with Done', async () => {
    const h = await start();
    await h.openSettingsPanel('My Stores');
    expect(h.storeToggles().length).toBeGreaterThan(0);
    await h.click(h.button('Done'));
    expect(h.storeToggles()).toEqual([]);
    expect(h.pageText()).not.toContain('Select All');
  });
});
