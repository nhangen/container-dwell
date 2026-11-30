import { createHarborScene } from './scene/index.js';
import { assignBerths, computeBerthStatus } from './scene/dailyState.js';
import { createOverlay } from './ui/overlay.js';

const DESIGN_W = 1440;
const DESIGN_H = 900;
const VIDEO_SOURCES = {
  harbor: { src: '/video/la-harbor.mp4', poster: '/video/la-h5.jpg' },
  quay: { src: '/video/la-quay.mp4', poster: '/video/la-h5quay.jpg' },
};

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

  const res = await fetch('/data/replay.json');
  const replayData = await res.json();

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

  function activateVideoFallback(reason) {
    if (state.useFallbackVideo) return;
    state.useFallbackVideo = true;
    console.warn('Switching to video fallback:', reason);
    canvas.style.display = 'none';
    const media = VIDEO_SOURCES[state.view] || VIDEO_SOURCES.harbor;
    videoEl.src = media.src;
    videoEl.poster = media.poster;
    videoEl.style.display = 'block';
    videoEl.play().catch(() => {});
    if (sceneApi) {
      sceneApi.dispose();
      sceneApi = null;
    }
    refreshTags();
  }

  function getBerthStatus() {
    const day = replayData.days[state.dayIndex];
    const pred = day.preds[state.selectedModel];
    return computeBerthStatus(currentArrival, pred);
  }

  function refreshTags() {
    const { rank, expected } = getBerthStatus();
    const berthPositions = sceneApi ? sceneApi.projectBerths() : null;
    overlay.updateTags({ view: state.view, berthPositions, rank, expected });
  }

  function applyDay(newIndex, instant = false) {
    state.dayIndex = ((newIndex % replayData.totalDays) + replayData.totalDays) % replayData.totalDays;
    dayAccum = 0;
    const day = replayData.days[state.dayIndex];
    currentArrival = assignBerths(state.dayIndex, day.actual);
    const { dockedSet } = getBerthStatus();
    if (sceneApi) {
      sceneApi.setDay(dockedSet, simTime, instant);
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
    onSelectView(view) {
      state.view = view;
      if (sceneApi) {
        sceneApi.setView(view);
      } else if (state.useFallbackVideo) {
        const media = VIDEO_SOURCES[view] || VIDEO_SOURCES.harbor;
        videoEl.src = media.src;
        videoEl.poster = media.poster;
        videoEl.play().catch(() => {});
      }
      overlay.updatePanels(state);
      refreshTags();
    },
    onSelectDay(dayIndex) {
      applyDay(dayIndex, true);
    },
  });

  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.key === '1') {
      state.view = 'harbor';
      if (sceneApi) sceneApi.setView('harbor');
      overlay.updatePanels(state);
      refreshTags();
    } else if (e.key === '2') {
      state.view = 'quay';
      if (sceneApi) sceneApi.setView('quay');
      overlay.updatePanels(state);
      refreshTags();
    }
  });

  // Render initial UI immediately
  overlay.updatePanels(state);
  refreshTags();

  // Initialize WebGL2 3D scene
  try {
    sceneApi = await createHarborScene(canvas, {
      width: DESIGN_W,
      height: DESIGN_H,
      initialView: state.view,
    });
  } catch (err) {
    console.error('WebGL2 scene init failed:', err);
    sceneApi = null;
  }

  if (!sceneApi) {
    activateVideoFallback('WebGL2 unavailable');
  } else {
    const { dockedSet } = getBerthStatus();
    sceneApi.setDay(dockedSet, 0, true);
    refreshTags();
  }

  // Main animation loop with FPS monitor for < 20 fps over 3 seconds fallback
  let lastTs = performance.now();
  let lowFpsSec = 0;

  function tick(now) {
    requestAnimationFrame(tick);
    const rawDt = Math.min(0.1, (now - lastTs) / 1000);
    lastTs = now;

    if (sceneApi && !document.hidden && rawDt > 0) {
      const fps = 1 / rawDt;
      if (fps < 20) {
        lowFpsSec += rawDt;
        if (lowFpsSec >= 3.0) {
          activateVideoFallback('FPS stayed under 20 fps for 3s');
        }
      } else {
        lowFpsSec = 0;
      }
    }

    if (state.speed > 0) {
      // Scale motion speed and advance replay days at 1, 3, or 10 days/sec
      const motionScale = state.speed === 1 ? 1 : state.speed === 3 ? 1.5 : 2.5;
      simTime += rawDt * motionScale;
      dayAccum += rawDt * state.speed;
      if (dayAccum >= 1) {
        const steps = Math.floor(dayAccum);
        dayAccum -= steps;
        applyDay(state.dayIndex + steps, false);
      }
    }

    if (sceneApi) {
      sceneApi.renderFrame(simTime);
      refreshTags();
    }
  }

  requestAnimationFrame(tick);
}

init();
