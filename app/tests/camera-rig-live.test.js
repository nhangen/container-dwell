// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vitest';
import * as THREE from 'three';
import { createCameraRig, MIN_CAMERA_Y } from '../src/scene/cameraRig.js';
import { viewPose, QUAY_POSE } from '../src/scene/environment.js';

const BOUNDS = { minX: 0, maxX: 400, minZ: 0, maxZ: 4000 };
const rigs = [];

function makeRig(opts = {}) {
  const camera = new THREE.PerspectiveCamera(38, 1.6, 1, 90000);
  const sun = new THREE.DirectionalLight();
  const env = { camera, sun, sunDir: new THREE.Vector3(1, 1, 0).normalize() };
  const rig = createCameraRig(env, document.createElement('canvas'), { bounds: BOUNDS, ...opts });
  rigs.push(rig);
  return { rig, camera, sun };
}

const near = (a, b) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));

afterEach(() => rigs.splice(0).forEach((r) => r.dispose()));

describe('camera rig resolved poses', () => {
  it('lands the quay view on the pose it declares', () => {
    const { rig, camera } = makeRig();
    rig.setPose(QUAY_POSE.pos, QUAY_POSE.lookAt);
    near(camera.position.toArray(), QUAY_POSE.pos);
    near(rig.controls.target.toArray(), QUAY_POSE.lookAt);
  });

  it('lands the harbor view on its declared pose and holds it across frames', () => {
    const { rig, camera } = makeRig();
    const pose = viewPose('harbor', [140, 0, 640]);
    rig.setPose(pose.pos, pose.lookAt);
    for (let i = 0; i < 50; i++) rig.update();
    near(camera.position.toArray(), pose.pos);
    near(rig.controls.target.toArray(), pose.lookAt);
  });
});

describe('camera rig limits', () => {
  it('moves the camera with a clamped target so the view direction is kept', () => {
    const { rig, camera } = makeRig({ margin: 100 });
    rig.setPose([9000, 600, 2000], [8800, 0, 2000]);
    expect(rig.controls.target.x).toBeCloseTo(500, 6);
    near(camera.position.toArray(), [700, 600, 2000]);
  });

  it('uses a 1500 m margin around the berths by default', () => {
    const { rig } = makeRig();
    rig.setPose([20000, 600, 2000], [19800, 0, 2000]);
    expect(rig.controls.target.x).toBeCloseTo(1900, 6);
  });

  it('keeps the camera above the water when zoomed in at a low angle', () => {
    const { rig, camera } = makeRig();
    rig.setPose([100, 1, 2080], [100, 0, 2000]);
    expect(camera.position.y).toBeGreaterThanOrEqual(MIN_CAMERA_Y);
  });

  it('stops zooming out at 5500 m', () => {
    const { rig, camera } = makeRig();
    rig.setPose([100, 8000, 10000], [100, 0, 2000]);
    expect(camera.position.distanceTo(rig.controls.target)).toBeCloseTo(5500, 3);
  });
});

describe('camera rig sun', () => {
  it('keeps the sun on the target and resizes the shadow box only on a real zoom change', () => {
    const { rig, sun } = makeRig();
    rig.setPose([200, 2000, 2000], [200, 0, 2000]);
    near(sun.target.position.toArray(), [200, 0, 2000]);
    expect(sun.shadow.camera.left).toBeCloseTo(-1800, 6);
    rig.setPose([200, 2010, 2000], [200, 0, 2000]);
    expect(sun.shadow.camera.left).toBeCloseTo(-1800, 6);
    rig.setPose([200, 1000, 2000], [200, 0, 2000]);
    expect(sun.shadow.camera.left).toBeCloseTo(-900, 6);
  });
});
