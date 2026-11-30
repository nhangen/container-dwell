import { describe, it, expect } from 'vitest';
import { assignBerths, computeBerthStatus, MAX_BERTHS } from '../src/scene/dailyState.js';

describe('dailyState', () => {
  it('assigns docked count equal to actual, capped at 18 berths', () => {
    expect(assignBerths(0, 0).length).toBe(0);
    expect(assignBerths(10, 12).length).toBe(12);
    expect(assignBerths(111, 16).length).toBe(16);
    expect(assignBerths(5, 25).length).toBe(MAX_BERTHS);
  });

  it('is deterministic and stable for a given day', () => {
    const a = assignBerths(42, 14);
    const b = assignBerths(42, 14);
    expect(a).toEqual(b);
    expect(new Set(a).size).toBe(14);
    for (const berth of a) {
      expect(berth).toBeGreaterThanOrEqual(1);
      expect(berth).toBeLessThanOrEqual(MAX_BERTHS);
    }
  });

  it('computes unexpected count equal to max(0, actual - round(pred))', () => {
    for (const actual of [3, 9, 12, 16, 18]) {
      const arrival = assignBerths(7, actual);
      for (const pred of [7.4, 11.41, 11.81, 16.0, 17.6]) {
        const status = computeBerthStatus(arrival, pred);
        expect(status.unexpectedCount).toBe(Math.max(0, actual - Math.round(pred)));
      }
    }
  });
});
