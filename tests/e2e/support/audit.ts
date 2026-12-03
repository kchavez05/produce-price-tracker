import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {
  WCAG_TAGS, axeAuditFindings, blockingFindings, clippedContentFindings, horizontalScrollFindings, parseViewportMeta, targetSizeFindings, viewportZoomFindings,
  type AuditReport, type BoxMeasure, type ControlMeasure, type Finding, type FocusMeasure, type MotionMeasure, type TargetMeasure,
} from './audit-rules';

// Browser side of the v2.0 M5-1a audit: measures the page and hands the numbers to the pure rules in audit-rules.ts.
// Each check writes one JSON report under audit-results/, which CI uploads. Since M5-6c a blocking finding also fails the test.

const INTERACTIVE = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=switch], [role=checkbox], [role=link], [role=menuitem], [role=radio]';

/** Measure the visible interactive elements, leaving out any inside `exclude` (third-party widgets such as Swagger UI). */
export async function collectTargets(page: Page, exclude: string[] = []): Promise<TargetMeasure[]> {
  return page.evaluate(({ selector, exclude: skip }) => {
    const label = (el: Element): string => {
      const id = el.id ? `#${el.id}` : '';
      const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
      return `${el.tagName.toLowerCase()}${id}${name ? ` "${name}"` : ''}`;
    };
    const out: Array<{ target: string; width: number; height: number; inlineInText: boolean }> = [];
    for (const el of Array.from(document.querySelectorAll(selector))) {
      if (skip.some((s) => el.closest(s))) continue;
      if (el.closest('[aria-hidden="true"], [inert]')) continue;
      if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      let rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      // A control's label is part of its target: clicking it activates the control, so a 20 px checkbox in a 44 px row is a 44 px
      // target. Only a visible label counts (a visually hidden one is not something a finger can hit).
      const visibleRect = (node: Element): DOMRect | null => {
        const s = getComputedStyle(node);
        if (s.visibility === 'hidden' || s.display === 'none') return null;
        const r = node.getBoundingClientRect();
        // 1 px sr-only boxes measure 1.0000001 under device emulation, so "tiny" is anything up to 2 px.
        return r.width > 2 && r.height > 2 ? r : null;
      };
      const labels = Array.from((el as HTMLInputElement).labels ?? []).map(visibleRect).filter((r): r is DOMRect => r !== null);
      // Skip off-screen skip links and visually hidden (sr-only) controls: a 1 px clipped box is not a touch target. A hidden
      // control with a visible label (a custom radio or checkbox) is measured by its label instead.
      // The sr-only pattern (absolute, clipped) is hidden whatever size the engine gives a native control: Linux WebKit draws a 1 px
      // checkbox at its minimum size, so the box alone cannot tell.
      const clipped = style.position === 'absolute' && style.clip !== 'auto';
      const hiddenControl = clipped || (style.clip !== 'auto' && rect.width <= 2) || (style.position === 'absolute' && rect.width <= 2 && rect.height <= 2);
      if (hiddenControl && labels.length === 0) continue;
      // A hidden control's own box is 1 px, so it never beats a label; including it keeps this a plain largest-box choice.
      const boxes = [rect, ...labels];
      rect = boxes.reduce((best, r) => (r.width * r.height > best.width * best.height ? r : best));
      let inlineInText = false;
      if (el.tagName === 'A' && style.display === 'inline') {
        const parent = el.parentElement;
        const own = Array.from(parent?.childNodes ?? []).filter((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0);
        inlineInText = own.length > 0;
      }
      out.push({ target: label(el), width: rect.width, height: rect.height, inlineInText });
    }
    return out;
  }, { selector: INTERACTIVE, exclude });
}

/** Measure every element that hides its overflow, for the clipped content rule. */
export async function collectBoxes(page: Page, exclude: string[] = []): Promise<BoxMeasure[]> {
  return page.evaluate((skip) => {
    const out: Array<{
      target: string; overflowX: string; overflowY: string; clientWidth: number; clientHeight: number;
      scrollWidth: number; scrollHeight: number; hasText: boolean;
    }> = [];
    for (const el of Array.from(document.body.querySelectorAll('*'))) {
      if (skip.some((s) => el.closest(s))) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none') continue;
      const hides = ['hidden', 'clip'];
      if (!hides.includes(style.overflowX) && !hides.includes(style.overflowY)) continue;
      const hasText = Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0) || (el.children.length === 0 && (el.textContent ?? '').trim().length > 0);
      const id = el.id ? `#${el.id}` : '';
      const cls = typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '';
      out.push({
        target: `${el.tagName.toLowerCase()}${id}${cls}`, overflowX: style.overflowX, overflowY: style.overflowY,
        clientWidth: el.clientWidth, clientHeight: el.clientHeight, scrollWidth: el.scrollWidth, scrollHeight: el.scrollHeight, hasText,
      });
    }
    return out;
  }, exclude);
}

export async function collectHorizontalScroll(page: Page): Promise<Finding[]> {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  return horizontalScrollFindings(scrollWidth, clientWidth);
}

export async function collectTargetFindings(page: Page, exclude: string[] = []): Promise<Finding[]> {
  return targetSizeFindings(await collectTargets(page, exclude));
}

export async function collectClippedFindings(page: Page, exclude: string[] = []): Promise<Finding[]> {
  return clippedContentFindings(await collectBoxes(page, exclude));
}

/** The rendered viewport meta tag, parsed. */
export async function collectViewportFindings(page: Page): Promise<Finding[]> {
  const content = await page.evaluate(() => document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? null);
  return viewportZoomFindings(parseViewportMeta(content));
}

const settle = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

/** Apply the WCAG 1.4.12 spacing override, then let layout settle. Returns a function that removes it again. */
export async function applyTextSpacing(page: Page, css: string): Promise<() => Promise<void>> {
  const style = await page.addStyleTag({ content: css });
  await settle(page);
  return async () => {
    await style.evaluate((el) => (el as Element).remove());
    await settle(page);
  };
}

const reportFile = (project: string, route: string, state: string, check: string) =>
  join(process.cwd(), 'audit-results', project, `${route.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'root'}--${state}--${check}.json`);

/**
 * Remove an unreachable report an earlier run left for this state. It is the one report written only when something is wrong,
 * so without this a reused audit-results folder would show a state as unreachable long after it was fixed.
 */
export function clearUnreachable(route: string, state: string): void {
  rmSync(reportFile(test.info().project.name, route, state, 'unreachable'), { force: true });
}

/** Record a state the audit could not reach (a click blocked by an element in the way, a missing link). It fails the test. */
export function recordUnreachable(route: string, state: string, target: string, error: unknown): void {
  const text = String(error instanceof Error ? error.message : error).replace(/\u001b\[[0-9;]*m/g, '');
  const lines = text.split('\n').map((line) => line.trim());
  const reason = lines.find((line) => /intercepts pointer events|outside of the viewport|not visible|not stable/.test(line));
  record(test.info(), route, state, 'unreachable', [{ rule: 'unreachable', target, detail: [lines[0], reason].filter(Boolean).join(' — ') }]);
}

/**
 * Record one check: an annotation on the test and a JSON file under audit-results/. A blocking finding (blockingFindings) fails
 * the test with a soft assertion, so the journey goes on and one run reports every state.
 */
export function record(testInfo: TestInfo, route: string, state: string, check: string, findings: Finding[]): void {
  const report: AuditReport = { route, state, project: testInfo.project.name, check, findings };
  testInfo.annotations.push({ type: `audit:${check}`, description: `${route} ${state}: ${findings.length} finding(s)` });
  const dir = join(process.cwd(), 'audit-results', testInfo.project.name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(reportFile(testInfo.project.name, route, state, check), `${JSON.stringify(report, null, 2)}\n`);
  const blocking = blockingFindings(route, check, findings);
  if (blocking.length > 0) expect.soft(blocking, `audit ${check} on ${route} (${state}, ${testInfo.project.name})`).toEqual([]);
}

// ---- M5-1b collectors ----

/**
 * Wait for finite animations and transitions to finish. After a live theme switch, elements with a color transition are half-faded
 * for a moment, and axe measures contrast on that frame (the footer links read 1.03:1 for about a second, #868). Animations that
 * repeat forever (a spinner) never finish and are not waited for.
 */
export async function waitForAnimationsToSettle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const finite = document.getAnimations().filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.all(finite.map((animation) => animation.finished.catch(() => undefined)));
  });
}

/** axe at every impact with the WCAG 2.2 AA tag set. */
export async function collectAxeAuditFindings(page: Page, exclude: string[] = []): Promise<Finding[]> {
  // Same settled-title wait as the blocking axe checks (a client navigation briefly empties document.title).
  await page.waitForFunction(() => document.title.trim() !== '');
  await waitForAnimationsToSettle(page);
  const builder = new AxeBuilder({ page }).withTags(WCAG_TAGS);
  for (const selector of exclude) builder.exclude(selector);
  return axeAuditFindings((await builder.analyze()).violations);
}

/** Computed transition and animation properties of every element, for the reduced motion rule. */
export async function collectMotion(page: Page, exclude: string[] = []): Promise<MotionMeasure[]> {
  return page.evaluate((skip) => {
    const out: Array<{ target: string; transitionProperty: string; transitionDuration: string; animationName: string; animationDuration: string; animationIterationCount: string }> = [];
    for (const el of Array.from(document.body.querySelectorAll('*'))) {
      if (skip.some((sel) => el.closest(sel))) continue;
      const s = getComputedStyle(el);
      const animated = s.animationName !== 'none';
      const moves = s.transitionDuration.split(',').some((d) => parseFloat(d) > 0);
      if (!animated && !moves) continue;
      const id = el.id ? `#${el.id}` : '';
      const cls = typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}` : '';
      out.push({
        target: `${el.tagName.toLowerCase()}${id}${cls}`, transitionProperty: s.transitionProperty, transitionDuration: s.transitionDuration,
        animationName: s.animationName, animationDuration: s.animationDuration, animationIterationCount: s.animationIterationCount,
      });
    }
    return out;
  }, exclude);
}

/** Tab through the page (at most `limit` stops) and measure the focus indicator of each stop. */
export async function collectFocusIndicators(page: Page, limit = 25): Promise<FocusMeasure[]> {
  const out: FocusMeasure[] = [];
  const seen = new Set<string>();
  // A sheet moves focus inside itself and traps Tab; start from where it left focus. On a page, start from the top.
  await page.evaluate(() => { if (!document.querySelector('[role="dialog"]')) (document.activeElement as HTMLElement | null)?.blur(); });
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      const id = el.id ? `#${el.id}` : '';
      const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
      return {
        target: `${el.tagName.toLowerCase()}${id}${name ? ` "${name}"` : ''}`,
        outlineStyle: s.outlineStyle, outlineWidth: parseFloat(s.outlineWidth) || 0,
        borderWidth: Math.max(parseFloat(s.borderTopWidth) || 0, parseFloat(s.borderRightWidth) || 0, parseFloat(s.borderBottomWidth) || 0, parseFloat(s.borderLeftWidth) || 0),
      };
    });
    if (!stop) continue;
    if (seen.has(stop.target)) break; // the tab order has wrapped around
    seen.add(stop.target);
    out.push(stop);
  }
  return out;
}

/** Interactive controls with the colors the boundary rule needs. */
export async function collectControls(page: Page, exclude: string[] = []): Promise<ControlMeasure[]> {
  return page.evaluate((skip) => {
    const selector = 'button, input:not([type=hidden]), select, textarea, [role=switch], [role=checkbox], [role=radio], [role=tab]';
    const out: Array<{ target: string; behind: string[]; fill: string; borderColor: string; borderWidth: number; hasText: boolean }> = [];
    for (const el of Array.from(document.querySelectorAll(selector))) {
      if (skip.some((s) => el.closest(s))) continue;
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (style.display === 'none' || style.visibility === 'hidden' || rect.width === 0 || rect.height === 0) continue;
      if (rect.width <= 1 && rect.height <= 1) continue;
      const behind: string[] = [];
      for (let node = el.parentElement; node; node = node.parentElement) behind.unshift(getComputedStyle(node).backgroundColor);
      const id = el.id ? `#${el.id}` : '';
      const name = (el.getAttribute('aria-label') ?? (el as HTMLInputElement).value ?? el.textContent ?? '').toString().trim().replace(/\s+/g, ' ').slice(0, 40);
      const hasText = (el.textContent ?? '').trim().length > 0;
      out.push({
        target: `${el.tagName.toLowerCase()}${id}${name ? ` "${name}"` : ''}`, behind, fill: style.backgroundColor,
        borderColor: style.borderTopColor, borderWidth: parseFloat(style.borderTopWidth) || 0, hasText,
      });
    }
    return out;
  }, exclude);
}
