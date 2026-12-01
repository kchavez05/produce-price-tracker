import { describe, expect, it } from 'vitest';
import {
  clippedContentFindings, horizontalScrollFindings, parseViewportMeta, summarizeReports, targetSizeFindings, viewportZoomFindings,
  type BoxMeasure, type TargetMeasure,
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
