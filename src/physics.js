/*
 * Vaelwyn movement + collision.
 * Kinematic capsule against the generated heightfield plus per-object colliders.
 * No PlayCanvas types in here: the browser controller feeds it input, tests call it directly.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynPhysics = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  function collidersFor(world) {
    const out = [];
    for (const o of world.objects) {
      if (o.kind === 'building') {
        out.push({
          type: 'box', id: o.id, x: o.x, z: o.z, yaw: ((o.rotation || 0) * Math.PI) / 180,
          halfW: (o.width || 4.4) / 2 + 0.12, halfD: (o.depth || 4.2) / 2 + 0.12,
          base: o.y, top: o.y + 6.4 * (o.storeys || 1)
        });
      } else if (o.kind === 'tree') {
        const r = 0.42 * (o.scale || 1);
        out.push({ type: 'cylinder', id: o.id, x: o.x, z: o.z, radius: r, base: o.y, top: o.y + 6 * (o.scale || 1) });
      } else if (o.kind === 'rock') {
        const r = 0.75 * (o.scale || 1);
        out.push({ type: 'cylinder', id: o.id, x: o.x, z: o.z, radius: r, base: o.y - 0.2, top: o.y + 1.1 * (o.scale || 1) });
      } else if (o.kind === 'prop' && o.asset === 'well') {
        out.push({ type: 'cylinder', id: o.id, x: o.x, z: o.z, radius: 1.45, base: o.y, top: o.y + 3.05 });
      } else if (o.kind === 'prop' && o.asset === 'lamp') {
        out.push({ type: 'cylinder', id: o.id, x: o.x, z: o.z, radius: 0.32, base: o.y, top: o.y + 3.55 });
      } else if (o.kind === 'waypoint') {
        // the standing-stone waypoint at the heart of each settlement
        const sc = o.scale || 1;
        out.push({ type: 'cylinder', id: o.id, x: o.x, z: o.z, radius: 0.85 * sc, base: o.y, top: o.y + 2.5 * sc });
      } else if (o.kind === 'ruin') {
        out.push({
          type: 'box', id: o.id, x: o.x, z: o.z, yaw: ((o.rotation || 0) * Math.PI) / 180,
          halfW: 1.05, halfD: 0.22, base: o.y, top: o.y + 3.1
        });
      }
    }
    return out;
  }

  function collideCircleBox(px, pz, radius, box) {
    const cos = Math.cos(-box.yaw), sin = Math.sin(-box.yaw);
    const dx = px - box.x, dz = pz - box.z;
    // into box space
    let lx = dx * cos - dz * sin;
    let lz = dx * sin + dz * cos;
    const cx = clamp(lx, -box.halfW, box.halfW);
    const cz = clamp(lz, -box.halfD, box.halfD);
    let ox = lx - cx, oz = lz - cz;
    const dist = Math.hypot(ox, oz);
    if (dist > radius) return null;
    let nx, nz, depth;
    if (dist > 1e-5) {
      nx = ox / dist; nz = oz / dist; depth = radius - dist;
    } else {
      // centre inside the box: push out along the shallowest axis
      const px1 = box.halfW - Math.abs(lx), pz1 = box.halfD - Math.abs(lz);
      if (px1 < pz1) { nx = lx < 0 ? -1 : 1; nz = 0; depth = px1 + radius; }
      else { nx = 0; nz = lz < 0 ? -1 : 1; depth = pz1 + radius; }
    }
    // back to world space
    const c2 = Math.cos(box.yaw), s2 = Math.sin(box.yaw);
    return { nx: nx * c2 - nz * s2, nz: nx * s2 + nz * c2, depth };
  }

  function collideCircleCylinder(px, pz, radius, cyl) {
    const dx = px - cyl.x, dz = pz - cyl.z;
    const dist = Math.hypot(dx, dz);
    const min = radius + cyl.radius;
    if (dist >= min || dist < 1e-6) return null;
    return { nx: dx / dist, nz: dz / dist, depth: min - dist };
  }

  class Controller {
    constructor(world, opts) {
      opts = opts || {};
      this.world = world;
      this.colliders = collidersFor(world);
      this.radius = 0.38;
      this.height = 1.72;
      this.eye = 1.62;
      this.stepHeight = 0.55;
      this.maxSlope = 0.62;
      this.speed = 5.2;
      this.sprintSpeed = 8.2;
      this.jumpSpeed = 6.9;
      this.gravity = 22;
      this.position = { x: world.spawn.x, y: 0, z: world.spawn.z };
      this.velocity = { x: 0, y: 0, z: 0 };
      this.grounded = true;
      this.surface = 'organic';
      this.wading = false;
      this.stepPhase = 0;
      this.position.y = this.groundAt(this.position.x, this.position.z) + 0.02;
      this.lastMove = { x: 0, z: 0 };
    }

    groundAt(x, z) {
      return this.world.height(x, z);
    }

    // A collider copied to its nearest torus copy around (x, z), so walls that
    // sit on the far side of the seam still block the capsule.
    relCollider(c, x, z) {
      const w = this.world;
      if (typeof w.wrapDelta !== 'function') return c;
      return { type: c.type, yaw: c.yaw, radius: c.radius, halfW: c.halfW, halfD: c.halfD,
        top: c.top, base: c.base, x: x + w.wrapDelta(x, c.x), z: z + w.wrapDelta(z, c.z) };
    }

    // solid ground height under the capsule, ignoring collider tops we can stand on
    standableAt(x, z, feetY) {
      let y = this.groundAt(x, z);
      for (const c0 of this.colliders) {
        if (feetY < c0.top - 0.02 || feetY > c0.top + this.stepHeight) continue;
        const c = this.relCollider(c0, x, z);
        if (c.type === 'box') {
          const cos = Math.cos(-c.yaw), sin = Math.sin(-c.yaw);
          const dx = x - c.x, dz = z - c.z;
          const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
          if (Math.abs(lx) <= c.halfW + this.radius * 0.5 && Math.abs(lz) <= c.halfD + this.radius * 0.5) y = Math.max(y, c.top);
        } else {
          if (Math.hypot(x - c.x, z - c.z) <= c.radius + this.radius * 0.5) y = Math.max(y, c.top);
        }
      }
      return y;
    }

    blockedByCollider(x, z, feetY) {
      for (const c0 of this.colliders) {
        if (feetY + this.stepHeight >= c0.top) continue;
        if (feetY + this.height <= c0.base) continue;
        const c = this.relCollider(c0, x, z);
        if (c.type === 'box') {
          const hit = collideCircleBox(x, z, this.radius, c);
          if (hit) return { hit, collider: c };
        } else {
          const hit = collideCircleCylinder(x, z, this.radius, c);
          if (hit) return { hit, collider: c };
        }
      }
      return null;
    }

    // push the capsule out of anything it intersects, so sliding along walls works
    resolve(x, z, feetY) {
      let px = x, pz = z;
      const w = this.world;
      const wrap = typeof w.wrap === 'function' ? w.wrap : null;
      for (let iter = 0; iter < 3; iter++) {
        let moved = false;
        for (const c0 of this.colliders) {
          if (feetY + this.stepHeight >= c0.top) continue;
          if (feetY + this.height <= c0.base) continue;
          const c = this.relCollider(c0, px, pz);
          const hit = c.type === 'box'
            ? collideCircleBox(px, pz, this.radius, c)
            : collideCircleCylinder(px, pz, this.radius, c);
          if (hit) {
            px += hit.nx * (hit.depth + 0.001);
            pz += hit.nz * (hit.depth + 0.001);
            if (wrap) { px = wrap(px); pz = wrap(pz); }
            moved = true;
          }
        }
        if (!moved) break;
      }
      return { x: px, z: pz };
    }

    update(dt, input) {
      dt = Math.min(dt, 0.05);
      const w = this.world;
      const sprint = !!input.sprint;
      const speed = (sprint ? this.sprintSpeed : this.speed) * (this.wading ? 0.55 : 1) * (input.speedMult || 1);

      // horizontal acceleration with ground/air friction
      const wish = input.wish || { x: 0, z: 0 };
      const wishLen = Math.hypot(wish.x, wish.z);
      const accel = this.grounded ? 46 : 12;
      const targetX = wishLen > 0 ? (wish.x / wishLen) * speed : 0;
      const targetZ = wishLen > 0 ? (wish.z / wishLen) * speed : 0;
      this.velocity.x += clamp(targetX - this.velocity.x, -accel * dt, accel * dt);
      this.velocity.z += clamp(targetZ - this.velocity.z, -accel * dt, accel * dt);
      if (wishLen === 0 && this.grounded) {
        const damp = Math.max(0, 1 - 12 * dt);
        this.velocity.x *= damp;
        this.velocity.z *= damp;
      }

      // jump
      if (input.jump && this.grounded) {
        this.velocity.y = this.jumpSpeed * (input.jumpMult || 1);
        this.grounded = false;
      }

      // gravity
      this.velocity.y -= this.gravity * dt;

      // swipe: try full move, then axis-separated so we slide along walls.
      // A wrapping world is a torus, so there is no map edge to stop at: the
      // position simply wraps around the far side. Plain test worlds that do
      // not expose wrap() keep the old hard boundary.
      const feetY = this.position.y;
      const wrap = typeof w.wrap === 'function' ? w.wrap : null;
      const tryMove = (dx, dz) => {
        let nx = this.position.x + dx, nz = this.position.z + dz;
        if (wrap) { nx = wrap(nx); nz = wrap(nz); }
        else if (Math.abs(nx) > w.half - 2 || Math.abs(nz) > w.half - 2) return false;
        const g = this.groundAt(nx, nz);
        if (g > feetY + this.stepHeight && w.slope(nx, nz) > this.maxSlope) return false;
        if (this.blockedByCollider(nx, nz, feetY)) return false;
        return true;
      };

      let dx = this.velocity.x * dt, dz = this.velocity.z * dt;
      const startX = this.position.x, startZ = this.position.z;
      if (!tryMove(dx, dz)) {
        if (tryMove(dx, 0)) { dz = 0; } else if (tryMove(0, dz)) { dx = 0; } else { dx = 0; dz = 0; }
      }
      const moved = this.resolve(startX + dx, startZ + dz, feetY);
      this.position.x = wrap ? wrap(moved.x) : moved.x;
      this.position.z = wrap ? wrap(moved.z) : moved.z;

      // vertical + ground
      this.position.y += this.velocity.y * dt;
      const ground = this.standableAt(this.position.x, this.position.z, this.position.y);
      if (this.position.y <= ground) {
        this.position.y = ground;
        this.velocity.y = 0;
        this.grounded = true;
      } else if (this.position.y > ground + 0.08) {
        this.grounded = false;
      }
      // step up onto a small lip instead of getting stuck
      if (this.grounded === false && this.velocity.y <= 0) {
        const lip = this.standableAt(this.position.x, this.position.z, ground + 0.1);
        if (lip > ground && lip - this.position.y < this.stepHeight) {
          this.position.y = lip;
          this.velocity.y = 0;
          this.grounded = true;
        }
      }

      // water and surface bookkeeping
      const surf = w.surface(this.position.x, this.position.z);
      this.surface = surf;
      this.wading = surf === 'water' || this.position.y < w.waterLevel - 0.15;
      if (this.wading) this.position.y = Math.max(this.position.y, w.waterLevel - 0.55);

      // stride phase for head bob / footsteps (shortest offset across the seam)
      const mdx = wrap ? w.wrapDelta(startX, this.position.x) : this.position.x - startX;
      const mdz = wrap ? w.wrapDelta(startZ, this.position.z) : this.position.z - startZ;
      const planar = Math.hypot(mdx, mdz);
      this.lastMove = { x: mdx, z: mdz };
      this.stepPhase += planar * 2.4;
      return this;
    }

    eyePosition() {
      return { x: this.position.x, y: this.position.y + this.eye, z: this.position.z };
    }
  }

  return { Controller, collidersFor, collideCircleBox, collideCircleCylinder };
});
