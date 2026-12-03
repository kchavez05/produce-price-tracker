# Testing

PantryBot has three test tiers. Tiers 1 to 3 run Vitest; Tiers 2 and 3 also run Playwright browser tests against a keyless production build (`next start`, no Supabase, AI or market-data keys, no network beyond localhost). Design: [v2.0 M2 spec](../specs/v2.0-m2-test-infrastructure.md), tracked in [#694](https://github.com/kchavez05/produce-price-tracker/issues/694).

## Tiers

| Tier | Runs on | Vitest | Browser (Playwright) |
|---|---|---|---|
| 1 Unit | every branch and PR | `npm run test:unit` | none |
| 2 Smoke | PRs and pushes to `develop`, `main`, `release` | `npm run test:smoke` | `npm run test:e2e:smoke`: WebKit, iPhone 390x844 and iPad 820x1180, journeys plus axe and no-horizontal-scroll checks per screen |
| 3 Regression | PRs and pushes to `main` and `release`; `develop` PRs labeled `run-tier3` | `npm run test:regression` | `npm run test:e2e:regression`: six WebKit sizes, a Chromium cross-check, three shards of at most 10 minutes each, plus visual snapshots |

Browser Tests (Tier 2) run for PRs into `develop`, `main` and `release` and for pushes to those three branches, not for the push to a PR's own branch (the PR run covers it). A PR into `develop` whose changed files are all docs, root Markdown, `.claude/` or repository-metadata workflows and templates skips the browser job (the `Detect product changes` job in `ci.yml` holds the skip list). Anything else, including `package*.json`, `catalog/`, `tests/`, `scripts/` and `ci.yml` itself, runs it; PRs into `main` and `release` always run it. A skipped job reports as successful, so it stays compatible with a required check. Typecheck, Lint & Build and the Vitest tiers still run on every PR.

**Audit harness (v2.0 M5-1a, advisory).** `npm run test:e2e:audit` runs `tests/e2e/audit.spec.ts` at the audit widths (599, 600, 756, 810, 1023, 1024, 1080, the short 844x390 and the 320 px reflow width; the `audit-*` projects, WebKit at the iPad widths, Chromium elsewhere) over every redesigned screen and its detail states. It records horizontal scroll, content clipped by `overflow: hidden`, touch targets under 44 px (inline links in prose are exempt), links the bottom navigation covers, and, at 320 and 600, the same checks under the WCAG 1.4.12 text spacing override. A unit test pins the viewport zoom guard (`maximumScale` of at least 2, pinch zoom on). It never fails: findings are written to `audit-results/<project>/*.json` and uploaded by the `Browser Audit (M5-1a, advisory)` job (four shards, `audit-results-shard-N` artifacts) on the same triggers as Tier 3. Run it sharded locally too (`npm run test:e2e:audit -- --shard=1/4`): all the tests in one process hit the API rate limit (429) (`run-tier3`, PRs to `main`). The decision rules are pure functions in `tests/e2e/support/audit-rules.ts`, unit tested. **Part 2 (M5-1b)** runs the same journeys, now including the eight sheets reachable without signing in, in three more projects (`audit-a11y-390` and `audit-a11y-820` in WebKit, `audit-a11y-390-chromium`; `tests/e2e/support/audit-journeys.ts` defines the states once for all specs): `audit-axe.spec.ts` runs axe at every impact with the `wcag22aa` tag in the light and dark theme (axe-core 4.14.1; its one 2.2 rule is `target-size` at 24 px); `audit-media.spec.ts` checks `prefers-reduced-motion` (infinite animations and movement transitions that still run) and, in Chromium only, `forced-colors` (axe, the focus indicator of each Tab stop, and one screenshot per state for review, never a baseline); `audit-contrast.spec.ts` checks the boundary contrast of the design guide's controls from computed styles in both themes (a labelled control is reported under its own, informational rule). The delete-account sheet and the Sync status row need a signed-in session and are not covered. Findings become issues sorted by the severity policy; nothing blocks until M5-6.

**Performance harness (v2.0 M5-2; the size budget blocks since M5-6a).** Two parts (decision 10 of the M5 plan). *Size:* `npm run perf:size` reads a finished `next build` (`.next/app-build-manifest.json`, the middleware manifest, `static/css`) and reports gzipped First Load JS per route, the shared chunk, the middleware and total CSS against `scripts/perf-baseline.json` (the develop `dbf77e6` build); its numbers reproduce what `next build` prints. The main build job runs it with `--enforce=5` on every run, after the build, and uploads `perf-results/size.*`. It **fails the job** when a route's First Load JS, the shared chunk, the middleware or total CSS is more than 5 kB above its baseline, when a route has no baseline (a new page records one in its PR) or when the baseline file is missing. There is no bypass flag: an increase the owner approves in a PR comment is recorded in that same PR with `--update-baseline --reason="..."`, the only way to move the baseline. Without `--enforce` it only reports. `develop` has no required status checks, so the gate shows as a red check; it does not by itself stop a merge. *Timing (advisory):* `npm run test:e2e:perf` (project `perf-390-chromium`, Chromium only) runs five cold runs per page (`/shop`, `/pantry`, `/plan`, `/settings`, `/data`, `/welcome`) at 390x844 under Lighthouse's mobile throttling (4x CPU, 1.6 Mbit/s, 150 ms) and reports the median and spread of LCP, FCP, time to the first real content, CLS, a total-blocking-time proxy and JS transferred, then the Shop Deals list (DOM nodes as "Show 12 more" expands it, and the time of each interaction: Event Timing for clicks, time to the next paint for select changes). It does not use the shared fixtures, because their pinned clock and routes patch the timings it reads. The `Browser Performance (M5-2, advisory)` job runs it on the Tier 3 triggers and writes the tables to the job summary and `perf-results/`. Lab numbers are a gate proxy, not field data, and Chromium on Linux is not Safari on the iPad mini; felt performance on the devices is checked with the M5-3 script. The arithmetic (medians, CLS session windows, LCP, blocking time, interaction duration) is pure and unit tested in `tests/e2e/support/perf-rules.ts`.

Budgets: Tier 2 browser job at most 5 minutes; each Tier 3 shard at most 10. CI retries a failing browser test once; a test that passes only on retry is a flake to fix or quarantine with an issue.

Every browser job runs inside the official Playwright image (`mcr.microsoft.com/playwright:v<version>-noble`): Tier 2, Tier 3, the advisory visual job and the `Visual Baselines` workflow. The image already contains the browsers and their system libraries, so those jobs do no browser download and no 185-package apt install. A slow Ubuntu mirror used to stall that install on the bare runner (#790: 185 packages, 140 MB, some downloads under 100 KB/s). The image tag must equal the pinned `@playwright/test` version; `tests/unit/ci/playwright-image.test.ts` fails when they differ, so bump both together (Dependabot PRs for Playwright need the image tag updated). The only apt install left is `faketime` (one small package, which pins the server clock for visual runs) in the visual job and the baselines workflow. It runs through the time-boxed retry in `.github/scripts/retry-with-timeout.sh` (120 s x 3 attempts; the image has no `sudo`, so the cleanup between attempts runs as root, kills any leftover apt-get/dpkg and repairs dpkg state).

## Running locally

Browser tests are recommended locally and mandatory in CI. WebKit on macOS renders differently from CI, so local runs are for behavior, not pixels.

```bash
npx playwright install webkit chromium
npm run test:e2e:smoke
```

`npm run ci:local` mirrors the `Typecheck, Lint & Build` job (checks, Vitest tiers, build, size budget, dependency audit). Add the browser tier with `npm run ci:local:browser` (then `test:e2e:smoke`, the PR-to-`develop` set) or `npm run ci:local:tier3` (then `test:e2e:regression`, the PR-to-`main` set). Visual snapshots are not included; CI generates and compares them. Known local limitation: on macOS WebKit the keyboard test `7. tab order reaches the main controls` fails on unmodified `develop` (the received focus order skips buttons, consistent with Safari's default Tab behavior) while it passes on CI's runner, so treat that one failure as environmental.

The config builds and starts the app itself. Useful switches:

- `E2E_SKIP_BUILD=1` reuses an existing `.next` build.
- `E2E_DESIGN_GUIDE=1 npm run build -- --no-lint` builds with the development-only `/design` route, which the `/design` specs need. Never set it on Vercel.
- `E2E_BASE_URL` / `E2E_PORT` point the tests at another server or port.
- Stop leftover servers with `pkill -f next-server` (`pkill "next start"` misses them).

## Accessibility and overflow allowlist

Each screen runs axe and a horizontal-overflow check. Known violations live in `tests/e2e/support/a11y-allowlist.json`, each with an issue link. The list is a ratchet: entries may be removed, a stale entry fails the test, and a new violation fails unless allowlisted with an issue. Entries marked `borderline` are never reported stale (their result varies with the runner's fonts).

## Visual snapshots

Snapshots use Playwright's `toHaveScreenshot` at `maxDiffPixelRatio` 0.01, with animations disabled, a fixed clock (`E2E_FAKE_CLOCK=1`, via `faketime`) and the system font stack. They run in the `Visual Snapshots (advisory)` job and become blocking after about two stable weeks.

**What is covered (M5-4).** Three projects run `tests/e2e/visual.spec.ts`: `visual-iphone` (390x844), `visual-ipad` (820x1180) and `visual-ipad-landscape` (1024x768, the owner's iPad mini and the start of the sidebar layout). Screens: Shop Deals (light and dark), Trip, Radar, Deal Detail, Pantry (empty and with items), Ingredient Detail, the Plan, Dish Detail, the AI Chef card signed out, Settings, the account panel, the Filters, Preferences, Location and My Stores sheets, the Data Explorer landing, privacy, terms, both welcome steps, and the design guide (light and dark, portrait projects only). Not covered: signed-in AI Chef states, the Price data, USDA and Weekly Digest sheets, `/docs` and `/api-docs`; the Radar's stock-up and cycle-peak sections appear only empty, because the offline data has no alerts. Sheets are captured as the sheet element, without masks, since a mask is painted over the whole page whatever is on top. Reach a new screen inside an existing journey where possible: each page load costs a `/api/sync` request against the server's limit of 60 a minute, shared by the three projects.

**What data browser runs render (#796, #879).** The browser-test server sets `PANTRYBOT_LIVE_OFFERS=off` (in `playwright.config.ts`, for every run), so `fetchLiveFlippOffers` returns nothing and the dashboard renders the curated weekly baseline offers (visual runs add a fresh SQLite file and a pinned server clock). There is no network request and no refreshed circular data, so a market refresh no longer moves a baseline and does not need a baseline refresh. Before this change the visual server fetched live Flipp offers on every render, which is why five baselines drifted after the 2026-11-18 refresh. Smoke, Tier 3, audit and performance runs fetched live offers until #879, so the same commit could show different deals, rankings and alerts from one day to the next. A test that needs data the baseline does not carry adds it to the `/api/dashboard` response, as `tests/e2e/shop-alert.spec.ts` does for the Stock-Up Alert; the live fetch itself is covered by unit tests. A server given with `E2E_BASE_URL` is not changed by this setting. The two-week promotion clock for making the check blocking restarts from the day these baselines were regenerated.

**Baselines are generated only by CI, in the Playwright image the visual job compares in, never on a developer machine and never committed from a local run.** (You can run the compare locally: `docker run --ipc=host` the same image, install `faketime`, build with `E2E_DESIGN_GUIDE=1` and run `npm run test:e2e:visual`; it never updates baselines. If the server fails to start with `faketime: sem_open: File exists`, a semaphore left in the shared memory of an earlier container is in the way: drop `--ipc=host`.) To update them:

1. Add the `update-visual-baselines` label to a pull request (labeling is the trigger; do not push to retrigger).
2. Open the **Visual Baselines** workflow run, download the `visual-baselines` artifact (kept 14 days).
3. Extract it into `tests/e2e/__screenshots__/`, review every image, and commit them in a PR that says why they changed.

The workflow never commits. During the v2.0 M3 refactor any snapshot diff is a failure to explain; each M4 screen PR re-baselines its own screens and says so.

## Labels

- `run-tier3`: runs the Tier 3 browser matrix and the visual job on a `develop` PR. Apply it **before pushing**; labeling alone does not retrigger CI.
- `update-visual-baselines`: runs the Visual Baselines workflow.

## App routes in tests (M3)

Tier 1 jsdom tests cannot run Next.js, so they mount the same pieces the route group composes (the chrome plus the page for a path) through an in-memory router: `tests/helpers/app-under-test.ts`, with the dashboard harness (`tests/helpers/dashboard-harness.ts`) building on it. A test reads the path with `harness.path()` and the paths pushed with `harness.pushes`; nothing mocks `next/navigation`. The browser journeys in `tests/e2e/navigation.spec.ts` cover the real thing: links without a reload, Back, Forward and reload, the Pantry's return point, `/` opening the last-used module, and switching module mid-edit with a refetch still in flight (`holdRequests` in `tests/e2e/support/stubs.ts` holds a response until released). The accessibility scan waits for a settled `document.title` before it runs, because Next.js briefly empties it during a client navigation. See [App Structure and Module Map](./App-Structure.md).

## Characterization suite (M3)

The smoke journeys and the visual baselines are the frozen safety net for the dashboard split ([#701](https://github.com/kchavez05/produce-price-tracker/issues/701)). M3 PRs keep them green with no baseline or test edits other than the route and locator changes the split requires; any other edit needs an explanation in the PR description.
