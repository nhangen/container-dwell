// Only a slow start means the device can't run the scene. A later dip comes from the viewer
// moving the camera, and swapping in the video then would yank the camera away from them.
export function createFpsWatchdog({ minFps = 20, sustainSec = 3, startupSec = 8 } = {}) {
  let elapsed = 0;
  let slowSec = 0;
  let armed = true;
  return {
    check(dt) {
      if (!armed || elapsed >= startupSec) return false;
      elapsed += dt;
      if (1 / dt < minFps) {
        slowSec += dt;
        return slowSec >= sustainSec;
      }
      slowSec = 0;
      return false;
    },
    disarm() {
      armed = false;
    },
  };
}
