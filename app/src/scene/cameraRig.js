import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export const MIN_CAMERA_Y = 12;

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
    center: [median(xs), 0, median(zs)],
    bounds: { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) },
  };
}

export function clampTarget(target, bounds, margin) {
  target.x = THREE.MathUtils.clamp(target.x, bounds.minX - margin, bounds.maxX + margin);
  target.z = THREE.MathUtils.clamp(target.z, bounds.minZ - margin, bounds.maxZ + margin);
  target.y = 0;
  return target;
}

export function shadowHalfSize(distance) {
  return THREE.MathUtils.clamp(distance * 0.9, 500, 3400);
}

export function createCameraRig(env, canvas, { bounds, margin = 1500 }) {
  const { camera, sun, sunDir } = env;
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = false;
  controls.zoomToCursor = true;
  controls.minDistance = 80;
  // Past about 5500 m the FogExp2 density in environment.js hides more than half the harbor.
  controls.maxDistance = 5500;
  controls.minPolarAngle = 0.05;
  // The quay close-up sits about 1.526 rad from vertical; a lower limit would lift it off the quay.
  controls.maxPolarAngle = 1.53;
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
    const half = shadowHalfSize(camera.position.distanceTo(controls.target));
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
  }

  return {
    controls,
    setPose(pos, lookAt) {
      camera.position.set(...pos);
      controls.target.set(...lookAt);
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
      controls.stopListenToKeyEvents();
      controls.dispose();
    },
  };
}
