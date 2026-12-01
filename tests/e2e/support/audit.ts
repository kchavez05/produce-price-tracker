import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page, TestInfo } from '@playwright/test';
import {
  clippedContentFindings, horizontalScrollFindings, parseViewportMeta, targetSizeFindings, viewportZoomFindings,
  type AuditReport, type BoxMeasure, type Finding, type TargetMeasure,
} from './audit-rules';

// Browser side of the v2.0 M5-1a audit: measures the page and hands the numbers to the pure rules in audit-rules.ts.
// Advisory: nothing here fails a test. Each check writes one JSON report under audit-results/, which CI uploads.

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
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      // Skip off-screen skip links and visually hidden (sr-only) controls: a 1 px clipped box is not a touch target.
      if (style.clip !== 'auto' && rect.width <= 1) continue;
      if (style.position === 'absolute' && rect.width <= 1 && rect.height <= 1) continue;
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

/** Apply the WCAG 1.4.12 spacing override, then let layout settle. */
export async function applyTextSpacing(page: Page, css: string): Promise<void> {
  await page.addStyleTag({ content: css });
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

/** Record one check: an annotation on the test and a JSON file under audit-results/. Never fails the test. */
export function record(testInfo: TestInfo, route: string, state: string, check: string, findings: Finding[]): void {
  const report: AuditReport = { route, state, project: testInfo.project.name, check, findings };
  testInfo.annotations.push({ type: `audit:${check}`, description: `${route} ${state}: ${findings.length} finding(s)` });
  const dir = join(process.cwd(), 'audit-results', testInfo.project.name);
  mkdirSync(dir, { recursive: true });
  const file = `${route.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'root'}--${state}--${check}.json`;
  writeFileSync(join(dir, file), `${JSON.stringify(report, null, 2)}\n`);
}
