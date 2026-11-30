// Port of Los Angeles, simplified from the public port map. Meters; x east, z south; origin under the
// Vincent Thomas Bridge on the Main Channel centerline.
const PM = window.portModels, M = PM.mats(THREE), C = PM.C;
M.hull.side = THREE.DoubleSide; M.glass.emissiveIntensity = 0.9;
const VIEW = location.search.includes('quay') ? 'quay' : 'harbor';
const BOX = ['#7b2f25', '#2f4f7a', '#8a8f93', '#3f6b4c', '#b5702e', '#d7d2c6', '#5b3a5e', '#285e66', '#a33b2b', '#c7a13a', '#1f3b5a', '#6d6f71'];
const pick = () => BOX[Math.floor(rnd() * BOX.length)];
const QUAY = 3, lampM = new THREE.MeshBasicMaterial({ color: '#fff0c8', toneMapped: false }), lamps = [];
const stacks = [], cranes = [], blocks = [], craft = [];  // [x, y0 (floor of tier 0), z, tiers, yawRad, kind] kind: 40 or 20 (a pair of 20 ft boxes per tier)
const stackKind = () => (rnd() < 0.22 ? 20 : 40);

// Land: polygons [x, z] extruded up to the quay height.
const landM = std('#55514c', 0.95), townM = std('#4d4945', 0.95), padM = std('#5f5b55', 0.98);
function land(pts, mat = landM, top = QUAY) {
  const s = new THREE.Shape(); pts.forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: top + 12, bevelEnabled: false }).rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, mat); m.position.y = -12; m.receiveShadow = true; scene.add(m); return m;
}
land([[-170, -1300], [-170, 2900], [-520, 3250], [-1300, 4350], [-2300, 4850], [-9000, 5300], [-9000, -1300]], townM);         // San Pedro
land([[-9000, -2500], [-170, -2500], [-170, -6000], [-9000, -6000]], townM);                                                     // Wilmington
land([[170, -6000], [2400, -6000], [2400, 2900], [170, 2900]]);                                                                    // Terminal Island
land([[600, 2900], [2600, 2900], [2600, 5000], [600, 5000]]);                                                                      // Pier 400
land([[2750, -6000], [14000, -6000], [14000, 2600], [2750, 2600]], townM);                                                         // Long Beach
for (const [x0, x1] of [[3600, 4800], [6400, 8200], [9400, 10600]]) land([[x0, 2600], [x1, 2600], [x1, 4300], [x0, 4300]]);       // Long Beach piers
// Breakwaters and Angels Gate light.
add(new THREE.BoxGeometry(3700, 6, 26), std('#5a5550', 1), 400, 1, 5650);
add(new THREE.BoxGeometry(9000, 6, 26), std('#5a5550', 1), 7400, 1, 5650);
add(new THREE.CylinderGeometry(4, 5, 22, 8), std('#e9e4da', 0.6), 2300, 13, 5650);
{ const l = new THREE.Mesh(new THREE.SphereGeometry(2.2, 12, 8), new THREE.MeshBasicMaterial({ color: '#7dff9a', toneMapped: false })); l.position.set(2300, 26, 5650); scene.add(l); lamps.push(l); }

// Town blocks and street lights on San Pedro, Wilmington, and Long Beach (instanced).
{
  const pts = [];
  const inTown = (x, z) => (x < -200 && z < 2900 + (-x - 170) * 0.9 && !(z > -2500 && z < -1300) && !(x > -2500 && x < -1100 && z > -1350 && z < -700)) || (x > 2800 && z < 2550);
  const ZONES = [[-3200, -170, -1300, 4400, 2600], [-4500, -170, -6000, -2500, 1600], [2800, 9500, -5000, 2550, 2600]];
  for (const [x0, x1, z0, z1, n] of ZONES) for (let i = 0; i < n * 3 && n > 0; i++) { const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0); if (inTown(x, z)) { pts.push([x, z]); if (pts.length % 1000 === 0) {} } }
  const bg = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), bm = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  const im = new THREE.InstancedMesh(bg, bm, pts.length), m = new THREE.Matrix4(), c = new THREE.Color(), q = new THREE.Quaternion();
  pts.forEach(([x, z], k) => { const h = 5 + rnd() * rnd() * 30; m.compose(new THREE.Vector3(x, QUAY, z), q, new THREE.Vector3(14 + rnd() * 26, h, 14 + rnd() * 26)); im.setMatrixAt(k, m);
    im.setColorAt(k, c.set(['#5e5650', '#6b645c', '#4f4a46', '#7a7166', '#585049'][Math.floor(rnd() * 5)])); });
  im.receiveShadow = true; scene.add(im);
  const lg = new THREE.SphereGeometry(1.4, 6, 4), lm = new THREE.MeshBasicMaterial({ color: '#ffd08a', toneMapped: false });
  const li = new THREE.InstancedMesh(lg, lm, pts.length * 2); let n = 0;
  for (const [x, z] of pts) for (let k = 0; k < 2; k++) { m.makeTranslation(x + (rnd() - 0.5) * 60, QUAY + 6, z + (rnd() - 0.5) * 60); li.setMatrixAt(n++, m); }
  scene.add(li);
}

// Hills: Palos Verdes to the southwest, the San Gabriel range far north.
const hillM = new THREE.MeshStandardMaterial({ color: '#3b3136', roughness: 1 });
for (const [x, z, sx, sy, sz] of [[-4600, 3700, 2600, 400, 1900], [-6900, 2300, 3000, 450, 2600], [-6200, 5600, 2600, 300, 1600], [-9200, 800, 2800, 360, 2400]]) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), hillM); m.scale.set(sx, sy, sz); m.position.set(x, -20, z); scene.add(m);
}
const farM = new THREE.MeshBasicMaterial({ color: '#40333d', fog: false });
for (let i = 0; i < 12; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 12), farM); m.scale.set(7000 + rnd() * 5000, 1400 + rnd() * 900, 3000); m.position.set(-30000 + i * 6000, -200, -52000 - rnd() * 4000); scene.add(m); }

// Vincent Thomas Bridge: 457 m main span, towers about 111 m, deck about 56 m over the channel.
{
  const g = std('#4d7a5a', 0.55, 0.3), T = 228, TOP = 111, DECK = 56, SIDE = 154;
  for (const x of [-T, T]) {
    for (const z of [-9, 9]) add(new THREE.BoxGeometry(4.5, TOP, 4.5), g, x, TOP / 2, z);
    for (const y of [DECK - 6, 84, TOP - 3]) add(new THREE.BoxGeometry(4, 4, 18), g, x, y, 0);
  }
  add(new THREE.BoxGeometry(2 * (T + SIDE), 4, 19), g, 0, DECK, 0);
  for (const s of [-1, 1]) { const len = 900, a = Math.atan2(DECK - QUAY, len);
    const d = add(new THREE.BoxGeometry(Math.hypot(len, DECK - QUAY), 3.6, 17), std('#6a6e6a', 0.8), s * (T + SIDE + len / 2), (DECK + QUAY) / 2, 0); d.rotation.z = s * a;
    for (let k = 1; k < 8; k++) { const px = s * (T + SIDE + k * 110), h = DECK - (k * 110) * Math.tan(a); add(new THREE.BoxGeometry(5, h, 5), std('#6a6e6a', 0.8), px, h / 2, 0); } }
  const cy = (x) => Math.abs(x) <= T ? DECK + 4 + (TOP - DECK - 4) * (x / T) ** 2 : TOP - (TOP - DECK - 2) * ((Math.abs(x) - T) / SIDE) ** 0.8;
  const blue = new THREE.MeshBasicMaterial({ color: '#5fb4ff', toneMapped: false });
  for (const z of [-9, 9]) {
    let prev = null;
    for (let x = -T - SIDE; x <= T + SIDE + 0.1; x += 8) {
      const p = new THREE.Vector3(x, cy(x), z);
      if (prev) { const L = p.distanceTo(prev), c = add(new THREE.CylinderGeometry(0.5, 0.5, L, 5), g); c.position.copy(p).add(prev).multiplyScalar(0.5); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p.clone().sub(prev).normalize()); }
      if (Math.abs(x) % 16 < 0.1 && cy(x) - DECK > 3) add(new THREE.CylinderGeometry(0.08, 0.08, cy(x) - DECK, 3), g, x, (cy(x) + DECK) / 2, z);
      if (Math.abs(x) % 24 < 0.1) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), blue); b.position.copy(p); scene.add(b); lamps.push(b); }
      prev = p;
    }
  }
}

// Terminals. A quay runs from p0 along unit u; n points to the water. Berths are 340 m.
const TERMINALS = [
  { id: 'TRAPAC', name: 'TraPac', p0: [-2350, -2500], u: [1, 0], n: [0, 1], berths: 3, crane: '#d8dde0', yard: 360 },
  { id: 'YANGMING', name: 'Yang Ming', p0: [-1900, -1300], u: [1, 0], n: [0, -1], berths: 2, crane: '#b93a2e', yard: 300 },
  { id: 'YUSEN', name: 'Yusen', p0: [170, 120], u: [0, 1], n: [-1, 0], berths: 4, crane: '#c6402e', yard: 520 },
  { id: 'EVERPORT', name: 'Everport', p0: [170, 1620], u: [0, 1], n: [-1, 0], berths: 3, crane: '#3f78a8', yard: 520 },
  { id: 'APM', name: 'APM Pier 400', p0: [600, 2950], u: [0, 1], n: [-1, 0], berths: 6, crane: '#9fb3c4', yard: 900, wrap: true }
];
// Ships docked today, by berth number (1 to 18); the page decides which count as unexpected.
const DOCKED = new Set([1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
const HULLS = [['#1c2833', '#7a2a22'], ['#26405e', '#6e2620'], ['#3b3f42', '#7a2a22'], ['#1f4a3a', '#73261f'], ['#5a2a26', '#2a2a2a'], ['#d6d2c8', '#7a2a22']];
const berthPts = [], termPts = [];
const v3 = (p, u, n, a, d, y = 0) => new THREE.Vector3(p[0] + u[0] * a + n[0] * d, y, p[1] + u[1] * a + n[1] * d);
let bn = 0;
function placeCrane(pos, n, color, raised) {
  const MM = { ...M, crane: M.crane.clone() }; MM.crane.color.set(color);
  const c = PM.crane(THREE, MM, { raised }); c.root.position.copy(pos);
  const zA = new THREE.Vector3(-n[0], 0, -n[1]), xA = new THREE.Vector3(0, 1, 0).cross(zA); c.root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xA, new THREE.Vector3(0, 1, 0), zA));
  scene.add(c.root); cranes.push({ c, raised }); return c;
}
function placeShip(center, yaw, opts) {
  const s = PM.ship(THREE, M, rnd, opts); s.root.position.copy(center); s.root.rotation.y = yaw; scene.add(s.root); s.root.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  for (const [x, y0, z, t] of s.stacks) { v.set(x, y0, z).applyMatrix4(s.root.matrixWorld); stacks.push([v.x, v.y, v.z, t, yaw, stackKind()]); }
  return s;
}
for (const T of TERMINALS) {
  const { p0, u, n } = T, L = T.berths * 340, yaw = Math.atan2(-u[1], u[0]);
  // Apron, rails, and yellow edge line.
  const mid = v3(p0, u, n, L / 2, -32, QUAY + 0.06), ang = Math.atan2(-u[1], u[0]);
  const ap = add(new THREE.BoxGeometry(L + 60, 0.1, 64), padM, mid.x, mid.y, mid.z); ap.rotation.y = ang;
  const ed = v3(p0, u, n, L / 2, -1.2, QUAY + 0.1), e = add(new THREE.BoxGeometry(L + 60, 0.15, 0.6), std('#d9c46a', 0.7), ed.x, ed.y, ed.z); e.rotation.y = ang;
  for (let i = 0; i < T.berths; i++) {
    bn++; const a = 170 + i * 340, docked = DOCKED.has(bn);
    const len = [300, 330, 270, 300, 250, 320][bn % 6], beam = len > 290 ? 48 : 43;
    [-95, -5, 85].forEach((d, k) => placeCrane(v3(p0, u, n, a + d, -3, QUAY), n, T.crane, !docked || (bn + k) % 4 === 0));
    if (docked) placeShip(v3(p0, u, n, a, beam / 2 + 5, 0), yaw + (bn % 2 ? Math.PI : 0), { len, beam, hull: HULLS[bn % HULLS.length], load: 0.75 + rnd() * 0.35 });
    berthPts.push(v3(p0, u, n, a, 20, 45));
  }
  termPts.push({ id: T.id, name: T.name, first: bn - T.berths + 1, last: bn, p: null });
  // Yard blocks: 20 bays by 7 rows, 26 m roads between blocks. A stack is all 40 ft or all 20 ft pairs.
  const bayP = C.L + 0.6, rowP = C.W + 0.35;
  for (let along = 30; along + 20 * bayP < L - 20; along += 20 * bayP + 30)
    for (let depth = 70; depth + 7 * rowP < T.yard; depth += 7 * rowP + 26)
      for (let r = (blocks.push({ T, along, depth, bayP, rowP, yaw }), 0); r < 7; r++) for (let b = 0; b < 20; b++) {
        if (rnd() < 0.07) continue;
        const p = v3(p0, u, n, along + b * bayP + bayP / 2, -(depth + r * rowP), QUAY);
        stacks.push([p.x, QUAY, p.z, 1 + Math.floor(rnd() * 5), yaw, stackKind()]);
      }
  // Light masts on the apron edge of the yard.
  for (let a = 40; a < L; a += 170) { const p = v3(p0, u, n, a, -62, QUAY); add(new THREE.CylinderGeometry(0.5, 0.8, 38, 8), std('#6a6a6a', 0.6, 0.6), p.x, QUAY + 19, p.z);
    const l = new THREE.Mesh(new THREE.BoxGeometry(6, 1.2, 2.4), lampM); l.position.set(p.x, QUAY + 38.5, p.z); scene.add(l); lamps.push(l); }
  // Warehouses and gate buildings behind the yard.
  for (let a = 60; a < L; a += 420) { const p = v3(p0, u, n, a + 100, -(T.yard + 70), QUAY + 10); const w = add(new THREE.BoxGeometry(200, 20, 80), std('#9a978f', 0.9), p.x, p.y, p.z); w.rotation.y = ang; }
}
termPts.forEach((t, i) => { const T = TERMINALS[i]; t.p = v3(T.p0, T.u, T.n, T.berths * 170, 30, 80); });

// Long Beach: decorative cranes and docked ships on its piers (not counted).
for (const [x0] of [[3600], [6400], [9400]]) for (let k = 0; k < 4; k++) {
  const z = 2800 + k * 380; placeCrane(new THREE.Vector3(x0, QUAY, z), [-1, 0], '#c9cfd4', k % 2 !== 0);
  if (k % 2 === 0) placeShip(new THREE.Vector3(x0 - 30, 0, z + 90), Math.PI / 2, { len: 300, beam: 48, hull: HULLS[k % HULLS.length], load: 0.8 });
}

// Traffic: two departures with tugs, a cruise ship at the World Cruise Center, a bulk carrier and a yacht,
// tankers at the anchorage outside the breakwater, and small craft.
function tug(x, z, yaw) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yaw; scene.add(g);
  add(new THREE.BoxGeometry(30, 4.5, 10), std('#2a2c2e', 0.7), 0, 0.8, 0, g); add(new THREE.BoxGeometry(30.2, 1.2, 10.2), std('#a8332a', 0.6), 0, 2.4, 0, g);
  add(new THREE.BoxGeometry(9, 4, 7), std('#ebe6dc', 0.6), 3, 5, 0, g); add(new THREE.BoxGeometry(5, 3, 6), std('#ebe6dc', 0.6), 4, 8.5, 0, g);
  add(new THREE.BoxGeometry(1.5, 5, 1.5), std('#2a2c2e', 0.6), 0, 9, 0, g);
  return g;
}
function cruise(x, z, yaw) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yaw; scene.add(g);
  const len = 290, w = std('#f1efe9', 0.5, 0.1), win = new THREE.MeshBasicMaterial({ color: '#ffe2a8', toneMapped: false });
  add(new THREE.BoxGeometry(len, 14, 36), std('#1f3a5c', 0.5), 0, 0, 0, g);
  for (let d = 0; d < 9; d++) { const l = len * (0.92 - d * 0.035); add(new THREE.BoxGeometry(l, 3, 34 - d * 0.6), w, -8, 8.5 + d * 3, 0, g);
    if (d % 2 === 0) for (const s of [-1, 1]) add(new THREE.BoxGeometry(l * 0.96, 0.7, 0.2), win, -8, 8.8 + d * 3, s * (17.1 - d * 0.3), g); }
  add(new THREE.BoxGeometry(18, 12, 10), std('#1f3a5c', 0.5), -80, 40, 0, g);
}
cruise(-147, 700, Math.PI / 2);
tug(-140, 2350, Math.PI / 2 + 0.2); tug(-128, 2400, Math.PI / 2 + 0.25);
for (const [x, z, yaw] of [[-3500, 8200, 0.4], [-1200, 9400, 0.1], [1900, 8800, -0.3], [5200, 9800, 0.6]]) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yaw; scene.add(g);
  add(new THREE.BoxGeometry(250, 18, 44), std('#6b2620', 0.6), 0, 0, 0, g); add(new THREE.BoxGeometry(250.2, 4, 44.2), std('#2a2c2e', 0.6), 0, 11, 0, g);
  add(new THREE.BoxGeometry(22, 20, 36), std('#ebe6dc', 0.6), -105, 23, 0, g); add(new THREE.BoxGeometry(200, 1.2, 2), std('#8a8f93', 0.6), 15, 15, 0, g);
}
for (let i = 0; i < 9; i++) { const g = new THREE.Group(); g.position.set(-700 + rnd() * 3600, 0, 3400 + rnd() * 1900); g.rotation.y = rnd() * 6.28; scene.add(g); craft.push(g);
  add(new THREE.BoxGeometry(16, 2.4, 5), std('#e9e6de', 0.6), 0, 0.6, 0, g); add(new THREE.BoxGeometry(5, 2.4, 4), std('#e9e6de', 0.6), 1, 3, 0, g); }
const PLACE = [['aberfan', -320, -8, 3420, Math.PI / 2 - 0.08], ['carola', -128, -1.6, 1900, 0.15],
  ['harbour-crane', -215, QUAY, 1700, 0], ['ship-crane', -215, QUAY, 1600, Math.PI]];
for (const [n, x, y, z, ry] of PLACE) { const g = await loadGLBScene(THREE, 'sliced/' + n + '.glb'); g.position.set(x, y, z); g.rotation.y = ry; scene.add(g); }

// Camera.
if (VIEW === 'quay') { camera.position.set(-150, 40, 1600); camera.lookAt(150, 16, 760); }
else { camera.position.set(-700, 430, 5000); camera.lookAt(330, -30, 1350); }
camera.updateMatrixWorld();
sun.target.position.copy(VIEW === 'quay' ? new THREE.Vector3(100, 0, 900) : new THREE.Vector3(0, 0, 1500));
sun.position.copy(sun.target.position).addScaledVector(sunDir, 6000);
if (VIEW === 'quay') Object.assign(sun.shadow.camera, { left: -900, right: 900, top: 900, bottom: -900 }); sun.shadow.camera.updateProjectionMatrix();

// Containers: textured models near the camera, painted stand-in boxes beyond.
const NAMES40 = ['c40_var1', 'c40_var2', 'c40_var3', 'c40_gen_var1', 'c40_gen_var2', 'c40_gen_var3', 'c40_gen_clean'];
const NAMES20 = ['c20_var1', 'c20_gen_var1', 'c20_gen_var2', 'c20_gen_var3', 'c20_gen_old'];
const packs = {};
for (const n of [...NAMES40, ...NAMES20]) { const p = (await loadGLB(THREE, 'glb/' + n + '.glb'))[0]; p.tint = avgColor(THREE, p.material.map); packs[n] = p; }
{
  const cp = camera.position, NEAR = 1e9, BUDGET = 9000;
  const boxes = [];
  for (const [x, y0, z, t, yaw, kind] of stacks) {
    const d = Math.hypot(x - cp.x, z - cp.z), v40 = NAMES40[Math.floor(rnd() * NAMES40.length)];
    for (let k = 0; k < t; k++) {
      const y = y0 + C.H / 2 + k * C.H;
      if (kind === 20) for (const dx of [-3.05, 3.05]) boxes.push({ x: x + Math.cos(yaw) * dx, y, z: z - Math.sin(yaw) * dx, yaw, n: NAMES20[Math.floor(rnd() * NAMES20.length)], len: 6.06, d, col: pick() });
      else boxes.push({ x, y, z, yaw, n: v40, len: C.L, d, col: pick() });
    }
  }
  boxes.sort((a, b) => a.d - b.d);
  const near = boxes.filter((b, i) => b.d < NEAR && i < BUDGET), far = boxes.slice(near.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3();
  const byN = {}; for (const b of near) (byN[b.n] = byN[b.n] || []).push(b);
  for (const [n, list] of Object.entries(byN)) {
    const im = new THREE.InstancedMesh(packs[n].geometry, packs[n].material, list.length);
    list.forEach((b, k) => { q.setFromAxisAngle(up, b.yaw); m.compose(pos.set(b.x, b.y, b.z), q, one); im.setMatrixAt(k, m); });
    im.castShadow = im.receiveShadow = true; scene.add(im);
  }
  const Lg = PM.containerLOD(THREE), im = new THREE.InstancedMesh(Lg.geo, Lg.mat, far.length), col = new THREE.Color(), s20 = new THREE.Vector3(6.06 / C.L, 1, 1);
  far.forEach((b, k) => { q.setFromAxisAngle(up, b.yaw); m.compose(pos.set(b.x, b.y, b.z), q, b.len < 7 ? s20 : one); im.setMatrixAt(k, m);
    rnd() < 0.5 ? col.copy(packs[b.n].tint).offsetHSL(0, 0.05, 0.06) : col.set(b.col); im.setColorAt(k, col); });
  im.castShadow = im.receiveShadow = true; scene.add(im);
  window.__boxes = boxes.length; window.__near = near.length;
}
