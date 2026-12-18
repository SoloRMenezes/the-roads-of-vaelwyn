// World time. A full cycle lasts 40 real minutes, with 20 minutes of daylight.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynDayNight = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const DAY_SECONDS = 1200, CYCLE_SECONDS = DAY_SECONDS * 2;
  const wrap = t => ((t % CYCLE_SECONDS) + CYCLE_SECONDS) % CYCLE_SECONDS;
  const smooth = (a, b, x) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  class Clock {
    constructor() { this.seconds = DAY_SECONDS / 2; this.paused = false; this.rate = 1; }
    advance(dt) { if (!this.paused && Number.isFinite(dt) && dt > 0) this.seconds = wrap(this.seconds + dt * this.rate); }
    setHour(hour) {
      if (Number.isFinite(hour)) this.seconds = wrap((hour - 6) / 24 * CYCLE_SECONDS);
    }
    get hour() { return (this.seconds / CYCLE_SECONDS * 24 + 6) % 24; }
    sample() {
      const a = this.seconds / CYCLE_SECONDS * Math.PI * 2;
      const x = Math.cos(a) * 0.92, y = Math.sin(a) * 0.78;
      const z = Math.cos(a) * 0.38 + Math.sin(a) * 0.35;
      const l = Math.hypot(x, y, z);
      return { x: x / l, y: y / l, z: z / l,
        daylight: smooth(-0.09, 0.23, y), moonlight: 1 - smooth(-0.23, 0.09, y) };
    }
  }
  return { Clock, DAY_SECONDS, CYCLE_SECONDS, smooth };
});
