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

describe('terminal tag pip status', () => {
  const rank = { 1: 0, 2: 3, 6: 1, 7: 4, 13: 2 };
  const expected = 3;

  it('counts docked and unexpected ships per terminal', () => {
    const tags = placeTerminalTags({ berthPositions: HARBOR_FALLBACK_POS, rank, expected });
    const byName = Object.fromEntries(tags.map((t) => [t.name, t]));

    expect(byName.TRAPAC).toMatchObject({ docked: 2, miss: 1, n: 3 });
    expect(byName['YANG MING']).toMatchObject({ docked: 0, miss: 0, n: 2 });
    expect(byName.YUSEN).toMatchObject({ docked: 2, miss: 1, n: 4 });
    expect(byName.EVERPORT).toMatchObject({ docked: 0, miss: 0, n: 3 });
    expect(byName['APM PIER 400']).toMatchObject({ docked: 1, miss: 0, n: 6 });

    expect(byName.TRAPAC.pips).toEqual([
      { berth: 1, isDocked: true, isMiss: false, title: 'Berth 1: ship expected' },
      { berth: 2, isDocked: true, isMiss: true, title: 'Berth 2: unexpected ship' },
      { berth: 3, isDocked: false, isMiss: false, title: 'Berth 3: empty' },
    ]);
  });

  it('omits a terminal whose berths all project behind the camera', () => {
    const positions = HARBOR_FALLBACK_POS.map(([x, y], i) => [x, y, i === 3 || i === 4 ? 0 : 1]);
    const names = placeTerminalTags({ berthPositions: positions, rank, expected }).map((t) => t.name);
    expect(names).not.toContain('YANG MING');
    expect(names).toContain('TRAPAC');
  });
});
