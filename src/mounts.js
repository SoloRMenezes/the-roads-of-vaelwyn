/* Engine-free ride handling data shared by the runtime and tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VaelwynMounts = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const RIDES = Object.freeze({
    horse: Object.freeze({
      walk: 1.55, sprint: 1.7, radius: 0.62,
      riderY: 1.22, eye: 0.58, jump: true, horseZ: 0, cartZ: null
    }),
    carriage: Object.freeze({
      walk: 1.18, sprint: 1.1, radius: 0.78,
      riderY: 0.82, eye: 0.34, jump: false, horseZ: 2.25, cartZ: -0.75
    })
  });

  function get(type) { return RIDES[type] || null; }
  function typeForInput(shiftKey) { return shiftKey ? 'carriage' : 'horse'; }
  function speed(base, type, sprinting) {
    const ride = get(type);
    return base * (ride ? ride[sprinting ? 'sprint' : 'walk'] : 1);
  }

  return { RIDES, get, typeForInput, speed };
});
