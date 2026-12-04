import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Browser, CDPSession, Page, TestInfo } from '@playwright/test';
import type { EventTiming, LayoutShift, LcpEntry, LongTask } from './perf-rules';

// Browser side of the v2.0 M5-2 lab timing: throttling and raw entries only; the arithmetic is in perf-rules.ts.

/** Lighthouse's mobile defaults: 4x CPU slowdown, 1.6 Mbit/s down, 750 kbit/s up, 150 ms round trip. */
export const THROTTLE = { cpuRate: 4, latencyMs: 150, downKbps: 1600, upKbps: 750 } as const;

export async function throttle(page: Page): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE.cpuRate });
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: THROTTLE.latencyMs,
    downloadThroughput: (THROTTLE.downKbps * 1000) / 8,
    uploadThroughput: (THROTTLE.upKbps * 1000) / 8,
  });
  return cdp;
}

interface PerfStore { lcp: LcpEntry[]; shifts: LayoutShift[]; longTasks: LongTask[]; fcp: number; events: Array<EventTiming & { startTime: number }> }

/** Install observers before any page script runs. Buffered, so entries from before the observer also arrive. */
export async function installObservers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const store = { lcp: [], shifts: [], longTasks: [], fcp: NaN, events: [] } as unknown as {
      lcp: Array<{ startTime: number; size: number }>; shifts: Array<{ value: number; startTime: number; hadRecentInput: boolean }>;
      longTasks: Array<{ startTime: number; duration: number }>; fcp: number;
      events: Array<{ name: string; duration: number; interactionId: number; startTime: number }>;
    };
    (window as unknown as { __perf: typeof store }).__perf = store;
    const watch = (type: string, handle: (entry: PerformanceEntry & Record<string, number | boolean | string>) => void, extra: object = {}) => {
      try {
        new PerformanceObserver((list) => list.getEntries().forEach((e) => handle(e as never))).observe({ type, buffered: true, ...extra } as PerformanceObserverInit);
      } catch { /* the entry type is not supported here */ }
    };
    watch('largest-contentful-paint', (e) => store.lcp.push({ startTime: e.startTime, size: Number(e.size) }));
    watch('layout-shift', (e) => store.shifts.push({ value: Number(e.value), startTime: e.startTime, hadRecentInput: Boolean(e.hadRecentInput) }));
    watch('longtask', (e) => store.longTasks.push({ startTime: e.startTime, duration: e.duration }));
    watch('paint', (e) => { if (e.name === 'first-contentful-paint') store.fcp = e.startTime; });
    watch('event', (e) => store.events.push({ name: e.name, duration: e.duration, interactionId: Number(e.interactionId ?? 0), startTime: e.startTime }), { durationThreshold: 16 });
  });
}

export interface RawLab extends PerfStore { loadEnd: number; jsTransferBytes: number }

export async function readLab(page: Page): Promise<RawLab> {
  return page.evaluate(() => {
    const store = (window as unknown as { __perf: PerfStore }).__perf;
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const js = (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
      .filter((r) => r.initiatorType === 'script' || r.name.endsWith('.js'))
      .reduce((sum, r) => sum + (r.transferSize || 0), 0);
    return { ...store, loadEnd: nav?.loadEventEnd ?? NaN, jsTransferBytes: js };
  });
}

/** Rendered DOM elements on the page, and the deepest nesting. */
export async function domStats(page: Page): Promise<{ nodes: number; maxDepth: number }> {
  return page.evaluate(() => {
    let maxDepth = 0;
    const all = document.getElementsByTagName('*');
    for (const el of Array.from(all)) {
      let depth = 0;
      for (let node: Element | null = el; node; node = node.parentElement) depth++;
      if (depth > maxDepth) maxDepth = depth;
    }
    return { nodes: all.length, maxDepth };
  });
}

/** Run an action and return the event timing entries it caused (the lab stand-in for INP). */
export async function measureInteraction(page: Page, action: () => Promise<unknown>): Promise<EventTiming[]> {
  const t0 = await page.evaluate(() => performance.now());
  await action();
  await page.waitForTimeout(500); // Event Timing entries are delivered after the next paint
  return page.evaluate((from) => (window as unknown as { __perf: PerfStore }).__perf.events.filter((e) => e.startTime >= from), t0);
}

export function writeResult(name: string, data: unknown, markdown?: string): void {
  const dir = join(process.cwd(), 'perf-results');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.json`), `${JSON.stringify(data, null, 2)}\n`);
  if (markdown) writeFileSync(join(dir, `${name}.md`), `${markdown}\n`);
}

const SETUP_COMPLETED_KEY = 'pantrybot_setup_completed_v20';

/**
 * A cold guest in a fresh context for lab timing. It does not use the shared fixtures: they pin the clock with page.clock and stub
 * routes, which patch the performance timeline and the network timings these measurements read. A run on a device that has already
 * been set up opens where the test says; `firstRun` leaves the welcome setup in place.
 */
export async function coldGuest(browser: Browser, testInfo: TestInfo, baseURL: string | undefined, firstRun = false): Promise<Page> {
  const context = await browser.newContext({ ...testInfo.project.use, baseURL });
  const page = await context.newPage();
  if (!firstRun) {
    await page.addInitScript((key) => {
      try { if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, '1'); } catch { /* storage unavailable */ }
    }, SETUP_COMPLETED_KEY);
  }
  return page;
}

/** Time from the action to the next two animation frames, for changes that fire no pointer or key event (a select's change). */
export async function paintDelay(page: Page, action: () => Promise<unknown>): Promise<number> {
  const t0 = await page.evaluate(() => performance.now());
  await action();
  const t1 = await page.evaluate(() => new Promise<number>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));
  return t1 - t0;
}
