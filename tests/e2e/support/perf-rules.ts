// v2.0 M5-2 lab timing arithmetic, pure (no Playwright imports) so Vitest can test it. The browser side (support/perf.ts) only
// collects raw entries; every number in the report is computed here. Lab numbers are a gate proxy, not a claim about real users
// (M5 plan decision 8).

export interface Summary { median: number; min: number; max: number; n: number }

/** Median of a non-empty list (the mean of the two middle values for an even count). */
export function median(values: readonly number[]): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function summarize(values: readonly number[]): Summary {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length === 0) return { median: NaN, min: NaN, max: NaN, n: 0 };
  return { median: median(finite), min: Math.min(...finite), max: Math.max(...finite), n: finite.length };
}

export interface LayoutShift { value: number; startTime: number; hadRecentInput: boolean }

/**
 * Cumulative Layout Shift as the spec defines it: the largest "session window" of shifts, where a window ends after a 1 s gap
 * between shifts or at 5 s total. Shifts right after user input do not count.
 */
export function cumulativeLayoutShift(shifts: readonly LayoutShift[]): number {
  const counted = shifts.filter((s) => !s.hadRecentInput).sort((a, b) => a.startTime - b.startTime);
  let best = 0;
  let windowValue = 0;
  let windowStart = 0;
  let previous = 0;
  counted.forEach((shift, index) => {
    const newWindow = index === 0 || shift.startTime - previous > 1000 || shift.startTime - windowStart > 5000;
    if (newWindow) {
      windowValue = 0;
      windowStart = shift.startTime;
    }
    windowValue += shift.value;
    previous = shift.startTime;
    best = Math.max(best, windowValue);
  });
  return best;
}

export interface LcpEntry { startTime: number; size: number }

/** The last largest-contentful-paint entry is the final candidate; ms from navigation start, or NaN when none was reported. */
export function largestContentfulPaint(entries: readonly LcpEntry[]): number {
  if (entries.length === 0) return NaN;
  return [...entries].sort((a, b) => a.startTime - b.startTime)[entries.length - 1].startTime;
}

export interface LongTask { startTime: number; duration: number }

/**
 * A proxy for Total Blocking Time: for every long task, the part of its duration over 50 ms, counting only the time after First
 * Contentful Paint and before `endMs`. Lighthouse ends the window at Time to Interactive; the audit has no TTI, so the caller
 * passes a fixed end (the load event plus a settle time) and the report says it is a proxy.
 */
export function blockingTimeProxy(tasks: readonly LongTask[], fcpMs: number, endMs: number): number {
  if (!Number.isFinite(fcpMs)) return NaN;
  let total = 0;
  for (const task of tasks) {
    const start = Math.max(task.startTime, fcpMs);
    const end = Math.min(task.startTime + task.duration, endMs);
    if (end <= start) continue;
    // Blocking time is the portion of the task beyond 50 ms; clipping to the window shortens the task from the front.
    const clipped = task.duration - (start - task.startTime) - (task.startTime + task.duration - end);
    total += Math.max(0, clipped - 50);
  }
  return total;
}

export interface EventTiming { name: string; duration: number; interactionId: number }

/**
 * The duration of one interaction (the lab stand-in for INP): the longest event timing entry that belongs to it. Entries
 * with an interaction id are the user's pointer or key events; if none have one, any entry counts.
 */
export function interactionDuration(entries: readonly EventTiming[]): number {
  const withId = entries.filter((e) => e.interactionId > 0);
  const pool = withId.length > 0 ? withId : entries;
  return pool.length === 0 ? NaN : Math.max(...pool.map((e) => e.duration));
}
