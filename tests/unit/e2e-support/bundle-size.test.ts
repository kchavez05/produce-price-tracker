import { describe, expect, it } from 'vitest';
import {
  buildReport, formatMarkdown, kb, middlewareBytes, overBudget, parseEnforceMargin, routeOfManifestKey, routeSizes, sharedJsBytes,
  type AppBuildManifest, type Baseline,
} from '../../../scripts/lib/bundle-size';

const sizes: Record<string, number> = {
  'static/chunks/framework.js': 60_000, 'static/chunks/main.js': 40_000, 'static/chunks/shop.js': 50_000, 'static/chunks/plan.js': 70_000,
  'static/css/app.css': 12_000, 'server/edge.js': 1_000, 'server/mw.js': 90_000,
};
const gz = (file: string) => sizes[file] ?? 0;
const manifest: AppBuildManifest = {
  pages: {
    '/layout': ['static/chunks/framework.js'],
    '/_not-found/page': ['static/chunks/framework.js', 'static/chunks/main.js'],
    '/(app)/shop/page': ['static/chunks/framework.js', 'static/chunks/main.js', 'static/chunks/shop.js', 'static/css/app.css', 'static/chunks/shop.js'],
    '/(app)/plan/page': ['static/chunks/framework.js', 'static/chunks/main.js', 'static/chunks/plan.js'],
    '/page': ['static/chunks/framework.js', 'static/chunks/main.js'],
  },
};

describe('routeOfManifestKey', () => {
  it('drops the page suffix and route groups, and ignores layouts and the not-found page', () => {
    expect(routeOfManifestKey('/(app)/shop/page')).toBe('/shop');
    expect(routeOfManifestKey('/(app)/shop/deal/[id]/page')).toBe('/shop/deal/[id]');
    expect(routeOfManifestKey('/page')).toBe('/');
    expect(routeOfManifestKey('/data/page')).toBe('/data');
    expect(routeOfManifestKey('/layout')).toBeNull();
    expect(routeOfManifestKey('/_not-found/page')).toBeNull();
  });
});

describe('routeSizes', () => {
  it('sums each unique JS file once per route and CSS separately, sorted by route', () => {
    expect(routeSizes(manifest, gz)).toEqual([
      { route: '/', jsBytes: 100_000, cssBytes: 0, jsFiles: 2 },
      { route: '/plan', jsBytes: 170_000, cssBytes: 0, jsFiles: 3 },
      { route: '/shop', jsBytes: 150_000, cssBytes: 12_000, jsFiles: 3 },
    ]);
  });
});

describe('sharedJsBytes', () => {
  it('is the JS every route loads', () => {
    expect(sharedJsBytes(manifest, gz)).toBe(100_000);
    expect(sharedJsBytes({ pages: {} }, gz)).toBe(0);
  });
});

describe('middlewareBytes', () => {
  it('sums the middleware files once', () => {
    expect(middlewareBytes({ middleware: { '/': { files: ['server/edge.js', 'server/mw.js'] }, '/x': { files: ['server/mw.js'] } } }, gz)).toBe(91_000);
  });
});

const baseline: Baseline = { measuredOn: 'test build', routes: { '/shop': 148, '/plan': 171 }, sharedKb: 100, middlewareKb: 91, cssKb: 12 };

const full: Baseline = { ...baseline, routes: { ...baseline.routes, '/': 100 } };

describe('buildReport and overBudget', () => {
  const report = buildReport(routeSizes(manifest, gz), 100_000, 91_000, 12_000, baseline);

  it('rounds to 0.1 kB and reports the delta against the baseline, null for a new route', () => {
    expect(kb(156_449)).toBe(156.4);
    expect(report.routes).toEqual([
      { route: '/', firstLoadKb: 100, baselineKb: null, deltaKb: null },
      { route: '/plan', firstLoadKb: 170, baselineKb: 171, deltaKb: -1 },
      { route: '/shop', firstLoadKb: 150, baselineKb: 148, deltaKb: 2 },
    ]);
  });

  it('flags only what is over the baseline by more than the margin', () => {
    const complete = buildReport(routeSizes(manifest, gz), 100_000, 91_000, 12_000, full);
    expect(overBudget(complete, 5)).toEqual([]);
    expect(overBudget(complete, 2)).toEqual([]); // exactly at the margin is within budget
    expect(overBudget(complete, 1)).toEqual(['/shop +2 kB']);
    const bigger = buildReport(routeSizes(manifest, gz), 110_000, 100_000, 12_000, full);
    expect(overBudget(bigger, 5)).toEqual(['shared +10 kB', 'middleware +9 kB']);
  });

  it('fails a route that has no baseline, so a new page cannot skip the budget (M5-6a)', () => {
    expect(overBudget(report, 5)).toEqual(['/ has no baseline']);
  });

  it('flags total CSS over its baseline by more than the margin (M5-6a)', () => {
    const styled = buildReport(routeSizes(manifest, gz), 100_000, 91_000, 18_000, full);
    expect(overBudget(styled, 5)).toEqual(['CSS +6 kB']);
    expect(overBudget(styled, 6)).toEqual([]);
  });

  it('compares the rounded difference, so a figure exactly at the margin is not failed by floating point (M5-6a)', () => {
    const exact: Baseline = { ...full, sharedKb: 3.3, middlewareKb: 3.3, cssKb: 3.3 };
    const atMargin = buildReport(routeSizes(manifest, gz), 8_300, 8_300, 8_300, exact);
    expect(8.3 - 3.3).toBeGreaterThan(5); // the raw subtraction is just over the margin
    expect(overBudget(atMargin, 5)).toEqual([]);
  });

  it('formats a markdown table with a delta column and the shared figures', () => {
    const text = formatMarkdown(report);
    expect(text).toContain('| `/shop` | 150 | 148 | +2 |');
    expect(text).toContain('| `/plan` | 170 | 171 | -1 |');
    expect(text).toContain('| `/` | 100 | - | new |');
    expect(text).toContain('Shared by all routes: 100 kB. Middleware: 91 kB. CSS (all files): 12 kB.');
    expect(text).toContain('Baseline: test build.');
  });
});

describe('parseEnforceMargin', () => {
  it('defaults to 5 kB and reads a numeric margin, 0 included', () => {
    expect(parseEnforceMargin('--enforce')).toBe(5);
    expect(parseEnforceMargin('--enforce=2.5')).toBe(2.5);
    expect(parseEnforceMargin('--enforce=0')).toBe(0);
  });

  it('throws on a margin that is empty, not a number or negative, so the gate cannot pass silently', () => {
    for (const arg of ['--enforce=', '--enforce=abc', '--enforce=-1', '--enforce=Infinity', '--enforce=NaN']) {
      expect(() => parseEnforceMargin(arg)).toThrow(/needs a margin in kB/);
    }
  });
});
