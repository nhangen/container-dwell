// Port models built from code in parts, after the cutaway method (github.com/Nyxera0x/cutaway):
// every part that can come apart is its own named group. Units: meters, +y up.
// Container: ISO 40 ft high cube, 12.192 x 2.438 x 2.896 m. Ship: Neo-Panamax class, about 300 m
// long, 48 m beam. Crane: ship-to-shore gantry, 30.5 m rail gauge, about 65 m outreach.
// Proportions between those published figures are estimates.
(function () {
  const C = { L: 12.192, W: 2.438, H: 2.896 };

  function mats(THREE) {
    const std = (color, roughness, metalness, extra) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
    return {
      paint: std('#ffffff', 0.55, 0.25), steel: std('#6c6e70', 0.42, 0.8), dark: std('#121314', 0.8, 0.3),
      wood: std('#6b4a2e', 0.9, 0), galv: std('#a9adb0', 0.35, 0.85),
      hull: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3 }),
      hatch: std('#4f5c55', 0.7, 0.3), house: std('#ebe6dc', 0.55, 0.15), deck: std('#5c5f5a', 0.9, 0.2),
      crane: std('#a8332a', 0.5, 0.4), boom: std('#dcd8d0', 0.5, 0.35), mach: std('#2b2d30', 0.6, 0.5),
      glass: new THREE.MeshStandardMaterial({ color: '#0e1a22', roughness: 0.1, metalness: 0.6, emissive: '#ffcf8a', emissiveIntensity: 0.0 })
    };
  }

  function put(parent, geo, mat, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
  }

  // A trapezoid corrugation wave along one axis, extruded to a height.
  function corrugated(THREE, length, height, pitch, depth) {
    const s = new THREE.Shape(); const n = Math.round(length / pitch), p = length / n, f = p * 0.18;
    s.moveTo(-length / 2, 0);
    for (let i = 0; i < n; i++) {
      const x = -length / 2 + i * p;
      s.lineTo(x + f, depth); s.lineTo(x + p / 2 - f, depth); s.lineTo(x + p / 2 + f, 0); s.lineTo(x + p - f, 0);
    }
    s.lineTo(length / 2, 0); s.lineTo(length / 2, -0.004); s.lineTo(-length / 2, -0.004); s.closePath();
    return new THREE.ExtrudeGeometry(s, { depth: height, bevelEnabled: false, curveSegments: 1 }).rotateX(-Math.PI / 2);
  }

  // The full container, every panel its own part. Origin at the floor's center.
  function container(THREE, M, color) {
    const paint = M.paint.clone(); paint.color.set(color);
    const root = new THREE.Group(), parts = {};
    const part = (name) => { const g = new THREE.Group(); g.name = name; root.add(g); parts[name] = g; return g; };
    const { L, W, H } = C, post = 0.16, rail = 0.16, inner = H - 2 * rail;

    const frame = part('frame');
    for (const z of [-1, 1]) {
      put(frame, new THREE.BoxGeometry(L - 0.3, rail, 0.12), paint, 0, rail / 2, z * (W / 2 - 0.06));
      put(frame, new THREE.BoxGeometry(L - 0.3, 0.11, 0.1), paint, 0, H - 0.055, z * (W / 2 - 0.05));
    }
    for (const x of [-1, 1]) for (const z of [-1, 1]) put(frame, new THREE.BoxGeometry(post, H, post), paint, x * (L / 2 - post / 2), H / 2, z * (W / 2 - post / 2));
    for (const x of [-1, 1]) for (const y of [rail / 2, H - 0.07]) put(frame, new THREE.BoxGeometry(0.12, 0.14, W - 0.3), paint, x * (L / 2 - 0.06), y, 0);

    const castings = part('castings');
    for (const x of [-1, 1]) for (const y of [0.059, H - 0.059]) for (const z of [-1, 1]) {
      const c = new THREE.Group(); c.position.set(x * (L / 2 - 0.089), y, z * (W / 2 - 0.081)); castings.add(c);
      put(c, new THREE.BoxGeometry(0.178, 0.118, 0.162), M.steel);
      put(c, new THREE.BoxGeometry(0.06, 0.05, 0.02), M.dark, 0, 0, z * 0.075);
      put(c, new THREE.BoxGeometry(0.11, 0.02, 0.06), M.dark, 0, y > 1 ? 0.052 : -0.052, 0);
    }

    for (const z of [-1, 1]) {
      const side = part(z > 0 ? 'sideRight' : 'sideLeft');
      const g = corrugated(THREE, L - 2 * post, inner, 0.278, 0.036);
      const m = put(side, g, paint, 0, rail, z * (W / 2 - 0.045));
      if (z < 0) m.scale.z = -1;
    }
    const front = part('frontEnd');
    const fg = corrugated(THREE, W - 2 * post, inner, 0.32, 0.04);
    const fm = put(front, fg, paint, -(L / 2 - 0.05), rail, 0); fm.rotation.y = Math.PI / 2;

    const roof = part('roof');
    put(roof, new THREE.BoxGeometry(L - 2 * post, 0.02, W - 0.12), paint, 0, H - 0.03, 0);
    for (let i = 0; i < 18; i++) put(roof, new THREE.BoxGeometry(0.18, 0.012, W - 0.2), paint, -L / 2 + 0.6 + i * 0.64, H - 0.014, 0);

    const floor = part('floor');
    put(floor, new THREE.BoxGeometry(L - 0.3, 0.028, W - 0.24), M.wood, 0, rail - 0.01, 0);

    for (const side of [-1, 1]) {
      const leaf = part(side < 0 ? 'doorLeft' : 'doorRight');
      const w = W / 2 - post + 0.02, cz = side * (w / 2 + 0.005);
      put(leaf, new THREE.BoxGeometry(0.03, inner, w), paint, L / 2 - 0.04, rail + inner / 2, cz);
      for (const y of [0.25, 0.5, 0.75]) put(leaf, new THREE.BoxGeometry(0.02, 0.06, w - 0.1), paint, L / 2 - 0.015, rail + inner * y, cz);
      for (const y of [0.12, 0.38, 0.62, 0.88]) put(leaf, new THREE.BoxGeometry(0.06, 0.1, 0.07), M.steel, L / 2 - 0.02, rail + inner * y, side * (w - 0.02));
      for (const bz of [0.24, 0.62]) {
        const z = side * (bz * w + 0.01);
        put(leaf, new THREE.CylinderGeometry(0.016, 0.016, H - 0.12, 8), M.galv, L / 2 + 0.01, H / 2, z);
        for (const y of [0.11, H - 0.11]) put(leaf, new THREE.BoxGeometry(0.05, 0.08, 0.07), M.galv, L / 2 + 0.005, y, z);
        put(leaf, new THREE.BoxGeometry(0.035, 0.03, 0.18), M.galv, L / 2 + 0.03, H * 0.47, z - side * 0.07);
      }
    }
    return { root, parts };
  }

  // Where each part goes in an exploded view, as offsets in meters.
  const EXPLODE = { roof: [0, 2.6, 0], floor: [0, -1.6, 0], sideRight: [0, 0, 2.4], sideLeft: [0, 0, -2.4], frontEnd: [-3, 0, 0],
    doorLeft: [3, 0, -0.9], doorRight: [3, 0, 0.9], castings: [0, 0, 0], frame: [0, 0, 0] };

  // Distant containers: one box with a corrugation normal map, painted per instance.
  function containerLOD(THREE) {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 8; const g = cv.getContext('2d');
    const img = g.createImageData(256, 8);
    for (let x = 0; x < 256; x++) { const t = (x % 6) / 6; const nx = t < 0.18 ? 190 : t < 0.5 ? 128 : t < 0.68 ? 66 : 128;
      for (let y = 0; y < 8; y++) { const i = (y * 256 + x) * 4; img.data[i] = nx; img.data[i + 1] = 128; img.data[i + 2] = 255; img.data[i + 3] = 255; } }
    g.putImageData(img, 0, 0);
    const nm = new THREE.CanvasTexture(cv); nm.wrapS = THREE.RepeatWrapping;
    const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6, metalness: 0.25, normalMap: nm, normalScale: new THREE.Vector2(0.9, 0.9) });
    return { geo: new THREE.BoxGeometry(C.L, C.H, C.W), mat };
  }

  // A hull lofted through stations. Each station is [x, half beam, bottom y]; the deck is at y = D.
  function hull(THREE, len, beam, D, cols) {
    const B = beam / 2;
    const stations = [];
    for (let i = 0; i <= 40; i++) {
      const u = i / 40, x = -len / 2 + u * len;
      let b = B, bot = -13;
      if (u < 0.1) { b = B * (0.9 + u); bot = -13 + (0.1 - u) * 80; }
      if (u > 0.72) { const v = (u - 0.72) / 0.28; b = B * Math.sqrt(Math.max(0, 1 - v * v)) * (1 - 0.15 * v); bot = -13 + v * v * 4; }
      stations.push([x, Math.max(b, 0.3), bot]);
    }
    const ring = ([x, b, bot]) => {
      const pts = [];
      const flare = 1 + 0.05 * Math.max(0, (x / (len / 2)) - 0.6) * 5;
      const r = Math.min(4, b * 0.4);
      pts.push([x, D, -b * flare], [x, 0, -b], [x, bot + r, -b], [x, bot + r * 0.29, -b + r * 0.29], [x, bot, -b + r], [x, bot, 0],
        [x, bot, b - r], [x, bot + r * 0.29, b - r * 0.29], [x, bot + r, b], [x, 0, b], [x, D, b * flare]);
      return pts;
    };
    const rings = stations.map(ring), n = rings[0].length;
    const pos = [], col = [], idx = [];
    const red = new THREE.Color((cols && cols[1]) || '#7a2a22'), navy = new THREE.Color((cols && cols[0]) || '#1c2833'), white = new THREE.Color('#d9d4c8');
    rings.forEach(r => r.forEach(([x, y, z]) => { pos.push(x, y, z); const c = y < -0.4 ? red : (y > D - 1.2 ? white : navy); col.push(c.r, c.g, c.b); }));
    for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < n - 1; j++) {
      const a = i * n + j, b2 = a + n; idx.push(a, b2, a + 1, a + 1, b2, b2 + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx); geo.computeVertexNormals();
    return { geo, stations };
  }

  // The ship's parts. Returns slots on deck for containers, so the caller can fill them.
  function ship(THREE, M, rnd, o = {}) {
    const len = o.len || 300, beam = o.beam || 48, D = 11, load = o.load ?? 1;
    const root = new THREE.Group(), parts = {};
    const part = (name) => { const g = new THREE.Group(); g.name = name; root.add(g); parts[name] = g; return g; };
    const h = hull(THREE, len, beam, D, o.hull);
    const hm = new THREE.Mesh(h.geo, M.hull); hm.castShadow = hm.receiveShadow = true; part('hull').add(hm);
    const bulb = put(parts.hull, new THREE.SphereGeometry(1, 20, 12), M.hull, len / 2 - 4, -8, 0); bulb.scale.set(14, 4.5, 4.5);
    bulb.material = M.hull.clone(); bulb.material.vertexColors = false; bulb.material.color.set((o.hull && o.hull[1]) || '#7a2a22');
    put(parts.hull, new THREE.BoxGeometry(len * 0.9, 0.3, beam - 2), M.deck, -6, D - 0.1, 0);

    const fc = part('forecastle');
    put(fc, new THREE.BoxGeometry(22, 3, beam * 0.62), M.deck, len / 2 - 26, D + 1.5, 0);
    const bw = put(fc, new THREE.BoxGeometry(1, 6, beam * 0.8), M.house, len / 2 - 38, D + 3, 0); bw.rotation.z = 0.35;

    const house = part('deckhouse');
    const hx = len * 0.18;
    for (let t = 0; t < 8; t++) put(house, new THREE.BoxGeometry(14, 2.8, beam * (t === 7 ? 1.08 : 0.42)), M.house, hx, D + 1.4 + t * 2.8, 0);
    put(house, new THREE.BoxGeometry(14.2, 1.4, beam * 1.06), M.glass, hx, D + 1.4 + 7 * 2.8, 0).material = M.glass;
    for (let t = 0; t < 7; t++) put(house, new THREE.BoxGeometry(14.1, 0.7, beam * 0.425), M.glass, hx, D + 1.6 + t * 2.8, 0);
    put(house, new THREE.BoxGeometry(3, 10, 3), M.house, hx - 2, D + 28, 0);

    const fun = part('funnel');
    put(fun, new THREE.BoxGeometry(12, 14, 10), M.house, -len * 0.36, D + 7, 0);
    put(fun, new THREE.BoxGeometry(12.2, 3, 10.2), M.mach, -len * 0.36, D + 13.5, 0);

    const cargo = part('hatches');
    const lash = part('lashingBridges');
    const slots = [], stacks = [];
    const bayLen = C.L + 0.9, bays = [];
    for (let x = len / 2 - 44; x > -len / 2 + 26; x -= bayLen) {
      if (Math.abs(x - hx) < 12 || Math.abs(x + len * 0.36) < 10) continue;
      bays.push(x);
    }
    const rows = Math.floor((beam - 3) / (C.W + 0.06)), rowW = C.W + 0.06;
    bays.forEach((x, bi) => {
      const taper = Math.max(0, (x - len * 0.25) / (len * 0.25));
      const width = rows * rowW * (1 - 0.55 * taper);
      put(cargo, new THREE.BoxGeometry(C.L + 0.5, 1.6, width), M.hatch, x, D + 0.8, 0);
      const lb = new THREE.Group(); lb.position.set(x - bayLen / 2, D, 0); lash.add(lb);
      for (const y of [3, 6, 8.6]) put(lb, new THREE.BoxGeometry(0.5, 0.5, width), M.galv, 0, y, 0);
      for (let z = -width / 2; z <= width / 2 + 0.01; z += width / 6) put(lb, new THREE.BoxGeometry(0.4, 8.8, 0.4), M.galv, 0, 4.4, z);
      const r = Math.round(rows * (1 - 0.55 * taper));
      for (let ri = 0; ri < r; ri++) {
        const z = -((r - 1) / 2) * rowW + ri * rowW;
        const mid = 1 - Math.abs(z) / (rows * rowW / 2);
        const tiers = Math.max(0, Math.round((4 + mid * 3 + (rnd() - 0.5) * 2.5) * load) - (rnd() < 0.1 ? 3 : 0));
        if (tiers) stacks.push([x, D + 1.6, z, tiers]);
        for (let t = 0; t < tiers; t++) slots.push([x, D + 1.6 + t * C.H + C.H / 2, z]);
      }
    });
    return { root, parts, slots, stacks, len, beam, D };
  }

  // A ship-to-shore gantry crane. Origin: on the rail line between the legs, waterside rail at z = 0,
  // landside rail at z = +gauge (the caller flips z for the other pier). raised: boom up.
  function crane(THREE, M, { raised = false } = {}) {
    const root = new THREE.Group(), parts = {};
    const part = (name, parent = root) => { const g = new THREE.Group(); g.name = name; parent.add(g); parts[name] = g; return g; };
    const gauge = 30.5, span = 17, top = 46;
    const legs = part('legs');
    for (const x of [-span / 2, span / 2]) for (const z of [0, gauge]) {
      put(legs, new THREE.BoxGeometry(2.2, top, 2.2), M.crane, x, top / 2 + 3, z);
      put(legs, new THREE.BoxGeometry(3.2, 2.2, 4.4), M.mach, x, 1.1, z);
    }
    for (const z of [0, gauge]) put(legs, new THREE.BoxGeometry(span + 6, 2.4, 2.6), M.crane, 0, 4.2, z);
    for (const x of [-span / 2, span / 2]) {
      put(legs, new THREE.BoxGeometry(2, 2.6, gauge), M.crane, x, top + 2, gauge / 2);
      put(legs, new THREE.BoxGeometry(1.4, 1.6, gauge), M.crane, x, 22, gauge / 2);
      const d = put(legs, new THREE.BoxGeometry(0.9, Math.hypot(gauge, 22), 0.9), M.crane, x, 34, gauge / 2); d.rotation.x = Math.atan2(gauge, 22);
    }
    const aframe = part('aFrame');
    for (const x of [-span / 2 + 1.5, span / 2 - 1.5]) {
      const f = put(aframe, new THREE.BoxGeometry(1.6, 36, 1.6), M.crane, x, top + 18, gauge * 0.62); f.rotation.x = 0.28;
      const b = put(aframe, new THREE.BoxGeometry(1.4, 34, 1.4), M.crane, x, top + 17, gauge * 1.02); b.rotation.x = -0.32;
    }
    put(aframe, new THREE.BoxGeometry(span, 2, 2), M.crane, 0, top + 34, gauge * 0.8);

    const boomPivot = part('boom'); boomPivot.position.set(0, top + 4, 0);
    const out = 66, back = 24;
    const girder = (parent, x, z0, z1) => {
      const L = z1 - z0, c = (z0 + z1) / 2;
      put(parent, new THREE.BoxGeometry(1.8, 3.2, L), M.boom, x, 0, c);
      put(parent, new THREE.BoxGeometry(1.8, 0.8, L), M.boom, x, 4.2, c);
      for (let z = z0; z < z1 - 5; z += 6) { const s = put(parent, new THREE.BoxGeometry(0.35, Math.hypot(6, 4), 0.35), M.boom, x, 2.1, z + 3); s.rotation.x = Math.atan2(6, 4) * (Math.floor((z - z0) / 6) % 2 ? 1 : -1); }
    };
    const waterBoom = new THREE.Group(); boomPivot.add(waterBoom);
    for (const x of [-3, 3]) girder(waterBoom, x, -out, 0);
    for (let z = -out; z < 0; z += 8) put(waterBoom, new THREE.BoxGeometry(6, 0.5, 0.5), M.boom, 0, 4.2, z);
    if (raised) waterBoom.rotation.x = -1.32;
    const backBoom = new THREE.Group(); boomPivot.add(backBoom);
    for (const x of [-3, 3]) girder(backBoom, x, 0, gauge + back);
    put(backBoom, new THREE.BoxGeometry(14, 7, 16), M.mach, 0, 7, gauge + back - 10);
    put(backBoom, new THREE.BoxGeometry(14.2, 0.6, 16.2), M.boom, 0, 10.6, gauge + back - 10);

    const trolley = part('trolley', raised ? backBoom : waterBoom);
    const tz = raised ? 8 : -(28 + Math.random() * 22);
    trolley.position.set(0, -1.2, tz);
    put(trolley, new THREE.BoxGeometry(7, 2.2, 6), M.mach, 0, 0, 0);
    put(trolley, new THREE.BoxGeometry(3, 2.6, 3.2), M.house, 2.8, -2.6, 1.4);
    const spreader = part('spreader', trolley);
    const drop = raised ? 4 : 3 + Math.random() * 5;
    for (const x of [-2.4, 2.4]) for (const z of [-1.6, 1.6]) put(spreader, new THREE.CylinderGeometry(0.06, 0.06, drop, 4), M.dark, x, -drop / 2 - 1, z);
    put(spreader, new THREE.BoxGeometry(12.4, 0.9, 2.6), M.crane, 0, -drop - 1.4, 0);

    const stays = part('stays');
    if (!raised) for (const x of [-span / 2 + 1.5, span / 2 - 1.5]) {
      const a = new THREE.Vector3(x, top + 34, gauge * 0.8), b = new THREE.Vector3(x > 0 ? 3 : -3, top + 8, -out + 6);
      const len = a.distanceTo(b), s = put(stays, new THREE.CylinderGeometry(0.18, 0.18, len, 5), M.galv);
      s.position.copy(a).add(b).multiplyScalar(0.5); s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    }
    return { root, parts };
  }

  window.portModels = { C, mats, container, containerLOD, EXPLODE, ship, crane, put };
})();
