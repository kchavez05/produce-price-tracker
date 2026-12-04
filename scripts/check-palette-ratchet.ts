import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { filesWithRawPalette } from '../src/design/palette-ratchet';
import { unmarkedColors } from './lib/color-literals';

// v2.0 M4-10b: the palette ratchet reached zero, so there is no baseline any more: any raw Tailwind palette class in src fails.
// M5-6b: so does a hex color outside src/design that has no `palette-ok: <reason>` marker (scripts/lib/color-literals.ts).
const root = process.cwd();

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(tsx?|css)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

if (process.argv.includes('--update') || process.argv.includes('--init')) {
  console.error('There is no palette baseline any more (M4-10b): the allowed count of raw palette classes is zero.');
  process.exit(1);
}

const sources = Object.fromEntries(
  walk(resolve(root, 'src')).map((file) => [relative(root, file).split('\\').join('/'), readFileSync(file, 'utf8')]),
);
const found = filesWithRawPalette(sources);
const files = Object.keys(found).sort();
if (files.length > 0) {
  console.error('Raw palette classes found. Use semantic token utilities (bg-surface, text-muted, border-border-strong) instead:');
  for (const file of files) console.error(`  ${file}: ${found[file]}`);
}
const colors = Object.keys(sources).sort()
  .filter((file) => !file.startsWith('src/design/'))
  .flatMap((file) => unmarkedColors(file, sources[file]).map((f) => `${file}:${f.line} ${f.literal}`));
if (colors.length > 0) {
  console.error('Hex colors found outside src/design. Use a token, or, for a color that must stay literal, add a comment `palette-ok: <reason>` on its line or the line above:');
  for (const color of colors) console.error(`  ${color}`);
}
if (files.length > 0 || colors.length > 0) process.exit(1);
console.log('Palette check OK: no raw palette classes in src, and every hex color outside src/design is marked.');
