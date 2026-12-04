// v2.0 M5-2: the size budget's arithmetic, pure so Vitest can test it. The CLI (scripts/report-bundle-size.ts) feeds it the
// manifests from `.next` and a gzip-size function. First Load JS per route is the gzipped size of the route's unique JS files in
// app-build-manifest.json, which reproduces the numbers `next build` prints (decision 8 of the M5 plan: deterministic size
// budgets, blocking since M5-6a).

export interface AppBuildManifest { pages: Record<string, string[]> }
export interface MiddlewareManifest { middleware: Record<string, { files: string[] }> }

export interface RouteSize { route: string; jsBytes: number; cssBytes: number; jsFiles: number }

/** "/(app)/shop/page" is the route "/shop"; "/page" is "/"; the Next layout entries and "/_not-found" are not routes. */
export function routeOfManifestKey(key: string): string | null {
  if (!key.endsWith('/page')) return null;
  const route = key.slice(0, -'/page'.length).replace(/\/\([^/]+\)/g, '') || '/';
  return route === '/_not-found' ? null : route;
}

const isJs = (file: string) => file.endsWith('.js');
const isCss = (file: string) => file.endsWith('.css');

/** Per-route JS and CSS bytes (gzipped) from the app build manifest. Each file counts once per route. */
export function routeSizes(manifest: AppBuildManifest, gzipBytes: (file: string) => number): RouteSize[] {
  const sizes: RouteSize[] = [];
  for (const [key, listed] of Object.entries(manifest.pages)) {
    const route = routeOfManifestKey(key);
    if (route === null) continue;
    const files = [...new Set(listed)];
    const js = files.filter(isJs);
    sizes.push({
      route,
      jsBytes: js.reduce((sum, file) => sum + gzipBytes(file), 0),
      cssBytes: files.filter(isCss).reduce((sum, file) => sum + gzipBytes(file), 0),
      jsFiles: js.length,
    });
  }
  return sizes.sort((a, b) => a.route.localeCompare(b.route));
}

/** The JS files every route loads (what `next build` prints as "First Load JS shared by all"), gzipped. */
export function sharedJsBytes(manifest: AppBuildManifest, gzipBytes: (file: string) => number): number {
  const sets = Object.entries(manifest.pages)
    .filter(([key]) => routeOfManifestKey(key) !== null)
    .map(([, files]) => new Set(files.filter(isJs)));
  if (sets.length === 0) return 0;
  const [first, ...rest] = sets;
  const shared = [...first].filter((file) => rest.every((set) => set.has(file)));
  return shared.reduce((sum, file) => sum + gzipBytes(file), 0);
}

/** Gzipped size of the middleware's files (the edge runtime and the middleware itself). */
export function middlewareBytes(manifest: MiddlewareManifest, gzipBytes: (file: string) => number): number {
  const files = new Set(Object.values(manifest.middleware).flatMap((entry) => entry.files));
  return [...files].reduce((sum, file) => sum + gzipBytes(file), 0);
}

export interface Baseline {
  /** What the numbers were measured on, for the report. */
  measuredOn: string;
  /** Gzipped kB (1000 bytes). */
  routes: Record<string, number>;
  sharedKb: number;
  middlewareKb: number;
  cssKb: number;
}

export interface SizeReport {
  routes: Array<{ route: string; firstLoadKb: number; baselineKb: number | null; deltaKb: number | null }>;
  sharedKb: number;
  middlewareKb: number;
  cssKb: number;
  baseline: Baseline | null;
}

export const kb = (bytes: number): number => Math.round(bytes / 100) / 10;

export function buildReport(
  routes: readonly RouteSize[], sharedBytes: number, middlewareSize: number, cssBytes: number, baseline: Baseline | null,
): SizeReport {
  return {
    routes: routes.map((r) => {
      const firstLoadKb = kb(r.jsBytes);
      const baselineKb = baseline?.routes[r.route] ?? null;
      return { route: r.route, firstLoadKb, baselineKb, deltaKb: baselineKb === null ? null : Math.round((firstLoadKb - baselineKb) * 10) / 10 };
    }),
    sharedKb: kb(sharedBytes),
    middlewareKb: kb(middlewareSize),
    cssKb: kb(cssBytes),
    baseline,
  };
}

/**
 * What breaks the size budget (M5 plan section 2.4): a route's First Load JS, the shared chunk, the middleware or total CSS above its
 * baseline by more than `marginKb`. A route with no baseline fails too, so a new page cannot skip the budget, and so does a missing
 * baseline file, so the gate never passes without comparing anything. Differences are rounded to 0.1 kB before they are compared.
 */
export function overBudget(report: SizeReport, marginKb: number): string[] {
  const { baseline } = report;
  if (!baseline) return ['scripts/perf-baseline.json is missing'];
  const over: string[] = [];
  for (const r of report.routes) {
    if (r.deltaKb === null) over.push(`${r.route} has no baseline`);
    else if (r.deltaKb > marginKb) over.push(`${r.route} +${r.deltaKb} kB`);
  }
  const totals: Array<[string, number, number]> = [
    ['shared', report.sharedKb, baseline.sharedKb], ['middleware', report.middlewareKb, baseline.middlewareKb], ['CSS', report.cssKb, baseline.cssKb],
  ];
  for (const [name, now, before] of totals) {
    const delta = Math.round((now - before) * 10) / 10;
    if (delta > marginKb) over.push(`${name} +${delta} kB`);
  }
  return over;
}

const fmtDelta = (delta: number | null): string => (delta === null ? 'new' : delta > 0 ? `+${delta}` : `${delta}`);

export function formatMarkdown(report: SizeReport): string {
  const lines = [
    '| Route | First Load JS (kB gz) | Baseline | Delta |',
    '| --- | ---: | ---: | ---: |',
    ...report.routes.map((r) => `| \`${r.route}\` | ${r.firstLoadKb} | ${r.baselineKb ?? '-'} | ${fmtDelta(r.deltaKb)} |`),
    '',
    `Shared by all routes: ${report.sharedKb} kB. Middleware: ${report.middlewareKb} kB. CSS (all files): ${report.cssKb} kB.`,
  ];
  if (report.baseline) lines.push(`Baseline: ${report.baseline.measuredOn}.`);
  return lines.join('\n');
}

/**
 * The margin of `--enforce[=<kB>]`: 5 when none is given, otherwise a finite number of at least 0. A margin that does not parse
 * must fail loudly, because `Number('x')` is NaN and every comparison with NaN is false, which would make the gate pass silently.
 */
export function parseEnforceMargin(arg: string): number {
  if (arg === '--enforce') return 5;
  const raw = arg.startsWith('--enforce=') ? arg.slice('--enforce='.length).trim() : '';
  const value = raw === '' ? NaN : Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new Error(`--enforce needs a margin in kB of 0 or more, got "${raw}"`);
  return value;
}
