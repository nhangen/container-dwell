// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const replayData = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/data/replay.json'), 'utf8'));

describe('main render loop fallback', () => {
  let sceneApi;
  let rafQueue;
  let warnSpy;
  let errorSpy;
  let windowListeners;
  let visibilityListeners;

  beforeEach(() => {
    vi.resetModules();
    rafQueue = [];
    windowListeners = [];
    const addListener = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
      windowListeners.push([type, listener, options]);
      addListener(type, listener, options);
    });

    visibilityListeners = [];
    const addDocumentListener = document.addEventListener.bind(document);
    vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, options) => {
      if (type === 'visibilitychange') visibilityListeners.push([type, listener, options]);
      addDocumentListener(type, listener, options);
    });

    document.body.innerHTML = `
      <div id="design-frame">
        <canvas id="harbor-canvas" width="1440" height="900"></canvas>
        <video id="fallback-video"></video>
      </div>
    `;

    const videoEl = document.getElementById('fallback-video');
    videoEl.play = vi.fn().mockResolvedValue(undefined);

    vi.stubGlobal('requestAnimationFrame', (cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });

    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    sceneApi = {
      setDay: vi.fn(),
      setView: vi.fn(),
      renderFrame: vi.fn(),
      projectBerths: vi.fn(() => null),
      dispose: vi.fn(),
    };

    vi.doMock('../src/data.js', () => ({
      loadReplayData: vi.fn().mockResolvedValue(replayData),
    }));

    vi.doMock('../src/scene/index.js', () => ({
      createHarborScene: vi.fn().mockResolvedValue(sceneApi),
    }));
  });

  afterEach(() => {
    for (const [type, listener, options] of windowListeners) window.removeEventListener(type, listener, options);
    for (const [type, listener, options] of visibilityListeners) document.removeEventListener(type, listener, options);
    vi.doUnmock('../src/ui/overlay.js');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('activates video fallback on the first renderFrame throw and stops rendering', async () => {
    sceneApi.renderFrame.mockImplementation(() => {
      throw new Error('rig update boom');
    });

    await import('../src/main.js');
    await vi.waitFor(() => expect(rafQueue.length).toBeGreaterThan(0));

    const tick = rafQueue.shift();
    expect(() => tick(performance.now() + 16)).not.toThrow();

    const canvas = document.getElementById('harbor-canvas');
    const videoEl = document.getElementById('fallback-video');

    expect(sceneApi.renderFrame).toHaveBeenCalledTimes(1);
    expect(sceneApi.dispose).toHaveBeenCalledTimes(1);
    expect(canvas.style.display).toBe('none');
    expect(videoEl.style.display).toBe('block');
    expect(videoEl.src).toContain('video/la-harbor.mp4');
    expect(videoEl.play).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith('3D scene render failed:', expect.any(Error));
    expect(warnSpy).toHaveBeenCalledWith(
      'Switching to video fallback:',
      expect.stringContaining('rig update boom'),
    );

    // Subsequent frames must not re-enter renderFrame or dispose.
    const nextTick = rafQueue.shift();
    expect(() => nextTick(performance.now() + 32)).not.toThrow();
    expect(sceneApi.renderFrame).toHaveBeenCalledTimes(1);
    expect(sceneApi.dispose).toHaveBeenCalledTimes(1);
  });

  async function startLoop() {
    await import('../src/main.js');
    await vi.waitFor(() => expect(rafQueue.length).toBeGreaterThan(0));
  }

  function runFrames(count, startMs = performance.now()) {
    for (let i = 1; i <= count; i += 1) {
      const tick = rafQueue.shift();
      expect(() => tick(startMs + i * 16)).not.toThrow();
    }
  }

  it('activates video fallback when setDay throws during a day advance', async () => {
    let armed = false;
    sceneApi.setDay.mockImplementation(() => {
      if (armed) throw new Error('setDay boom');
    });

    await startLoop();
    armed = true;
    runFrames(120);

    expect(sceneApi.dispose).toHaveBeenCalledTimes(1);
    expect(document.getElementById('fallback-video').style.display).toBe('block');
    expect(warnSpy).toHaveBeenCalledWith('Switching to video fallback:', expect.stringContaining('setDay boom'));
  });

  it('stops rendering even when dispose throws during fallback', async () => {
    sceneApi.renderFrame.mockImplementation(() => {
      throw new Error('render boom');
    });
    sceneApi.dispose.mockImplementation(() => {
      throw new Error('dispose boom');
    });

    await startLoop();
    runFrames(5);

    expect(sceneApi.renderFrame).toHaveBeenCalledTimes(1);
    expect(sceneApi.dispose).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith('3D scene dispose failed:', expect.any(Error));
  });

  it('activates video fallback when projectBerths throws after a successful render', async () => {
    let armed = false;
    sceneApi.renderFrame.mockImplementation(() => {
      armed = true;
    });
    sceneApi.projectBerths.mockImplementation(() => {
      if (armed) throw new Error('project boom');
      return null;
    });

    await startLoop();
    runFrames(3);

    expect(sceneApi.dispose).toHaveBeenCalledTimes(1);
    expect(sceneApi.renderFrame).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith('Switching to video fallback:', expect.stringContaining('project boom'));
  });

  it('activates video fallback when renderFrame throws a non-Error value', async () => {
    sceneApi.renderFrame.mockImplementation(() => {
      throw null;
    });

    await startLoop();
    runFrames(2);

    expect(sceneApi.dispose).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith('Switching to video fallback:', '3D scene render failed: null');
  });

  it('activates video fallback when the initial setDay throws during init', async () => {
    sceneApi.setDay.mockImplementation(() => {
      throw new Error('init setDay boom');
    });

    await startLoop();

    expect(sceneApi.dispose).toHaveBeenCalledTimes(1);
    expect(document.getElementById('fallback-video').style.display).toBe('block');
    expect(document.querySelector('[role=alert]')).toBeNull();
    expect(warnSpy).toHaveBeenCalledWith('Switching to video fallback:', expect.stringContaining('init setDay boom'));
  });

  it('activates video fallback on the selected view when setView throws', async () => {
    sceneApi.setView.mockImplementation(() => {
      throw new Error('setView boom');
    });

    await startLoop();
    expect(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '2' }))).not.toThrow();

    expect(sceneApi.dispose).toHaveBeenCalledTimes(1);
    expect(document.getElementById('fallback-video').src).toContain('video/la-quay.mp4');
    expect(warnSpy).toHaveBeenCalledWith('Switching to video fallback:', expect.stringContaining('setView boom'));
  });

  it('stops rendering even when starting the fallback video throws', async () => {
    document.getElementById('fallback-video').play = vi.fn(() => {
      throw new Error('play boom');
    });
    sceneApi.renderFrame.mockImplementation(() => {
      throw new Error('render boom');
    });

    await startLoop();
    for (let i = 1; i <= 3; i += 1) {
      const tick = rafQueue.shift();
      try {
        tick(performance.now() + i * 16);
      } catch {
        // The play failure itself may escape; what matters is that rendering stops.
      }
    }

    expect(sceneApi.renderFrame).toHaveBeenCalledTimes(1);
    expect(sceneApi.dispose).toHaveBeenCalledTimes(1);
  });

  it('does not tear down the 3D scene for an overlay error', async () => {
    let armed = false;
    vi.doMock('../src/ui/overlay.js', async (importOriginal) => {
      const mod = await importOriginal();
      return {
        ...mod,
        createOverlay: (...args) => {
          const overlay = mod.createOverlay(...args);
          const realUpdateTags = overlay.updateTags;
          overlay.updateTags = (opts) => {
            if (armed) throw new Error('overlay boom');
            return realUpdateTags(opts);
          };
          return overlay;
        },
      };
    });

    await startLoop();
    armed = true;
    const tick = rafQueue.shift();
    try {
      tick(performance.now() + 16);
    } catch {
      // Overlay errors are not routed to the scene fallback; whether they escape tick is not the contract.
    }

    expect(sceneApi.dispose).not.toHaveBeenCalled();
    expect(document.getElementById('fallback-video').style.display).not.toBe('block');
  });

  it('shows the repository link in the demo credits', async () => {
    await startLoop();
    const link = document.querySelector('a[href="https://github.com/nhangen/container-dwell"]');
    expect(link?.textContent).toBe('github.com/nhangen/container-dwell');
  });

  it('shows Return to 3D immediately when rendering fails during paused playback', async () => {
    await startLoop();
    document.querySelector('[data-speed="0"]').click();
    sceneApi.renderFrame.mockImplementationOnce(() => { throw new Error('render boom'); });
    runFrames(1);

    expect(document.getElementById('fallback-video').style.display).toBe('block');
    expect(document.getElementById('retry-3d-btn').style.display).not.toBe('none');
  });

  it('starts only one scene retry and applies the latest view when it finishes', async () => {
    sceneApi.renderFrame.mockImplementationOnce(() => { throw new Error('render boom'); });
    await startLoop();
    runFrames(24);
    const { createHarborScene } = await import('../src/scene/index.js');
    let resolveRetry;
    createHarborScene.mockImplementationOnce(() => new Promise((resolve) => { resolveRetry = resolve; }));
    const button = document.getElementById('retry-3d-btn');
    button.click();
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(createHarborScene).toHaveBeenCalledTimes(2);
    expect(button.disabled).toBe(true);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: '2' }));
    resolveRetry(sceneApi);
    await vi.waitFor(() => expect(button.style.display).toBe('none'));
    expect(sceneApi.setView).toHaveBeenLastCalledWith('quay');
  });

  it('keeps video playing and lets the visitor retry when scene loading fails', async () => {
    sceneApi.renderFrame.mockImplementationOnce(() => { throw new Error('render boom'); });
    await startLoop();
    runFrames(24);
    const { createHarborScene } = await import('../src/scene/index.js');
    createHarborScene.mockRejectedValueOnce(new Error('asset unavailable'));
    const button = document.getElementById('retry-3d-btn');
    button.click();
    await vi.waitFor(() => expect(errorSpy).toHaveBeenCalledWith('3D scene init failed:', expect.any(Error)));

    expect(document.getElementById('fallback-video').style.display).toBe('block');
    expect(button.style.display).not.toBe('none');
    expect(button.disabled).toBe(false);
    button.click();
    await vi.waitFor(() => expect(document.getElementById('fallback-video').style.display).toBe('none'));
  });

  it('gives a restored scene a fresh slow-frame window', async () => {
    await startLoop();
    let timestamp = performance.now();
    const frame = () => rafQueue.shift()(timestamp += 84);
    for (let i = 0; i < 40; i++) frame();
    const video = document.getElementById('fallback-video');
    expect(video.style.display).toBe('block');

    document.getElementById('retry-3d-btn').click();
    await vi.waitFor(() => expect(video.style.display).toBe('none'));
    frame();
    expect(video.style.display).toBe('none');

    for (let i = 0; i < 40; i++) frame();
    expect(video.style.display).toBe('block');
  });

  it('falls back on sustained slow frames even when a foreground frame takes over one second', async () => {
    await startLoop();
    let timestamp = performance.now();
    for (let i = 0; i < 4; i++) rafQueue.shift()(timestamp += 1100);

    expect(document.getElementById('fallback-video').style.display).toBe('block');
  });

  it('does not confuse a single long gap after slow frames with sustained slowness', async () => {
    await startLoop();
    let timestamp = performance.now();
    const frame = (milliseconds) => rafQueue.shift()(timestamp += milliseconds);
    for (let i = 0; i < 25; i++) frame(84);
    frame(30_000);

    const video = document.getElementById('fallback-video');
    expect(video.style.display).not.toBe('block');
    for (let i = 0; i < 12; i++) frame(84);
    expect(video.style.display).not.toBe('block');
    for (let i = 0; i < 30; i++) frame(84);
    expect(video.style.display).toBe('block');
  });

  it('counts sustained slowness across a mix of shorter and longer frames', async () => {
    await startLoop();
    let timestamp = performance.now();
    for (const gap of [1100, 800, 1100, 800, 1100]) rafQueue.shift()(timestamp += gap);

    expect(document.getElementById('fallback-video').style.display).toBe('block');
  });

  it('does not count time between hidden and visible frames as continuous startup slowness', async () => {
    await startLoop();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    let timestamp = performance.now();
    const frame = (milliseconds) => rafQueue.shift()(timestamp += milliseconds);
    for (let i = 0; i < 30; i++) frame(84);
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    frame(800);

    const video = document.getElementById('fallback-video');
    expect(video.style.display).not.toBe('block');
    for (let i = 0; i < 12; i++) frame(84);
    expect(video.style.display).not.toBe('block');
    for (let i = 0; i < 30; i++) frame(84);
    expect(video.style.display).toBe('block');
  });
});
