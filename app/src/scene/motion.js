import * as THREE from 'three';

export const LOOP = 24;
export const CYC = 4;
export const TL = 70;

export const ss = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const lerp = (a, b, k) => a + (b - a) * k;

/**
 * Compute normalized cycle phase for a quay crane at sim time `t` with offset `off`.
 * Unload is q in [0, 1) -> p in [0, 1); Load is q in [1, 2) -> p = 2 - q in (0, 1].
 */
export function craneCycle(t, off = 0) {
  const period = 2 * CYC;
  const mod = (((t + off) % period) + period) % period;
  const q = mod / CYC;
  const unload = q < 1;
  const p = unload ? q : 2 - q;
  return { q, unload, p };
}

/**
 * Pure crane pose for normalized phase p in [0, 1].
 */
export function cranePose(w, p) {
  let z = w.zs;
  let d = w.lift;
  if (p < 0.14) d = lerp(w.lift, w.grab, ss(0, 0.14, p));
  else if (p < 0.2) d = w.grab;
  else if (p < 0.32) d = lerp(w.grab, w.lift, ss(0.2, 0.32, p));
  else if (p < 0.52) z = lerp(w.zs, w.zt, ss(0.32, 0.52, p));
  else if (p < 0.66) {
    z = w.zt;
    d = lerp(w.lift, w.truckDrop, ss(0.52, 0.66, p));
  } else if (p < 0.72) {
    z = w.zt;
    d = w.truckDrop;
  } else if (p < 0.84) {
    z = w.zt;
    d = lerp(w.truckDrop, w.lift, ss(0.72, 0.84, p));
  } else {
    z = lerp(w.zt, w.zs, ss(0.84, 1, p));
  }
  return { z, d, onHook: p >= 0.16 && p < 0.69 };
}

/**
 * Along-quay truck position for normalized phase p in [0, 1].
 */
export function truckAt(p) {
  if (p < 0.36) return -TL;
  if (p < 0.5) return lerp(-TL, 0, ss(0.36, 0.5, p));
  if (p < 0.75) return 0;
  if (p < 0.92) return lerp(0, TL, ss(0.75, 0.92, p));
  return TL;
}

export function createMotionUpdater({ workers, rtgs, movers, crafts, waterMat, v3, QUAY }) {
  const tan = new THREE.Vector3();

  return function updateMotion(t) {
    for (const w of workers) {
      if (!w.active) continue;
      const { unload, p } = craneCycle(t, w.off);
      const s = cranePose(w, p);
      w.tr.position.z = s.z;
      w.hook.position.y = -1 - s.d;
      for (const m of w.cables) m.scale.y = s.d;
      w.hb.visible = s.onHook;
      w.tb.visible = p >= 0.69;
      w.truck.position.set(truckAt(p), 0, w.zt);
      w.truck.rotation.y = unload
        ? p < 0.05
          ? Math.PI
          : p < 0.3
            ? Math.PI * (1 - ss(0.05, 0.3, p))
            : p < 0.92
              ? 0
              : Math.PI * ss(0.92, 1, p)
        : Math.PI;
    }

    for (const r of rtgs) {
      const { b } = r;
      const len = 20 * b.bayP;
      const s = len * (0.5 + 0.4 * Math.sin((2 * Math.PI * t * r.k) / LOOP + r.ph));
      const p = v3(b.T.p0, b.T.u, b.T.n, b.along + s, -(b.depth + 3 * b.rowP), QUAY);
      r.g.position.copy(p);
      r.tro.position.z = (r.span / 2 - 4) * Math.sin((2 * Math.PI * t * 2) / LOOP + r.ph2);
    }

    for (const mv of movers) {
      const u = (((t / LOOP + mv.ph) % 1) + 1) % 1;
      const P = mv.P;
      mv.root.position.copy(mv.curve.getPointAt(u));
      mv.curve.getTangentAt(u, tan);
      mv.root.rotation.y = Math.atan2(-tan.z, tan.x);
      const a = Math.min(P.fadeIn ? ss(0, P.fadeIn, u) : 1, P.fadeOut ? 1 - ss(1 - P.fadeOut, 1, u) : 1);
      mv.root.visible = a > 0.01;
      for (const [m, op, tr, dw] of mv.mats) {
        m.transparent = tr || a < 0.999;
        m.opacity = op * a;
        m.depthWrite = dw && a > 0.98;
      }
    }

    for (const c of crafts) {
      const a = c.ph + (2 * Math.PI * c.w * t) / LOOP;
      c.g.position.set(c.base.x + c.r * Math.cos(a), 0, c.base.z + c.r * Math.sin(a));
      c.g.rotation.y = -a - (Math.sign(c.w) * Math.PI) / 2;
    }

    waterMat.normalMap.offset.set((t / LOOP) * 2, (t / LOOP) * 1);
  };
}
