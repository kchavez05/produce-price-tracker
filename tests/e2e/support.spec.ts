import { DashboardPage } from './pages/DashboardPage';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { clearUnreachable, collectTargetFindings, record, waitForAnimationsToSettle } from './support/audit';
import { expect, test } from './support/fixtures';
import { FIXED_NOW, stubBarcodeLookup } from './support/stubs';

// Self-tests for the support layer (fixtures, stubs, clock, axe helper). Journeys live elsewhere.
test.describe('support layer', () => {
  test('pins Date to the fixed instant while timers keep running', async ({ page, problems }) => {
    void problems;
    await page.goto('/');
    expect(await page.evaluate(() => new Date().toISOString())).toBe(FIXED_NOW.toISOString());
    expect(await page.evaluate(() => new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 50)))).toBe(true);
  });

  test('newGuest opens a separate context with its own cookie jar and the same guards', async ({ page, newGuest, baseURL, problems }) => {
    void problems;
    const other = await newGuest();
    expect(other.context()).not.toBe(page.context());
    await page.context().addCookies([{ name: 'probe', value: '1', url: baseURL! }]);
    expect((await other.context().cookies(baseURL!)).map((cookie) => cookie.name)).not.toContain('probe');
    await new DashboardPage(other).goto();
    await expect(new DashboardPage(other).heading).toBeVisible();
  });

  test('stubs the barcode lookup boundary and records the request', async ({ page, problems }) => {
    void problems;
    const requests = await stubBarcodeLookup(page, { status: 'NOT_FOUND' });
    await page.goto('/');
    const response = await page.evaluate(async () => {
      const result = await fetch('/api/pantry/barcode-lookup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: '011110118134' }) });
      return result.json();
    });
    expect(response).toEqual({ status: 'NOT_FOUND' });
    expect(requests).toEqual([{ code: '011110118134' }]);
  });

  test('axe helper passes clean markup and fails an unlisted serious violation', async ({ page, a11y, problems }) => {
    void problems;
    await page.setContent('<!doctype html><html lang="en"><head><title>Synthetic</title></head><body><main><h1>Clean</h1><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="dot"></main></body></html>');
    await a11y.check('synthetic-clean');
    await page.setContent('<!doctype html><html lang="en"><head><title>Synthetic</title></head><body><main><h1>Bad</h1><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></main></body></html>');
    await expect(a11y.check('synthetic-bad')).rejects.toThrow(/new problem on "synthetic-bad".*image-alt/);
  });

  // M5-6c: the blocking axe check fails at every impact and with the WCAG 2.2 tag, not only on serious and critical.
  test('axe helper fails a moderate violation and a WCAG 2.2 one', async ({ page, a11y, problems }) => {
    void problems;
    const head = '<!doctype html><html lang="en"><head><title>Synthetic</title>';
    await page.setContent(`${head}<meta name="viewport" content="width=device-width, user-scalable=no"></head><body><main><h1>Zoom</h1></main></body></html>`);
    await expect(a11y.check('synthetic-moderate')).rejects.toThrow(/meta-viewport/);
    const tiny = '<button style="width:12px;height:12px;padding:0;margin:0;border:0">a</button>';
    await page.setContent(`${head}</head><body><main><h1>Small</h1><div style="display:flex;font-size:8px">${tiny}${tiny}</div></main></body></html>`);
    await expect(a11y.check('synthetic-wcag22')).rejects.toThrow(/target-size/);
  });

  // M5-6c: the audit blocks. record() fails the test on a blocking finding and lets the journey go on.
  test.describe('audit gate', () => {
    const finding = [{ rule: 'self-test', target: 'div', detail: 'synthetic' }];

    test('a blocking finding fails the test', async ({}, testInfo) => {
      test.fail(true, 'record() must fail this test');
      record(testInfo, '/self-test', 'blocking', 'horizontal-scroll', finding);
    });

    test('advisory findings and empty reports do not', async ({}, testInfo) => {
      record(testInfo, '/self-test', 'advisory', 'forced-colors-axe', finding);
      record(testInfo, '/self-test', 'clean', 'horizontal-scroll', []);
    });

    test('an unreachable report from an earlier run is cleared before the state is tried again', async ({}, testInfo) => {
      const file = join(process.cwd(), 'audit-results', testInfo.project.name, 'self_test--gone--unreachable.json');
      record(testInfo, '/self-test', 'gone', 'unreachable', []);
      expect(existsSync(file)).toBe(true);
      clearUnreachable('/self-test', 'gone');
      expect(existsSync(file)).toBe(false);
      clearUnreachable('/self-test', 'gone');
    });
  });

  test('overflow helper detects a page wider than the viewport', async ({ page, a11y, problems }) => {
    void problems;
    await page.setContent('<main><h1>Fits</h1></main>');
    await a11y.noHorizontalScroll('synthetic-fit');
    await page.setContent('<main><div style="width:3000px">wide</div></main>');
    await expect(a11y.noHorizontalScroll('synthetic-wide')).rejects.toThrow(/horizontal-scroll/);
  });

  // The audit's 44 px target check (M5-1c): a control's visible label is part of its target.
  test.describe('audit target check', () => {
    const targets = async (page: import('@playwright/test').Page, html: string) => {
      await page.setContent(`<!doctype html><html lang="en"><head><title>Synthetic</title></head><body><main>${html}</main></body></html>`);
      return (await collectTargetFindings(page)).map((finding) => finding.target);
    };
    const box = 'display:flex;align-items:center;gap:8px;width:300px;height:44px';
    const hidden = 'position:absolute;width:1px;height:1px;clip:rect(0 0 0 0);overflow:hidden';

    test('a 20 px checkbox inside a 44 px label is not flagged, and the same checkbox alone is', async ({ page, problems }) => {
      void problems;
      expect(await targets(page, `<label style="${box}"><input type="checkbox" id="a" style="width:20px;height:20px;margin:0">Wrapped</label>`)).toEqual([]);
      expect(await targets(page, '<input type="checkbox" id="b" style="width:20px;height:20px;margin:0">')).toEqual(['input#b']);
    });

    test('a label elsewhere in the page counts through its for attribute', async ({ page, problems }) => {
      void problems;
      expect(await targets(page, `<input type="checkbox" id="c" style="width:20px;height:20px;margin:0"><label for="c" style="${box}">Far label</label>`)).toEqual([]);
    });

    test('a visually hidden label does not make a small control a bigger target', async ({ page, problems }) => {
      void problems;
      expect(await targets(page, `<input type="checkbox" id="d" style="width:20px;height:20px;margin:0"><label for="d" style="${hidden}">Hidden</label>`)).toEqual(['input#d']);
    });

    test('a label that is not visible does not count, and a hidden control with only hidden labels is not measured', async ({ page, problems }) => {
      void problems;
      expect(await targets(page, `<input type="checkbox" id="g" style="width:20px;height:20px;margin:0"><label for="g" style="${box};visibility:hidden">Invisible</label>`)).toEqual(['input#g']);
      expect(await targets(page, `<input type="checkbox" id="h" style="${hidden}"><label for="h" style="${hidden}">Hidden both</label>`)).toEqual([]);
    });

    test('a visually hidden control is measured by its visible label', async ({ page, problems }) => {
      void problems;
      expect(await targets(page, `<label style="${box}"><input type="radio" id="e" style="${hidden}">Big custom radio</label>`)).toEqual([]);
      expect(await targets(page, `<label style="display:block;width:30px;height:30px"><input type="radio" id="f" style="${hidden}">x</label>`)).toEqual(['input#f']);
    });

    test('a button under 44 px is flagged and one at 44 px is not', async ({ page, problems }) => {
      void problems;
      expect(await targets(page, '<button style="width:30px;height:30px">s</button>')).toEqual(['button "s"']);
      expect(await targets(page, '<button style="width:44px;height:44px">ok</button>')).toEqual([]);
    });
  });

  // The audit scans after finite animations are done (M5-5a): a half-faded color is not what the user sees once the page settles.
  test.describe('audit animation settle', () => {
    test('waits for a color transition to finish, so a scan sees the settled color', async ({ page, problems }) => {
      void problems;
      await page.setContent('<main><p id="t" style="color:rgb(255,255,255);transition:color 500ms linear">Text</p></main>');
      await page.evaluate(() => { document.getElementById('t')!.style.color = 'rgb(0, 0, 0)'; });
      expect(await page.evaluate(() => getComputedStyle(document.getElementById('t')!).color)).not.toBe('rgb(0, 0, 0)'); // mid-transition
      await waitForAnimationsToSettle(page);
      expect(await page.evaluate(() => getComputedStyle(document.getElementById('t')!).color)).toBe('rgb(0, 0, 0)');
    });

    test('does not wait for an animation that repeats forever', async ({ page, problems }) => {
      void problems;
      await page.setContent('<style>@keyframes spin{to{transform:rotate(360deg)}}</style><main><i style="display:block;width:10px;height:10px;animation:spin 1s linear infinite">.</i></main>');
      const started = Date.now();
      await waitForAnimationsToSettle(page);
      expect(Date.now() - started).toBeLessThan(500);
    });
  });
});
