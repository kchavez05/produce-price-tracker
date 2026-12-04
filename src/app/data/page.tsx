import type { Metadata } from 'next';
import { Suspense } from 'react';
import { explorerCatalog } from '@/lib/explorer/catalog';
import { explorerMode } from '@/lib/explorer/mode';
import { marketClient } from '@/lib/market/client';
import AppFooter from '@/components/AppFooter';
import TokenScope from '@/design/TokenScope';
import DataExplorer from '@/components/explorer/DataExplorer';
import './explorer.css';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Explore the data | PantryBot',
  description:
    'Follow grocery prices from USDA reports and store advertisements to PantryBot value scores. Explore source rows, ingredient mappings, and price history.',
};
export default async function DataPage({ searchParams }: { searchParams: Promise<{ mode?: string | string[] }> }) {
  const { mode } = await searchParams;
  // M5-5d: when the page will show the demonstration data, the loading state reserves the notice's space so nothing moves on arrival.
  const demoLikely = explorerMode(Array.isArray(mode) ? mode[0] : mode, !!marketClient()) === 'demo';
  return (
    <>
    <TokenScope />
    <Suspense
      fallback={<main className="p-12">Loading the data explorer…</main>}
    >
      <DataExplorer
        catalog={explorerCatalog()}
        demoLikely={demoLikely}
        today={new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/Denver',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date())}
      />
    </Suspense>
    <AppFooter />
    </>
  );
}
