import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { unguardedLoopingAnimations } from '@/design/motion-guard';

// v2.0 M5-5a (WCAG 2.3.3, M5 plan decision 5): a looping animation (spinner, pulse) must stop under prefers-reduced-motion.
// Tailwind does that with `motion-reduce:animate-none` in the same class string. The audit's reduced-motion run found two spinners
// and a pulse without it; this guard keeps new ones from landing.

describe('unguardedLoopingAnimations', () => {
  it('flags a spinner or pulse whose class string has no motion-reduce guard, in any kind of quote', () => {
    expect(unguardedLoopingAnimations(`<Icon className="size-4 animate-spin" />`)).toEqual(['size-4 animate-spin']);
    expect(unguardedLoopingAnimations(`const dot = 'bg-warning animate-pulse';`)).toEqual(['bg-warning animate-pulse']);
    expect(unguardedLoopingAnimations('const c = `size-4 ${busy ? \'animate-spin\' : \'\'}`;')).toEqual(['animate-spin']);
  });

  it('accepts a guarded animation and unrelated classes', () => {
    expect(unguardedLoopingAnimations(`<Icon className="size-4 animate-spin motion-reduce:animate-none" />`)).toEqual([]);
    expect(unguardedLoopingAnimations(`'animate-pulse rounded motion-reduce:animate-none'`)).toEqual([]);
    expect(unguardedLoopingAnimations(`'animate-none transition-colors'`)).toEqual([]);
    expect(unguardedLoopingAnimations(`'size-4 text-sm'`)).toEqual([]);
  });

  it('judges each string on its own: a guard in a neighbouring string does not count', () => {
    expect(unguardedLoopingAnimations(`'animate-spin' + 'motion-reduce:animate-none'`)).toEqual(['animate-spin']);
  });

  it('does not take animate-spin inside a longer word as the utility', () => {
    expect(unguardedLoopingAnimations(`'my-animate-spinner'`)).toEqual([]);
    expect(unguardedLoopingAnimations(`'foo-animate-spin'`)).toEqual([]);
    expect(unguardedLoopingAnimations(`'animate-spinner'`)).toEqual([]);
  });

  it('recognizes a variant prefix on the utility, and only a whole motion-reduce class as the guard', () => {
    expect(unguardedLoopingAnimations(`'hover:animate-spin'`)).toEqual(['hover:animate-spin']);
    expect(unguardedLoopingAnimations(`'animate-spin xmotion-reduce:animate-none'`)).toEqual(['animate-spin xmotion-reduce:animate-none']);
    expect(unguardedLoopingAnimations(`'animate-spin motion-reduce:animate-none-x'`)).toEqual(['animate-spin motion-reduce:animate-none-x']);
  });
});

describe('the source tree', () => {
  function walk(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path, out);
      else if (/\.(tsx?|css)$/.test(name) && !/\.test\.tsx?$/.test(name) && name !== 'motion-guard.ts') out.push(path); // the guard itself names the classes it looks for
    }
    return out;
  }

  it('has no looping animation without a reduced-motion guard', () => {
    const root = process.cwd();
    const offenders = walk(resolve(root, 'src'))
      .map((file) => [relative(root, file).split('\\').join('/'), unguardedLoopingAnimations(readFileSync(file, 'utf8'))] as const)
      .filter(([, found]) => found.length > 0);
    expect(offenders).toEqual([]);
  });
});
