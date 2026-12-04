// @vitest-environment jsdom
// The production router seam (v2.0 M3 Phase B.3c, #701): NextAppRouter hands the app the Next.js pathname and a push that
// goes through router.push, and useAppRouter fails clearly without a provider. The in-memory router the other tests use
// replaces this component, so its wiring is checked here against a mocked next/navigation.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';

const nav = vi.hoisted(() => {
  const push = vi.fn();
  const prefetch = vi.fn();
  // One object, as the real useRouter returns: an effect that depends on the router must not rerun on every render.
  return { pathname: '/plan', push, prefetch, router: { push, prefetch } };
});
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname, useRouter: () => nav.router }));
import { NextAppRouter, useAppRouter, WARM_INTERVAL_MS, type AppRouter } from '@/modules/shell/app-router';

let root: Root | undefined;
let container: HTMLDivElement | undefined;
afterEach(() => { if (root) act(() => root!.unmount()); container?.remove(); root = undefined; container = undefined; nav.push.mockReset(); nav.prefetch.mockReset(); nav.pathname = '/plan'; vi.useRealTimers(); vi.restoreAllMocks(); });

let seen: AppRouter;
function Probe() { seen = useAppRouter(); return null; }

describe('NextAppRouter', () => {
  it('gives the app the Next.js pathname and a push that goes through router.push', () => {
    container = document.createElement('div');
    root = createRoot(container);
    act(() => root!.render(createElement(NextAppRouter, null, createElement(Probe))));
    expect(seen.pathname).toBe('/plan');
    seen.push('/pantry');
    expect(nav.push).toHaveBeenCalledTimes(1);
    expect(nav.push).toHaveBeenCalledWith('/pantry');
  });

  it('follows the pathname when Next.js navigates', () => {
    container = document.createElement('div');
    root = createRoot(container);
    act(() => root!.render(createElement(NextAppRouter, null, createElement(Probe))));
    nav.pathname = '/shop';
    act(() => root!.render(createElement(NextAppRouter, null, createElement(Probe))));
    expect(seen.pathname).toBe('/shop');
  });
});

describe('NextAppRouter keeps the module pages warm (#896)', () => {
  const warmed = ['/shop', '/pantry', '/plan', '/settings'];
  const calls = () => nav.prefetch.mock.calls.map(([path, options]) => `${path} ${options.kind}`);
  const full = warmed.map((path) => `${path} full`);
  function render() { act(() => root!.render(createElement(NextAppRouter, null, createElement(Probe)))); }
  function mount() { container = document.createElement('div'); root = createRoot(container); render(); }
  const visibility = (state: DocumentVisibilityState) => vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);

  it('fully prefetches the tabs and Settings on mount and after each switch', () => {
    mount();
    expect(calls()).toEqual(full);
    nav.prefetch.mockClear();
    render();
    expect(calls()).toEqual([]);
    nav.pathname = '/pantry';
    render();
    expect(calls()).toEqual(full);
  });

  it('asks again each interval and on return to the foreground, never while hidden', () => {
    vi.useFakeTimers();
    mount();
    nav.prefetch.mockClear();
    act(() => { vi.advanceTimersByTime(WARM_INTERVAL_MS); });
    expect(calls()).toEqual(full);
    nav.prefetch.mockClear();
    const state = visibility('hidden');
    act(() => { vi.advanceTimersByTime(WARM_INTERVAL_MS); document.dispatchEvent(new Event('visibilitychange')); });
    expect(calls()).toEqual([]);
    state.mockReturnValue('visible');
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(calls()).toEqual(full);
  });

  it('does not prefetch while offline, and asks again when the connection returns', () => {
    vi.useFakeTimers();
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    mount();
    act(() => { vi.advanceTimersByTime(WARM_INTERVAL_MS); document.dispatchEvent(new Event('visibilitychange')); });
    expect(calls()).toEqual([]);
    online.mockReturnValue(true);
    act(() => { window.dispatchEvent(new Event('online')); });
    expect(calls()).toEqual(full);
  });

  it('stops when it unmounts', () => {
    vi.useFakeTimers();
    mount();
    act(() => root!.unmount());
    root = undefined;
    nav.prefetch.mockClear();
    act(() => { vi.advanceTimersByTime(WARM_INTERVAL_MS); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('online')); });
    expect(calls()).toEqual([]);
  });
});

describe('useAppRouter outside a provider', () => {
  it('fails with a clear message', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderToString(createElement(Probe))).toThrow('useAppRouter must be used inside an AppRouterProvider');
  });
});
