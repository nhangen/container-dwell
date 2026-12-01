// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vitest';
import * as THREE from 'three';
import { createCameraRig, dockCenter, MIN_CAMERA_Y, MAX_POLAR_ANGLE } from '../src/scene/cameraRig.js';
import { QUAY } from '../src/scene/harbor.js';
import { viewPose, QUAY_POSE } from '../src/scene/environment.js';
import { buildTerminals } from '../src/scene/terminals.js';
import { createRng } from '../src/scene/rng.js';
import * as PM from '../src/scene/models.js';

function realBerths() {
  const scene = new THREE.Scene();
  const std = (c, r = 0.8, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
  const add = (geo, mat, x = 0, y = 0, z = 0, parent = scene) => {
    const o = new THREE.Mesh(geo, mat);
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  };
  const lampM = new THREE.MeshBasicMaterial();
  return buildTerminals(scene, PM.mats(), std, add, createRng(7), [], lampM).berthSlots;
}

const BOUNDS = { minX: 0, maxX: 400, minZ: 0, maxZ: 4000 };
const rigs = [];

function makeRig(opts = {}, bounds = BOUNDS) {
  const camera = new THREE.PerspectiveCamera(38, 1.6, 1, 90000);
  const sun = new THREE.DirectionalLight();
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2('#5b4c55', 0.00016);
  const env = { scene, camera, sun, sunDir: new THREE.Vector3(1, 1, 0).normalize() };
  const canvas = document.createElement('canvas');
  const rig = createCameraRig(env, canvas, { bounds, ...opts });
  rigs.push(rig);
  return { rig, camera, sun, scene, canvas };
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

  it('restores the quay preset after scrolling in and orbiting close to the yard', () => {
    const { rig, camera, canvas } = makeRig();
    canvas.getBoundingClientRect = () => new DOMRect(0, 0, 800, 500);
    Object.defineProperty(canvas, 'clientHeight', { value: 500 });
    rig.setPose(QUAY_POSE.pos, QUAY_POSE.lookAt);

    for (let i = 0; i < 60; i++) {
      const wheel = new MouseEvent('wheel', { clientX: 400, clientY: 250, cancelable: true });
      Object.defineProperty(wheel, 'deltaY', { value: -100 });
      canvas.dispatchEvent(wheel);
      rig.update();
    }
    expect(camera.position.distanceTo(rig.controls.target)).toBeLessThan(85);
    expect(rig.controls.target.y).toBe(QUAY);
    const startX = camera.position.x;
    const drag = { pointerId: 1, pointerType: 'mouse', button: 0 };
    canvas.dispatchEvent(new PointerEvent('pointerdown', { ...drag, clientX: 400, clientY: 250 }));
    canvas.dispatchEvent(new PointerEvent('pointermove', { ...drag, clientX: 500, clientY: 200 }));
    canvas.dispatchEvent(new PointerEvent('pointerup', drag));
    rig.update();
    expect(camera.position.x).not.toBeCloseTo(startX);
    expect(camera.position.y).toBeGreaterThan(QUAY + 5 * PM.C.H);

    for (let i = 0; i < 250; i++) rig.update();
    rig.setPose(QUAY_POSE.pos, QUAY_POSE.lookAt);
    for (let i = 0; i < 20; i++) rig.update();
    near(camera.position.toArray(), QUAY_POSE.pos);
    near(rig.controls.target.toArray(), QUAY_POSE.lookAt);
  });

  it('lands the harbor view on its declared pose and holds it across frames', () => {
    const { rig, camera } = makeRig();
    const pose = viewPose('harbor', [140, QUAY, 640]);
    rig.setPose(pose.pos, pose.lookAt);
    for (let i = 0; i < 50; i++) rig.update();
    near(camera.position.toArray(), pose.pos);
    near(rig.controls.target.toArray(), pose.lookAt);
  });
});

describe('camera rig on the real harbor layout', () => {
  const dock = dockCenter(realBerths());

  it('centers between the YUSEN and EVERPORT berths on the main quay', () => {
    dock.center.forEach((v, i) => expect(v).toBeCloseTo([141, QUAY, 1550][i], 0));
  });

  it.each(['harbor', 'quay'])('lands the %s view on its declared pose', (view) => {
    const { rig, camera } = makeRig({}, dock.bounds);
    const pose = viewPose(view, dock.center);
    rig.setPose(pose.pos, pose.lookAt);
    for (let i = 0; i < 20; i++) rig.update();
    near(camera.position.toArray(), pose.pos);
    near(rig.controls.target.toArray(), pose.lookAt);
  });
});

describe('camera rig limits', () => {
  it('stops orbiting at 1.53 rad from vertical, just above the horizon', () => {
    const { rig, camera } = makeRig();
    rig.setPose([200, 0.5, 2600], [200, QUAY, 2000]);
    const offset = camera.position.clone().sub(rig.controls.target);
    expect(Math.asin(offset.y / offset.length())).toBeCloseTo(Math.PI / 2 - 1.53, 6);
  });

  it('moves the camera with a clamped target so the view direction is kept', () => {
    const { rig, camera } = makeRig({ margin: 100 });
    rig.setPose([9000, 600, 2000], [8800, QUAY, 2000]);
    expect(rig.controls.target.x).toBeCloseTo(500, 6);
    near(camera.position.toArray(), [700, 600, 2000]);
  });

  it('uses a 1500 m margin around the berths by default', () => {
    const { rig } = makeRig();
    rig.setPose([20000, 600, 2000], [19800, 0, 2000]);
    expect(rig.controls.target.x).toBeCloseTo(1900, 6);
  });

  it('keeps the camera above the container stacks near the minimum zoom distance', () => {
    const { rig, camera } = makeRig();
    const maxStackTop = QUAY + 5 * PM.C.H;
    rig.setPose([100, 1, 2080], [100, QUAY, 2000]);
    expect(rig.controls.target.y).toBe(QUAY);
    expect(camera.position.y).toBeGreaterThanOrEqual(MIN_CAMERA_Y);
    expect(camera.position.y).toBeGreaterThan(maxStackTop);
    expect(rig.controls.maxPolarAngle).toBeLessThan(MAX_POLAR_ANGLE);
    for (let i = 0; i < 10; i++) rig.update();
    expect(camera.position.y).toBeGreaterThanOrEqual(MIN_CAMERA_Y);
  });

  it('stops zooming out at 15000 m', () => {
    const { rig, camera } = makeRig();
    rig.setPose([100, 20000, 30000], [100, 0, 2000]);
    expect(camera.position.distanceTo(rig.controls.target)).toBeCloseTo(15000, 3);
  });
});

describe('camera rig fog', () => {
  it('keeps full fog up close and thins it in proportion to distance when zoomed out', () => {
    const { rig, scene } = makeRig();
    rig.setPose([200, 2000, 2000], [200, 0, 2000]);
    expect(scene.fog.density).toBeCloseTo(0.00016, 10);
    rig.setPose([200, 12000, 2000], [200, 0, 2000]);
    expect(scene.fog.density).toBeCloseTo(0.00004, 10);
  });
});

describe('camera rig sun', () => {
  it('keeps the sun on the target and resizes the shadow box only on a real zoom change', () => {
    const { rig, sun } = makeRig();
    rig.setPose([200, 2000 + QUAY, 2000], [200, QUAY, 2000]);
    near(sun.target.position.toArray(), [200, QUAY, 2000]);
    near(sun.position.toArray(), new THREE.Vector3(200, QUAY, 2000).addScaledVector(new THREE.Vector3(1, 1, 0).normalize(), 6000).toArray());
    expect(sun.shadow.camera.left).toBeCloseTo(-1800, 6);
    rig.setPose([200, 2010 + QUAY, 2000], [200, QUAY, 2000]);
    expect(sun.shadow.camera.left).toBeCloseTo(-1800, 6);
    rig.setPose([200, 1000 + QUAY, 2000], [200, QUAY, 2000]);
    expect(sun.shadow.camera.left).toBeCloseTo(-900, 6);
  });
});
