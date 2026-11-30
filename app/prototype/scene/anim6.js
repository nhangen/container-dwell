
// Motion. The loop is LOOP seconds and seamless: every movement has a period that divides it.
const LOOP = 24, CYC = 4;
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, k) => a + (b - a) * k;
const boxMesh = (n) => { const p = packs[n]; const m = new THREE.Mesh(p.geometry, p.material); m.castShadow = m.receiveShadow = true; return m; };

// Quay cranes: unload one box from the ship to a truck, then load one back (the same moves in reverse).
const workers = [];
{
  const inv = new THREE.Matrix4(), v = new THREE.Vector3(), cableG = new THREE.CylinderGeometry(0.06, 0.06, 1, 4).translate(0, -0.5, 0);
  const cabM = [std('#d9b23a', 0.6), std('#e8e4da', 0.6), std('#3f78a8', 0.6)], chassisM = std('#2a2c2e', 0.7, 0.4);
  cranes.forEach(({ c, raised }, i) => {
    if (raised) return;
    const tr = c.parts.trolley, pivot = c.parts.boom; pivot.add(tr);
    tr.remove(c.parts.spreader);
    c.root.updateMatrixWorld(true); inv.copy(c.root.matrixWorld).invert();
    // Ship stacks under this crane, in crane coordinates; pick the tallest one near the trolley line.
    const near = [];
    for (const [x, y0, z, t] of stacks) { if (y0 < 5) continue; v.set(x, y0 + t * C.H, z).applyMatrix4(inv); if (Math.abs(v.x) < 7 && v.z < -6 && v.z > -60) near.push(v.clone()); }
    if (!near.length) return;
    const g = near[Math.floor(rnd() * near.length)], zs = g.z, grab = 44 - (g.y + 0.05);
    const maxTop = near.reduce((a, p) => Math.max(a, p.y), 0), lift = Math.max(3, Math.min(9, 44 - maxTop - 2));
    const k = i % 3, zt = [8, 14, 20][k], truckDrop = 44 - 1.45;
    const cables = [-2.4, 2.4].flatMap(x => [-1.6, 1.6].map(z => { const m = new THREE.Mesh(cableG, M.dark); m.position.set(x, -1, z); tr.add(m); return m; }));
    const hook = new THREE.Group(); tr.add(hook);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.9, 2.6), c.root.children[0].children[0].material); beam.position.y = -0.45; beam.castShadow = true; hook.add(beam);
    const name = NAMES40[Math.floor(rnd() * NAMES40.length)];
    const hb = boxMesh(name); hb.position.y = -2.35; hook.add(hb);
    const truck = new THREE.Group(); c.root.add(truck);
    add(new THREE.BoxGeometry(5.5, 3.2, 2.6), cabM[k], 0, 2.1, 0, truck).position.x = 7.6;
    add(new THREE.BoxGeometry(12.4, 0.4, 2.3), chassisM, 0, 1.25, 0, truck);
    for (const x of [-4.5, 4.5, 7.6]) for (const z of [-1, 1]) add(new THREE.BoxGeometry(1.1, 1.1, 0.5), chassisM, x, 0.55, z * 1.0, truck);
    const tb = boxMesh(name); tb.position.y = 1.45 + 1.448; truck.add(tb);
    workers.push({ tr, hook, cables, hb, tb, truck, zs, zt, grab, lift, truckDrop, off: rnd() * 2 * CYC });
  });
}
function crane(p) {
  // p in [0, 1): one unload move. Returns trolley z, cable drop, and whether the box hangs on the hook.
  const w = this;
  let z = w.zs, d = w.lift;
  if (p < 0.14) d = lerp(w.lift, w.grab, ss(0, 0.14, p));
  else if (p < 0.2) d = w.grab;
  else if (p < 0.32) d = lerp(w.grab, w.lift, ss(0.2, 0.32, p));
  else if (p < 0.52) z = lerp(w.zs, w.zt, ss(0.32, 0.52, p));
  else if (p < 0.66) { z = w.zt; d = lerp(w.lift, w.truckDrop, ss(0.52, 0.66, p)); }
  else if (p < 0.72) { z = w.zt; d = w.truckDrop; }
  else if (p < 0.84) { z = w.zt; d = lerp(w.truckDrop, w.lift, ss(0.72, 0.84, p)); }
  else z = lerp(w.zt, w.zs, ss(0.84, 1, p));
  return { z, d, onHook: p >= 0.16 && p < 0.69 };
}
const TL = 70;
function truckAt(p) { // along-quay offset during an unload move
  if (p < 0.36) return -TL; if (p < 0.5) return lerp(-TL, 0, ss(0.36, 0.5, p)); if (p < 0.75) return 0;
  if (p < 0.92) return lerp(0, TL, ss(0.75, 0.92, p)); return TL;
}
function animCranes(t) {
  for (const w of workers) {
    const q = ((t + w.off) % (2 * CYC)) / CYC, unload = q < 1, p = unload ? q : 2 - q;  // load = unload reversed
    const s = crane.call(w, p);
    w.tr.position.z = s.z; w.hook.position.y = -1 - s.d; w.cables.forEach(m => (m.scale.y = s.d));
    w.hb.visible = s.onHook; w.tb.visible = unload ? p >= 0.69 : p >= 0.69;
    w.truck.position.set(truckAt(p), 0, w.zt);
    w.truck.rotation.y = unload ? (p < 0.05 ? Math.PI : p < 0.3 ? Math.PI * (1 - ss(0.05, 0.3, p)) : p < 0.92 ? 0 : Math.PI * ss(0.92, 1, p)) : Math.PI;
  }
}

// Yard gantries (RTGs) rolling along every other block.
const rtgs = [];
{
  const white = std('#e6e2d8', 0.55, 0.3), yel = std('#d9b23a', 0.55, 0.3), dk = std('#2b2d30', 0.6, 0.5);
  blocks.forEach((b, i) => {
    if (i % 2) return;
    const g = new THREE.Group(), span = 7 * b.rowP + 5, Hh = 20;
    for (const z of [-span / 2, span / 2]) {
      for (const x of [-3.2, 3.2]) add(new THREE.BoxGeometry(0.9, Hh, 0.9), white, x, Hh / 2, z, g);
      add(new THREE.BoxGeometry(8, 0.9, 1.1), white, 0, 1.2, z, g); add(new THREE.BoxGeometry(8.4, 1.4, 1.3), yel, 0, Hh, z, g);
    }
    for (const x of [-3.2, 3.2]) add(new THREE.BoxGeometry(1.1, 1.6, span), white, x, Hh + 0.8, 0, g);
    const tro = add(new THREE.BoxGeometry(7.4, 2, 4), dk, 0, Hh + 2.4, 0, g);
    g.rotation.y = b.yaw; scene.add(g);
    rtgs.push({ g, b, tro, span, k: 1 + (i % 3 === 0 ? 1 : 0), ph: rnd() * 6.28, ph2: rnd() * 6.28 });
  });
}
function animRtgs(t) {
  for (const r of rtgs) {
    const { b } = r, len = 20 * b.bayP, s = len * (0.5 + 0.4 * Math.sin((2 * Math.PI * t * r.k) / LOOP + r.ph));
    const p = v3(b.T.p0, b.T.u, b.T.n, b.along + s, -(b.depth + 3 * b.rowP), QUAY); r.g.position.copy(p);
    r.tro.position.z = (r.span / 2 - 4) * Math.sin((2 * Math.PI * t * 2) / LOOP + r.ph2);
  }
}

// Ships under way: in through Angels Gate and up the Main Channel, out the other lane, and out of Long Beach.
const wakeTex = (() => {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const g = cv.getContext('2d'), im = g.createImageData(256, 64);
  for (let x = 0; x < 256; x++) for (let y = 0; y < 64; y++) {
    const u = x / 255, w = Math.abs(y - 31.5) / 32, edge = Math.exp(-((w - 0.85 + 0.0 * u) ** 2) / 0.01), core = Math.exp(-(w * w) / (0.02 + u * 0.08));
    const n = 0.6 + 0.4 * Math.sin(x * 0.9 + y * 1.7) * Math.sin(x * 0.31 - y * 0.6);
    const a = Math.pow(1 - u, 1.6) * Math.min(1, edge * 0.9 + core * 0.8) * n;
    const i = (y * 256 + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = 255; im.data[i + 3] = Math.round(255 * Math.min(1, a));
  }
  g.putImageData(im, 0, 0); return new THREE.CanvasTexture(cv);
})();
function wake(len, beam) {
  const L = len * 1.6, geo = new THREE.BufferGeometry(), b0 = beam * 0.55, b1 = beam * 2.6;
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -b0, 0, 0, b0, -L, 0, -b1, -L, 0, b1], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 0, 1, 1], 2)); geo.setIndex([0, 2, 1, 1, 2, 3]);
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: wakeTex, color: '#dfe6e8', transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
}
const PATHS = [
  { pts: [[-260, 5700], [-150, 4500], [-60, 3000], [-50, 1000], [-40, -200], [-40, -1300], [-30, -2400]], n: 3, fadeIn: 0, fadeOut: 0.1 },
  { pts: [[30, -2400], [40, -1300], [40, -200], [50, 1000], [60, 3000], [160, 4500], [300, 5700]], n: 3, fadeIn: 0.1, fadeOut: 0, ph: 0.17 }
];
const movers = [];
PATHS.forEach((P, pi) => {
  const curve = new THREE.CatmullRomCurve3(P.pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
  for (let k = 0; k < P.n; k++) {
    const len = [320, 290, 340, 300, 270][(pi * 2 + k) % 5], beam = len > 300 ? 50 : 46;
    const s = PM.ship(THREE, M, rnd, { len, beam, hull: HULLS[(pi * 3 + k * 2 + 1) % HULLS.length], load: 0.8 + rnd() * 0.3 });
    const root = s.root;
    // Deck boxes as one painted instanced mesh, a child of the ship so they sail with it.
    let nb = 0; for (const st of s.stacks) nb += st[3];
    const L = PM.containerLOD(THREE), im = new THREE.InstancedMesh(L.geo, L.mat, nb), m4 = new THREE.Matrix4(), col = new THREE.Color(); let j = 0;
    for (const [x, y0, z, t] of s.stacks) for (let q = 0; q < t; q++) { m4.makeTranslation(x, y0 + C.H / 2 + q * C.H, z); im.setMatrixAt(j, m4); im.setColorAt(j++, col.set(BOX[Math.floor(rnd() * BOX.length)])); }
    im.castShadow = im.receiveShadow = true; root.add(im);
    const wk = wake(len, beam); wk.position.set(-len / 2 + 6, 0.25, 0); root.add(wk);
    const bow = wake(len * 0.12, beam * 0.6); bow.rotation.y = Math.PI; bow.position.set(len / 2 - 2, 0.3, 0); root.add(bow);
    for (const [x, z, y] of [[len / 2 + 34, 0, 0], [-len / 2 - 10, beam * 0.7, 0.4]]) { const tg = tug(0, 0, y); scene.remove(tg); tg.position.set(x, 0, z); root.add(tg); const tw = wake(30, 10); tw.position.x = -15; tg.add(tw); }
    const mats = [];
    root.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); mats.push([o.material, o.material.opacity, o.material.transparent, o.material.depthWrite]); } });
    scene.add(root);
    movers.push({ root, curve, P, ph: (k / P.n + (P.ph || 0)) % 1, mats });
  }
});
function animShips(t) {
  const tan = new THREE.Vector3();
  for (const mv of movers) {
    const u = (t / LOOP + mv.ph) % 1, P = mv.P;
    mv.root.position.copy(mv.curve.getPointAt(u)); mv.curve.getTangentAt(u, tan); mv.root.rotation.y = Math.atan2(-tan.z, tan.x);
    const a = Math.min(P.fadeIn ? ss(0, P.fadeIn, u) : 1, P.fadeOut ? 1 - ss(1 - P.fadeOut, 1, u) : 1);
    mv.root.visible = a > 0.01;
    for (const [m, op, tr, dw] of mv.mats) { m.transparent = tr || a < 0.999; m.opacity = op * a; m.depthWrite = dw && a > 0.98; }
  }
}

// Small craft circling slowly.
const crafts = craft.map((g, i) => ({ g, base: g.position.clone(), r: 60 + rnd() * 140, w: [1, -1, 2][i % 3], ph: rnd() * 6.28 }));
function animCraft(t) {
  for (const c of crafts) { const a = c.ph + (2 * Math.PI * c.w * t) / LOOP;
    c.g.position.set(c.base.x + c.r * Math.cos(a), 0, c.base.z + c.r * Math.sin(a)); c.g.rotation.y = -a - Math.sign(c.w) * Math.PI / 2; }
}
// Water drifts so the surface reads as moving; the ripple map repeats every 1/2700 of the plane.
const waterMat = water.material;
window.frame = (t) => {
  animCranes(t); animRtgs(t); animShips(t); animCraft(t);
  waterMat.normalMap.offset.set((t / LOOP) * 2, (t / LOOP) * 1);
  renderer.render(scene, camera);
};
window.__w = workers; window.frame(0);
