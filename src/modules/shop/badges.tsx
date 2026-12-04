import { CreditCard, Layers, Smartphone, Tag } from 'lucide-react';
import { Badge, type BadgeTone } from '@/components/ui';
import { getStoreDefinition, resolveStoreBanner } from '@/data/store-registry';
import type { DealType, ScoredCommodity, StoreChain } from '@/types/domain';

// Moved verbatim from MealPrepDashboard (v2.0 M3 Phase A.1). `renderStoreBadge`
// takes the ZIP as an argument instead of reading it from the component scope.

// v2.0 M4-10b: the badges use the Badge primitive's tones instead of raw palette colors: a coupon to clip is a warning,
// member and loyalty prices a saving, everyday low and multi-buy the accent, a plain shelf price neutral.
const DEAL_BADGES: Record<DealType, { tone: BadgeTone; icon: typeof Tag; label: string }> = {
  DIGITAL_COUPON: { tone: 'warning', icon: Smartphone, label: 'Clip Digital Coupon' },
  MULTI_BUY: { tone: 'accent', icon: Layers, label: 'Multi-Buy Requirement' },
  EVERYDAY_LOW: { tone: 'accent', icon: Tag, label: 'Everyday Low Price' },
  SHELF_OR_MEMBER: { tone: 'save', icon: CreditCard, label: 'Member Card Price' },
};
// An unknown deal type from older data reads as a plain shelf price.
const SHELF_BADGE = { tone: 'neutral' as BadgeTone, icon: Tag, label: 'Everyday Shelf Price' };

export function renderDealBadge(dealType: DealType) {
  const { tone, icon: Icon, label } = DEAL_BADGES[dealType] ?? SHELF_BADGE;
  return (
    <Badge tone={tone} className="gap-1">
      <Icon aria-hidden="true" className="size-3" />
      {label}
    </Badge>
  );
}

export function renderStoreBadge(store: StoreChain, currentZip: string) {
  const def = getStoreDefinition(store);
  const banner = resolveStoreBanner(store, currentZip);
  return (
    <span
      style={{ backgroundColor: def.brandColor, color: '#ffffff' }} // palette-ok: white text on a store brand color
      className="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-bold shadow-xs"
    >
      {banner}
    </span>
  );
}

export function renderCycleSignalBadge(item: ScoredCommodity) {
  if (item.bestOffer.source === 'CURATED_FALLBACK') return <Badge tone="warning">Historical estimate</Badge>;
  const sig = item.cycleSignal;
  if (!sig) return null;
  if (sig.status === 'STOCK_UP_6WK_LOW') return <Badge tone="save">🟢 Stock Up Alert (6-Wk Low)</Badge>;
  if (sig.status === 'CYCLE_PEAK_WAIT') return <Badge tone="danger">🔴 Cycle Peak (Wait / Swap)</Badge>;
  return <Badge tone="warning">🟡 Fair Sale Price</Badge>;
}
