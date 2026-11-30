import { describe, it, expect } from 'vitest';
import { CYC, TL, craneCycle, cranePose, truckAt } from '../src/scene/motion.js';

describe('motion', () => {
  const worker = { zs: -24, zt: 14, grab: 26, lift: 6, truckDrop: 42.55 };

  it('keeps crane phase continuous at cycle boundaries', () => {
    const eps = 1e-6;
    for (const boundary of [0, CYC, 2 * CYC, 4 * CYC]) {
      const before = craneCycle(boundary - eps, 0);
      const after = craneCycle(boundary + eps, 0);
      expect(Math.abs(before.p - after.p)).toBeLessThan(1e-4);

      const poseBefore = cranePose(worker, before.p);
      const poseAfter = cranePose(worker, after.p);
      expect(Math.abs(poseBefore.z - poseAfter.z)).toBeLessThan(1e-3);
      expect(Math.abs(poseBefore.d - poseAfter.d)).toBeLessThan(1e-3);
    }
  });

  it('keeps truck position continuous at cycle boundaries', () => {
    const eps = 1e-6;
    for (const boundary of [0, CYC, 2 * CYC]) {
      const pBefore = craneCycle(boundary - eps, 0).p;
      const pAfter = craneCycle(boundary + eps, 0).p;
      expect(Math.abs(truckAt(pBefore) - truckAt(pAfter))).toBeLessThan(1e-3);
    }
    expect(truckAt(0)).toBe(-TL);
    expect(truckAt(1)).toBe(TL);
  });

  it('mirrors the crane unload move during the load move', () => {
    for (const dt of [0.25, 0.75, 1.3, 2.1, 3.4]) {
      const unloadCycle = craneCycle(dt, 0);
      const loadCycle = craneCycle(2 * CYC - dt, 0);
      expect(unloadCycle.unload).toBe(true);
      expect(loadCycle.unload).toBe(false);
      expect(loadCycle.p).toBeCloseTo(unloadCycle.p, 10);

      const uPose = cranePose(worker, unloadCycle.p);
      const lPose = cranePose(worker, loadCycle.p);
      expect(lPose.z).toBeCloseTo(uPose.z, 10);
      expect(lPose.d).toBeCloseTo(uPose.d, 10);
      expect(truckAt(loadCycle.p)).toBeCloseTo(truckAt(unloadCycle.p), 10);
    }
  });
});
