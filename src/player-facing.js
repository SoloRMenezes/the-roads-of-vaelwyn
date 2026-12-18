(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynPlayerFacing = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  // Yaw uses the camera convention: zero looks down -Z.
  function step(current, input, dt) {
    const cameraYaw = input.yaw || 0;
    if (current == null || !input.followMovement) return cameraYaw;
    const vx = input.vx || 0, vz = input.vz || 0;
    if (Math.hypot(vx, vz) < 0.3) return current;
    const target = Math.atan2(-vx, -vz) * 180 / Math.PI;
    const delta = ((target - current + 540) % 360 + 360) % 360 - 180;
    return current + delta * (1 - Math.exp(-14 * Math.max(0, Math.min(dt || 0, 0.1))));
  }
  return { step };
});
