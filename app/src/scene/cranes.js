import * as THREE from 'three';
import * as PM from './models.js';
import { CYC } from './motion.js';
import { NAMES40 } from './yard.js';

export function buildCraneWorkers(cranes, deckStacks, packs, M, std, add, rnd) {
  const C = PM.C;
  const inv = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const cableG = new THREE.CylinderGeometry(0.06, 0.06, 1, 4).translate(0, -0.5, 0);
  const cabM = [std('#d9b23a', 0.6), std('#e8e4da', 0.6), std('#3f78a8', 0.6)];
  const chassisM = std('#2a2c2e', 0.7, 0.4);
  const workers = [];

  const boxMesh = (n) => {
    const p = packs[n];
    const m = new THREE.Mesh(p.geometry, p.material);
    m.castShadow = m.receiveShadow = true;
    return m;
  };

  cranes.forEach((entry, i) => {
    const { c, berthNum, craneIdx } = entry;
    if (!berthNum || (berthNum + craneIdx) % 4 === 0) return;

    const tr = c.parts.trolley;
    const pivot = c.parts.boom;
    pivot.add(tr);
    c.parts.spreader.visible = false;
    c.root.updateMatrixWorld(true);
    inv.copy(c.root.matrixWorld).invert();

    const near = [];
    for (const [x, y0, z, t, , , bn] of deckStacks) {
      if (bn !== berthNum) continue;
      v.set(x, y0 + t * C.H, z).applyMatrix4(inv);
      if (Math.abs(v.x) < 7 && v.z < -6 && v.z > -60) near.push(v.clone());
    }
    if (!near.length) return;

    const g = near[Math.floor(rnd() * near.length)];
    const zs = g.z;
    const grab = 44 - (g.y + 0.05);
    const maxTop = near.reduce((a, p) => Math.max(a, p.y), 0);
    const lift = Math.max(3, Math.min(9, 44 - maxTop - 2));
    const k = i % 3;
    const zt = [8, 14, 20][k];
    const truckDrop = 44 - 1.45;

    const cables = [-2.4, 2.4].flatMap((x) =>
      [-1.6, 1.6].map((z) => {
        const m = new THREE.Mesh(cableG, M.dark);
        m.position.set(x, -1, z);
        tr.add(m);
        return m;
      }),
    );
    const hook = new THREE.Group();
    tr.add(hook);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.9, 2.6), c.root.children[0].children[0].material);
    beam.position.y = -0.45;
    beam.castShadow = true;
    hook.add(beam);

    const name = NAMES40[Math.floor(rnd() * NAMES40.length)];
    const hb = boxMesh(name);
    hb.position.y = -2.35;
    hook.add(hb);

    const truck = new THREE.Group();
    c.root.add(truck);
    add(new THREE.BoxGeometry(5.5, 3.2, 2.6), cabM[k], 0, 2.1, 0, truck).position.x = 7.6;
    add(new THREE.BoxGeometry(12.4, 0.4, 2.3), chassisM, 0, 1.25, 0, truck);
    for (const x of [-4.5, 4.5, 7.6]) {
      for (const z of [-1, 1]) {
        add(new THREE.BoxGeometry(1.1, 1.1, 0.5), chassisM, x, 0.55, z * 1.0, truck);
      }
    }
    const tb = boxMesh(name);
    tb.position.y = 1.45 + 1.448;
    truck.add(tb);

    const worker = {
      berthNum,
      craneEntry: entry,
      tr,
      hook,
      cables,
      hb,
      tb,
      truck,
      zs,
      zt,
      grab,
      lift,
      truckDrop,
      off: rnd() * 2 * CYC,
      active: true,
    };
    entry.worker = worker;
    workers.push(worker);
  });

  return workers;
}

export function setCranesDocked(cranes, dockedSet) {
  for (const entry of cranes) {
    if (!entry.berthNum) continue;
    const docked = dockedSet.has(entry.berthNum);
    const shouldRaise = !docked || (entry.berthNum + entry.craneIdx) % 4 === 0;
    entry.raised = shouldRaise;
    entry.c.parts.waterBoom.rotation.x = shouldRaise ? -1.32 : 0;
    entry.c.parts.stays.visible = !shouldRaise;

    if (entry.worker) {
      entry.worker.active = !shouldRaise;
      entry.worker.hook.visible = !shouldRaise;
      entry.worker.cables.forEach((cb) => {
        cb.visible = !shouldRaise;
      });
      entry.worker.truck.visible = !shouldRaise;
      if (shouldRaise) {
        entry.worker.tr.position.z = 8;
      }
    }
  }
}
