import * as THREE from 'three';
import * as PM from './models.js';

export const BOX = [
  '#7b2f25', '#2f4f7a', '#8a8f93', '#3f6b4c', '#b5702e', '#d7d2c6',
  '#5b3a5e', '#285e66', '#a33b2b', '#c7a13a', '#1f3b5a', '#6d6f71',
];

export const NAMES40 = [
  'c40_var1', 'c40_var2', 'c40_var3',
  'c40_gen_var1', 'c40_gen_var2', 'c40_gen_var3', 'c40_gen_clean',
];
export const NAMES20 = [
  'c20_var1', 'c20_gen_var1', 'c20_gen_var2', 'c20_gen_var3', 'c20_gen_old',
];

export function buildYardContainers(scene, stacks, packs, camera, rnd) {
  const C = PM.C;
  const pick = () => BOX[Math.floor(rnd() * BOX.length)];
  const cp = camera.position;
  const NEAR = 1e9;
  const BUDGET = 9000;
  const boxes = [];

  for (const [x, y0, z, t, yaw, kind] of stacks) {
    const d = Math.hypot(x - cp.x, z - cp.z);
    const v40 = NAMES40[Math.floor(rnd() * NAMES40.length)];
    for (let k = 0; k < t; k++) {
      const y = y0 + C.H / 2 + k * C.H;
      if (kind === 20) {
        for (const dx of [-3.05, 3.05]) {
          boxes.push({
            x: x + Math.cos(yaw) * dx,
            y,
            z: z - Math.sin(yaw) * dx,
            yaw,
            n: NAMES20[Math.floor(rnd() * NAMES20.length)],
            len: 6.06,
            d,
            col: pick(),
          });
        }
      } else {
        boxes.push({ x, y, z, yaw, n: v40, len: C.L, d, col: pick() });
      }
    }
  }

  boxes.sort((a, b) => a.d - b.d);
  const near = boxes.filter((b, i) => b.d < NEAR && i < BUDGET);
  const far = boxes.slice(near.length);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  const pos = new THREE.Vector3();

  const byN = {};
  for (const b of near) (byN[b.n] = byN[b.n] || []).push(b);
  for (const [n, list] of Object.entries(byN)) {
    const im = new THREE.InstancedMesh(packs[n].geometry, packs[n].material, list.length);
    list.forEach((b, k) => {
      q.setFromAxisAngle(up, b.yaw);
      m.compose(pos.set(b.x, b.y, b.z), q, one);
      im.setMatrixAt(k, m);
    });
    im.castShadow = im.receiveShadow = true;
    scene.add(im);
  }

  if (far.length) {
    const Lg = PM.containerLOD();
    const im = new THREE.InstancedMesh(Lg.geo, Lg.mat, far.length);
    const col = new THREE.Color();
    const s20 = new THREE.Vector3(6.06 / C.L, 1, 1);
    far.forEach((b, k) => {
      q.setFromAxisAngle(up, b.yaw);
      m.compose(pos.set(b.x, b.y, b.z), q, b.len < 7 ? s20 : one);
      im.setMatrixAt(k, m);
      if (rnd() < 0.5) {
        col.copy(packs[b.n].tint).offsetHSL(0, 0.05, 0.06);
      } else {
        col.set(b.col);
      }
      im.setColorAt(k, col);
    });
    im.castShadow = im.receiveShadow = true;
    scene.add(im);
  }

  return { totalBoxes: boxes.length, nearBoxes: near.length };
}
