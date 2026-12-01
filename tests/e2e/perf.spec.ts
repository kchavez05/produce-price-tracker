import { DashboardPage } from './pages/DashboardPage';
import {
  coldGuest, domStats, installObservers, measureInteraction, paintDelay, readLab, throttle, writeResult, THROTTLE,
} from './support/perf';
import { blockingTimeProxy, cumulativeLayoutShift, interactionDuration, largestContentfulPaint, summarize, type Summary } from './support/perf-rules';
import { expect, test } from '@playwright/test';

// v2.0 M5-2 performance harness, lab timing (advisory). Chromium with Lighthouse's mobile throttling (4x CPU, 1.6 Mbit/s, 150 ms)
// at 390x844, a fresh cold context per run, RUNS runs per page, medians reported with their spread. Lab numbers are a gate proxy,
// not a claim about real users, and Chromium on Linux is not Safari on the iPad mini: felt performance is checked on the devices
// (M5-3). Thresholds are set from the first report (M5 plan decision 8); nothing here fails on a number. Results go to perf-results/.

const RUNS = 5;
/** Time after the load event during which long tasks still count toward the blocking time proxy, and the wait that lets LCP settle. */
const SETTLE_MS = 3_000;

// `content` is the element that shows the page's real content has arrived (LCP can be the page chrome, which paints first): the time
// until it is visible is reported as "content ms".
const PAGES = [
  { path: '/shop', name: 'shop', content: 'a[href^="/shop/deal/"]' },
  { path: '/pantry', name: 'pantry', content: 'input[placeholder^="Try lentils"]' },
  { path: '/plan', name: 'plan', content: 'a[href^="/plan/dish/"]' },
  { path: '/settings', name: 'settings', content: 'button:has-text("Location")' },
  { path: '/data', name: 'data', content: 'main table, main [role="table"], main svg' },
  { path: '/welcome', name: 'welcome', content: 'h1', firstRun: true },
];

interface PageResult { path: string; lcpMs: Summary; fcpMs: Summary; contentMs: Summary; cls: Summary; tbtProxyMs: Summary; jsTransferKb: Summary }
const lab: PageResult[] = [];

test.describe('lab timing', () => {
  test.setTimeout(240_000);
  for (const spec of PAGES) {
    test.describe(spec.name, () => {
      test(`lab timing ${spec.path}`, async ({ browser, baseURL }, testInfo) => {
        const runs = { lcp: [] as number[], fcp: [] as number[], content: [] as number[], cls: [] as number[], tbt: [] as number[], js: [] as number[] };
        for (let i = 0; i < RUNS; i++) {
          const page = await coldGuest(browser, testInfo, baseURL, spec.firstRun); // a new context each time: cold cache, new guest
          await installObservers(page);
          await throttle(page);
          const contentShown = page.locator(spec.content).first().waitFor({ state: 'visible', timeout: 30_000 })
            .then(() => page.evaluate(() => performance.now())).catch(() => NaN);
          await page.goto(spec.path, { waitUntil: 'load' });
          runs.content.push(await contentShown);
          await page.waitForTimeout(SETTLE_MS);
          const raw = await readLab(page);
          runs.lcp.push(largestContentfulPaint(raw.lcp));
          runs.fcp.push(raw.fcp);
          runs.cls.push(cumulativeLayoutShift(raw.shifts));
          runs.tbt.push(blockingTimeProxy(raw.longTasks, raw.fcp, raw.loadEnd + SETTLE_MS));
          runs.js.push(raw.jsTransferBytes / 1000);
          await page.context().close();
        }
        lab.push({ path: spec.path, lcpMs: summarize(runs.lcp), fcpMs: summarize(runs.fcp), contentMs: summarize(runs.content), cls: summarize(runs.cls), tbtProxyMs: summarize(runs.tbt), jsTransferKb: summarize(runs.js) });
        expect(runs.lcp.some((v) => Number.isFinite(v)), 'at least one run reported an LCP').toBe(true);
      });
    });
  }

  test.afterAll(() => {
    if (lab.length === 0) return;
    const ordered = PAGES.map((p) => lab.find((r) => r.path === p.path)).filter((r): r is PageResult => Boolean(r));
    const f = (s: Summary, digits = 0) => (Number.isFinite(s.median) ? `${s.median.toFixed(digits)} (${s.min.toFixed(digits)}-${s.max.toFixed(digits)})` : 'n/a');
    const markdown = [
      `### Lab timing (M5-2, advisory): ${RUNS} cold runs per page, median (min-max), Chromium ${THROTTLE.cpuRate}x CPU, ${THROTTLE.downKbps / 1000} Mbit/s, ${THROTTLE.latencyMs} ms, 390x844`,
      '',
      '| Page | LCP ms | FCP ms | Content ms | CLS | TBT proxy ms | JS transferred kB |',
      '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
      ...ordered.map((r) => `| \`${r.path}\` | ${f(r.lcpMs)} | ${f(r.fcpMs)} | ${f(r.contentMs)} | ${f(r.cls, 3)} | ${f(r.tbtProxyMs)} | ${f(r.jsTransferKb, 1)} |`),
      '',
      'Core Web Vitals "good" for reference: LCP 2500 ms, CLS 0.1, INP 200 ms. LCP is often the page chrome; content ms is when the first real content element is visible. The TBT proxy counts long tasks after FCP until the load event plus 3 s.',
    ].join('\n');
    writeResult('lab', { throttle: THROTTLE, runs: RUNS, pages: ordered }, markdown);
  });
});

// The Shop's Deals list (M5 plan decision 11): rendered DOM size as the list is expanded, and how long each interaction takes.
test.describe('shop list', () => {
  test.setTimeout(240_000);
  test('DOM size and interaction timing', async ({ browser, baseURL }, testInfo) => {
    const steps: Array<{ action: string; durationMs: Summary }> = [];
    const growth: Array<{ deals: number; nodes: number; maxDepth: number }> = [];
    const samples = new Map<string, number[]>();
    const record = (name: string, ms: number) => samples.set(name, [...(samples.get(name) ?? []), ms]);

    for (let run = 0; run < RUNS; run++) {
      const page = await coldGuest(browser, testInfo, baseURL);
      const home = new DashboardPage(page);
      await installObservers(page);
      await throttle(page);
      await page.goto('/shop');
      await expect(home.priceCards.first()).toBeVisible();
      await page.waitForTimeout(1_000);

      const dealCount = () => page.locator('a[href^="/shop/deal/"]').count();
      if (run === 0) growth.push({ deals: await dealCount(), ...(await domStats(page)) });

      const time = async (name: string, action: () => Promise<unknown>) => record(name, interactionDuration(await measureInteraction(page, action)));
      // A select's change event is not an Event Timing event, so those are timed to the next paint (it includes the browser's own dispatch).
      const timePaint = async (name: string, action: () => Promise<unknown>) => record(name, await paintDelay(page, action));
      await time('category chip: Meat', () => page.getByRole('group', { name: 'Category' }).getByRole('button', { name: 'Meat' }).click());
      await time('category chip: All', () => page.getByRole('group', { name: 'Category' }).getByRole('button', { name: 'All' }).click());
      await time('open Filters sheet', () => page.getByRole('button', { name: /^Filters/ }).click());
      await timePaint('sort: lowest cost (to next paint)', () => page.getByLabel('Sort by').selectOption('LOWEST_PRICE'));
      await timePaint('store filter: ALDI (to next paint)', () => page.getByLabel('Store').selectOption('ALDI'));
      await timePaint('store filter: all stores (to next paint)', () => page.getByLabel('Store').selectOption('ALL'));
      await timePaint('sort: best value (to next paint)', () => page.getByLabel('Sort by').selectOption('VALUE_SCORE'));
      await page.keyboard.press('Escape');

      let more = page.getByRole('button', { name: /^Show \d+ more/ });
      let clicks = 0;
      while ((await more.count()) > 0 && clicks < 30) {
        await time('Show 12 more', () => more.click());
        clicks++;
        if (run === 0) growth.push({ deals: await dealCount(), ...(await domStats(page)) });
        more = page.getByRole('button', { name: /^Show \d+ more/ });
      }
      await time('view: Trip', () => home.tab('Trip').click());
      await time('view: Radar', () => home.tab('Radar').click());
      await time('view: Deals', () => home.tab('Deals').click());
      await page.context().close();
    }

    for (const [action, values] of samples) steps.push({ action, durationMs: summarize(values) });
    const f = (s: Summary) => (Number.isFinite(s.median) ? `${s.median.toFixed(0)} (${s.min.toFixed(0)}-${s.max.toFixed(0)})` : 'n/a');
    const markdown = [
      `### Shop list (M5-2, advisory): ${RUNS} runs, same throttling, median (min-max)`,
      '',
      '| Deals shown | DOM nodes | Max depth |',
      '| ---: | ---: | ---: |',
      ...growth.map((g) => `| ${g.deals} | ${g.nodes} | ${g.maxDepth} |`),
      '',
      '| Interaction | ms |',
      '| --- | ---: |',
      ...steps.map((s) => `| ${s.action} | ${f(s.durationMs)} |`),
      '',
      'Click interactions are the longest Event Timing entry; those faster than 16 ms are not reported by Event Timing and show as n/a. Select changes are timed to the next paint. The INP "good" threshold is 200 ms.',
    ].join('\n');
    writeResult('shop-list', { runs: RUNS, growth, interactions: steps }, markdown);
    expect(growth.length).toBeGreaterThan(0);
  });
});
