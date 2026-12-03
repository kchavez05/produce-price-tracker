import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// v2.0 M5-6c: the audit blocks. These tests guard the CI job, so it cannot quietly go back to advisory. What counts as a failure
// is the pure rule blockingFindings (audit-rules.test.ts); that a failure really fails a test is checked in tests/e2e/support.spec.ts.
const workflow = readFileSync(join(process.cwd(), '.github/workflows/ci.yml'), 'utf8');
const job = (from: string, to: string) => workflow.slice(workflow.indexOf(`  ${from}:`), workflow.indexOf(`  ${to}:`));
// The slice ends at the next job, so its leading comment comes along; only the job's own lines are judged.
const audit = job('browser-audit', 'browser-perf').split('\n').filter((line) => !line.trim().startsWith('#')).join('\n');

describe('the audit job in CI', () => {
  it('fails the run: no continue-on-error, and no advisory name', () => {
    expect(audit).not.toMatch(/continue-on-error/);
    expect(audit).toMatch(/^ {4}name: Browser Audit \(shard \$\{\{ matrix\.shard \}\}\/4\)$/m);
  });

  it('runs all four shards on the Tier 3 triggers', () => {
    expect(audit).toMatch(/shard: \[1, 2, 3, 4\]/);
    expect(audit).toMatch(/^ {8}run: npm run test:e2e:audit -- --shard=\$\{\{ matrix\.shard \}\}\/4$/m);
    expect(audit).toContain("contains(github.event.pull_request.labels.*.name, 'run-tier3')");
    expect(audit).toContain("github.base_ref == 'main'");
  });

  it('leaves timing and visual snapshots advisory', () => {
    expect(job('browser-perf', 'visual-snapshots')).toMatch(/^ {4}continue-on-error: true$/m);
    expect(workflow.slice(workflow.indexOf('  visual-snapshots:'))).toMatch(/^ {4}continue-on-error: true$/m);
  });
});
