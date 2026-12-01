import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { BASE_FOG_DENSITY } from './environment.js';
import { QUAY } from './harbor.js';

// Clear the tallest 5-high yard stacks (QUAY + 5 * 2.896 m = 17.48 m) with headroom.
export const MIN_CAMERA_Y = 22;
export const MAX_POLAR_ANGLE = 1.53;

function median(values) {
  const v = [...values].sort((p, q) => p - q);
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

// Median, not mean: TRAPAC and Yang Ming sit kilometers up the channel and would pull a mean off the main quay.
export function dockCenter(berthSlots) {
  if (!berthSlots.length) throw new Error('dockCenter needs at least one berth');
  const xs = berthSlots.map(({ pos }) => pos.x);
  const zs = berthSlots.map(({ pos }) => pos.z);
  return {
    center: [median(xs), QUAY, median(zs)],
    bounds: { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) },
  };
}

export function clampTarget(target, bounds, margin) {
  target.x = THREE.MathUtils.clamp(target.x, bounds.minX - margin, bounds.maxX + margin);
  target.z = THREE.MathUtils.clamp(target.z, bounds.minZ - margin, bounds.maxZ + margin);
  target.y = QUAY;
  return target;
}

export function maxPolarAngleForDistance(distance) {
  return Math.min(
    MAX_POLAR_ANGLE,
    Math.acos(Math.min(1, (MIN_CAMERA_Y - QUAY) / Math.max(distance, 1))),
  );
}

export function shadowHalfSize(distance) {
  return THREE.MathUtils.clamp(distance * 0.9, 500, 5000);
}

const CLEAR_FOG_DISTANCE = 3000;

// Thinning the fog in proportion to distance keeps the harbor as clear from 15 km as from 3 km.
export function fogDensity(distance) {
  return BASE_FOG_DENSITY * Math.min(1, CLEAR_FOG_DISTANCE / distance);
}

export function createCameraRig(env, canvas, { bounds, margin = 1500 }) {
  const { scene, camera, sun, sunDir } = env;
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = false;
  controls.zoomToCursor = true;
  controls.minDistance = 80;
  controls.maxDistance = 15000;
  controls.minPolarAngle = 0.05;
  // The quay close-up sits about 1.529 rad from vertical; a lower limit would lift it off the quay.
  controls.maxPolarAngle = MAX_POLAR_ANGLE;
  controls.rotateSpeed = 0.6;
  controls.panSpeed = 1.2;
  controls.keyPanSpeed = 40;
  controls.mouseButtons = {
    LEFT: THREE.MOUSE.ROTATE,
    MIDDLE: THREE.MOUSE.DOLLY,
    RIGHT: THREE.MOUSE.PAN,
  };
  controls.listenToKeyEvents(window);

  let lastShadow = -1;
  function followSun() {
    sun.target.position.copy(controls.target);
    sun.position.copy(controls.target).addScaledVector(sunDir, 6000);
    const distance = camera.position.distanceTo(controls.target);
    scene.fog.density = fogDensity(distance);
    const half = shadowHalfSize(distance);
    if (Math.abs(half - lastShadow) > 25) {
      Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half });
      sun.shadow.camera.updateProjectionMatrix();
      lastShadow = half;
    }
  }

  function constrain() {
    const before = controls.target.clone();
    clampTarget(controls.target, bounds, margin);
    camera.position.add(controls.target.clone().sub(before));
    if (camera.position.y < MIN_CAMERA_Y) camera.position.y = MIN_CAMERA_Y;
    controls.maxPolarAngle = maxPolarAngleForDistance(camera.position.distanceTo(controls.target));
  }

  return {
    controls,
    setPose(pos, lookAt) {
      camera.position.set(...pos);
      controls.target.set(...lookAt);
      controls.maxPolarAngle = maxPolarAngleForDistance(camera.position.distanceTo(controls.target));
      controls.update();
      constrain();
      camera.updateMatrixWorld();
      followSun();
    },
    update() {
      controls.update();
      constrain();
      followSun();
    },
    dispose() {
      controls.dispose();
    },
  };
}
