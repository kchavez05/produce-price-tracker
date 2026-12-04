// v2.0 M5-1a audit rules: pure functions (no Playwright imports) so Vitest can unit test them. The browser side lives in
// audit.ts and only measures; every decision about what counts as a finding, and (since M5-6c) which findings fail, is made here.

/** The axe tags of the blocking checks and of the audit: WCAG 2.0, 2.1 and 2.2, levels A and AA. */
export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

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
  /** Measured size in CSS px, for target findings. */
  width?: number;
  height?: number;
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
      width: m.width,
      height: m.height,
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

// ---- M5-1b ----------------------------------------------------------------------------------------------------------------

/** The part of an axe violation the audit reads. Structural, so this file needs no axe import. */
export interface AxeViolationLike {
  id: string;
  impact?: string | null;
  nodes: ReadonlyArray<{ target: ReadonlyArray<unknown> }>;
}

/** One finding per violation, at every impact. */
export function axeAuditFindings(violations: readonly AxeViolationLike[]): Finding[] {
  return violations.map((violation) => ({
    rule: `axe:${violation.id}`,
    target: violation.nodes.slice(0, 3).map((node) => node.target.map(String).join(' ')).join(' | '),
    detail: `${violation.impact ?? 'unknown'}, ${violation.nodes.length} node(s)`,
  }));
}

export interface MotionMeasure {
  target: string;
  transitionProperty: string;
  transitionDuration: string;
  animationName: string;
  animationDuration: string;
  animationIterationCount: string;
}

/** CSS time list ("0.15s, 200ms") to milliseconds; anything unreadable counts as 0. */
export function parseTimeList(value: string): number[] {
  return value.split(',').map((part) => {
    const match = /^\s*(-?[\d.]+)(ms|s)\s*$/.exec(part);
    if (!match) return 0;
    return Number(match[1]) * (match[2] === 's' ? 1000 : 1);
  });
}

// Properties that move or resize an element. Colour, opacity and shadow changes are not motion under WCAG 2.3.3.
const MOVEMENT = /^(all|transform|translate|scale|rotate|inset|top|right|bottom|left|margin|width|height|max-height|padding)/;

/** Under prefers-reduced-motion: an infinite animation, or any movement transition or animation with a duration, is a finding. */
export function reducedMotionFindings(measures: readonly MotionMeasure[]): Finding[] {
  const findings: Finding[] = [];
  for (const m of measures) {
    const animated = m.animationName !== 'none' && m.animationName !== '';
    const animationMs = Math.max(0, ...parseTimeList(m.animationDuration));
    if (animated && m.animationIterationCount.split(',').some((count) => count.trim() === 'infinite')) {
      findings.push({ rule: 'motion-infinite', target: m.target, detail: `animation ${m.animationName} repeats forever` });
    } else if (animated && animationMs > 0) {
      findings.push({ rule: 'motion-animation', target: m.target, detail: `animation ${m.animationName} runs ${animationMs} ms` });
    }
    const properties = m.transitionProperty.split(',').map((p) => p.trim());
    const durations = parseTimeList(m.transitionDuration);
    const moving = properties.filter((property, index) => MOVEMENT.test(property) && (durations[index % durations.length] ?? 0) > 0);
    if (moving.length > 0) {
      findings.push({ rule: 'motion-transition', target: m.target, detail: `transition of ${moving.join(', ')} still runs` });
    }
  }
  return findings;
}

export interface FocusMeasure {
  target: string;
  outlineStyle: string;
  outlineWidth: number;
  borderWidth: number;
}

/** Forced colors drop box-shadow, so a focus indicator needs a real outline or a border. */
export function focusIndicatorFindings(measures: readonly FocusMeasure[]): Finding[] {
  return measures
    .filter((m) => (m.outlineStyle === 'none' || m.outlineWidth <= 0) && m.borderWidth <= 0)
    .map((m) => ({ rule: 'focus-indicator-missing', target: m.target, detail: 'no outline or border on the focused element' }));
}

export interface Rgba { r: number; g: number; b: number; a: number }

/** Computed colors come back as rgb(), rgba() or color(srgb ...). Anything else (oklch, named) is null and skipped. */
export function parseCssColor(value: string): Rgba | null {
  const text = value.trim().toLowerCase();
  if (text === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  const legacy = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(text);
  if (legacy) return { r: Number(legacy[1]), g: Number(legacy[2]), b: Number(legacy[3]), a: alpha(legacy[4]) };
  const srgb = /^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/.exec(text);
  if (srgb) return { r: Number(srgb[1]) * 255, g: Number(srgb[2]) * 255, b: Number(srgb[3]) * 255, a: alpha(srgb[4]) };
  return null;
}

function alpha(raw: string | undefined): number {
  if (raw === undefined) return 1;
  return raw.endsWith('%') ? Number(raw.slice(0, -1)) / 100 : Number(raw);
}

/** Composite `top` over an opaque `bottom`. */
export function composite(top: Rgba, bottom: Rgba): Rgba {
  const a = top.a;
  return { r: top.r * a + bottom.r * (1 - a), g: top.g * a + bottom.g * (1 - a), b: top.b * a + bottom.b * (1 - a), a: 1 };
}

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG contrast ratio between two opaque colors. */
export function rgbContrast(a: Rgba, b: Rgba): number {
  const la = 0.2126 * channel(a.r) + 0.7152 * channel(a.g) + 0.0722 * channel(a.b);
  const lb = 0.2126 * channel(b.r) + 0.7152 * channel(b.g) + 0.0722 * channel(b.b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export interface ControlMeasure {
  target: string;
  /** Computed background colors of the ancestors, outermost first (the element's own fill is `fill`). */
  behind: readonly string[];
  fill: string;
  borderColor: string;
  borderWidth: number;
  /** The control has a visible text label, which WCAG 1.4.11 accepts as the identifier in place of a boundary. */
  hasText: boolean;
}

/** The opaque color behind a control, from its ancestors' backgrounds. */
export function backdrop(chain: readonly string[]): Rgba | null {
  let result: Rgba = { r: 255, g: 255, b: 255, a: 1 };
  for (const css of chain) {
    const parsed = parseCssColor(css);
    if (!parsed) return null;
    result = composite(parsed, result);
  }
  return result;
}

/**
 * Non-text contrast (WCAG 1.4.11) of a control's boundary: its border when it has one, else its fill, against what is
 * behind it. Needs 3:1. A control with a text label is reported under its own rule, because the label can identify it.
 * Controls with no boundary of their own are not judged; controls whose colors cannot be read are counted as `unreadable`.
 */
export function controlBoundaryFindings(controls: readonly ControlMeasure[]): Finding[] {
  const findings: Finding[] = [];
  for (const control of controls) {
    const behind = backdrop(control.behind);
    const fill = parseCssColor(control.fill);
    const border = parseCssColor(control.borderColor);
    if (!behind || !fill || !border) {
      findings.push({ rule: 'boundary-unreadable', target: control.target, detail: 'a computed color could not be parsed' });
      continue;
    }
    const hasFill = fill.a > 0;
    const hasBorder = control.borderWidth > 0 && border.a > 0;
    if (!hasFill && !hasBorder) continue;
    const boundary = hasBorder ? composite(border, composite(fill, behind)) : composite(fill, behind);
    const ratio = rgbContrast(boundary, behind);
    if (ratio < 3) {
      findings.push({
        rule: control.hasText ? 'boundary-low-contrast-labelled' : 'boundary-low-contrast',
        target: control.target,
        detail: `${ratio.toFixed(2)}:1 ${hasBorder ? 'border' : 'fill'} against its background, under 3:1`,
      });
    }
  }
  return findings;
}

// ---- M5-6c: what fails ----------------------------------------------------------------------------------------------------

/**
 * Checks that are measured and recorded but never fail: forced colors (an emulation, judged from its screenshots) and the
 * non-text contrast of controls (computed on the design guide, labelled controls among them). Every other check blocks, so a
 * new check blocks until someone decides otherwise.
 */
const ADVISORY_CHECKS = new Set(['forced-colors-axe', 'forced-colors-focus', 'non-text-contrast']);

/** The height the Data Explorer's text inputs and selects must still reach (they measure 39 to 40 px). */
const MIN_EXPLORER_FIELD_PX = 38.5;

/**
 * The one recorded exception (owner, 2026-12-01): on /data the text inputs and selects stay at their 40 px height instead of
 * 44. It does not cover their width, a smaller field, another control or another page.
 */
function isRecordedException(route: string, check: string, finding: Finding): boolean {
  return check === 'target-size' && route === '/data' && /^(input|select)(#| |$)/.test(finding.target)
    && (finding.width ?? 0) + TOLERANCE_PX >= MIN_TARGET_PX && (finding.height ?? 0) >= MIN_EXPLORER_FIELD_PX;
}

/** The findings of one report that fail the audit. */
export function blockingFindings(route: string, check: string, findings: readonly Finding[]): Finding[] {
  if (ADVISORY_CHECKS.has(check)) return [];
  return findings.filter((finding) => !isRecordedException(route, check, finding));
}
