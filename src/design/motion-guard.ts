// v2.0 M5-5a (WCAG 2.3.3, M5 plan decision 5): looping animations (a spinner, a pulse) must stop under prefers-reduced-motion.
// Tailwind does that with `motion-reduce:animate-none` in the same class string. This finds the quoted strings that use
// `animate-spin` or `animate-pulse` without it. Pure, so Vitest can scan the tree; the source test is
// tests/unit/design/motion-guard.test.ts.

const STRING_LITERAL = /'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g;
// The utility as a whole class: not inside a longer word such as `my-animate-spinner`, and with an optional variant prefix.
const LOOPING = /(^|[\s:])animate-(spin|pulse)(?=$|[\s'"`])/;
const GUARD = /(^|\s)motion-reduce:animate-none(?=$|\s)/;

/** The class strings (quoted strings that contain a spinner or pulse class) that lack `motion-reduce:animate-none`. */
export function unguardedLoopingAnimations(source: string): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(STRING_LITERAL)) {
    const text = match[1] ?? match[2] ?? match[3] ?? '';
    // A template literal can hold a nested quoted string (`${x ? 'animate-spin' : ''}`): its inner strings are judged on their own.
    if (match[3] !== undefined && /['"]/.test(text)) {
      found.push(...unguardedLoopingAnimations(text));
      continue;
    }
    if (LOOPING.test(text) && !GUARD.test(text)) found.push(text);
  }
  return found;
}
