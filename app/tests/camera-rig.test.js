import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { dockCenter, clampTarget, shadowHalfSize } from '../src/scene/cameraRig.js';
import { viewPose, HARBOR_OFFSET } from '../src/scene/environment.js';

const slots = [
  { pos: new THREE.Vector3(100, 0, 1000) },
  { pos: new THREE.Vector3(300, 0, 1400) },
  { pos: new THREE.Vector3(-100, 0, 1600) },
];
const quayWithOutlier = [
  { pos: new THREE.Vector3(140, 0, 300) },
  { pos: new THREE.Vector3(140, 0, 640) },
  { pos: new THREE.Vector3(140, 0, 980) },
  { pos: new THREE.Vector3(570, 0, 1320) },
  { pos: new THREE.Vector3(-2180, 0, -2470) },
];

describe('dockCenter', () => {
  it('takes the median berth on the water plane and records the full extent', () => {
    const { center, bounds } = dockCenter(slots);
    expect(center).toEqual([100, 0, 1400]);
    expect(bounds).toEqual({ minX: -100, maxX: 300, minZ: 1000, maxZ: 1600 });
  });

  it('stays on the main quay when one terminal sits far up the channel', () => {
    expect(dockCenter(quayWithOutlier).center).toEqual([140, 0, 640]);
  });

  it('splits the middle pair for an even berth count', () => {
    expect(dockCenter(quayWithOutlier.slice(0, 4)).center).toEqual([140, 0, 810]);
  });

  it('rejects an empty berth list', () => {
    expect(() => dockCenter([])).toThrow();
  });
});

describe('clampTarget', () => {
  const bounds = { minX: -100, maxX: 300, minZ: 1000, maxZ: 1600 };

  it('keeps a target inside the berths plus margin and pins it to the water', () => {
    const t = clampTarget(new THREE.Vector3(5000, 40, -9000), bounds, 200);
    expect(t.toArray()).toEqual([500, 0, 800]);
  });

  it('leaves a target already inside the bounds alone', () => {
    const t = clampTarget(new THREE.Vector3(0, 0, 1200), bounds, 200);
    expect(t.toArray()).toEqual([0, 0, 1200]);
  });
});

describe('shadowHalfSize', () => {
  it('tracks camera distance between a close floor and the full-harbor ceiling', () => {
    expect(shadowHalfSize(100)).toBe(500);
    expect(shadowHalfSize(2000)).toBe(1800);
    expect(shadowHalfSize(20000)).toBe(5000);
  });
});

describe('viewPose', () => {
  it('aims the harbor view at the dock center from the fixed offset', () => {
    const pose = viewPose('harbor', [100, 0, 1300]);
    expect(pose.lookAt).toEqual([100, 0, 1300]);
    expect(pose.pos).toEqual([100 + HARBOR_OFFSET[0], HARBOR_OFFSET[1], 1300 + HARBOR_OFFSET[2]]);
  });

  it('returns the quay close-up regardless of the dock center', () => {
    expect(viewPose('quay', [9, 9, 9])).toEqual({ pos: [-150, 40, 1600], lookAt: [150, 0, 760] });
  });

  it('rejects an unknown view', () => {
    expect(() => viewPose('orbit', [0, 0, 0])).toThrow(/Unknown view/);
  });
});
