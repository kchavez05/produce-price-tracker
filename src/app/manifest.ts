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
    icons: [
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any',
      },
      {
        src: '/icon.svg',
        sizes: '512x512',
        type: 'image/svg+xml',
        purpose: 'maskable',
      },
    ],
  };
}
