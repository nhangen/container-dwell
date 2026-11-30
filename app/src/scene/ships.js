import * as THREE from 'three';
import * as PM from './models.js';
import { BOX } from './yard.js';
import { HULLS } from './terminals.js';
import { INBOUND_PTS, OUTBOUND_PTS, createWakeMesh } from './traffic.js';

const TRANSIT_DURATION = 2.0; // sim seconds for an arriving/departing ship on the channel lane

function buildDeckInstancedBoxes(shipData, rnd) {
  const C = PM.C;
  let nb = 0;
  for (const st of shipData.stacks) nb += st[3];
  if (nb === 0) return;
  const L = PM.containerLOD();
  const im = new THREE.InstancedMesh(L.geo, L.mat, nb);
  const m4 = new THREE.Matrix4();
  const col = new THREE.Color();
  let j = 0;
  for (const [x, y0, z, t] of shipData.stacks) {
    for (let q = 0; q < t; q++) {
      m4.makeTranslation(x, y0 + C.H / 2 + q * C.H, z);
      im.setMatrixAt(j, m4);
      im.setColorAt(j++, col.set(BOX[Math.floor(rnd() * BOX.length)]));
    }
  }
  im.castShadow = im.receiveShadow = true;
  shipData.root.add(im);
}

export function createDockedShips(scene, berthSlots, M, rnd) {
  const berthShips = new Map();
  const allDeckStacks = [];

  for (const slot of berthSlots) {
    const s = PM.ship(M, rnd, {
      len: slot.len,
      beam: slot.beam,
      hull: slot.hull,
      load: slot.load,
    });
    s.root.position.copy(slot.pos);
    s.root.rotation.y = slot.yaw;
    buildDeckInstancedBoxes(s, rnd);
    s.root.visible = false;
    scene.add(s.root);
    s.root.updateMatrixWorld(true);

    // Collect world-space deck stacks for crane lift calculation
    const v = new THREE.Vector3();
    for (const [x, y0, z, t] of s.stacks) {
      v.set(x, y0, z).applyMatrix4(s.root.matrixWorld);
      allDeckStacks.push([v.x, v.y, v.z, t, slot.yaw, 40, slot.berthNum]);
    }

    const mats = [];
    s.root.traverse((o) => {
      if (o.isMesh) {
        o.material = o.material.clone();
        mats.push([o.material, o.material.opacity, o.material.transparent, o.material.depthWrite]);
      }
    });

    berthShips.set(slot.berthNum, {
      slot,
      root: s.root,
      mats,
      state: 'empty', // 'docked' | 'empty' | 'arriving' | 'leaving'
      stateTime: 0,
      opacity: 0,
    });
  }

  // Pool of transit ships for arrivals & departures on the Main Channel lanes
  const inboundCurve = new THREE.CatmullRomCurve3(
    INBOUND_PTS.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    false,
    'centripetal',
  );
  const outboundCurve = new THREE.CatmullRomCurve3(
    OUTBOUND_PTS.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    false,
    'centripetal',
  );

  const transitPool = [];
  for (let i = 0; i < 12; i++) {
    const len = 300;
    const beam = 48;
    const s = PM.ship(M, rnd, { len, beam, hull: HULLS[i % HULLS.length], load: 0.85 });
    buildDeckInstancedBoxes(s, rnd);
    const wk = createWakeMesh(len, beam);
    wk.position.set(-len / 2 + 6, 0.25, 0);
    s.root.add(wk);
    const bow = createWakeMesh(len * 0.12, beam * 0.6);
    bow.rotation.y = Math.PI;
    bow.position.set(len / 2 - 2, 0.3, 0);
    s.root.add(bow);
    s.root.visible = false;
    scene.add(s.root);
    transitPool.push({
      root: s.root,
      active: false,
      dir: 'in', // 'in' | 'out'
      startTime: 0,
      uStart: 0,
      uEnd: 1,
    });
  }

  return {
    berthShips,
    allDeckStacks,
    inboundCurve,
    outboundCurve,
    transitPool,
    dockedSet: new Set(),
  };
}

function setShipOpacity(shipEntry, alpha) {
  shipEntry.opacity = alpha;
  shipEntry.root.visible = alpha > 0.01;
  for (const [m, op, tr, dw] of shipEntry.mats) {
    m.transparent = tr || alpha < 0.999;
    m.opacity = op * alpha;
    m.depthWrite = dw && alpha > 0.98;
  }
}

function spawnTransit(shipMgr, dir, simTime, berthZ) {
  const free = shipMgr.transitPool.find((t) => !t.active);
  if (!free) return;
  free.active = true;
  free.dir = dir;
  free.startTime = simTime;
  // Map berthZ (-2500..4800) roughly to curve parameter u in [0.15, 0.85]
  const uBerth = Math.max(0.15, Math.min(0.85, (5700 - berthZ) / 8100));
  if (dir === 'in') {
    free.uStart = 0;
    free.uEnd = uBerth;
  } else {
    free.uStart = 1 - uBerth;
    free.uEnd = 1;
  }
  free.root.visible = true;
}

export function applyDayShips(shipMgr, nextDockedSet, simTime, instant = false) {
  const prevDocked = shipMgr.dockedSet;
  shipMgr.dockedSet = new Set(nextDockedSet);

  for (const [berthNum, entry] of shipMgr.berthShips.entries()) {
    const shouldDock = nextDockedSet.has(berthNum);
    const wasDocked = prevDocked.has(berthNum);

    if (instant) {
      entry.state = shouldDock ? 'docked' : 'empty';
      entry.stateTime = simTime;
      setShipOpacity(entry, shouldDock ? 1 : 0);
      continue;
    }

    if (shouldDock && !wasDocked) {
      entry.state = 'arriving';
      entry.stateTime = simTime;
      setShipOpacity(entry, 0);
      spawnTransit(shipMgr, 'in', simTime, entry.slot.pos.z);
    } else if (!shouldDock && wasDocked) {
      entry.state = 'leaving';
      entry.stateTime = simTime;
      spawnTransit(shipMgr, 'out', simTime, entry.slot.pos.z);
    }
  }

  if (instant) {
    for (const tr of shipMgr.transitPool) {
      tr.active = false;
      tr.root.visible = false;
    }
  }
}

const _tan = new THREE.Vector3();

export function updateShipTransitions(shipMgr, simTime) {
  for (const entry of shipMgr.berthShips.values()) {
    if (entry.state === 'arriving') {
      const elapsed = simTime - entry.stateTime;
      if (elapsed >= TRANSIT_DURATION) {
        entry.state = 'docked';
        setShipOpacity(entry, 1);
      } else if (elapsed > TRANSIT_DURATION * 0.7) {
        const k = (elapsed - TRANSIT_DURATION * 0.7) / (TRANSIT_DURATION * 0.3);
        setShipOpacity(entry, Math.min(1, k));
      }
    } else if (entry.state === 'leaving') {
      const elapsed = simTime - entry.stateTime;
      if (elapsed >= 0.6) {
        entry.state = 'empty';
        setShipOpacity(entry, 0);
      } else {
        setShipOpacity(entry, Math.max(0, 1 - elapsed / 0.6));
      }
    }
  }

  for (const tr of shipMgr.transitPool) {
    if (!tr.active) continue;
    const k = (simTime - tr.startTime) / TRANSIT_DURATION;
    if (k >= 1) {
      tr.active = false;
      tr.root.visible = false;
      continue;
    }
    const u = tr.uStart + (tr.uEnd - tr.uStart) * k;
    const curve = tr.dir === 'in' ? shipMgr.inboundCurve : shipMgr.outboundCurve;
    tr.root.position.copy(curve.getPointAt(u));
    curve.getTangentAt(u, _tan);
    tr.root.rotation.y = Math.atan2(-_tan.z, _tan.x);
  }
}
