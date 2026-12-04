import { useRef, useState, type RefObject } from 'react';
import type { usePantry } from '@/hooks/usePantry';
import type {
  CookingVesselArchetype, DashboardPayload, DietaryConstraint, MacroGoal, StoreChain,
} from '@/types/domain';

// Moved verbatim from MealPrepDashboard (v2.0 M3 Phase A.5b). The dashboard payload state and syncDashboard.
// Two things must not change when editing this file:
//  1. syncDashboard is recreated on every render (not memoized) and its nine arguments default to the values of
//     `current`, which the dashboard rebuilds each render, so a call reads the same values as before the move.
//  2. The ownership guard: discard a response only when a known pantry owner changed while the request was in
//     flight (#780); a request that started with no owner carried no pantry data and is applied.
// M5-5e adds one more: only the newest request's answer is applied, whatever order they arrive in.
// M4-3a adds `refreshing`, true while any syncDashboard request is in flight, so the Shop can say "Updating prices". It is a
// counter around the existing body (a `finally`, which also runs for the early return of the ownership guard) and changes
// nothing the function sends, applies or discards. It also adds `refreshFailed`, true after the newest request failed (a
// network error or a non-OK response) and false again when a newer one starts (an older request never changes it), so the Shop can say the
// prices on screen are the last ones it got. A discarded response (ownership or order guard) leaves it as it was.
export interface DashboardPayloadCurrent {
  storeFilter: 'ALL' | StoreChain;
  pinnedIds: string[];
  effectiveOnHandIds: string[];
  targetServings: 4 | 6 | 8;
  currentZip: string;
  activeStores: StoreChain[];
  macroGoal: MacroGoal;
  dietaryConstraints: DietaryConstraint[];
  applianceFilter: CookingVesselArchetype;
}

export function useDashboardPayload(
  initialData: DashboardPayload,
  pantryOwnerRef: RefObject<ReturnType<typeof usePantry>['owner']>,
  current: DashboardPayloadCurrent,
  setCurrentZip: (zip: string) => void,
) {
  const [serverData, setData] = useState<DashboardPayload>(initialData);
  const [inFlight, setInFlight] = useState(0);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const latestRequest = useRef(0);

  async function syncDashboard(
    nextStore: 'ALL' | StoreChain = current.storeFilter,
    nextPinned: string[] = current.pinnedIds,
    nextOnHand: string[] = current.effectiveOnHandIds,
    nextServings: 4 | 6 | 8 = current.targetServings,
    nextZip: string = current.currentZip,
    nextActiveStores: StoreChain[] = current.activeStores,
    nextMacroGoal: MacroGoal = current.macroGoal,
    nextDietary: DietaryConstraint[] = current.dietaryConstraints,
    nextVessel: CookingVesselArchetype = current.applianceFilter
  ) {
    const requestOwner = pantryOwnerRef.current;
    setInFlight((count) => count + 1);
    // Only the newest request decides `refreshFailed`: an older one that fails after a newer success, or succeeds after a
    // newer failure, must not flip it.
    const sequence = ++latestRequest.current;
    const isLatest = () => sequence === latestRequest.current;
    setRefreshFailed(false);
    try {
      const params = new URLSearchParams({
        zip: nextZip,
        store: nextStore,
        stores: nextActiveStores.join(','),
        pinned: nextPinned.join(','),
        onHand: nextOnHand.join(','),
        servings: String(nextServings),
        macroGoal: nextMacroGoal,
        dietary: nextDietary.join(','),
        vessel: nextVessel,
      });
      const res = await fetch(`/api/dashboard?${params.toString()}`);
      if (res.ok) {
        const updated: DashboardPayload = await res.json();
        // A request started before the pantry loaded has no owner (null) and carried no pantry data, so the owner
        // becoming known is not an identity change. Only discard when a known owner changed in flight (#780).
        if (requestOwner !== null && pantryOwnerRef.current !== requestOwner) return;
        // Answers can arrive out of order. Every request carries the whole current state, so only the newest one's answer is
        // applied: a late answer for an old ZIP must not replace newer prices or switch the ZIP back (#851).
        if (!isLatest()) return;
        setData(updated);
        setCurrentZip(updated.zipCode);
      } else if (isLatest()) {
        setRefreshFailed(true);
      }
    } catch {
      // A network hiccup keeps the prices already on screen; the Shop tells the user they could not be refreshed.
      if (isLatest()) setRefreshFailed(true);
    } finally {
      setInFlight((count) => count - 1);
    }
  }

  return { serverData, syncDashboard, refreshing: inFlight > 0, refreshFailed };
}
