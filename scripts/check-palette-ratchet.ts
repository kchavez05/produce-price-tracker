import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { filesWithRawPalette } from '../src/design/palette-ratchet';

// v2.0 M4-10b: the palette ratchet reached zero, so there is no baseline any more: any raw Tailwind palette class in src fails.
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
  process.exit(1);
}
console.log('Palette check OK: no raw palette classes in src.');
