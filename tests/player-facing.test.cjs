'use strict';
const assert = require('node:assert/strict');
const { step } = require('../src/player-facing.js');
const run = (vx, vz, yaw = 0, start = yaw) => {
  let a = start;
  for (let i = 0; i < 90; i++) a = step(a, { vx, vz, yaw, followMovement: true }, 1 / 60);
  return a;
};
const distance = (a, b) => Math.abs(((a - b + 540) % 360 + 360) % 360 - 180);
for (const [x, z, yaw] of [[0,-1,0],[1,0,-90],[-1,0,90],[0,1,180],[1,-1,-45],[-1,1,135]])
  assert.ok(distance(run(x,z), yaw) < 0.01, 'travel direction ' + [x,z]);
assert.equal(step(42, { yaw: 90, vx: 0.01, followMovement: true }, 1/60), 42);
assert.equal(step(42, { yaw: 90, vx: 1, followMovement: false }, 1/60), 90);
assert.equal(step(null, { yaw: 90, followMovement: true }, 1/60), 90);
assert.ok(step(179, { vx: 0.01745, vz: 0.9998, followMovement: true }, 1/60) > 179);
console.log('PASS player facing, idle, aim and shortest turns');
