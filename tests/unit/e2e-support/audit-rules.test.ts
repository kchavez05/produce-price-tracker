import { describe, expect, it } from 'vitest';
import {
  blockingFindings, clippedContentFindings, horizontalScrollFindings, parseViewportMeta, summarizeReports, targetSizeFindings, viewportZoomFindings,
  WCAG_TAGS, type BoxMeasure, type TargetMeasure,
} from '../../e2e/support/audit-rules';

const target = (over: Partial<TargetMeasure> = {}): TargetMeasure => ({ target: 'button', width: 44, height: 44, inlineInText: false, ...over });
const box = (over: Partial<BoxMeasure> = {}): BoxMeasure => ({
  target: 'div', overflowX: 'visible', overflowY: 'visible', clientWidth: 100, clientHeight: 50, scrollWidth: 100, scrollHeight: 50, hasText: true, ...over,
});

describe('targetSizeFindings', () => {
  it('accepts a 44 px target and one within the sub-pixel tolerance', () => {
    expect(targetSizeFindings([target(), target({ width: 43.5, height: 43.2 })])).toEqual([]);
  });

  it('reports a target under 44 px on either side, with its size', () => {
    const found = targetSizeFindings([target({ target: 'a.small', width: 32, height: 44 }), target({ target: 'b.short', width: 80, height: 40 })]);
    expect(found.map((f) => [f.rule, f.target, f.detail])).toEqual([
      ['target-size', 'a.small', '32x44 px, under 44x44'],
      ['target-size', 'b.short', '80x40 px, under 44x44'],
    ]);
  });

  it('exempts an inline link inside a run of text but not a standalone small link', () => {
    expect(targetSizeFindings([target({ width: 40, height: 18, inlineInText: true })])).toEqual([]);
    expect(targetSizeFindings([target({ width: 40, height: 18, inlineInText: false })])).toHaveLength(1);
  });
});

describe('parseViewportMeta', () => {
  it('reads the app viewport', () => {
    expect(parseViewportMeta('width=device-width, initial-scale=1, maximum-scale=5, viewport-fit=cover')).toEqual({ userScalable: true, maximumScale: 5, initialScale: 1 });
  });

  it('treats user-scalable no and 0 as disabled, yes and 1 as enabled', () => {
    expect(parseViewportMeta('user-scalable=no').userScalable).toBe(false);
    expect(parseViewportMeta('user-scalable=0').userScalable).toBe(false);
    expect(parseViewportMeta('user-scalable=yes').userScalable).toBe(true);
    expect(parseViewportMeta('user-scalable=1').userScalable).toBe(true);
  });

  it('is case and space tolerant, and copes with a missing or malformed tag', () => {
    expect(parseViewportMeta(' Maximum-Scale = 1 ').maximumScale).toBe(1);
    expect(parseViewportMeta('maximum-scale=abc').maximumScale).toBeNull();
    expect(parseViewportMeta(null)).toEqual({ userScalable: true, maximumScale: null, initialScale: null });
  });
});

describe('viewportZoomFindings', () => {
  it('passes the app viewport and a viewport that sets no maximum', () => {
    expect(viewportZoomFindings(parseViewportMeta('width=device-width, initial-scale=1, maximum-scale=5'))).toEqual([]);
    expect(viewportZoomFindings(parseViewportMeta('width=device-width, initial-scale=1'))).toEqual([]);
    expect(viewportZoomFindings(parseViewportMeta('maximum-scale=2'))).toEqual([]);
  });

  it('fails when pinch zoom is disabled or the maximum scale is under 2', () => {
    expect(viewportZoomFindings(parseViewportMeta('user-scalable=no')).map((f) => f.detail)).toEqual(['user-scalable disables pinch zoom']);
    expect(viewportZoomFindings(parseViewportMeta('maximum-scale=1')).map((f) => f.detail)).toEqual(['maximum-scale 1 is under 2']);
    expect(viewportZoomFindings(parseViewportMeta('user-scalable=no, maximum-scale=1.5'))).toHaveLength(2);
  });
});

describe('clippedContentFindings', () => {
  it('reports a hidden-overflow box that holds more than it shows, in either direction', () => {
    const found = clippedContentFindings([
      box({ target: 'h2.title', overflowX: 'hidden', scrollWidth: 160 }),
      box({ target: 'p.note', overflowY: 'clip', scrollHeight: 90 }),
      box({ target: 'div.both', overflowX: 'hidden', overflowY: 'hidden', scrollWidth: 120, scrollHeight: 80 }),
    ]);
    expect(found.map((f) => [f.target, f.detail])).toEqual([
      ['h2.title', 'width 160 in 100 px'],
      ['p.note', 'height 90 in 50 px'],
      ['div.both', 'width 120 in 100, height 80 in 50 px'],
    ]);
  });

  it('ignores scrollable and visible boxes, sub-pixel overflow, and boxes with no text', () => {
    expect(clippedContentFindings([
      box({ overflowX: 'auto', scrollWidth: 300 }),
      box({ overflowY: 'scroll', scrollHeight: 300 }),
      box({ scrollWidth: 300 }),
      box({ overflowX: 'hidden', scrollWidth: 101 }),
      box({ overflowX: 'hidden', scrollWidth: 300, hasText: false }),
      box({ target: 'h1.sr-only', overflowX: 'hidden', overflowY: 'hidden', clientWidth: 1, clientHeight: 1, scrollWidth: 120, scrollHeight: 20 }),
    ])).toEqual([]);
  });
});

describe('horizontalScrollFindings', () => {
  it('reports a document wider than the viewport, with a 1 px tolerance', () => {
    expect(horizontalScrollFindings(321, 320)).toEqual([]);
    expect(horizontalScrollFindings(330, 320)).toHaveLength(1);
    expect(horizontalScrollFindings(400, 320)).toEqual([{ rule: 'horizontal-scroll', target: 'html', detail: 'document 400 px in a 320 px viewport' }]);
  });
});

describe('summarizeReports', () => {
  it('counts findings per rule across reports', () => {
    const finding = (rule: string) => ({ rule, target: 'x', detail: 'y' });
    const reports = [
      { route: '/shop', state: 'deals', project: 'audit-600', check: 'targets', findings: [finding('target-size'), finding('target-size')] },
      { route: '/plan', state: 'plan', project: 'audit-600', check: 'reflow', findings: [finding('horizontal-scroll')] },
      { route: '/data', state: 'data', project: 'audit-600', check: 'targets', findings: [] },
    ];
    expect(summarizeReports(reports)).toEqual({ 'target-size': 2, 'horizontal-scroll': 1 });
  });
});

// ---- M5-1b ----
import {
  axeAuditFindings, backdrop, composite, controlBoundaryFindings, focusIndicatorFindings, parseCssColor, parseTimeList, reducedMotionFindings, rgbContrast,
  type ControlMeasure, type MotionMeasure,
} from '../../e2e/support/audit-rules';

describe('axeAuditFindings', () => {
  it('reports every violation at any impact, with the first three selectors and the node count', () => {
    const found = axeAuditFindings([
      { id: 'color-contrast', impact: 'serious', nodes: [{ target: ['a.one'] }, { target: ['iframe', 'b.two'] }, { target: ['c'] }, { target: ['d'] }] },
      { id: 'region', impact: 'moderate', nodes: [{ target: ['main'] }] },
      { id: 'x', impact: null, nodes: [] },
    ]);
    expect(found).toEqual([
      { rule: 'axe:color-contrast', target: 'a.one | iframe b.two | c', detail: 'serious, 4 node(s)' },
      { rule: 'axe:region', target: 'main', detail: 'moderate, 1 node(s)' },
      { rule: 'axe:x', target: '', detail: 'unknown, 0 node(s)' },
    ]);
  });
});

describe('parseTimeList', () => {
  it('reads seconds and milliseconds, lists, and treats junk as 0', () => {
    expect(parseTimeList('0.15s, 200ms')).toEqual([150, 200]);
    expect(parseTimeList('0s')).toEqual([0]);
    expect(parseTimeList('auto')).toEqual([0]);
  });
});

const motion = (over: Partial<MotionMeasure> = {}): MotionMeasure => ({
  target: 'div', transitionProperty: 'all', transitionDuration: '0s', animationName: 'none', animationDuration: '0s', animationIterationCount: '1', ...over,
});

describe('reducedMotionFindings', () => {
  it('passes elements with no animation and zero-length transitions', () => {
    expect(reducedMotionFindings([motion(), motion({ transitionDuration: '0ms' })])).toEqual([]);
  });

  it('flags an infinite animation, even a zero-length one is not a loop to ignore when it is named', () => {
    const found = reducedMotionFindings([motion({ target: 'svg.spin', animationName: 'spin', animationDuration: '1s', animationIterationCount: 'infinite' })]);
    expect(found.map((f) => [f.rule, f.target])).toEqual([['motion-infinite', 'svg.spin']]);
  });

  it('flags a finite animation with a duration, but not one with duration 0', () => {
    expect(reducedMotionFindings([motion({ animationName: 'slide', animationDuration: '300ms' })]).map((f) => f.rule)).toEqual(['motion-animation']);
    expect(reducedMotionFindings([motion({ animationName: 'slide', animationDuration: '0s' })])).toEqual([]);
  });

  it('flags a movement transition with a duration, and ignores colour and opacity transitions', () => {
    expect(reducedMotionFindings([motion({ transitionProperty: 'transform', transitionDuration: '0.2s' })]).map((f) => f.rule)).toEqual(['motion-transition']);
    expect(reducedMotionFindings([motion({ transitionProperty: 'all', transitionDuration: '150ms' })]).map((f) => f.rule)).toEqual(['motion-transition']);
    expect(reducedMotionFindings([motion({ transitionProperty: 'color, background-color, opacity', transitionDuration: '0.2s' })])).toEqual([]);
  });

  it('pairs each transition property with its own duration', () => {
    expect(reducedMotionFindings([motion({ transitionProperty: 'transform, color', transitionDuration: '0s, 0.3s' })])).toEqual([]);
    expect(reducedMotionFindings([motion({ transitionProperty: 'color, transform', transitionDuration: '0.3s, 0.2s' })])).toHaveLength(1);
    expect(reducedMotionFindings([motion({ transitionProperty: 'color, transform', transitionDuration: '0.3s, 0s' })])).toEqual([]);
    // A shorter duration list repeats for the remaining properties (CSS), so the single 0.3s applies to transform too.
    expect(reducedMotionFindings([motion({ transitionProperty: 'color, transform', transitionDuration: '0.3s' })])).toHaveLength(1);
  });
});

describe('focusIndicatorFindings', () => {
  it('passes a focused element with an outline or a border and flags one with neither', () => {
    const found = focusIndicatorFindings([
      { target: 'a.ok', outlineStyle: 'solid', outlineWidth: 2, borderWidth: 0 },
      { target: 'b.border', outlineStyle: 'none', outlineWidth: 0, borderWidth: 1 },
      { target: 'c.none', outlineStyle: 'none', outlineWidth: 0, borderWidth: 0 },
      { target: 'd.zero', outlineStyle: 'solid', outlineWidth: 0, borderWidth: 0 },
    ]);
    expect(found.map((f) => f.target)).toEqual(['c.none', 'd.zero']);
  });
});

describe('parseCssColor', () => {
  it('reads rgb, rgba, slash alpha, color(srgb) and transparent; skips what it cannot read', () => {
    expect(parseCssColor('rgb(10, 20, 30)')).toEqual({ r: 10, g: 20, b: 30, a: 1 });
    expect(parseCssColor('rgba(10, 20, 30, 0.5)')).toEqual({ r: 10, g: 20, b: 30, a: 0.5 });
    expect(parseCssColor('rgb(10 20 30 / 25%)')).toEqual({ r: 10, g: 20, b: 30, a: 0.25 });
    expect(parseCssColor('color(srgb 1 0.5 0 / 0.5)')).toEqual({ r: 255, g: 127.5, b: 0, a: 0.5 });
    expect(parseCssColor('transparent')).toEqual({ r: 0, g: 0, b: 0, a: 0 });
    expect(parseCssColor('oklch(0.5 0.1 200)')).toBeNull();
  });
});

describe('composite and contrast', () => {
  it('composites alpha over the color behind', () => {
    expect(composite({ r: 0, g: 0, b: 0, a: 0.5 }, { r: 255, g: 255, b: 255, a: 1 })).toEqual({ r: 127.5, g: 127.5, b: 127.5, a: 1 });
  });

  it('computes WCAG ratios, including a color with unequal channels', () => {
    expect(rgbContrast({ r: 0, g: 0, b: 0, a: 1 }, { r: 255, g: 255, b: 255, a: 1 })).toBeCloseTo(21, 1);
    expect(rgbContrast({ r: 255, g: 255, b: 255, a: 1 }, { r: 255, g: 255, b: 255, a: 1 })).toBeCloseTo(1, 5);
    expect(rgbContrast({ r: 0, g: 0, b: 255, a: 1 }, { r: 255, g: 255, b: 255, a: 1 })).toBeCloseTo(8.59, 1);
    expect(rgbContrast({ r: 255, g: 255, b: 255, a: 1 }, { r: 0, g: 0, b: 255, a: 1 })).toBeCloseTo(8.59, 1);
    expect(rgbContrast({ r: 0, g: 255, b: 0, a: 1 }, { r: 255, g: 255, b: 255, a: 1 })).toBeCloseTo(1.37, 1);
    expect(rgbContrast({ r: 255, g: 0, b: 0, a: 1 }, { r: 255, g: 255, b: 255, a: 1 })).toBeCloseTo(4, 1);
  });

  it('builds the backdrop from the ancestor chain over white, outermost first', () => {
    expect(backdrop(['rgb(0, 0, 0)', 'rgba(255, 255, 255, 0.5)'])).toEqual({ r: 127.5, g: 127.5, b: 127.5, a: 1 });
    expect(backdrop(['transparent'])).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(backdrop(['oklch(0.5 0 0)'])).toBeNull();
  });
});

const control = (over: Partial<ControlMeasure> = {}): ControlMeasure => ({
  target: 'input', behind: ['rgb(255, 255, 255)'], fill: 'transparent', borderColor: 'rgb(0, 0, 0)', borderWidth: 1, hasText: false, ...over,
});

describe('controlBoundaryFindings', () => {
  it('passes a border of at least 3:1 and flags a lighter one', () => {
    expect(controlBoundaryFindings([control()])).toEqual([]);
    const found = controlBoundaryFindings([control({ target: 'input.pale', borderColor: 'rgb(230, 230, 230)' })]);
    expect(found).toEqual([{ rule: 'boundary-low-contrast', target: 'input.pale', detail: '1.25:1 border against its background, under 3:1' }]);
  });

  it('applies the 3:1 line exactly: a gray just under it is flagged, one just over passes', () => {
    expect(controlBoundaryFindings([control({ borderColor: 'rgb(150, 150, 150)' })]).map((f) => f.rule)).toEqual(['boundary-low-contrast']);
    expect(controlBoundaryFindings([control({ borderColor: 'rgb(140, 140, 140)' })])).toEqual([]);
  });

  it('judges the fill when there is no border, and reports a labelled control under its own rule', () => {
    const found = controlBoundaryFindings([control({ target: 'button.chip', fill: 'rgb(229, 229, 234)', borderWidth: 0, hasText: true })]);
    expect(found.map((f) => [f.rule, f.detail.split(' ')[1]])).toEqual([['boundary-low-contrast-labelled', 'fill']]);
  });

  it('does not judge a control with no border and no fill, and reports unreadable colors', () => {
    expect(controlBoundaryFindings([control({ borderWidth: 0 })])).toEqual([]);
    expect(controlBoundaryFindings([control({ fill: 'transparent', borderColor: 'transparent' })])).toEqual([]);
    expect(controlBoundaryFindings([control({ borderColor: 'oklch(0.5 0.1 200)' })]).map((f) => f.rule)).toEqual(['boundary-unreadable']);
  });

  it('composites the control over its own backdrop chain', () => {
    // Black border on a black backdrop is invisible; the same border on white passes.
    expect(controlBoundaryFindings([control({ behind: ['rgb(0, 0, 0)'] })]).map((f) => f.rule)).toEqual(['boundary-low-contrast']);
  });
});

describe('what fails the audit (M5-6c)', () => {
  const some = [{ rule: 'x', target: 'div', detail: 'd' }];

  it.each([
    'horizontal-scroll', 'target-size', 'clipped-content', 'text-spacing-scroll', 'text-spacing-clipped', 'viewport-zoom',
    'axe-light', 'axe-dark', 'reduced-motion', 'unreachable',
  ])('%s blocks', (check) => {
    expect(blockingFindings('/shop', check, some)).toEqual(some);
  });

  it.each(['forced-colors-axe', 'forced-colors-focus', 'non-text-contrast'])('%s stays advisory', (check) => {
    expect(blockingFindings('/shop', check, some)).toEqual([]);
  });

  it('blocks a check nobody has classified yet', () => {
    expect(blockingFindings('/shop', 'a-new-check', some)).toEqual(some);
  });

  describe('the one recorded exception: /data inputs and selects at their 40 px height', () => {
    const left = (route: string, over: Partial<TargetMeasure>, check = 'target-size') =>
      blockingFindings(route, check, targetSizeFindings([target({ target: 'select "Ingredient"', width: 326, height: 40, ...over })])).length;

    it('allows a 39 to 40 px select or input on /data', () => {
      expect(left('/data', {})).toBe(0);
      expect(left('/data', { target: 'input#from', height: 39 })).toBe(0);
      expect(left('/data', { target: 'select', height: 38.5 })).toBe(0);
    });

    it('still blocks it when it is smaller, narrow, on another page or another kind of control', () => {
      expect(left('/data', { height: 38 })).toBe(1);
      expect(left('/data', { width: 40 })).toBe(1);
      expect(left('/shop', {})).toBe(1);
      expect(left('/data', { target: 'button "Run"' })).toBe(1);
      expect(left('/data', { target: 'summary "select"' })).toBe(1);
      expect(left('/data', { target: 'selector-chip' })).toBe(1);
    });

    it('is an exception to the target check only', () => {
      expect(left('/data', {}, 'axe-light')).toBe(1);
    });
  });
});

describe('axe tags (M5-6c)', () => {
  it('cover WCAG 2.0, 2.1 and 2.2 at A and AA', () => {
    expect(WCAG_TAGS).toEqual(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']);
  });
});
