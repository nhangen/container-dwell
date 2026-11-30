import * as THREE from 'three';
import * as PM from './models.js';
import { QUAY } from './harbor.js';

export const TERMINALS = [
  { id: 'TRAPAC', name: 'TRAPAC', p0: [-2350, -2500], u: [1, 0], n: [0, 1], berths: 3, crane: '#d8dde0', yard: 360 },
  { id: 'YANGMING', name: 'YANG MING', p0: [-1900, -1300], u: [1, 0], n: [0, -1], berths: 2, crane: '#b93a2e', yard: 300 },
  { id: 'YUSEN', name: 'YUSEN', p0: [170, 120], u: [0, 1], n: [-1, 0], berths: 4, crane: '#c6402e', yard: 520 },
  { id: 'EVERPORT', name: 'EVERPORT', p0: [170, 1620], u: [0, 1], n: [-1, 0], berths: 3, crane: '#3f78a8', yard: 520 },
  { id: 'APM', name: 'APM PIER 400', p0: [600, 2950], u: [0, 1], n: [-1, 0], berths: 6, crane: '#9fb3c4', yard: 900, wrap: true },
];

export const HULLS = [
  ['#1c2833', '#7a2a22'],
  ['#26405e', '#6e2620'],
  ['#3b3f42', '#7a2a22'],
  ['#1f4a3a', '#73261f'],
  ['#5a2a26', '#2a2a2a'],
  ['#d6d2c8', '#7a2a22'],
];

export const v3 = (p, u, n, a, d, y = 0) =>
  new THREE.Vector3(p[0] + u[0] * a + n[0] * d, y, p[1] + u[1] * a + n[1] * d);

export function buildTerminals(scene, M, std, add, rnd, lamps, lampM) {
  const padM = std('#5f5b55', 0.98);
  const C = PM.C;
  const berthSlots = [];
  const termDefs = [];
  const yardStacks = [];
  const blocks = [];
  const cranes = [];

  const stackKind = () => (rnd() < 0.22 ? 20 : 40);

  function placeCrane(pos, n, color, raised, berthNum, craneIdx) {
    const MM = { ...M, crane: M.crane.clone() };
    MM.crane.color.set(color);
    const c = PM.crane(MM, rnd, { raised });
    c.root.position.copy(pos);
    const zA = new THREE.Vector3(-n[0], 0, -n[1]);
    const xA = new THREE.Vector3(0, 1, 0).cross(zA);
    c.root.quaternion.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(xA, new THREE.Vector3(0, 1, 0), zA),
    );
    scene.add(c.root);
    const entry = { c, raised, berthNum, craneIdx };
    cranes.push(entry);
    return entry;
  }

  let bn = 0;
  for (const T of TERMINALS) {
    const { p0, u, n } = T;
    const L = T.berths * 340;
    const yaw = Math.atan2(-u[1], u[0]);

    const mid = v3(p0, u, n, L / 2, -32, QUAY + 0.06);
    const ap = add(new THREE.BoxGeometry(L + 60, 0.1, 64), padM, mid.x, mid.y, mid.z);
    ap.rotation.y = yaw;
    const ed = v3(p0, u, n, L / 2, -1.2, QUAY + 0.1);
    const e = add(new THREE.BoxGeometry(L + 60, 0.15, 0.6), std('#d9c46a', 0.7), ed.x, ed.y, ed.z);
    e.rotation.y = yaw;

    for (let i = 0; i < T.berths; i++) {
      bn++;
      const a = 170 + i * 340;
      const len = [300, 330, 270, 300, 250, 320][bn % 6];
      const beam = len > 290 ? 48 : 43;
      const berthCranes = [-95, -5, 85].map((d, k) =>
        placeCrane(v3(p0, u, n, a + d, -3, QUAY), n, T.crane, (bn + k) % 4 === 0, bn, k),
      );
      const dockPos = v3(p0, u, n, a, beam / 2 + 5, 0);
      const shipYaw = yaw + (bn % 2 ? Math.PI : 0);
      const anchorPt = v3(p0, u, n, a, 20, 45);
      berthSlots.push({
        berthNum: bn,
        terminalId: T.id,
        pos: dockPos,
        yaw: shipYaw,
        len,
        beam,
        hull: HULLS[bn % HULLS.length],
        load: 0.75 + rnd() * 0.35,
        anchorPt,
        cranes: berthCranes,
      });
    }

    termDefs.push({
      id: T.id,
      name: T.name,
      first: bn - T.berths + 1,
      last: bn,
    });

    // Yard blocks: 20 bays by 7 rows, 26 m roads between blocks.
    const bayP = C.L + 0.6;
    const rowP = C.W + 0.35;
    for (let along = 30; along + 20 * bayP < L - 20; along += 20 * bayP + 30) {
      for (let depth = 70; depth + 7 * rowP < T.yard; depth += 7 * rowP + 26) {
        blocks.push({ T, along, depth, bayP, rowP, yaw });
        for (let r = 0; r < 7; r++) {
          for (let b = 0; b < 20; b++) {
            if (rnd() < 0.07) continue;
            const p = v3(p0, u, n, along + b * bayP + bayP / 2, -(depth + r * rowP), QUAY);
            yardStacks.push([p.x, QUAY, p.z, 1 + Math.floor(rnd() * 5), yaw, stackKind()]);
          }
        }
      }
    }

    // Light masts on the apron edge of the yard.
    for (let a = 40; a < L; a += 170) {
      const p = v3(p0, u, n, a, -62, QUAY);
      add(new THREE.CylinderGeometry(0.5, 0.8, 38, 8), std('#6a6a6a', 0.6, 0.6), p.x, QUAY + 19, p.z);
      const l = new THREE.Mesh(new THREE.BoxGeometry(6, 1.2, 2.4), lampM);
      l.position.set(p.x, QUAY + 38.5, p.z);
      scene.add(l);
      lamps.push(l);
    }

    // Warehouses and gate buildings behind the yard.
    for (let a = 60; a < L; a += 420) {
      const p = v3(p0, u, n, a + 100, -(T.yard + 70), QUAY + 10);
      const w = add(new THREE.BoxGeometry(200, 20, 80), std('#9a978f', 0.9), p.x, p.y, p.z);
      w.rotation.y = yaw;
    }
  }

  // Long Beach: decorative cranes and docked ships on its piers (not counted).
  const decorativeDeckStacks = [];
  for (const [x0] of [[3600], [6400], [9400]]) {
    for (let k = 0; k < 4; k++) {
      const z = 2800 + k * 380;
      placeCrane(new THREE.Vector3(x0, QUAY, z), [-1, 0], '#c9cfd4', k % 2 !== 0, 0, k);
      if (k % 2 === 0) {
        const s = PM.ship(M, rnd, { len: 300, beam: 48, hull: HULLS[k % HULLS.length], load: 0.8 });
        s.root.position.set(x0 - 30, 0, z + 90);
        s.root.rotation.y = Math.PI / 2;
        scene.add(s.root);
        s.root.updateMatrixWorld(true);
        const v = new THREE.Vector3();
        for (const [x, y0, zs, t] of s.stacks) {
          v.set(x, y0, zs).applyMatrix4(s.root.matrixWorld);
          decorativeDeckStacks.push([v.x, v.y, v.z, t, Math.PI / 2, stackKind()]);
        }
      }
    }
  }

  return {
    berthSlots,
    termDefs,
    yardStacks: [...yardStacks, ...decorativeDeckStacks],
    blocks,
    cranes,
  };
}
