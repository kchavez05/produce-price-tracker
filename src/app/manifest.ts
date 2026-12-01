import type { MetadataRoute } from 'next';
import { colorTokens } from '@/design/tokens';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'PantryBot — Grocery Deals & Meal-Prep Value Tracker',
    short_name: 'PantryBot',
    description:
      'Compare weekly supermarket circulars, digital coupons, and USDA wholesale prices in your zip code to plan 3 low-cost weekend batch stews, braises, and casseroles.',
    start_url: '/',
    display: 'standalone',
    // v2.0 M4-9: the light token colors (a manifest has one value, not one per scheme). iOS draws its own launch screen.
    background_color: colorTokens.bg.light,
    theme_color: colorTokens.surface.light,
    orientation: 'portrait-primary',
    categories: ['food', 'shopping', 'finance', 'lifestyle'],
    // v2.0 M4-9 step 3: PNG icons rendered by scripts/build-app-icons.ts (iOS showed a generated letter tile with the SVG
    // alone). The SVG stays for browsers that use it; it is not maskable, because it draws its own rounded tile.
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
  };
}
