import { createRng } from './rng.js';

export const MAX_BERTHS = 18;

/**
 * Deterministically assign `actual` docked ships across 18 berths for a given day index.
 * Returns an array of berth numbers (1..18) in arrival order (index = arrival rank).
 */
export function assignBerths(dayIndex, actual, maxBerths = MAX_BERTHS) {
  const count = Math.max(0, Math.min(maxBerths, Math.round(actual)));
  const rng = createRng(1000 + (dayIndex + 1) * 7919);
  const berths = Array.from({ length: maxBerths }, (_, i) => i + 1);
  // Fisher-Yates shuffle using seeded PRNG
  for (let i = berths.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = berths[i];
    berths[i] = berths[j];
    berths[j] = tmp;
  }
  return berths.slice(0, count);
}

/**
 * Given an arrival-ordered list of docked berth numbers and a model's prediction,
 * compute each berth's arrival rank and whether it is unexpected (`rank >= Math.round(pred)`).
 */
export function computeBerthStatus(arrivalOrder, pred) {
  const expected = Math.round(pred);
  const rank = {};
  arrivalOrder.forEach((b, idx) => {
    rank[b] = idx;
  });
  let unexpectedCount = 0;
  for (const b of arrivalOrder) {
    if (rank[b] >= expected) unexpectedCount++;
  }
  return {
    expected,
    rank,
    dockedSet: new Set(arrivalOrder),
    unexpectedCount,
  };
}
