'use client';

import { RefreshCw } from 'lucide-react';
import { Badge, Banner, Button, Chip, Sheet, TextField } from '@/components/ui';
import { ALL_STORE_CHAINS, getStoreDefinition, resolveStoreBanner } from '@/data/store-registry';
import {
  useDashboardContext, useLocationContext, usePreferencesContext, useShellContext,
} from '@/modules/shell/app-context';

// v2.0 M4-10a: the Settings rows Location, My Stores and Weekly Digest open sheets, like Sync Status and Delete Account (M4-6b),
// instead of the old page-top drawers drawn in place under their rows (ZipPanel, StoresPanel, AlertsPanel). Presentation only:
// each sheet is open while the same context flag is set, and every control calls the context action the drawer called, so the
// ZIP submit, the store toggles, Select All, the digest preview, the weekly sync and the digest copy are unchanged.

const QUICK_ZIPS: ReadonlyArray<{ zip: string; label: string }> = [
  { zip: '80542', label: 'Mead / Firestone, CO' },
  { zip: '80501', label: 'Longmont, CO' },
  { zip: '80202', label: 'Denver, CO' },
  { zip: '80302', label: 'Boulder, CO' },
  { zip: '80525', label: 'Fort Collins, CO' },
  { zip: '90210', label: 'Los Angeles, CA' },
  { zip: '75001', label: 'Dallas, TX' },
  { zip: '98101', label: 'Seattle, WA' },
  { zip: '60601', label: 'Chicago, IL' },
];

export function LocationSheet() {
  const {
    currentZip, zipInput, zipLoading, zipError, setZipInput, setZipError, showZipModal, setShowZipModal, handleZipSubmit,
  } = useLocationContext();
  return (
    <Sheet open={showZipModal} onClose={() => setShowZipModal(false)} title="Location" closeLabel="Close location">
      <div className="space-y-4 text-ink">
        <p className="text-sm text-muted">
          Enter a 5-digit US ZIP code to load the weekly circulars, digital coupons and price trends for that area.
        </p>
        <form onSubmit={handleZipSubmit} className="space-y-3">
          <TextField
            label="ZIP code"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={5}
            pattern="[0-9]{5}"
            placeholder="e.g. 80542"
            value={zipInput}
            error={zipError ?? undefined}
            onChange={(event) => { setZipInput(event.target.value.replace(/\D/g, '')); setZipError(null); }}
          />
          <Button type="submit" variant="primary" className="w-full" disabled={zipLoading}>
            {zipLoading
              ? <><RefreshCw aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" /><span>Updating...</span></>
              : <span>Update Location</span>}
          </Button>
        </form>
        <section aria-labelledby="location-quick-title" className="space-y-2">
          <h3 id="location-quick-title" className="text-sm font-semibold">Popular areas</h3>
          <div className="flex flex-wrap gap-2">
            {QUICK_ZIPS.map((preset) => (
              <Chip key={preset.zip} selected={currentZip === preset.zip} onClick={() => handleZipSubmit(undefined, preset.zip)}>
                {preset.label} ({preset.zip})
              </Chip>
            ))}
          </div>
        </section>
      </div>
    </Sheet>
  );
}

function storeKind(chain: (typeof ALL_STORE_CHAINS)[number]): string {
  const def = getStoreDefinition(chain);
  if (def.hasDigitalCoupons) return def.couponAppLabel || 'Digital coupons';
  return def.isEverydayLowPrice ? 'Everyday low price' : 'Member card';
}

export function StoresSheet() {
  const { data } = useDashboardContext();
  const { currentZip } = useLocationContext();
  const { activeStores, handleToggleActiveStore } = usePreferencesContext();
  const { showStoresModal, setShowStoresModal, handleSelectAllStores } = useShellContext();
  const close = () => setShowStoresModal(false);
  return (
    <Sheet open={showStoresModal} onClose={close} title="My Stores" closeLabel="Close my stores">
      <div className="space-y-4 text-ink">
        <p className="text-sm text-muted">
          {activeStores.length} of {ALL_STORE_CHAINS.length} selected in {data.cityLabel}. Prices, coupons and trip splits only
          compare the stores you select.
        </p>
        <fieldset>
          <legend className="sr-only">Stores</legend>
          <ul className="divide-y divide-border">
            {ALL_STORE_CHAINS.map((chain) => {
              const id = `store-${chain}`;
              return (
                <li key={chain} className="flex min-h-touch items-center gap-3 py-2">
                  <input
                    id={id}
                    type="checkbox"
                    checked={activeStores.includes(chain)}
                    onChange={() => handleToggleActiveStore(chain)}
                    aria-describedby={`${id}-kind`}
                    className="size-5 shrink-0 accent-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  />
                  <span aria-hidden="true" className="size-3 shrink-0 rounded-full" style={{ backgroundColor: getStoreDefinition(chain).brandColor }} />
                  <label htmlFor={id} className="flex min-h-touch flex-1 flex-col justify-center">
                    <span className="text-base">{resolveStoreBanner(chain, currentZip)}</span>
                    <span id={`${id}-kind`} className="text-sm text-muted">{storeKind(chain)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
        <div className="flex gap-3">
          <Button variant="secondary" className="flex-1" onClick={handleSelectAllStores}>Select All</Button>
          <Button variant="primary" className="flex-1" onClick={close}>Done</Button>
        </div>
      </div>
    </Sheet>
  );
}

export function DigestSheet() {
  const {
    showAlertsModal, handleToggleAlertsModal, cronSyncResult, cronSyncLoading, cronSyncError, copiedDigest,
    handleTriggerWeeklySync, handleCopyMarkdownDigest,
  } = useShellContext();
  return (
    <Sheet open={showAlertsModal} onClose={() => void handleToggleAlertsModal()} title="Weekly digest" closeLabel="Close weekly digest">
      <div className="space-y-4 text-ink">
        <p className="text-sm text-muted">
          A preview of the automated alerts: the circular sync on Wednesdays at 13:00 UTC and the weekend prep digest on Fridays at
          22:00 UTC.
        </p>
        <div className="flex flex-col gap-2 medium:flex-row">
          <Button variant="primary" className="flex-1" disabled={cronSyncLoading} onClick={handleTriggerWeeklySync}>
            <RefreshCw aria-hidden="true" className={`size-4 ${cronSyncLoading ? 'animate-spin motion-reduce:animate-none' : ''}`} />
            <span>{cronSyncLoading ? 'Syncing Circulars...' : 'Run Weekly Sync Now'}</span>
          </Button>
          <Button variant="secondary" className="flex-1" disabled={!cronSyncResult} onClick={handleCopyMarkdownDigest}>
            {copiedDigest ? 'Copied Digest!' : 'Copy Friday Markdown Digest'}
          </Button>
        </div>
        {cronSyncError && <Banner tone="error">{cronSyncError}</Banner>}
        {cronSyncLoading && !cronSyncResult ? (
          <p className="py-4 text-center text-sm text-muted">Building the alerts and the weekend digest...</p>
        ) : cronSyncResult ? (
          <div className="space-y-3">
            <p className="text-sm text-muted">
              {cronSyncResult.refreshStatus === 'live' ? 'Live prices retrieved' : 'No usable live prices; using estimates'}.
              {' '}Audit storage: {cronSyncResult.auditStorage || 'local'}.
            </p>
            <ul className="space-y-3">
              {cronSyncResult.smartPushNotifications.map((notification) => (
                <li key={notification.id}>
                  <article className="space-y-1 rounded-card bg-chip p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-muted">{notification.scheduledWindowLabel}</span>
                      <Badge tone="warning">{notification.badgeText}</Badge>
                    </div>
                    <h3 className="font-bold">{notification.title}</h3>
                    <p className="text-sm font-semibold">{notification.subtitle}</p>
                    <p className="text-sm">{notification.body}</p>
                    <p className="flex justify-between border-t border-border pt-2 text-xs text-muted">
                      <span>Trigger: {notification.triggerType}</span>
                      <span>Priority: {notification.priority.toUpperCase()}</span>
                    </p>
                  </article>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Sheet>
  );
}
