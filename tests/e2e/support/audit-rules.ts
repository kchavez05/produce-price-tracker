// v2.0 M5-1a audit rules: pure functions (no Playwright imports) so Vitest can unit test them. The browser side lives in
// audit.ts and only measures; every decision about what counts as a finding is made here. Findings are advisory in M5-1a.

/** The owner's touch target size (M5 plan decision 3): 44 CSS px square, stricter than WCAG 2.2 AA 2.5.8 (24 px). */
export const MIN_TARGET_PX = 44;
/** WCAG 1.4.4 asks for text that can be resized to 200%; the app allows at least 5x pinch zoom today. */
export const MIN_MAX_SCALE = 2;
/** Sub-pixel tolerance for layout rounding. */
export const TOLERANCE_PX = 1;

export interface Finding {
  /** Stable rule id, for example `target-size`. */
  rule: string;
  /** A short selector or label that points at the element. */
  target: string;
  detail: string;
}

export interface TargetMeasure {
  target: string;
  width: number;
  height: number;
  /** A link that sits inside a run of text: WCAG 2.5.8 exempts it, and the plan follows that exemption. */
  inlineInText: boolean;
}

/** A target is too small when either side is under 44 px, unless it is an inline link in prose. */
export function targetSizeFindings(measures: readonly TargetMeasure[]): Finding[] {
  return measures
    .filter((m) => !m.inlineInText)
    .filter((m) => m.width + TOLERANCE_PX < MIN_TARGET_PX || m.height + TOLERANCE_PX < MIN_TARGET_PX)
    .map((m) => ({
      rule: 'target-size',
      target: m.target,
      detail: `${Math.round(m.width)}x${Math.round(m.height)} px, under ${MIN_TARGET_PX}x${MIN_TARGET_PX}`,
    }));
}

export interface ViewportMeta {
  userScalable: boolean;
  maximumScale: number | null;
  initialScale: number | null;
}

/** Parse the content of a viewport meta tag. `user-scalable` accepts no/0 (false) and yes/1 (true); other values are true. */
export function parseViewportMeta(content: string | null | undefined): ViewportMeta {
  const out: ViewportMeta = { userScalable: true, maximumScale: null, initialScale: null };
  for (const part of (content ?? '').split(',')) {
    const [rawKey, rawValue] = part.split('=');
    const key = rawKey?.trim().toLowerCase();
    const value = rawValue?.trim().toLowerCase();
    if (!key || value === undefined) continue;
    if (key === 'user-scalable') out.userScalable = !(value === 'no' || value === '0');
    else if (key === 'maximum-scale') out.maximumScale = Number.isFinite(Number(value)) && value !== '' ? Number(value) : null;
    else if (key === 'initial-scale') out.initialScale = Number.isFinite(Number(value)) && value !== '' ? Number(value) : null;
  }
  return out;
}

/** Zoom must stay possible: not disabled, and a maximum scale of at least 2 when one is set (WCAG 1.4.4). */
export function viewportZoomFindings(meta: ViewportMeta): Finding[] {
  const findings: Finding[] = [];
  if (!meta.userScalable) findings.push({ rule: 'viewport-zoom', target: 'meta[name=viewport]', detail: 'user-scalable disables pinch zoom' });
  if (meta.maximumScale !== null && meta.maximumScale < MIN_MAX_SCALE) {
    findings.push({ rule: 'viewport-zoom', target: 'meta[name=viewport]', detail: `maximum-scale ${meta.maximumScale} is under ${MIN_MAX_SCALE}` });
  }
  return findings;
}

export interface BoxMeasure {
  target: string;
  overflowX: string;
  overflowY: string;
  clientWidth: number;
  clientHeight: number;
  scrollWidth: number;
  scrollHeight: number;
  /** True when the element has text of its own (clipping an empty box is not a loss of content). */
  hasText: boolean;
}

const CLIPPING = new Set(['hidden', 'clip']);

/** Content is clipped when a box that hides its overflow holds more than it shows. Scrollable (auto, scroll) boxes are not clipped. */
export function clippedContentFindings(boxes: readonly BoxMeasure[]): Finding[] {
  const findings: Finding[] = [];
  for (const box of boxes) {
    if (!box.hasText) continue;
    // A visually hidden box (the sr-only pattern: 1 px, clipped) hides its text on purpose; it is not a loss of content.
    if (box.clientWidth <= 1 || box.clientHeight <= 1) continue;
    const x = CLIPPING.has(box.overflowX) && box.scrollWidth > box.clientWidth + TOLERANCE_PX;
    const y = CLIPPING.has(box.overflowY) && box.scrollHeight > box.clientHeight + TOLERANCE_PX;
    if (x || y) {
      findings.push({
        rule: 'clipped-content',
        target: box.target,
        detail: `${x ? `width ${box.scrollWidth} in ${box.clientWidth}` : ''}${x && y ? ', ' : ''}${y ? `height ${box.scrollHeight} in ${box.clientHeight}` : ''} px`,
      });
    }
  }
  return findings;
}

/** The page scrolls sideways when the document is wider than the viewport. */
export function horizontalScrollFindings(scrollWidth: number, clientWidth: number): Finding[] {
  return scrollWidth > clientWidth + TOLERANCE_PX
    ? [{ rule: 'horizontal-scroll', target: 'html', detail: `document ${scrollWidth} px in a ${clientWidth} px viewport` }]
    : [];
}

/** The WCAG 1.4.12 text spacing override, injected by the text spacing run. `!important` so it beats component styles. */
export const TEXT_SPACING_CSS = `
  * { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }
  p { margin-bottom: 2em !important; }
`;

export interface AuditReport {
  route: string;
  state: string;
  project: string;
  check: string;
  findings: Finding[];
}

/** Count findings by rule across reports, for the summary line. */
export function summarizeReports(reports: readonly AuditReport[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const report of reports) {
    for (const finding of report.findings) totals[finding.rule] = (totals[finding.rule] ?? 0) + 1;
  }
  return totals;
}
