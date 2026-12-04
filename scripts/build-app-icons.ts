/**
 * v2.0 M4-9 step 3: renders the PNG app icons from scripts/assets/app-icon.svg (full bleed: no rounded tile, no ring).
 *
 *   npm run design:icons
 *
 * Writes src/app/apple-icon.png (180 px, picked up by Next as the apple-touch-icon) and public/icons/icon-192.png,
 * icon-512.png and icon-maskable-512.png. The maskable one shrinks the artwork to the central 80% so a circular or
 * squircle mask cannot cut it. The PNGs are committed; rerun this only when the artwork changes. It uses sharp, a direct
 * dev dependency (M4-10c; Next also uses it for image optimization). The source has no text, only paths, so the output does
 * not depend on the machine's fonts. Output has no alpha channel, because iOS fills transparency with black.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import sharp from 'sharp';

export const MASKABLE_SCALE = 0.8;

const root = process.cwd();
const source = readFileSync(resolve(root, 'scripts/assets/app-icon.svg'), 'utf8');

function maskable(svg: string): string {
  const offset = (128 * (1 - MASKABLE_SCALE)) / 2;
  const marker = '<g id="artwork">';
  if (!svg.includes(marker)) throw new Error(`app-icon.svg must wrap its artwork in ${marker}`);
  return svg.replace(marker, `<g id="artwork" transform="translate(${offset} ${offset}) scale(${MASKABLE_SCALE})">`);
}

const outputs: Array<{ path: string; size: number; svg: string }> = [
  { path: 'src/app/apple-icon.png', size: 180, svg: source },
  { path: 'public/icons/icon-192.png', size: 192, svg: source },
  { path: 'public/icons/icon-512.png', size: 512, svg: source },
  { path: 'public/icons/icon-maskable-512.png', size: 512, svg: maskable(source) },
];

async function main() {
  for (const { path, size, svg } of outputs) {
    const target = resolve(root, path);
    mkdirSync(dirname(target), { recursive: true });
    await sharp(Buffer.from(svg), { density: (72 * size) / 128 })
      .resize(size, size)
      .removeAlpha()
      .png({ compressionLevel: 9 })
      .toFile(target);
    console.log(`wrote ${path} (${size} px)`);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
