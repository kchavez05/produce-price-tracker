// @vitest-environment jsdom
// v2.0 M4-10b: the Shop's deal-type and cycle-signal badges. Characterization of the labels each case shows (written before
// the badges moved onto the Badge primitive), plus the store badge's banner and brand color.
import { afterEach, describe, expect, it } from 'vitest';
import { createElement, type ReactElement } from 'react';
import { renderUi, type RenderHandle } from '../../helpers/render';
import { renderCycleSignalBadge, renderDealBadge, renderStoreBadge } from '@/modules/shop/badges';
import type { DealType, ScoredCommodity } from '@/types/domain';

let handle: RenderHandle | undefined;
afterEach(async () => { await handle?.unmount(); handle = undefined; });
async function draw(element: ReactElement | null) {
  handle = await renderUi(element ?? createElement('span'));
  return handle.container.firstElementChild as HTMLElement | null;
}

describe('deal badges', () => {
  // The tone classes come from the Badge primitive (M4-10b): warning, accent, save and neutral.
  it.each<[DealType, string, string]>([
    ['DIGITAL_COUPON', 'Clip Digital Coupon', 'bg-warning-bg'],
    ['MULTI_BUY', 'Multi-Buy Requirement', 'bg-accent'],
    ['EVERYDAY_LOW', 'Everyday Low Price', 'bg-accent'],
    ['SHELF_OR_MEMBER', 'Member Card Price', 'bg-save-bg'],
    ['SHELF_REGULAR' as DealType, 'Everyday Shelf Price', 'bg-chip'],
  ])('%s reads "%s" with an icon, in the %s tone', async (type, label, tone) => {
    const badge = await draw(renderDealBadge(type));
    expect(badge?.textContent).toBe(label);
    expect(badge?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(badge?.classList.contains(tone)).toBe(true);
  });
});

describe('cycle signal badges', () => {
  const item = (source: string, status?: string) =>
    ({ bestOffer: { source }, cycleSignal: status ? { status } : undefined }) as unknown as ScoredCommodity;
  it.each([
    [item('CURATED_FALLBACK', 'STOCK_UP_6WK_LOW'), 'Historical estimate', 'bg-warning-bg'],
    [item('FLIPP', 'STOCK_UP_6WK_LOW'), '🟢 Stock Up Alert (6-Wk Low)', 'bg-save-bg'],
    [item('FLIPP', 'CYCLE_PEAK_WAIT'), '🔴 Cycle Peak (Wait / Swap)', 'bg-danger-bg'],
    [item('FLIPP', 'FAIR_SALE'), '🟡 Fair Sale Price', 'bg-warning-bg'],
  ])('shows case %# with its label and tone', async (scored, label, tone) => {
    const badge = await draw(renderCycleSignalBadge(scored));
    expect(badge?.textContent).toBe(label);
    expect(badge?.classList.contains(tone)).toBe(true);
  });
  it('shows nothing without a cycle signal', () => {
    expect(renderCycleSignalBadge(item('FLIPP'))).toBeNull();
  });
});

describe('store badge', () => {
  it('shows the local banner on the brand color', async () => {
    const badge = await draw(renderStoreBadge('KING_SOOPERS', '80542'));
    expect(badge?.textContent).toBe('King Soopers');
    expect(badge?.style.backgroundColor).not.toBe('');
  });
});
