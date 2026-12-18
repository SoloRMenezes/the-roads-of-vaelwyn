/* Visual flight response. Angles are local to the traveller; physics stays unchanged. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynFlightPose = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function step(pose, input, dt) {
    const p = pose || { pitch: 0, roll: 0, weight: 0 };
    const yaw = (input.yaw || 0) * Math.PI / 180;
    const vx = input.vx || 0, vz = input.vz || 0;
    const forward = -vx * Math.sin(yaw) - vz * Math.cos(yaw);
    const lateral = vx * Math.cos(yaw) - vz * Math.sin(yaw);
    const active = !!input.active;
    const pitch = active ? clamp(forward * 2.7 - (input.vy || 0) * 0.65, -12, 38) : 0;
    const roll = active ? clamp(lateral * 3.2, -28, 28) : 0;
    const k = 1 - Math.exp(-Math.max(0, Math.min(dt || 0, 0.1)) * (active ? 5 : 12));
    p.weight += ((active ? 1 : 0) - p.weight) * k;
    if (p.weight < 0.0001) p.weight = 0;
    p.pitch += (pitch - p.pitch) * k;
    p.roll += (roll - p.roll) * k;
    if (Math.abs(p.pitch) < 0.01) p.pitch = 0;
    if (Math.abs(p.roll) < 0.01) p.roll = 0;
    return p;
  }
  return { step };
});
