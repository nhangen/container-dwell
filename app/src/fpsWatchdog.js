// Only a slow start means the device can't run the scene. A later dip comes from the viewer
// moving the camera, and swapping in the video then would yank the camera away from them.
const MAX_SAMPLE_SEC = 1;

export function createFpsWatchdog({ minFps = 20, sustainSec = 3, startupSec = 8 } = {}) {
  let elapsed = 0;
  let slowSec = 0;
  let armed = true;
  let sawLongFrame = false;

  function interrupt() {
    slowSec = 0;
    sawLongFrame = false;
  }

  return {
    check(dt) {
      if (!armed || elapsed >= startupSec) return false;
      // A lone long gap may be system sleep rather than a slow rendered frame.
      if (dt > MAX_SAMPLE_SEC && !sawLongFrame) {
        sawLongFrame = true;
        slowSec = 0;
        return false;
      }
      const sampleSec = Math.min(dt, MAX_SAMPLE_SEC);
      elapsed += sampleSec;
      if (1 / dt < minFps) {
        slowSec += sampleSec;
        return slowSec >= sustainSec;
      }
      interrupt();
      return false;
    },
    interrupt,
    disarm() {
      armed = false;
    },
    reset() {
      armed = true;
      elapsed = 0;
      interrupt();
    },
  };
}
