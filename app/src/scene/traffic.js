import * as THREE from 'three';
import * as PM from './models.js';
import { QUAY } from './harbor.js';
import { HULLS } from './terminals.js';
import { BOX } from './yard.js';

export const INBOUND_PTS = [
  [-260, 5700], [-150, 4500], [-60, 3000], [-50, 1000], [-40, -200], [-40, -1300], [-30, -2400],
];
export const OUTBOUND_PTS = [
  [30, -2400], [40, -1300], [40, -200], [50, 1000], [60, 3000], [160, 4500], [300, 5700],
];

let _wakeTex = null;
function getWakeTexture() {
  if (_wakeTex) return _wakeTex;
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 64;
  const g = cv.getContext('2d');
  const im = g.createImageData(256, 64);
  for (let x = 0; x < 256; x++) {
    for (let y = 0; y < 64; y++) {
      const u = x / 255;
      const w = Math.abs(y - 31.5) / 32;
      const edge = Math.exp(-((w - 0.85) ** 2) / 0.01);
      const core = Math.exp(-(w * w) / (0.02 + u * 0.08));
      const n = 0.6 + 0.4 * Math.sin(x * 0.9 + y * 1.7) * Math.sin(x * 0.31 - y * 0.6);
      const a = Math.pow(1 - u, 1.6) * Math.min(1, edge * 0.9 + core * 0.8) * n;
      const i = (y * 256 + x) * 4;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = 255;
      im.data[i + 3] = Math.round(255 * Math.min(1, a));
    }
  }
  g.putImageData(im, 0, 0);
  _wakeTex = new THREE.CanvasTexture(cv);
  return _wakeTex;
}

export function createWakeMesh(len, beam) {
  const L = len * 1.6;
  const geo = new THREE.BufferGeometry();
  const b0 = beam * 0.55;
  const b1 = beam * 2.6;
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -b0, 0, 0, b0, -L, 0, -b1, -L, 0, b1], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 0, 1, 1], 2));
  geo.setIndex([0, 2, 1, 1, 2, 3]);
  return new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      map: getWakeTexture(),
      color: '#dfe6e8',
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
}

export function buildTraffic(scene, M, std, add, rnd) {
  const C = PM.C;

  function tug(x, z, yaw) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = yaw;
    scene.add(g);
    add(new THREE.BoxGeometry(30, 4.5, 10), std('#2a2c2e', 0.7), 0, 0.8, 0, g);
    add(new THREE.BoxGeometry(30.2, 1.2, 10.2), std('#a8332a', 0.6), 0, 2.4, 0, g);
    add(new THREE.BoxGeometry(9, 4, 7), std('#ebe6dc', 0.6), 3, 5, 0, g);
    add(new THREE.BoxGeometry(5, 3, 6), std('#ebe6dc', 0.6), 4, 8.5, 0, g);
    add(new THREE.BoxGeometry(1.5, 5, 1.5), std('#2a2c2e', 0.6), 0, 9, 0, g);
    return g;
  }

  function cruise(x, z, yaw) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = yaw;
    scene.add(g);
    const len = 290;
    const w = std('#f1efe9', 0.5, 0.1);
    const win = new THREE.MeshBasicMaterial({ color: '#ffe2a8', toneMapped: false });
    add(new THREE.BoxGeometry(len, 14, 36), std('#1f3a5c', 0.5), 0, 0, 0, g);
    for (let d = 0; d < 9; d++) {
      const l = len * (0.92 - d * 0.035);
      add(new THREE.BoxGeometry(l, 3, 34 - d * 0.6), w, -8, 8.5 + d * 3, 0, g);
      if (d % 2 === 0) {
        for (const s of [-1, 1]) {
          add(new THREE.BoxGeometry(l * 0.96, 0.7, 0.2), win, -8, 8.8 + d * 3, s * (17.1 - d * 0.3), g);
        }
      }
    }
    add(new THREE.BoxGeometry(18, 12, 10), std('#1f3a5c', 0.5), -80, 40, 0, g);
  }

  cruise(-147, 700, Math.PI / 2);
  tug(-140, 2350, Math.PI / 2 + 0.2);
  tug(-128, 2400, Math.PI / 2 + 0.25);

  // Tankers at anchorage outside the breakwater
  for (const [x, z, yaw] of [
    [-3500, 8200, 0.4],
    [-1200, 9400, 0.1],
    [1900, 8800, -0.3],
    [5200, 9800, 0.6],
  ]) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = yaw;
    scene.add(g);
    add(new THREE.BoxGeometry(250, 18, 44), std('#6b2620', 0.6), 0, 0, 0, g);
    add(new THREE.BoxGeometry(250.2, 4, 44.2), std('#2a2c2e', 0.6), 0, 11, 0, g);
    add(new THREE.BoxGeometry(22, 20, 36), std('#ebe6dc', 0.6), -105, 23, 0, g);
    add(new THREE.BoxGeometry(200, 1.2, 2), std('#8a8f93', 0.6), 15, 15, 0, g);
  }

  // Small craft
  const craft = [];
  for (let i = 0; i < 9; i++) {
    const g = new THREE.Group();
    g.position.set(-700 + rnd() * 3600, 0, 3400 + rnd() * 1900);
    g.rotation.y = rnd() * 6.28;
    scene.add(g);
    craft.push(g);
    add(new THREE.BoxGeometry(16, 2.4, 5), std('#e9e6de', 0.6), 0, 0.6, 0, g);
    add(new THREE.BoxGeometry(5, 2.4, 4), std('#e9e6de', 0.6), 1, 3, 0, g);
  }
  const crafts = craft.map((g, i) => ({
    g,
    base: g.position.clone(),
    r: 60 + rnd() * 140,
    w: [1, -1, 2][i % 3],
    ph: rnd() * 6.28,
  }));

  // Moving ships on Main Channel lanes
  const PATHS = [
    { pts: INBOUND_PTS, n: 3, fadeIn: 0, fadeOut: 0.1 },
    { pts: OUTBOUND_PTS, n: 3, fadeIn: 0.1, fadeOut: 0, ph: 0.17 },
  ];
  const movers = [];
  PATHS.forEach((P, pi) => {
    const curve = new THREE.CatmullRomCurve3(
      P.pts.map(([x, z]) => new THREE.Vector3(x, 0, z)),
      false,
      'centripetal',
    );
    for (let k = 0; k < P.n; k++) {
      const len = [320, 290, 340, 300, 270][(pi * 2 + k) % 5];
      const beam = len > 300 ? 50 : 46;
      const s = PM.ship(M, rnd, {
        len,
        beam,
        hull: HULLS[(pi * 3 + k * 2 + 1) % HULLS.length],
        load: 0.8 + rnd() * 0.3,
      });
      const root = s.root;
      let nb = 0;
      for (const st of s.stacks) nb += st[3];
      const L = PM.containerLOD();
      const im = new THREE.InstancedMesh(L.geo, L.mat, nb);
      const m4 = new THREE.Matrix4();
      const col = new THREE.Color();
      let j = 0;
      for (const [x, y0, z, t] of s.stacks) {
        for (let q = 0; q < t; q++) {
          m4.makeTranslation(x, y0 + C.H / 2 + q * C.H, z);
          im.setMatrixAt(j, m4);
          im.setColorAt(j++, col.set(BOX[Math.floor(rnd() * BOX.length)]));
        }
      }
      im.castShadow = im.receiveShadow = true;
      root.add(im);
      const wk = createWakeMesh(len, beam);
      wk.position.set(-len / 2 + 6, 0.25, 0);
      root.add(wk);
      const bow = createWakeMesh(len * 0.12, beam * 0.6);
      bow.rotation.y = Math.PI;
      bow.position.set(len / 2 - 2, 0.3, 0);
      root.add(bow);
      for (const [x, z, y] of [
        [len / 2 + 34, 0, 0],
        [-len / 2 - 10, beam * 0.7, 0.4],
      ]) {
        const tg = tug(0, 0, y);
        scene.remove(tg);
        tg.position.set(x, 0, z);
        root.add(tg);
        const tw = createWakeMesh(30, 10);
        tw.position.x = -15;
        tg.add(tw);
      }
      const mats = [];
      root.traverse((o) => {
        if (o.isMesh) {
          o.material = o.material.clone();
          mats.push([o.material, o.material.opacity, o.material.transparent, o.material.depthWrite]);
        }
      });
      scene.add(root);
      movers.push({ root, curve, P, ph: (k / P.n + (P.ph || 0)) % 1, mats });
    }
  });

  // Yard gantry cranes (RTGs) will be created by motion/yard or returned here
  return { movers, crafts, tug };
}

export function buildRtgs(scene, blocks, v3, std, add, rnd) {
  const rtgs = [];
  const white = std('#e6e2d8', 0.55, 0.3);
  const yel = std('#d9b23a', 0.55, 0.3);
  const dk = std('#2b2d30', 0.6, 0.5);

  blocks.forEach((b, i) => {
    if (i % 2) return;
    const g = new THREE.Group();
    const span = 7 * b.rowP + 5;
    const Hh = 20;
    for (const z of [-span / 2, span / 2]) {
      for (const x of [-3.2, 3.2]) add(new THREE.BoxGeometry(0.9, Hh, 0.9), white, x, Hh / 2, z, g);
      add(new THREE.BoxGeometry(8, 0.9, 1.1), white, 0, 1.2, z, g);
      add(new THREE.BoxGeometry(8.4, 1.4, 1.3), yel, 0, Hh, z, g);
    }
    for (const x of [-3.2, 3.2]) add(new THREE.BoxGeometry(1.1, 1.6, span), white, x, Hh + 0.8, 0, g);
    const tro = add(new THREE.BoxGeometry(7.4, 2, 4), dk, 0, Hh + 2.4, 0, g);
    g.rotation.y = b.yaw;
    scene.add(g);
    rtgs.push({
      g,
      b,
      tro,
      span,
      k: 1 + (i % 3 === 0 ? 1 : 0),
      ph: rnd() * 6.28,
      ph2: rnd() * 6.28,
    });
  });

  return rtgs;
}
