import { expect, test } from './support/fixtures';

// v2.0 M5-5c (#870): touch targets on the Data Explorer (/data). Buttons, links, disclosure summaries and checkbox label rows are
// at least 44 px tall (the "View N contributing rows" buttons were 18 px, "View underlying rows" 38 px, the series checkboxes 18 px,
// the observations disclosure 24 px). The text inputs and selects stay at their 39 to 40 px height: a recorded owner exception
// (2026-12-01) to the 44 px target, and above WCAG 2.5.8 AA's 24 px.
// One page load per width, in the two Tier 2 projects only, to stay under the server's API rate limit.

const MIN_TARGET = 43.5;
const MIN_FIELD = 38.5;

for (const width of [390, 1024]) {
  test.describe(`data explorer targets at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('buttons, links, disclosures and checkbox rows are 44 px tall; inputs and selects keep their 40 px exception', async ({ page, problems }, testInfo) => {
      test.skip(!['iphone-webkit', 'ipad-webkit'].includes(testInfo.project.name), 'layout check: the two Tier 2 projects are enough');
      void problems;
      await page.goto('/data');
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      // The chart, its legend and the observations table render once the demo series has loaded.
      await expect(page.getByRole('button', { name: /View underlying rows/ })).toBeVisible();
      await page.locator('details > summary', { hasText: 'Accessible observations table' }).click();
      await expect(page.getByRole('button', { name: /View \d+ contributing rows/ }).first()).toBeVisible();

      const { targets, fields } = await page.evaluate(() => {
        const visible = (el: Element) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
        };
        const name = (el: Element) => `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40)}"`;
        const targets: { name: string; height: number }[] = [];
        const fields: { name: string; height: number }[] = [];
        for (const el of Array.from(document.querySelectorAll('main.explorer button, main.explorer a[href], main.explorer summary'))) {
          // An inline link inside a sentence is exempt (WCAG 2.5.8), as in the audit's own target check.
          const inlineInText = el.tagName === 'A' && getComputedStyle(el).display === 'inline' && Array.from(el.parentNode?.childNodes ?? []).some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0);
          if (!visible(el) || inlineInText) continue;
          targets.push({ name: name(el), height: el.getBoundingClientRect().height });
        }
        for (const el of Array.from(document.querySelectorAll<HTMLInputElement>('main.explorer input, main.explorer select'))) {
          if (!visible(el)) continue;
          if (el instanceof HTMLInputElement && el.type === 'checkbox') {
            const label = el.closest('label');
            targets.push({ name: `checkbox row "${(label?.textContent || '').trim().slice(0, 40)}"`, height: (label ?? el).getBoundingClientRect().height });
          } else {
            fields.push({ name: name(el), height: el.getBoundingClientRect().height });
          }
        }
        return { targets, fields };
      });

      expect(targets.length, 'the page has controls to measure').toBeGreaterThan(5);
      expect(targets.filter((t) => t.height < MIN_TARGET), 'targets under 44 px').toEqual([]);
      expect(fields.filter((f) => f.height < MIN_FIELD), 'inputs and selects under their 40 px exception').toEqual([]);
    });
  });
}
