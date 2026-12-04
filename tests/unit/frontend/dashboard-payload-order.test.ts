// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDashboardPayload, type DashboardPayloadCurrent } from '@/modules/shell/hooks/useDashboardPayload';
import type { DashboardPayload } from '@/types/domain';
import { renderUi, type RenderHandle } from '../../helpers/render';

// v2.0 M5-5e (#851): dashboard answers can arrive out of order. A request still running for the old ZIP used to land after the
// answer for a newly chosen ZIP, overwrite its prices and switch the ZIP back. Only the answer to the newest request is applied.

const payload = (zipCode: string) => ({ zipCode }) as DashboardPayload;
const current: DashboardPayloadCurrent = {
  storeFilter: 'ALL', pinnedIds: [], effectiveOnHandIds: [], targetServings: 6, currentZip: '80542', activeStores: [],
  macroGoal: 'ANY', dietaryConstraints: [], applianceFilter: 'ANY',
};

let handle: RenderHandle | undefined;
afterEach(async () => { await handle?.unmount(); handle = undefined; vi.unstubAllGlobals(); });

async function setup() {
  const pending: Array<{ zip: string; answer: () => void; fail: () => void }> = [];
  vi.stubGlobal('fetch', (url: string) => new Promise((resolve, reject) => {
    const zip = new URL(url, 'http://localhost').searchParams.get('zip')!;
    pending.push({ zip, answer: () => resolve({ ok: true, json: async () => payload(zip) }), fail: () => reject(new Error('offline')) });
  }));
  const zips: string[] = [];
  const hook: { current?: ReturnType<typeof useDashboardPayload> } = {};
  const owner = { current: null };
  function Probe() {
    hook.current = useDashboardPayload(payload('80542'), owner, current, (zip) => zips.push(zip));
    return null;
  }
  handle = await renderUi(h(Probe));
  const request = (zip: string) => handle!.run(() => { void hook.current!.syncDashboard('ALL', [], [], 6, zip); });
  const settle = (action: () => void) => handle!.run(action);
  return { pending, zips, hook, request, settle };
}

describe('dashboard answers that arrive out of order', () => {
  it('drops an older answer that arrives after the newer one: the chosen ZIP and its prices stay', async () => {
    const t = await setup();
    await t.request('80542');
    await t.request('80202');
    await t.settle(t.pending[1].answer);
    await t.settle(t.pending[0].answer);
    expect(t.hook.current!.serverData.zipCode).toBe('80202');
    expect(t.zips).toEqual(['80202']);
    expect(t.hook.current!.refreshing).toBe(false);
  });

  it('drops an older answer that arrives while the newer request is still running, so the ZIP never flips back', async () => {
    const t = await setup();
    await t.request('80301');
    await t.request('80202');
    await t.settle(t.pending[0].answer);
    expect(t.zips).toEqual([]);
    expect(t.hook.current!.refreshing).toBe(true);
    await t.settle(t.pending[1].answer);
    expect(t.hook.current!.serverData.zipCode).toBe('80202');
    expect(t.zips).toEqual(['80202']);
  });

  it('keeps the last prices and says so when the newest request fails, even if an older one then succeeds', async () => {
    const t = await setup();
    await t.request('80301');
    await t.request('80202');
    await t.settle(t.pending[1].fail);
    await t.settle(t.pending[0].answer);
    expect(t.hook.current!.serverData.zipCode).toBe('80542');
    expect(t.zips).toEqual([]);
    expect(t.hook.current!.refreshFailed).toBe(true);
  });

  it('applies the answer to a single request as before', async () => {
    const t = await setup();
    await t.request('80202');
    await t.settle(t.pending[0].answer);
    expect(t.hook.current!.serverData.zipCode).toBe('80202');
    expect(t.zips).toEqual(['80202']);
  });
});
