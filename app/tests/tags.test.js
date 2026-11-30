import { describe, it, expect } from 'vitest';
import { placeTerminalTags, HARBOR_FALLBACK_POS, PANEL_BLOCKS, rectsOverlap } from '../src/ui/tags.js';
import { assignBerths, computeBerthStatus } from '../src/scene/dailyState.js';

describe('terminal tag placement', () => {
  it('places harbor-view tags with no overlaps between tags or panel rectangles', () => {
    const arrival = assignBerths(111, 16);
    const { rank, expected } = computeBerthStatus(arrival, 11.41);
    const tags = placeTerminalTags({
      berthPositions: HARBOR_FALLBACK_POS,
      rank,
      expected,
    });

    expect(tags.length).toBeGreaterThan(0);

    const tagRects = tags.map((t) => [t.x, t.y, t.x + t.w, t.y + t.h]);

    for (let i = 0; i < tagRects.length; i++) {
      const r = tagRects[i];
      // Inside design canvas bounds
      expect(r[0]).toBeGreaterThan(0);
      expect(r[1]).toBeGreaterThan(0);
      expect(r[2]).toBeLessThan(1440);
      expect(r[3]).toBeLessThan(900);

      // No overlap with any panel block
      for (const block of PANEL_BLOCKS) {
        expect(rectsOverlap(r, block)).toBe(false);
      }

      // No overlap with any other tag
      for (let j = i + 1; j < tagRects.length; j++) {
        expect(rectsOverlap(r, tagRects[j])).toBe(false);
      }
    }
  });
});
