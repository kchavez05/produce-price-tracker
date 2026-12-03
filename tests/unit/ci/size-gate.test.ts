import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { kb, routeOfManifestKey } from '../../../scripts/lib/bundle-size';

// v2.0 M5-6a: the bundle size budget blocks (M5 plan decision 10, thresholds in section 2.4). These tests guard the CI step and
// run the CLI over a small fake build, so the gate cannot quietly go back to advisory or pass without comparing anything.
const root = process.cwd();
const workflow = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
const scripts = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }).scripts;
const buildJob = workflow.slice(workflow.indexOf('  quality-and-build:'), workflow.indexOf('  changes:'));

describe('the size budget in CI', () => {
  const step = buildJob.split(/\n(?= {6}(?:- name:|#))/).find((part) => part.includes('npm run perf:size')) ?? '';

  it('runs in the build job after the build, enforcing a 5 kB margin', () => {
    expect(step).toMatch(/^ {8}run: npm run perf:size -- --enforce=5$/m);
    expect(buildJob.indexOf('run: npm run build')).toBeGreaterThan(-1);
    expect(buildJob.indexOf('npm run perf:size')).toBeGreaterThan(buildJob.indexOf('run: npm run build'));
  });

  it('fails the job: no continue-on-error or condition on the step or the job', () => {
    expect(step).not.toMatch(/continue-on-error|^ {8}if:/m);
    expect(buildJob).not.toMatch(/continue-on-error/);
  });

  it('is part of ci:local, after the build', () => {
    expect(scripts['ci:local']).toMatch(/npm run build && npm run perf:size -- --enforce=5 /);
  });
});

describe('npm run perf:size -- --enforce=5', () => {
  const chunk = Buffer.from('const value = 1;\n'.repeat(50));
  const chunkKb = kb(gzipSync(chunk).length);

  // Runs the report in a scratch folder holding a one-route build whose route, shared chunk, middleware and CSS are one file each.
  function run(baseline: object | null, args = ['--enforce=5']) {
    const dir = mkdtempSync(join(tmpdir(), 'size-'));
    try {
      mkdirSync(join(dir, '.next/server'), { recursive: true });
      mkdirSync(join(dir, '.next/static/css'), { recursive: true });
      mkdirSync(join(dir, 'scripts'), { recursive: true });
      writeFileSync(join(dir, '.next/app.js'), chunk);
      writeFileSync(join(dir, '.next/static/css/app.css'), chunk);
      writeFileSync(join(dir, '.next/app-build-manifest.json'), JSON.stringify({ pages: { '/shop/page': ['app.js'] } }));
      writeFileSync(join(dir, '.next/server/middleware-manifest.json'), JSON.stringify({ middleware: { '/': { files: ['app.js'] } } }));
      if (baseline) writeFileSync(join(dir, 'scripts/perf-baseline.json'), JSON.stringify(baseline));
      const env = { ...process.env };
      delete env.GITHUB_STEP_SUMMARY;
      return spawnSync(join(root, 'node_modules/.bin/tsx'), [join(root, 'scripts/report-bundle-size.ts'), ...args], { cwd: dir, encoding: 'utf8', env });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const matching = { measuredOn: 'test', routes: { '/shop': chunkKb }, sharedKb: chunkKb, middlewareKb: chunkKb, cssKb: chunkKb };

  it('passes a build that matches its baseline', () => {
    expect(routeOfManifestKey('/shop/page')).toBe('/shop');
    const result = run(matching);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('fails a build over budget and names what is over, with how to record an approved increase', () => {
    const result = run({ ...matching, cssKb: chunkKb - 6 });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Over the size budget (margin 5 kB): CSS +6 kB');
    expect(result.stderr).toContain('--update-baseline --reason=');
  });

  it('fails when there is no baseline to compare with', () => {
    const result = run(null);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('scripts/perf-baseline.json is missing');
  });

  it('only reports without --enforce', () => {
    expect(run({ ...matching, cssKb: 0 - 100 }, []).status).toBe(0);
    expect(run(null, []).status).toBe(0);
  });
});
