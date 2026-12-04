import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The landing page is already in the router cache when the app opens, but as a dynamic page Next.js would not reuse it, and
  // a full prefetch does not replace it. Allowing dynamic pages the same five minutes lets the first return to it be instant
  // too (#896). This applies to every client-side navigation; the app pages carry only deployment configuration.
  experimental: {
    staleTimes: { dynamic: 300 },
  },
  // Directory probes in the legacy SQLite store can otherwise trace every data file.
  // Next's route matcher supports a negated glob; only the lookup route may ship this pair.
  outputFileTracingExcludes: {
    '!**/api/pantry/barcode-lookup': ['./data/fdc-barcode-index/**/*'],
  },
  outputFileTracingIncludes: {
    '/api/pantry/barcode-lookup': ['./data/fdc-barcode-index/index.sqlite', './data/fdc-barcode-index/manifest.json'],
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
    ],
  },
  async redirects() {
    return [
      {
        source: '/swagger',
        destination: '/docs',
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
