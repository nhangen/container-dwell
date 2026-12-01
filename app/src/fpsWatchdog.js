// Only a slow start means the device can't run the scene. A later dip comes from the viewer
// zooming out to the whole port, and swapping in the video then would yank away their camera.
export function createFpsWatchdog({ minFps = 20, sustainSec = 3, startupSec = 8 } = {}) {
  let elapsed = 0;
  let slowSec = 0;
  return function check(dt) {
    if (elapsed >= startupSec) return false;
    elapsed += dt;
    if (1 / dt < minFps) {
      slowSec += dt;
      return slowSec >= sustainSec;
    }
    slowSec = 0;
    return false;
  };
}
