import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { explorerMode } from '@/lib/explorer/mode';

// v2.0 M5-5d (#872): the Explorer loaded with a one-line "Loading stored observations" status, then swapped it for the 97 px
// "Demonstration" notice, which pushed the chart heading and card down 81 px (CLS 0.286). When the page knows it will be in demo mode
// (no market client, or ?mode=demo), the loading state now reserves the notice's exact height with an invisible copy of its text.

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
  useSearchParams: () => new URLSearchParams(''),
}));

describe('explorerMode', () => {
  it('is demo when asked for, or when there is no market client, and verified otherwise', () => {
    expect(explorerMode('demo', true)).toBe('demo');
    expect(explorerMode(undefined, false)).toBe('demo');
    expect(explorerMode('', false)).toBe('demo');
    expect(explorerMode(undefined, true)).toBe('verified');
    expect(explorerMode('verified', true)).toBe('verified');
  });
});

describe('the loading state', () => {
  const render = async (demoLikely?: boolean) => {
    const { default: DataExplorer } = await import('@/components/explorer/DataExplorer');
    const { explorerCatalog } = await import('@/lib/explorer/catalog');
    return renderToStaticMarkup(createElement(DataExplorer, { catalog: explorerCatalog(), today: '2026-11-20', demoLikely }));
  };

  it('reserves the demonstration notice while loading when demo mode is expected, and still says it is loading', async () => {
    const html = await render(true);
    const reserve = html.match(/<div class="ex-notice ex-reserve"[^>]*>(.*?)<\/div>/)?.[1] ?? '';
    expect(reserve, 'a reserved block is rendered').not.toBe('');
    expect(html).toMatch(/<div class="ex-notice ex-reserve" role="status">/);
    expect(reserve).toContain('Loading stored observations…');
    expect(reserve).toMatch(/<span class="ex-reserve-text" aria-hidden="true">.*Deterministic example store prices\./);
    // The hidden copy's link must never take focus (#892 kept this while restoring the visible one).
    expect(reserve).toMatch(/<a [^>]*tabindex="-1"[^>]*>Reload configured data<\/a>/);
  });

  it('keeps the plain loading line when verified data is expected, so there is no empty gap', async () => {
    const html = await render(false);
    expect(html).not.toContain('ex-reserve');
    expect(html).toMatch(/<p class="ex-note" role="status">Loading stored observations…<\/p>/);
  });
});

describe('the /data page', () => {
  it('tells the Explorer to expect the demonstration data when there is no market client, or when ?mode=demo is asked for', async () => {
    const { default: DataPage } = await import('@/app/data/page');
    const flag = async (mode?: string) => {
      const tree = (await DataPage({ searchParams: Promise.resolve(mode ? { mode } : {}) })) as { props: { children: Array<{ props?: { children?: { props?: { demoLikely?: boolean } } } }> } };
      return JSON.stringify(tree.props.children).includes('"demoLikely":true');
    };
    // The test environment has no Supabase keys, so the market client is absent: the keyless default is demo mode.
    expect(await flag()).toBe(true);
    expect(await flag('demo')).toBe(true);
  });
});

describe('the loading state and the page end', () => {
  it('puts a screen of height before the fine print while the data views load, so it and the footer start below the fold', async () => {
    const { default: DataExplorer } = await import('@/components/explorer/DataExplorer');
    const { explorerCatalog } = await import('@/lib/explorer/catalog');
    const html = renderToStaticMarkup(createElement(DataExplorer, { catalog: explorerCatalog(), today: '2026-11-20', demoLikely: true }));
    expect(html).toMatch(/<div class="ex-loading-space" aria-hidden="true"><\/div><div class="ex-fineprint">/);
  });
});
