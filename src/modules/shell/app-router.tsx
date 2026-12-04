'use client';

import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { PrefetchKind } from 'next/dist/client/components/router-reducer/router-reducer-types';
import { MODULE_PATHS } from '@/modules/shell/navigation';

// v2.0 M3 Phase B.3c: the one place the app touches the Next.js router. Everything else (the Shell hooks, the links, the
// providers) reads this small interface, so it stays testable in jsdom with an in-memory router and never imports
// next/navigation itself. NextAppRouter is the production implementation, mounted by the route group's layout.
export interface AppRouter {
  pathname: string;
  push: (path: string) => void;
  /** Go to a path without adding a history entry (the first-run redirect and the end of setup, so Back does not loop). */
  replace: (path: string) => void;
}

const AppRouterContext = createContext<AppRouter | null>(null);

export function AppRouterProvider({ router, children }: { router: AppRouter; children?: ReactNode }) {
  return <AppRouterContext.Provider value={router}>{children}</AppRouterContext.Provider>;
}

export function useAppRouter(): AppRouter {
  const router = useContext(AppRouterContext);
  if (router === null) throw new Error('useAppRouter must be used inside an AppRouterProvider');
  return router;
}

/** The pages one tap away from anywhere: the three tabs, and Settings behind the avatar. */
const WARM_PATHS = [MODULE_PATHS.shop, MODULE_PATHS.pantry, MODULE_PATHS.plan, MODULE_PATHS.settings];
export const WARM_INTERVAL_MS = 60_000;

// The module pages are dynamic, so without this every switch waits for the server (#896). A full prefetch carries the page
// itself and Next.js reuses it for five minutes (staleTimes.static). Asking again is free while it is fresh and refetches
// once it has expired, so ask after every switch, on return to the foreground and once a minute while visible. The pages
// hold only deployment configuration; inventory and prices come from the AppProvider, so a reused page cannot show old data.
// Never while offline: Next.js keeps a failed prefetch, and the tap that uses it reloads the whole document, losing view
// state. A request that fails while the device still reports a connection can do the same; there is no public way to evict it.
function useWarmModulePages(router: ReturnType<typeof useRouter>, pathname: string) {
  useEffect(() => {
    function warm() {
      if (document.visibilityState === 'hidden' || !navigator.onLine) return;
      for (const path of WARM_PATHS) router.prefetch(path, { kind: PrefetchKind.FULL });
    }
    warm();
    const timer = window.setInterval(warm, WARM_INTERVAL_MS);
    document.addEventListener('visibilitychange', warm);
    window.addEventListener('online', warm);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', warm);
      window.removeEventListener('online', warm);
    };
  }, [router, pathname]);
}

export function NextAppRouter({ children }: { children?: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  useWarmModulePages(router, pathname);
  return <AppRouterProvider router={{ pathname, push: (path) => router.push(path), replace: (path) => router.replace(path) }}>{children}</AppRouterProvider>;
}
