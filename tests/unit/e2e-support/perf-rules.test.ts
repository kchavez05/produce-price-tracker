import { describe, expect, it } from 'vitest';
import {
  blockingTimeProxy, cumulativeLayoutShift, interactionDuration, largestContentfulPaint, median, summarize,
} from '../../e2e/support/perf-rules';

describe('median and summarize', () => {
  it('takes the middle value, or the mean of the two middle values', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([7])).toBe(7);
    expect(median([])).toBeNaN();
  });

  it('summarizes the finite values with their spread', () => {
    expect(summarize([100, 300, 200, NaN])).toEqual({ median: 200, min: 100, max: 300, n: 3 });
    expect(summarize([])).toEqual({ median: NaN, min: NaN, max: NaN, n: 0 });
  });
});

describe('cumulativeLayoutShift', () => {
  const shift = (startTime: number, value: number, hadRecentInput = false) => ({ startTime, value, hadRecentInput });

  it('is 0 with no shifts and ignores shifts that follow user input', () => {
    expect(cumulativeLayoutShift([])).toBe(0);
    expect(cumulativeLayoutShift([shift(100, 0.5, true)])).toBe(0);
  });

  it('adds shifts that are less than a second apart into one window', () => {
    expect(cumulativeLayoutShift([shift(100, 0.02), shift(900, 0.03), shift(1700, 0.01)])).toBeCloseTo(0.06, 10);
  });

  it('starts a new window after a gap of more than a second and reports the largest window', () => {
    expect(cumulativeLayoutShift([shift(100, 0.02), shift(2000, 0.07), shift(2500, 0.01)])).toBeCloseTo(0.08, 10);
  });

  it('caps a window at five seconds even when the shifts keep coming', () => {
    const shifts = [0, 900, 1800, 2700, 3600, 4500, 5400, 6300].map((t) => shift(t, 0.01));
    // 0..4500 is the first window (6 shifts); 5400 starts at > 5000 from its start, so a second window opens.
    expect(cumulativeLayoutShift(shifts)).toBeCloseTo(0.06, 10);
  });

  it('sorts the shifts by time first', () => {
    expect(cumulativeLayoutShift([shift(900, 0.03), shift(100, 0.02)])).toBeCloseTo(0.05, 10);
  });
});

describe('largestContentfulPaint', () => {
  it('is the latest candidate, whatever order the entries come in', () => {
    expect(largestContentfulPaint([{ startTime: 1200, size: 5 }, { startTime: 800, size: 2 }])).toBe(1200);
    expect(largestContentfulPaint([])).toBeNaN();
  });
});

describe('blockingTimeProxy', () => {
  const task = (startTime: number, duration: number) => ({ startTime, duration });

  it('counts only the part of each long task over 50 ms', () => {
    expect(blockingTimeProxy([task(1000, 120), task(2000, 80), task(3000, 50)], 500, 10_000)).toBe(70 + 30);
  });

  it('ignores tasks before First Contentful Paint and after the end, and clips tasks that straddle either', () => {
    expect(blockingTimeProxy([task(100, 200)], 500, 10_000)).toBe(0);
    expect(blockingTimeProxy([task(11_000, 300)], 500, 10_000)).toBe(0);
    // 400..600 straddles FCP at 500: only 100 ms of it is after FCP, and 100 - 50 = 50 of that blocks.
    expect(blockingTimeProxy([task(400, 200)], 500, 10_000)).toBe(50);
    // 9900..10200 straddles the end at 10000: 100 ms counts.
    expect(blockingTimeProxy([task(9900, 300)], 500, 10_000)).toBe(50);
  });

  it('is NaN when there was no First Contentful Paint', () => {
    expect(blockingTimeProxy([task(1000, 200)], NaN, 10_000)).toBeNaN();
  });
});

describe('interactionDuration', () => {
  it('is the longest entry of the interaction, preferring entries that carry an interaction id', () => {
    expect(interactionDuration([
      { name: 'pointerdown', duration: 24, interactionId: 7 },
      { name: 'click', duration: 96, interactionId: 7 },
      { name: 'mouseover', duration: 300, interactionId: 0 },
    ])).toBe(96);
  });

  it('falls back to any entry when none has an interaction id, and is NaN when there are none', () => {
    expect(interactionDuration([{ name: 'click', duration: 48, interactionId: 0 }])).toBe(48);
    expect(interactionDuration([])).toBeNaN();
  });
});
