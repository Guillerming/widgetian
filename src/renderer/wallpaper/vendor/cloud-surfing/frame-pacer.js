// A deadline-based frame limiter. Unlike a minimum gap, this can distribute 30 frames across
// 75 Hz (alternating two and three refreshes), instead of accidentally limiting the result to 25.
(function (scope) {
  scope.createWidgetianFramePacer = function () {
    let deadline = null;
    let lastFps = null;
    return {
      reset() { deadline = null; lastFps = null; },
      shouldRender(now, fps) {
        if (!fps) { deadline = null; lastFps = null; return true; }
        const interval = 1000 / fps;
        if (deadline === null || lastFps !== fps || now - deadline > interval * 2) deadline = now;
        lastFps = fps;
        if (now + 0.001 < deadline) return false;
        deadline += interval;
        return true;
      },
    };
  };
})(globalThis);
