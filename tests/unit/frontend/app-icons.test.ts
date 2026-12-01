import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import manifest from '@/app/manifest';

// v2.0 M4-9 step 3: iOS showed a generated letter tile for the home-screen app on both owner devices (checklist O3), so the
// app ships PNG icons: a 180 px apple-touch-icon (Next's src/app/apple-icon.png convention) and 192/512 manifest icons, the
// 512 maskable one with the artwork inside the safe zone. They are rendered by scripts/build-app-icons.ts from a full-bleed
// source, so iOS's own rounded mask does not frame a second rounded tile.
const root = process.cwd();

function pngInfo(path: string) {
  const bytes = readFileSync(resolve(root, path));
  return {
    signature: bytes.subarray(0, 8).toString('hex'),
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    colorType: bytes[25],
  };
}

const PNG_SIGNATURE = '89504e470d0a1a0a';

describe('app icons (M4-9 step 3)', () => {
  it.each([
    ['src/app/apple-icon.png', 180],
    ['public/icons/icon-192.png', 192],
    ['public/icons/icon-512.png', 512],
    ['public/icons/icon-maskable-512.png', 512],
  ])('%s is a %i px square PNG with no transparency', (path, size) => {
    const info = pngInfo(path);
    expect(info.signature).toBe(PNG_SIGNATURE);
    expect([info.width, info.height]).toEqual([size, size]);
    // Color type 2 is RGB without alpha: iOS fills transparent icon pixels with black.
    expect(info.colorType).toBe(2);
  });

  it('lists the PNG icons in the manifest, with a maskable 512 and no SVG claiming to be maskable', () => {
    const icons = manifest().icons ?? [];
    expect(icons).toContainEqual({ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' });
    expect(icons).toContainEqual({ src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' });
    expect(icons).toContainEqual({ src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' });
    expect(icons.filter((icon) => icon.type === 'image/svg+xml' && icon.purpose === 'maskable')).toEqual([]);
    // Every listed icon is served: from public/, or src/app/icon.svg through Next's file convention.
    for (const icon of icons) {
      const file = icon.src === '/icon.svg' ? 'src/app/icon.svg' : `public${icon.src}`;
      expect(existsSync(resolve(root, file)), icon.src).toBe(true);
    }
    expect(icons[0]?.type, 'a PNG comes first').toBe('image/png');
  });

  it('renders from a full-bleed source: square corners and no inner ring', () => {
    const source = readFileSync(resolve(root, 'scripts/assets/app-icon.svg'), 'utf8');
    const background = source.match(/<rect[^>]*width="128"[^>]*>/)?.[0] ?? '';
    expect(background).toContain('height="128"');
    expect(background).not.toMatch(/\brx=/);
    expect(source).not.toMatch(/stroke-opacity/);
  });

  it('draws the dollar sign as paths, so the PNGs do not depend on the fonts of the machine that renders them (M4-10c)', () => {
    const source = readFileSync(resolve(root, 'scripts/assets/app-icon.svg'), 'utf8');
    expect(source).not.toMatch(/<text\b/);
    expect(source).not.toMatch(/font-family/);
  });

  it('declares sharp, which the icon script imports, as a direct dev dependency (M4-10c)', () => {
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { devDependencies: Record<string, string>; scripts: Record<string, string> };
    expect(pkg.devDependencies.sharp).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.scripts['design:icons']).toBe('node --import tsx scripts/build-app-icons.ts');
  });

  it('keeps the maskable artwork inside the 80% safe zone', () => {
    const script = readFileSync(resolve(root, 'scripts/build-app-icons.ts'), 'utf8');
    expect(script).toMatch(/MASKABLE_SCALE = 0\.8\b/);
  });
});
