// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { THEME_STORAGE_KEY, parseThemePreference, resolveTheme, themeColors, themeInitScript } from '@/design/theme';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useTheme } from '@/hooks/useTheme';
import { colorTokens } from '@/design/tokens';
import ThemeWatcher from '@/design/ThemeWatcher';
import { viewport } from '@/app/layout';
import manifest from '@/app/manifest';
import { renderUi, type RenderHandle } from '../../helpers/render';

let dark = false;
const listeners = new Set<() => void>();
function stubMedia() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('dark') && dark, media: query,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }));
}
const root = () => document.documentElement;
let handle: RenderHandle | undefined;

beforeEach(() => { dark = false; listeners.clear(); window.localStorage.clear(); root().removeAttribute('data-theme'); root().removeAttribute('data-ds'); stubMedia(); });
afterEach(async () => { await handle?.unmount(); handle = undefined; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('browser chrome colors (M4-9)', () => {
  it('use the surface token, the color of the header that sits under the status bar', () => {
    expect(themeColors).toEqual({ light: colorTokens.surface.light, dark: colorTokens.surface.dark });
  });
  it('give the viewport one theme-color per system scheme', () => {
    expect(viewport.themeColor).toEqual([
      { media: '(prefers-color-scheme: light)', color: colorTokens.surface.light },
      { media: '(prefers-color-scheme: dark)', color: colorTokens.surface.dark },
    ]);
  });
  it('give the manifest the light token colors instead of the old emerald and navy', () => {
    const { theme_color: themeColor, background_color: backgroundColor } = manifest();
    expect(themeColor).toBe(colorTokens.surface.light);
    expect(backgroundColor).toBe(colorTokens.bg.light);
  });
});

describe('page background (M4-9)', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/app/globals.css'), 'utf8');
  const rule = (selector: string) => css.match(new RegExp(`(?:^|\\n)${selector} \\{([^}]*)\\}`))?.[1] ?? '';
  it('paints html and body with the theme tokens, so the area under the status bar follows light and dark', () => {
    expect(rule('html')).toMatch(/background-color: var\(--ds-bg\);/);
    expect(rule('body')).toMatch(/background-color: var\(--ds-bg\);/);
    expect(rule('body')).toMatch(/color: var\(--ds-ink\);/);
    expect(css).not.toMatch(/--background:|--foreground:|#f8fafc/i);
  });
  it('leaves no raw palette colors on the root body', () => {
    const layout = readFileSync(resolve(process.cwd(), 'src/app/layout.tsx'), 'utf8');
    const body = layout.match(/<body className="([^"]*)"/)?.[1] ?? '';
    expect(body).not.toMatch(/slate|emerald/);
    expect(body).toContain('selection:bg-accent');
    expect(layout).toMatch(/<ThemeWatcher \/>/);
  });
});

describe('ThemeWatcher (M4-9)', () => {
  it('follows a live system change on every screen, not only Settings', async () => {
    handle = await renderUi(createElement(ThemeWatcher));
    expect(handle.container.innerHTML).toBe('');
    expect(root().dataset.theme).toBe('light');
    dark = true; await handle.run(() => listeners.forEach((fn) => fn()));
    expect(root().dataset.theme).toBe('dark');
  });
  it('keeps a stored choice when the system changes', async () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
    handle = await renderUi(createElement(ThemeWatcher));
    dark = true; await handle.run(() => listeners.forEach((fn) => fn()));
    expect(root().dataset.theme).toBe('light');
  });
});

describe('theme helpers', () => {
  it('parses unknown stored values as system and resolves the preference', () => {
    expect(parseThemePreference('dark')).toBe('dark');
    expect(parseThemePreference('purple')).toBe('system');
    expect(parseThemePreference(null)).toBe('system');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
});

describe('head init script (no flash)', () => {
  const runScript = () => new Function(themeInitScript)();
  it('follows the system theme by default', () => {
    runScript(); expect(root().dataset.theme).toBe('light');
    dark = true; runScript(); expect(root().dataset.theme).toBe('dark');
  });
  it('lets a stored choice win over the system theme', () => {
    dark = true; window.localStorage.setItem(THEME_STORAGE_KEY, 'light'); runScript();
    expect(root().dataset.theme).toBe('light');
    dark = false; window.localStorage.setItem(THEME_STORAGE_KEY, 'dark'); runScript();
    expect(root().dataset.theme).toBe('dark');
  });
  it('falls back safely when storage or matchMedia throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    dark = true; runScript(); expect(root().dataset.theme).toBe('dark');
    vi.stubGlobal('matchMedia', () => { throw new Error('unsupported'); });
    expect(() => runScript()).not.toThrow();
  });
});

describe('useTheme', () => {
  let latest: ReturnType<typeof useTheme>;
  function Probe() { latest = useTheme(); return createElement('span', null, `${latest.preference}:${latest.theme}`); }

  it('starts as system, then remembers and applies a choice', async () => {
    handle = await renderUi(createElement(Probe));
    expect(handle.container.textContent).toBe('system:light');
    await handle.run(() => latest.setPreference('dark'));
    expect(handle.container.textContent).toBe('dark:dark');
    expect(root().dataset.theme).toBe('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    await handle.run(() => latest.setPreference('system'));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it('tracks system changes while on system', async () => {
    dark = true;
    handle = await renderUi(createElement(Probe));
    expect(handle.container.textContent).toBe('system:dark');
    dark = false; await handle.run(() => listeners.forEach((fn) => fn()));
    expect(handle.container.textContent).toBe('system:light');
    expect(root().dataset.theme).toBe('light');
  });

  it('points every theme-color meta at the resolved theme, so an in-app choice beats the per-scheme tags', async () => {
    const metas = ['(prefers-color-scheme: light)', '(prefers-color-scheme: dark)'].map((media) => {
      const meta = document.createElement('meta'); meta.name = 'theme-color'; meta.media = media; document.head.append(meta); return meta;
    });
    handle = await renderUi(createElement(Probe));
    expect(metas.map((meta) => meta.content)).toEqual([themeColors.light, themeColors.light]);
    await handle.run(() => latest.setPreference('dark'));
    expect(metas.map((meta) => meta.content)).toEqual([themeColors.dark, themeColors.dark]);
    dark = true; await handle.run(() => latest.setPreference('system'));
    expect(metas.map((meta) => meta.content)).toEqual([themeColors.dark, themeColors.dark]);
    dark = false; await handle.run(() => listeners.forEach((fn) => fn()));
    expect(metas.map((meta) => meta.content)).toEqual([themeColors.light, themeColors.light]);
    metas.forEach((meta) => meta.remove());
  });

  it('still applies the choice when storage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    handle = await renderUi(createElement(Probe));
    await handle.run(() => latest.setPreference('dark'));
    expect(root().dataset.theme).toBe('dark');
  });
});
