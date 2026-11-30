import * as THREE from 'three';
import { createRng } from './rng.js';
import { createEnvironment, setCameraView, addLampGlows } from './environment.js';
import { buildHarbor, QUAY } from './harbor.js';
import { buildTerminals, v3 } from './terminals.js';
import { buildYardContainers, NAMES40, NAMES20 } from './yard.js';
import { createDockedShips, applyDayShips, updateShipTransitions } from './ships.js';
import { buildCraneWorkers, setCranesDocked } from './cranes.js';
import { buildTraffic, buildRtgs } from './traffic.js';
import { createMotionUpdater } from './motion.js';
import { loadGLB, avgColor, loadGLBScene } from './glb.js';
import * as PM from './models.js';

export async function createHarborScene(canvas, { width = 1440, height = 900, initialView = 'harbor' } = {}) {
  const env = createEnvironment(canvas, width, height);
  if (!env) {
    return null; // WebGL2 unavailable
  }

  const { renderer, scene, camera, waterMat, std, add } = env;
  try {
    const rnd = createRng(7);
    const M = PM.mats();
    M.hull.side = THREE.DoubleSide;
    M.glass.emissiveIntensity = 0.9;

    const lampM = new THREE.MeshBasicMaterial({ color: '#fff0c8', toneMapped: false });
    const lamps = [];

    buildHarbor(scene, std, add, rnd, lamps);
    const { berthSlots, termDefs, yardStacks, blocks, cranes } = buildTerminals(
      scene,
      M,
      std,
      add,
      rnd,
      lamps,
      lampM,
    );
    const { movers, crafts } = buildTraffic(scene, M, std, add, rnd);
    const rtgs = buildRtgs(scene, blocks, v3, std, add, rnd);

    // Set initial camera before yard/lamp distance sorting
    setCameraView(env, initialView);

    const PLACE = [
      ['aberfan', -320, -8, 3420, Math.PI / 2 - 0.08],
      ['carola', -128, -1.6, 1900, 0.15],
      ['harbour-crane', -215, QUAY, 1700, 0],
      ['ship-crane', -215, QUAY, 1600, Math.PI],
    ];

    const packs = {};
    await Promise.all([
      ...PLACE.map(async ([n, x, y, z, ry]) => {
        const g = await loadGLBScene(`${import.meta.env.BASE_URL}models/sliced/${n}.glb`);
        g.position.set(x, y, z);
        g.rotation.y = ry;
        scene.add(g);
      }),
      ...[...NAMES40, ...NAMES20].map(async (n) => {
        const p = (await loadGLB(`${import.meta.env.BASE_URL}models/glb/${n}.glb`))[0];
        p.tint = avgColor(p.material.map);
        packs[n] = p;
      }),
    ]);

    buildYardContainers(scene, yardStacks, packs, camera, rnd);
    const shipMgr = createDockedShips(scene, berthSlots, M, rnd);
    const workers = buildCraneWorkers(cranes, shipMgr.allDeckStacks, packs, M, std, add, rnd);
    addLampGlows(scene, lamps, lampM, camera);

    const updateMotion = createMotionUpdater({
      workers,
      rtgs,
      movers,
      crafts,
      waterMat,
      v3,
      QUAY,
    });

    updateMotion(0);
    renderer.render(scene, camera);

    const projVec = new THREE.Vector3();

    return {
      termDefs,
      setView(view) {
        setCameraView(env, view);
      },
      setDay(dockedSet, simTime, instant = false) {
        applyDayShips(shipMgr, dockedSet, simTime, instant);
        setCranesDocked(cranes, dockedSet);
      },
      renderFrame(simTime) {
        updateMotion(simTime);
        updateShipTransitions(shipMgr, simTime);
        renderer.render(scene, camera);
      },
      projectBerths() {
        return berthSlots.map((slot) => {
          projVec.copy(slot.anchorPt).project(camera);
          return [
            Math.round(((projVec.x + 1) / 2) * width),
            Math.round(((1 - projVec.y) / 2) * height),
            projVec.z < 1 ? 1 : 0,
          ];
        });
      },
      dispose() {
        renderer.dispose();
      },
    };
  } catch (err) {
    renderer.dispose();
    throw err;
  }
}
