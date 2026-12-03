import { mkdirSync, readFileSync, readdirSync, existsSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  buildReport, formatMarkdown, middlewareBytes, overBudget, parseEnforceMargin, routeSizes, sharedJsBytes,
  type AppBuildManifest, type Baseline, type MiddlewareManifest,
} from './lib/bundle-size';

// v2.0 M5-2: size budget report over a finished `next build` (reads `.next`). It prints the table, writes perf-results/size.json and
// size.md, and appends to the GitHub step summary when there is one. Without a flag it only reports and exits 0. With
// `--enforce[=<margin kB>]` (the CI build job, M5-6a) it fails when a route, the shared chunk, the middleware or total CSS is above its
// baseline by more than the margin (default 5), when a route has no baseline, or when there is no baseline file. There is no bypass flag:
// an increase the owner approves in a PR comment is recorded in that PR with `--update-baseline --reason="..."`.

const root = process.cwd();
const next = join(root, '.next');
const gz = (file: string) => gzipSync(readFileSync(join(next, file))).length;
const baselinePath = join(root, 'scripts', 'perf-baseline.json');

if (!existsSync(join(next, 'app-build-manifest.json'))) {
  console.error('No build found: run `npm run build` first.');
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(join(next, 'app-build-manifest.json'), 'utf8')) as AppBuildManifest;
const middleware = JSON.parse(readFileSync(join(next, 'server', 'middleware-manifest.json'), 'utf8')) as MiddlewareManifest;
const cssDir = join(next, 'static', 'css');
const cssBytes = existsSync(cssDir) ? readdirSync(cssDir).filter((f) => f.endsWith('.css')).reduce((sum, f) => sum + gz(join('static', 'css', f)), 0) : 0;

const baseline = existsSync(baselinePath) ? (JSON.parse(readFileSync(baselinePath, 'utf8')) as Baseline) : null;
const report = buildReport(routeSizes(manifest, gz), sharedJsBytes(manifest, gz), middlewareBytes(middleware, gz), cssBytes, baseline);

if (process.argv.includes('--update-baseline')) {
  const reason = process.argv.find((arg) => arg.startsWith('--reason='))?.slice('--reason='.length);
  if (!reason) {
    console.error('Pass --reason="<what this baseline was measured on>".');
    process.exit(1);
  }
  const updated: Baseline = {
    measuredOn: reason,
    routes: Object.fromEntries(report.routes.map((r) => [r.route, r.firstLoadKb])),
    sharedKb: report.sharedKb, middlewareKb: report.middlewareKb, cssKb: report.cssKb,
  };
  writeFileSync(baselinePath, `${JSON.stringify(updated, null, 2)}\n`);
  console.log(`Wrote ${baselinePath}`);
  process.exit(0);
}

const markdown = formatMarkdown(report);
mkdirSync(join(root, 'perf-results'), { recursive: true });
writeFileSync(join(root, 'perf-results', 'size.json'), `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(join(root, 'perf-results', 'size.md'), `${markdown}\n`);
console.log(markdown);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Bundle size\n\n${markdown}\n`);

const enforce = process.argv.find((arg) => arg === '--enforce' || arg.startsWith('--enforce='));
if (enforce) {
  let margin: number;
  try {
    margin = parseEnforceMargin(enforce);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
  const over = overBudget(report, margin);
  if (over.length > 0) {
    console.error(`Over the size budget (margin ${margin} kB): ${over.join(', ')}`);
    console.error('Make the build smaller. If the owner approves the increase in a PR comment (a new route included), record it in that PR:');
    console.error('  npm run build && npm run perf:size -- --update-baseline --reason="<why, and who approved it>"');
    process.exit(1);
  }
}
