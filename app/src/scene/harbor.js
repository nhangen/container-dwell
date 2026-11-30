import * as THREE from 'three';

export const QUAY = 3;

export function buildHarbor(scene, std, add, rnd, lamps) {
  const landM = std('#55514c', 0.95);
  const townM = std('#4d4945', 0.95);

  function land(pts, mat = landM, top = QUAY) {
    const s = new THREE.Shape();
    pts.forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z)));
    const g = new THREE.ExtrudeGeometry(s, { depth: top + 12, bevelEnabled: false }).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, mat);
    m.position.y = -12;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  }

  // San Pedro, Wilmington, Terminal Island, Pier 400, Long Beach, Long Beach piers
  land([[-170, -1300], [-170, 2900], [-520, 3250], [-1300, 4350], [-2300, 4850], [-9000, 5300], [-9000, -1300]], townM);
  land([[-9000, -2500], [-170, -2500], [-170, -6000], [-9000, -6000]], townM);
  land([[170, -6000], [2400, -6000], [2400, 2900], [170, 2900]]);
  land([[600, 2900], [2600, 2900], [2600, 5000], [600, 5000]]);
  land([[2750, -6000], [14000, -6000], [14000, 2600], [2750, 2600]], townM);
  for (const [x0, x1] of [[3600, 4800], [6400, 8200], [9400, 10600]]) {
    land([[x0, 2600], [x1, 2600], [x1, 4300], [x0, 4300]]);
  }

  // Breakwaters and Angels Gate light.
  add(new THREE.BoxGeometry(3700, 6, 26), std('#5a5550', 1), 400, 1, 5650);
  add(new THREE.BoxGeometry(9000, 6, 26), std('#5a5550', 1), 7400, 1, 5650);
  add(new THREE.CylinderGeometry(4, 5, 22, 8), std('#e9e4da', 0.6), 2300, 13, 5650);
  {
    const l = new THREE.Mesh(
      new THREE.SphereGeometry(2.2, 12, 8),
      new THREE.MeshBasicMaterial({ color: '#7dff9a', toneMapped: false }),
    );
    l.position.set(2300, 26, 5650);
    scene.add(l);
    lamps.push(l);
  }

  // Town blocks and street lights on San Pedro, Wilmington, and Long Beach (instanced).
  {
    const pts = [];
    const inTown = (x, z) =>
      (x < -200 &&
        z < 2900 + (-x - 170) * 0.9 &&
        !(z > -2500 && z < -1300) &&
        !(x > -2500 && x < -1100 && z > -1350 && z < -700)) ||
      (x > 2800 && z < 2550);
    const ZONES = [
      [-3200, -170, -1300, 4400, 2600],
      [-4500, -170, -6000, -2500, 1600],
      [2800, 9500, -5000, 2550, 2600],
    ];
    for (const [x0, x1, z0, z1, n] of ZONES) {
      for (let i = 0; i < n * 3 && n > 0; i++) {
        const x = x0 + rnd() * (x1 - x0);
        const z = z0 + rnd() * (z1 - z0);
        if (inTown(x, z)) pts.push([x, z]);
      }
    }
    const bg = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const bm = new THREE.MeshStandardMaterial({ roughness: 0.9 });
    const im = new THREE.InstancedMesh(bg, bm, pts.length);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    const q = new THREE.Quaternion();
    pts.forEach(([x, z], k) => {
      const h = 5 + rnd() * rnd() * 30;
      m.compose(new THREE.Vector3(x, QUAY, z), q, new THREE.Vector3(14 + rnd() * 26, h, 14 + rnd() * 26));
      im.setMatrixAt(k, m);
      im.setColorAt(k, c.set(['#5e5650', '#6b645c', '#4f4a46', '#7a7166', '#585049'][Math.floor(rnd() * 5)]));
    });
    im.receiveShadow = true;
    scene.add(im);
    const lg = new THREE.SphereGeometry(1.4, 6, 4);
    const lm = new THREE.MeshBasicMaterial({ color: '#ffd08a', toneMapped: false });
    const li = new THREE.InstancedMesh(lg, lm, pts.length * 2);
    let n = 0;
    for (const [x, z] of pts) {
      for (let k = 0; k < 2; k++) {
        m.makeTranslation(x + (rnd() - 0.5) * 60, QUAY + 6, z + (rnd() - 0.5) * 60);
        li.setMatrixAt(n++, m);
      }
    }
    scene.add(li);
  }

  // Hills: Palos Verdes to the southwest, the San Gabriel range far north.
  const hillM = new THREE.MeshStandardMaterial({ color: '#3b3136', roughness: 1 });
  for (const [x, z, sx, sy, sz] of [
    [-4600, 3700, 2600, 400, 1900],
    [-6900, 2300, 3000, 450, 2600],
    [-6200, 5600, 2600, 300, 1600],
    [-9200, 800, 2800, 360, 2400],
  ]) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), hillM);
    m.scale.set(sx, sy, sz);
    m.position.set(x, -20, z);
    scene.add(m);
  }
  const farM = new THREE.MeshBasicMaterial({ color: '#40333d', fog: false });
  for (let i = 0; i < 12; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 12), farM);
    m.scale.set(7000 + rnd() * 5000, 1400 + rnd() * 900, 3000);
    m.position.set(-30000 + i * 6000, -200, -52000 - rnd() * 4000);
    scene.add(m);
  }

  // Vincent Thomas Bridge: 457 m main span, towers about 111 m, deck about 56 m over the channel.
  {
    const g = std('#4d7a5a', 0.55, 0.3);
    const T = 228;
    const TOP = 111;
    const DECK = 56;
    const SIDE = 154;
    for (const x of [-T, T]) {
      for (const z of [-9, 9]) add(new THREE.BoxGeometry(4.5, TOP, 4.5), g, x, TOP / 2, z);
      for (const y of [DECK - 6, 84, TOP - 3]) add(new THREE.BoxGeometry(4, 4, 18), g, x, y, 0);
    }
    add(new THREE.BoxGeometry(2 * (T + SIDE), 4, 19), g, 0, DECK, 0);
    for (const s of [-1, 1]) {
      const len = 900;
      const a = Math.atan2(DECK - QUAY, len);
      const d = add(
        new THREE.BoxGeometry(Math.hypot(len, DECK - QUAY), 3.6, 17),
        std('#6a6e6a', 0.8),
        s * (T + SIDE + len / 2),
        (DECK + QUAY) / 2,
        0,
      );
      d.rotation.z = s * a;
      for (let k = 1; k < 8; k++) {
        const px = s * (T + SIDE + k * 110);
        const h = DECK - k * 110 * Math.tan(a);
        add(new THREE.BoxGeometry(5, h, 5), std('#6a6e6a', 0.8), px, h / 2, 0);
      }
    }
    const cy = (x) =>
      Math.abs(x) <= T
        ? DECK + 4 + (TOP - DECK - 4) * (x / T) ** 2
        : TOP - (TOP - DECK - 2) * ((Math.abs(x) - T) / SIDE) ** 0.8;
    const blue = new THREE.MeshBasicMaterial({ color: '#5fb4ff', toneMapped: false });
    for (const z of [-9, 9]) {
      let prev = null;
      for (let x = -T - SIDE; x <= T + SIDE + 0.1; x += 8) {
        const p = new THREE.Vector3(x, cy(x), z);
        if (prev) {
          const L = p.distanceTo(prev);
          const c = add(new THREE.CylinderGeometry(0.5, 0.5, L, 5), g);
          c.position.copy(p).add(prev).multiplyScalar(0.5);
          c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p.clone().sub(prev).normalize());
        }
        if (Math.abs(x) % 16 < 0.1 && cy(x) - DECK > 3) {
          add(new THREE.CylinderGeometry(0.08, 0.08, cy(x) - DECK, 3), g, x, (cy(x) + DECK) / 2, z);
        }
        if (Math.abs(x) % 24 < 0.1) {
          const b = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), blue);
          b.position.copy(p);
          scene.add(b);
          lamps.push(b);
        }
        prev = p;
      }
    }
  }
}
