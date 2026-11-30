export const PANEL_BLOCKS = [
  [16, 16, 302, 330],
  [490, 16, 950, 104],
  [1162, 16, 1424, 262],
  [0, 772, 1440, 900],
];

// Fallback 2D berth projections for Harbor view when running over the pre-rendered video.
export const HARBOR_FALLBACK_POS = [
  [55, 366], [126, 365], [195, 364],
  [111, 379], [193, 377],
  [594, 398], [612, 405], [632, 414], [657, 425],
  [699, 443], [737, 459], [784, 480],
  [1151, 523], [1291, 564], [1490, 621], [1796, 709], [2325, 862], [3464, 1191],
];

export const DEFAULT_TERMINALS = [
  { name: 'TRAPAC', sub: 'West Basin', first: 1, last: 3 },
  { name: 'YANG MING', sub: 'West Basin', first: 4, last: 5 },
  { name: 'YUSEN', sub: 'Terminal Island', first: 6, last: 9 },
  { name: 'EVERPORT', sub: 'Terminal Island', first: 10, last: 12 },
  { name: 'APM PIER 400', sub: 'Terminal Island', first: 13, last: 18 },
];

export function rectsOverlap(a, b, pad = 6) {
  return a[0] < b[2] + pad && a[2] + pad > b[0] && a[1] < b[3] + pad && a[3] + pad > b[1];
}

/**
 * Place terminal tags on the 1440x900 design canvas so no two tags overlap each other
 * or any of the UI panel rectangles.
 */
export function placeTerminalTags({
  berthPositions,
  rank,
  expected,
  terms = DEFAULT_TERMINALS,
  blocks = PANEL_BLOCKS,
}) {
  const placed = [];
  const hits = (r) => blocks.some((b) => rectsOverlap(r, b)) || placed.some((b) => rectsOverlap(r, b));
  const tags = [];

  for (const t of terms) {
    const vis = [];
    for (let b = t.first; b <= t.last; b++) {
      const q = berthPositions[b - 1];
      if (!q) continue;
      const inFront = q.length < 3 || q[2] !== 0;
      if (inFront && q[0] > 20 && q[0] < 1420 && q[1] > 0 && q[1] < 770) {
        vis.push(q);
      }
    }
    if (!vis.length) continue;

    const ax = vis.reduce((a, q) => a + q[0], 0) / vis.length;
    const ay = Math.min(...vis.map((q) => q[1]));
    const n = t.last - t.first + 1;
    const w = Math.round(Math.max(t.name.length * 9 + 92, n * 17 + 24));
    const h = 42;

    const cands = [];
    for (const st of [18, 44, 70]) {
      for (const dx of [0, 60, -60, 120, -120]) {
        cands.push({ dx, st, up: true }, { dx, st, up: false });
      }
    }

    const chosen =
      cands.find((o) => {
        const x0 = Math.round(ax - w / 2 + o.dx);
        const y0 = o.up ? ay - o.st - h : ay + o.st;
        return x0 > 4 && x0 + w < 1436 && y0 > 4 && y0 + h < 772 && !hits([x0, y0, x0 + w, y0 + h]);
      }) || cands[0];

    const x = Math.round(ax - w / 2 + chosen.dx);
    const up = chosen.up;
    const stem = chosen.st;
    const y = Math.round(up ? ay - stem - h : ay + stem);
    placed.push([x, y, x + w, y + h]);

    let docked = 0;
    let miss = 0;
    const pips = [];
    for (let b2 = t.first; b2 <= t.last; b2++) {
      const k = rank[b2];
      const isDocked = k !== undefined;
      const isMiss = isDocked && k >= expected;
      if (isDocked) docked++;
      if (isMiss) miss++;
      pips.push({
        berth: b2,
        isDocked,
        isMiss,
        title: `Berth ${b2}${isDocked ? (isMiss ? ': unexpected ship' : ': ship expected') : ': empty'}`,
      });
    }

    tags.push({
      name: t.name,
      x,
      y,
      w,
      h,
      ax,
      ay,
      up,
      stem,
      docked,
      miss,
      n,
      pips,
    });
  }

  return tags;
}
