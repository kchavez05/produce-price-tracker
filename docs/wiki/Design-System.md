# Design System

> Status: in use by every screen since the v2.0 M4 screen redesign ([#710](https://github.com/kchavez05/produce-price-tracker/issues/710)); no raw palette class remains in `src` (M4-10b). The foundations came from M1 ([#685](https://github.com/kchavez05/produce-price-tracker/issues/685), part of release tracker [#682](https://github.com/kchavez05/produce-price-tracker/issues/682)). Plans: [`docs/specs/v2.0-m1-foundations.md`](../specs/v2.0-m1-foundations.md) and [`docs/specs/v2.0-m4-screen-redesign.md`](../specs/v2.0-m4-screen-redesign.md). Visual direction: **B, Ledger** (decided 2026-11-12).

## Tokens

- Source of truth: [`src/design/tokens.ts`](../../src/design/tokens.ts) (colors per theme, radius, type, elevation, motion, 44px touch target). Sizes are plain numbers so a native theme can be generated from the same file in v2.1.
- `npm run design:tokens` writes `src/design/tokens.css`; CI runs `npm run design:tokens -- --check`, so never edit the CSS by hand.
- Tailwind 4 utilities come from `@theme inline`: `bg-bg`, `bg-surface`, `bg-chip`, `text-ink`, `text-muted`, `border-border`, `border-border-strong`, `text-accent`, `text-on-accent`, `text-save`, `bg-save-bg`, danger and warning pairs, `outline-focus`, `rounded-control`, `rounded-card`, `rounded-pill`, `shadow-card`, `min-h-touch`.
- Use semantic tokens only. Controls whose boundary matters (text fields, selects, unselected checkboxes) use `border-border-strong` (3:1); `border-border` is for decorative dividers.
- Contrast is a unit test (`tests/unit/design/tokens.test.ts`): text pairs 4.5:1 and UI pairs 3:1 in both themes. Add new text or control pairs to `textContrastPairs` / `uiContrastPairs` in `tokens.ts`.

## Themes

- System, Light and Dark. A blocking `<head>` script sets `data-theme` before first paint (no flash); `<html>` has `suppressHydrationWarning`. `useTheme()` reads the stored value only after mount and remembers the choice on the device (`pantrybot-theme`).
- Every screen uses the tokens. `data-ds` on `<html>` (set by the app shell and by `TokenScope` on the pages outside it) turns on `color-scheme`. `html` and `body` take `--ds-bg` and `--ds-ink`, so the area under the status bar and overscroll follow the theme (M4-9).
- `ThemeWatcher` in the root layout mounts the `useTheme` listener on every screen, so a live system light/dark switch applies without a reload (it only did on Settings before M4-9).
- Browser chrome: the viewport has one `theme-color` per `prefers-color-scheme`, from the surface token (the header color); an in-app Light or Dark choice points every `theme-color` tag at the chosen theme. iOS 26 and later draw no tint from it; the visible part is the page background under the translucent status bar.
- Print is always light, and the print slip is black on white in both themes (paper, not a themed surface).
- A CSP must allow the head script (nonce or hash); see [#666](https://github.com/kchavez05/produce-price-tracker/issues/666).

## Primitives (`src/components/ui/`)

Button, IconButton, TextField, Select, Checkbox, SegmentedControl, Chip, Card, Badge, Banner, Sheet/Dialog, TabBar, Sidebar, ListRow/List, EmptyState, Skeleton, PageHeader, VisuallyHidden. Hand-built (no headless UI dependency), strict TypeScript, ref forwarding, 44px targets and a visible focus ring.

- IconButton requires `label`. Banner errors and warnings use `role="alert"`, info uses `role="status"`. A message that can be either carries its tone beside it: the shell notice (`arbitrageToastTone`: a reminder is info, a pantry failure an error) and the AI Chef banner (`aiBannerTone`).
- Sheet/Dialog: `aria-modal`, focus moves in, Tab is trapped, Escape and backdrop press close, scroll is locked, focus returns to the opener. Secondary panels are sheets: the Shop's Filters and Details, the Plan's Preferences, Settings' Location, My Stores, Weekly Digest, Sync Status and Delete Account, the sign-in sheet and the Data Explorer's filters. A sheet is a portal outside the page container, so tests read it through the dialog (`pageText`, `dialogText` in the dashboard harness).
- SegmentedControl is a native radio group; TabBar and Sidebar are `nav` landmarks with `aria-current="page"`.
- Headings follow spec section 6a (Title Case, no redundant tab titles). EmptyState defaults to `h2`; pass `headingLevel` to match the page outline.

## Style guide

`npm run dev`, then open `/design`: tokens, computed contrast ratios, every primitive and theme switching.

The route is development-only. It is statically prerendered, so whether it is served is decided at build time (`designGuideEnabled` in `src/design/guide-access.ts`): development always serves it; a production build returns 404 unless it was built with `E2E_DESIGN_GUIDE=1`, which only the browser-test builds set; and `VERCEL_ENV=production` is refused whatever the flag says, so a copied variable can never publish it. Unit tests cover the guard and the page.

Browser coverage (Tier 3, `tests/e2e/design-guide.spec.ts`, tagged `@tier3`): axe with color contrast on in light and dark with zero tolerance and no allowlist (the legacy site footer is left out of the scan), the theme control (a stored choice beats the system theme, survives a reload and is applied before `<body>` exists, arrow keys), and the Sheet (focus in, Tab trap, scroll lock, Escape and backdrop close, focus back to the opener). Visual snapshots of the guide in light and dark are in `tests/e2e/visual.spec.ts`. This is coverage of the design system itself; the screens have their own journeys, axe checks and visual snapshots (see [Testing](./Testing.md)).

## App icons and manifest (M4-9)

- The home-screen icons are PNGs rendered from `scripts/assets/app-icon.svg` by `npm run design:icons` (`scripts/build-app-icons.ts`, using `sharp`, a dev dependency): `src/app/apple-icon.png` (180 px, Next emits the `apple-touch-icon` link), `public/icons/icon-192.png`, `icon-512.png` and `icon-maskable-512.png` (the artwork in the central 80%). The source is full bleed (iOS applies its own mask) and has no text, only paths, so a rerun gives the same PNGs on any machine. The PNGs are committed; rerun the script only when the artwork changes. `src/app/icon.svg` stays the browser-tab icon.
- The manifest's `background_color` and `theme_color` come from the light tokens. Its `orientation` is still `portrait-primary`, but the owner's devices showed that iOS ignores it: the layout handles every width (device results in [`docs/qa/v2.0-device-checklist.md`](../qa/v2.0-device-checklist.md)).

## Tests and guards

- Component tests use `tests/helpers/render.ts` (`renderUi`, `setValue`, `expectNoA11yViolations`); every primitive has keyboard/semantics and axe checks. jsdom has no layout, so axe color contrast is off there.
- `npm run design:palette` fails on any raw Tailwind palette class (`bg-slate-50`, `text-emerald-600`, ...) in `src`. It was a per-file ratchet against a baseline from M1 until M4-10b brought every count to zero; the baseline file is gone, and a unit test also checks the whole tree. Paper-only output (the print slip) uses black and white at an opacity, which are not palette classes.
- Since M5-6b the same command also fails on a hex color (`#fff`, `#16724e`, ...) in any `.ts`, `.tsx` or `.css` file under `src` outside `src/design`. A color that has to stay literal (store brand colors, the Google logo, print black and white, the Explorer chart series, the Swagger UI overrides, API example values) carries a comment `palette-ok: <reason>` on its line, or on the line above when that line holds no color itself; the reason is required, and `grep -rn palette-ok src` lists every exception. A new marker is a review question. Comments are not scanned, so issue numbers such as `#780` pass; a color-shaped value in a string or JSX text does not. Only hex is matched: `rgb()`, `hsl()` and named colors are left to review. The scan is `scripts/lib/color-literals.ts`.
