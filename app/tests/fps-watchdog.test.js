import { describe, expect, it } from 'vitest';
import { createFpsWatchdog } from '../src/fpsWatchdog.js';

function feed(watchdog, seconds, fps) {
  const dt = 1 / fps;
  let tripped = false;
  for (let i = 0; i < Math.round(seconds * fps); i++) tripped = watchdog.check(dt) || tripped;
  return tripped;
}

describe('fps watchdog', () => {
  it('trips when a slow start stays under 20 fps for 3 s', () => {
    expect(feed(createFpsWatchdog(), 3.2, 12)).toBe(true);
  });

  it('does not trip on a dip shorter than 3 s', () => {
    const watchdog = createFpsWatchdog();
    expect(feed(watchdog, 2.5, 12)).toBe(false);
    expect(feed(watchdog, 1, 60)).toBe(false);
    expect(feed(watchdog, 2.5, 12)).toBe(false);
  });

  it('ignores a slowdown after the startup window, such as zooming out to the whole port', () => {
    const watchdog = createFpsWatchdog();
    expect(feed(watchdog, 10, 60)).toBe(false);
    expect(feed(watchdog, 8, 12)).toBe(false);
  });

  it('still falls back when a slowdown starts 2 s into the window', () => {
    const watchdog = createFpsWatchdog();
    expect(feed(watchdog, 2, 60)).toBe(false);
    expect(feed(watchdog, 3.2, 12)).toBe(true);
  });

  it('keeps the scene when a slowdown starts too late in the window to last 3 s', () => {
    const watchdog = createFpsWatchdog();
    expect(feed(watchdog, 6, 60)).toBe(false);
    expect(feed(watchdog, 10, 12)).toBe(false);
  });

  it('stops checking once the viewer moves the camera, even inside the startup window', () => {
    const watchdog = createFpsWatchdog();
    expect(feed(watchdog, 1, 60)).toBe(false);
    watchdog.disarm();
    expect(feed(watchdog, 5, 12)).toBe(false);
  });

  it('resets the slow streak after a suspended frame gap instead of counting it', () => {
    const watchdog = createFpsWatchdog();
    expect(feed(watchdog, 2.5, 12)).toBe(false);
    expect(watchdog.check(5)).toBe(false);
    // without the reset this 0.6 s would complete the carried-over 3 s streak
    expect(feed(watchdog, 0.6, 12)).toBe(false);
    expect(feed(watchdog, 2.6, 12)).toBe(true);
  });
});
