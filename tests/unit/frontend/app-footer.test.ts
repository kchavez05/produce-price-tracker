// @vitest-environment jsdom
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AppFooter from '@/components/AppFooter';
import { renderUi, type RenderHandle } from '../../helpers/render';

// v2.0 M5-5a (#868): the footer on the legal, docs and data pages. Its links were 16 to 24 px high, and a bare `transition` animated
// every property (including movement) under prefers-reduced-motion and made axe sample half-faded colors after a live theme switch.

let handle: RenderHandle | undefined;
afterEach(async () => { await handle?.unmount(); handle = undefined; vi.unstubAllGlobals(); });

describe('AppFooter', () => {
  it('gives every link a 44 px target', async () => {
    handle = await renderUi(h(AppFooter));
    const links = Array.from(handle.container.querySelectorAll('footer a'));
    expect(links.map((link) => link.textContent?.trim())).toEqual(['PantryBot', 'Privacy Policy', 'Terms & Conditions', 'Explore the data', 'API Docs', 'Contact Support']);
    for (const link of links) expect(link.className, link.textContent ?? '').toContain('min-h-touch');
  });

  it('animates color only, and not at all under reduced motion', async () => {
    handle = await renderUi(h(AppFooter));
    for (const link of Array.from(handle.container.querySelectorAll('footer a'))) {
      const tokens = link.className.split(/\s+/);
      expect(tokens, link.textContent ?? '').not.toContain('transition');
      expect(tokens, link.textContent ?? '').toContain('transition-colors');
      expect(tokens, link.textContent ?? '').toContain('motion-reduce:transition-none');
    }
  });
});
