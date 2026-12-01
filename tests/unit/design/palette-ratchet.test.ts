import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { countRawPaletteClasses, filesWithRawPalette } from '@/design/palette-ratchet';

describe('countRawPaletteClasses', () => {
  it('counts raw palette utilities, including variants and opacity', () => {
    const source = 'className="bg-slate-50 text-emerald-600 hover:bg-emerald-50 dark:border-slate-700 md:focus:ring-blue-500/50 from-amber-100"';
    expect(countRawPaletteClasses(source)).toBe(6);
  });
  it('ignores semantic tokens, white/black and look-alikes', () => {
    const source = 'bg-surface text-muted border-border-strong bg-white text-black bg-slate size-4 text-sm bg-accent/50 xbg-slate-50';
    expect(countRawPaletteClasses(source)).toBe(0);
  });
});

describe('filesWithRawPalette', () => {
  it('lists only the files that use raw palette classes, with their counts', () => {
    expect(filesWithRawPalette({ 'a.tsx': 'bg-slate-50 text-emerald-600', 'b.tsx': 'bg-surface text-muted', 'c.css': 'border-red-500' }))
      .toEqual({ 'a.tsx': 2, 'c.css': 1 });
  });
});

describe('the source tree (M4-10b)', () => {
  function walk(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path, out);
      else if (/\.(tsx?|css)$/.test(name)) out.push(path);
    }
    return out;
  }
  it('has no raw palette classes and no baseline that could allow some', () => {
    const src = resolve(process.cwd(), 'src');
    const sources = Object.fromEntries(walk(src).map((file) => [relative(process.cwd(), file), readFileSync(file, 'utf8')]));
    expect(filesWithRawPalette(sources)).toEqual({});
    expect(existsSync(resolve(src, 'design/palette-baseline.json'))).toBe(false);
  });
});

describe('npm run design:palette (M4-10b)', () => {
  const repo = process.cwd();
  // Runs the check script in a scratch folder whose src holds the given files.
  function check(files: Record<string, string>, args: string[] = []) {
    const dir = mkdtempSync(join(tmpdir(), 'palette-'));
    try {
      for (const [file, source] of Object.entries(files)) {
        mkdirSync(join(dir, 'src', file, '..'), { recursive: true });
        writeFileSync(join(dir, 'src', file), source);
      }
      return spawnSync(join(repo, 'node_modules/.bin/tsx'), [join(repo, 'scripts/check-palette-ratchet.ts'), ...args], { cwd: dir, encoding: 'utf8' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  it('passes a tree with semantic tokens only', () => {
    const run = check({ 'a.tsx': '<div className="bg-surface text-muted" />' });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('no raw palette classes');
  });
  it('fails on a single raw palette class and names the file, ignoring tests', () => {
    const run = check({ 'ok.tsx': '<div className="bg-surface" />', 'deep/bad.tsx': '<p className="text-emerald-600" />', 'x.test.ts': 'bg-slate-50' });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('src/deep/bad.tsx: 1');
    expect(run.stderr).not.toContain('x.test.ts');
  });
  it('refuses to write a baseline', () => {
    for (const flag of ['--update', '--init']) expect(check({ 'a.tsx': '' }, [flag]).status).toBe(1);
  });
});
