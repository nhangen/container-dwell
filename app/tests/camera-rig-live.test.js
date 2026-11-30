// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vitest';
import * as THREE from 'three';
import { createCameraRig } from '../src/scene/cameraRig.js';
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
