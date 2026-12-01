import { createHarborScene } from './scene/index.js';
import { assignBerths, computeBerthStatus } from './scene/dailyState.js';
import { createOverlay } from './ui/overlay.js';
import { loadReplayData } from './data.js';
import { createFpsWatchdog } from './fpsWatchdog.js';

const BASE = import.meta.env.BASE_URL;
const DESIGN_W = 1440;
const DESIGN_H = 900;
const VIDEO_SOURCES = {
  harbor: { src: `${BASE}video/la-harbor.mp4`, poster: `${BASE}video/la-h5.jpg` },
  quay: { src: `${BASE}video/la-quay.mp4`, poster: `${BASE}video/la-h5quay.jpg` },
};

function describeError(err) {
  return (err instanceof Error && err.message) || String(err);
}

function updateDesignScale(frameEl) {
  const scale = Math.min(window.innerWidth / DESIGN_W, window.innerHeight / DESIGN_H);
  frameEl.style.transform = `translate(-50%, -50%) scale(${scale})`;
}

async function init() {
  const frameEl = document.getElementById('design-frame');
  const canvas = document.getElementById('harbor-canvas');
  const videoEl = document.getElementById('fallback-video');

  updateDesignScale(frameEl);
  window.addEventListener('resize', () => updateDesignScale(frameEl));

  const replayData = await loadReplayData(`${BASE}data/replay.json`);

  // Start near the end of the 2026 test window (or day 111 = Nov 20, 2026, matching the design).
  const initialDay = Math.min(111, replayData.totalDays - 1);
  const state = {
    dayIndex: initialDay,
    selectedModel: replayData.models[0]?.id || 'RidgeCV',
    speed: 3, // 3X (3 days per second)
    view: 'harbor',
    useFallbackVideo: false,
  };

  let sceneApi = null;
  let simTime = 0;
  let dayAccum = 0;
  let currentArrival = assignBerths(state.dayIndex, replayData.days[state.dayIndex].actual);

  videoEl.addEventListener('error', () => {
    console.error('Fallback video failed to load:', videoEl.currentSrc || videoEl.src);
  });

  function playVideo() {
    videoEl.play().catch((err) => {
      if (err.name !== 'AbortError') console.warn('Fallback video did not start:', err);
    });
  }

  function activateVideoFallback(reason) {
    if (state.useFallbackVideo) return;
    state.useFallbackVideo = true;
    const api = sceneApi;
    sceneApi = null;
    if (api) {
      try {
        api.dispose();
      } catch (err) {
        console.error('3D scene dispose failed:', err);
      }
    }
    console.warn('Switching to video fallback:', reason);
    canvas.style.display = 'none';
    const media = VIDEO_SOURCES[state.view] || VIDEO_SOURCES.harbor;
    videoEl.src = media.src;
    videoEl.poster = media.poster;
    videoEl.style.display = 'block';
    playVideo();
    overlay.updatePanels(state);
    refreshTags();
  }

  function failScene(stage, err) {
    console.error(`3D scene ${stage} failed:`, err);
    activateVideoFallback(`3D scene ${stage} failed: ${describeError(err)}`);
  }

  function getBerthStatus() {
    const day = replayData.days[state.dayIndex];
    const pred = day.preds[state.selectedModel];
    return computeBerthStatus(currentArrival, pred);
  }

  function refreshTags() {
    const { rank, expected } = getBerthStatus();
    let berthPositions = null;
    if (sceneApi) {
      try {
        berthPositions = sceneApi.projectBerths();
      } catch (err) {
        failScene('projection', err);
      }
    }
    overlay.updateTags({ view: state.view, berthPositions, rank, expected });
  }

  function applyDay(newIndex, instant = false) {
    state.dayIndex = ((newIndex % replayData.totalDays) + replayData.totalDays) % replayData.totalDays;
    dayAccum = 0;
    const day = replayData.days[state.dayIndex];
    currentArrival = assignBerths(state.dayIndex, day.actual);
    const { dockedSet } = getBerthStatus();
    if (sceneApi) {
      try {
        sceneApi.setDay(dockedSet, simTime, instant);
      } catch (err) {
        failScene('setDay', err);
      }
    }
    overlay.updatePanels(state);
    refreshTags();
  }

  function selectView(view) {
    state.view = view;
    if (sceneApi) {
      try {
        sceneApi.setView(view);
      } catch (err) {
        failScene('setView', err);
      }
    } else if (state.useFallbackVideo) {
      const media = VIDEO_SOURCES[view] || VIDEO_SOURCES.harbor;
      videoEl.src = media.src;
      videoEl.poster = media.poster;
      playVideo();
    }
    overlay.updatePanels(state);
    refreshTags();
  }

  const overlay = createOverlay(frameEl, {
    replayData,
    onSelectModel(modelId) {
      state.selectedModel = modelId;
      overlay.updatePanels(state);
      refreshTags();
    },
    onSelectSpeed(speed) {
      state.speed = speed;
      overlay.updatePanels(state);
    },
    onSelectView: selectView,
    onSelectDay(dayIndex) {
      applyDay(dayIndex, true);
    },
    onRetryScene() {
      startScene();
    },
  });

  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.key === '1') selectView('harbor');
    else if (e.key === '2') selectView('quay');
  });

  overlay.updatePanels(state);
  refreshTags();

  let retryPending = false;

  async function startScene() {
    if (retryPending) return false;
    retryPending = true;
    const retryBtn = document.getElementById('retry-3d-btn');
    if (retryBtn) retryBtn.disabled = true;
    let api = null;
    try {
      api = await createHarborScene(canvas, {
        width: DESIGN_W,
        height: DESIGN_H,
        initialView: state.view,
      });
    } catch (err) {
      console.error('3D scene init failed:', err);
      api = null;
      if (!state.useFallbackVideo) {
        activateVideoFallback(`3D scene init failed: ${describeError(err)}`);
      }
    }
    retryPending = false;
    if (retryBtn) retryBtn.disabled = false;
    if (!api) return false;
    sceneApi = api;
    canvas.style.display = '';
    videoEl.style.display = 'none';
    videoEl.removeAttribute('src');
    videoEl.load();
    state.useFallbackVideo = false;
    slowStart.reset();
    const { dockedSet } = getBerthStatus();
    try {
      sceneApi.setDay(dockedSet, simTime, true);
      sceneApi.setView(state.view);
    } catch (err) {
      failScene('setDay', err);
    }
    overlay.updatePanels(state);
    refreshTags();
    return true;
  }

  const slowStart = createFpsWatchdog();
  canvas.addEventListener('pointerdown', slowStart.disarm);
  canvas.addEventListener('wheel', slowStart.disarm, { passive: true });

  if (!(await startScene())) {
    activateVideoFallback('WebGL2 unavailable');
  }

  let lastTs = performance.now();
  let visibilityChanged = false;
  document.addEventListener('visibilitychange', () => {
    visibilityChanged = true;
    slowStart.interrupt();
  });

  function tick(now) {
    requestAnimationFrame(tick);
    const realDt = (now - lastTs) / 1000;
    const rawDt = Math.min(0.1, realDt);
    lastTs = now;

    if (visibilityChanged) {
      visibilityChanged = false;
    } else if (sceneApi && !document.hidden && realDt > 0 && slowStart.check(realDt)) {
      activateVideoFallback('low frame rate during startup');
    }

    if (state.speed > 0) {
      const motionScale = state.speed === 1 ? 1 : state.speed === 3 ? 1.5 : 2.5;
      simTime += rawDt * motionScale;
      dayAccum += rawDt * state.speed;
      if (dayAccum >= 1) {
        const steps = Math.floor(dayAccum);
        const remainder = dayAccum - steps;
        applyDay(state.dayIndex + steps, false);
        dayAccum = remainder;
      }
    }

    if (sceneApi) {
      try {
        sceneApi.renderFrame(simTime);
      } catch (err) {
        failScene('render', err);
      }
      refreshTags();
    }
  }

  requestAnimationFrame(tick);
}

function showFatal(message) {
  const frameEl = document.getElementById('design-frame');
  const box = document.createElement('div');
  box.setAttribute('role', 'alert');
  box.style.cssText =
    'position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 40px; text-align: center; color: #f5f8fb; font: 600 22px "Saira Condensed", sans-serif; background: #05070a;';
  box.textContent = message;
  frameEl.appendChild(box);
}

init().catch((err) => {
  console.error('Berth Watch failed to start:', err);
  showFatal(`Berth Watch could not start: ${describeError(err)}`);
});
