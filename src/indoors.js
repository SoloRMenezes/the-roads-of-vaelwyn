/*
 * Vaelwyn indoors — engine-free routing for residents stepping into and out
 * of buildings. Lanes come from VaelwynSettlements.siteLanes (world coords,
 * axis-aligned segments); doors come from VaelwynPhysics.doorInfo, which is
 * the same houseLayout the renderer and colliders use. No PlayCanvas and no
 * DOM: node tests drive real settlement layouts through it.
 *
 * All routing is done in offsets relative to the start point, wrapped with the
 * torus size when one is given, so a site straddling the world seam routes
 * exactly like one beside the origin.
 */
(function (root, factory) {
  const phys = (typeof module === 'object' && module.exports)
    ? require('./physics.js')
    : (root.VaelwynPhysics || null);
  const api = factory(phys);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynIndoors = api;
})(typeof globalThis === 'object' ? globalThis : this, function (P) {
  'use strict';

  function wrapShort(d, size) {
    if (!size) return d;
    let r = (d + size / 2) % size;
    if (r < 0) r += size;
    return r - size / 2;
  }
  function wrapCoord(v, size) {
    if (!size) return v;
    let r = (v + size / 2) % size;
    if (r < 0) r += size;
    return r - size / 2;
  }
  const dist = (ax, az, bx, bz, size) => Math.hypot(wrapShort(bx - ax, size), wrapShort(bz - az, size));

  // nearest point on segment A→B to P (all in the same frame)
  function projectSeg(A, B, px, pz) {
    const vx = B.x - A.x, vz = B.z - A.z;
    const l2 = vx * vx + vz * vz;
    if (l2 < 1e-9) return { x: A.x, z: A.z };
    let t = ((px - A.x) * vx + (pz - A.z) * vz) / l2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return { x: A.x + vx * t, z: A.z + vz * t };
  }
  // crossing point of two segments, or null
  function segCross(A, B, C, D) {
    const rx = B.x - A.x, rz = B.z - A.z, sx = D.x - C.x, sz = D.z - C.z;
    const den = rx * sz - rz * sx;
    if (Math.abs(den) < 1e-9) return null;
    const t = ((C.x - A.x) * sz - (C.z - A.z) * sx) / den;
    const u = ((C.x - A.x) * rz - (C.z - A.z) * rx) / den;
    if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) return null;
    return { x: A.x + rx * t, z: A.z + rz * t };
  }

  // Nearest point on the lane network to (x, z), as a world point.
  function nearestLanePoint(lanes, x, z, size) {
    if (!lanes || !lanes.length) return null;
    let best = null, bestD = Infinity;
    for (const lane of lanes) {
      if (!lane || !lane.a || !lane.b) continue;
      const A = { x: wrapShort(lane.a[0] - x, size), z: wrapShort(lane.a[1] - z, size) };
      const B = { x: wrapShort(lane.b[0] - x, size), z: wrapShort(lane.b[1] - z, size) };
      const q = projectSeg(A, B, 0, 0);
      const d = Math.hypot(q.x, q.z);
      if (d < bestD) { bestD = d; best = { x: wrapCoord(x + q.x, size), z: wrapCoord(z + q.z, size), d, lane }; }
    }
    return best;
  }

  // Circular obstacles the lane walk should step around, as clearance circles
  // ({ x, z, r } = collider radius + walker radius + margin). Only upright
  // cylinder colliders that reach into a carriageway qualify: the standing
  // stone (waypoint) at a settlement's lane crossing is the common case.
  function laneObstacles(lanes, colliders, size, opts) {
    const body = (opts && opts.body) || 0.38, pad = (opts && opts.pad) || 0.15;
    const out = [];
    if (!lanes || !lanes.length || !colliders) return out;
    for (const c of colliders) {
      if (!c || c.type !== 'cylinder') continue;
      if (c.top <= 0.5 || c.base > 1.5) continue;      // only things a walker must go round
      const cr = c.radius || 0.3;
      let on = false;
      for (const lane of lanes) {
        if (!lane || !lane.a || !lane.b) continue;
        const A = { x: 0, z: 0 };
        const B = { x: wrapShort(lane.b[0] - lane.a[0], size), z: wrapShort(lane.b[1] - lane.a[1], size) };
        const P = { x: wrapShort(c.x - lane.a[0], size), z: wrapShort(c.z - lane.a[1], size) };
        const q = projectSeg(A, B, P.x, P.z);
        if (Math.hypot(q.x - P.x, q.z - P.z) <= cr + body + pad + 0.05) { on = true; break; }
      }
      if (on) out.push({ x: wrapCoord(c.x, size), z: wrapCoord(c.z, size), r: cr + body + pad });
    }
    return out;
  }

  // Step a polyline around clearance circles. Interior vertices that sit
  // inside a circle are replaced by a short arc on its rim (this is the
  // crossing node at the waypoint, whether the route goes straight on or
  // turns); segments that cut a circle are split at the rim and walked round
  // the shorter side. Endpoints are never moved, and chords between rim
  // points stay outside the clearance radius (PAD absorbs the sagitta).
  function avoidCircles(points, avoid, size) {
    const list = (avoid || []).filter((c) => c && c.r > 0);
    if (!list.length || points.length < 2) return points.map((p) => ({ x: p.x, z: p.z }));
    const PAD = 0.3, STEP = Math.PI / 4;
    const rim = (c) => c.r + PAD;
    // pass 1: expand vertices that fall inside a circle
    let pts = points.map((p) => ({ x: p.x, z: p.z }));
    for (let pass = 0; pass < 2; pass++) {
      const next = [pts[0]];
      for (let i = 1; i < pts.length - 1; i++) {
        const P = pts[i], A = next[next.length - 1], B = pts[i + 1];
        let ci = -1, best = 0, dx = 0, dz = 0;
        for (let k = 0; k < list.length; k++) {
          const c = list[k], R = rim(c);
          // (dx, dz) points from the vertex P to the circle centre
          const ox = wrapShort(c.x - P.x, size), oz = wrapShort(c.z - P.z, size);
          const d = Math.hypot(ox, oz);
          if (d < R && R - d > best) {
            // both neighbours must be outside this circle, otherwise leave it to them
            const da = Math.hypot(wrapShort(A.x - c.x, size), wrapShort(A.z - c.z, size));
            const db = Math.hypot(wrapShort(B.x - c.x, size), wrapShort(B.z - c.z, size));
            if (da > R && db > R) { best = R - d; ci = k; dx = ox; dz = oz; }
          }
        }
        if (ci < 0) { next.push(P); continue; }
        const R = rim(list[ci]);
        // where the rays P->A and P->B leave the rim circle (offsets from P)
        const ray = (Q) => {
          const qx = wrapShort(Q.x - P.x, size), qz = wrapShort(Q.z - P.z, size);
          const dot = qx * dx + qz * dz, a = qx * qx + qz * qz;
          const s = (dot + Math.sqrt(Math.max(0, dot * dot - a * (dx * dx + dz * dz - R * R)))) / a;
          return { x: qx * s, z: qz * s };
        };
        const E = ray(A), Xp = ray(B);
        const angE = Math.atan2(E.z - dz, E.x - dx);
        const angX = Math.atan2(Xp.z - dz, Xp.x - dx);
        let da = angX - angE;
        while (da > Math.PI) da -= 2 * Math.PI;
        while (da < -Math.PI) da += 2 * Math.PI;
        const n = Math.max(1, Math.ceil(Math.abs(da) / STEP));
        const put = (q) => {
          const w = { x: wrapCoord(P.x + q.x, size), z: wrapCoord(P.z + q.z, size) };
          const l = next[next.length - 1];
          if (dist(l.x, l.z, w.x, w.z, size) > 0.02) next.push(w);
        };
        put(E);
        for (let k = 1; k < n; k++) {
          const ang = angE + da * k / n;
          put({ x: dx + Math.cos(ang) * R, z: dz + Math.sin(ang) * R });
        }
        put(Xp);
      }
      next.push(pts[pts.length - 1]);
      pts = next;
    }
    // pass 2: split segments that cut a circle
    const res = [{ x: pts[0].x, z: pts[0].z }];
    for (let i = 1; i < pts.length; i++) {
      const target = pts[i];
      const stack = [{ to: target, skip: null, depth: 0 }];
      let guard = 0;
      while (stack.length && guard++ < 160) {
        const cur = stack.pop();
        const a = res[res.length - 1], b = cur.to;
        if (dist(a.x, a.z, b.x, b.z, size) < 0.02) continue;
        let detour = null;
        if (cur.depth < 8) {
          const Bx = wrapShort(b.x - a.x, size), Bz = wrapShort(b.z - a.z, size);
          const L = Math.hypot(Bx, Bz);
          for (let k = 0; k < list.length; k++) {
            if (cur.skip && cur.skip.has(k)) continue;
            const c = list[k], R = rim(c);
            const Cx = wrapShort(c.x - a.x, size), Cz = wrapShort(c.z - a.z, size);
            if (Math.hypot(Cx, Cz) <= R || Math.hypot(Bx - Cx, Bz - Cz) <= R) continue;   // endpoint inside: pass 1 handles vertices
            const ux = Bx / L, uz = Bz / L;
            const along = Cx * ux + Cz * uz;
            const ad = Math.abs(Cx * uz - Cz * ux);
            if (ad >= R - 1e-9) continue;
            const half = Math.sqrt(R * R - ad * ad);
            const t0 = along - half, t1 = along + half;
            if (t0 <= 0 || t1 >= L) continue;
            const a0 = Math.atan2(uz * t0 - Cz, ux * t0 - Cx);
            const a1 = Math.atan2(uz * t1 - Cz, ux * t1 - Cx);
            let da = a1 - a0;
            while (da > Math.PI) da -= 2 * Math.PI;
            while (da < -Math.PI) da += 2 * Math.PI;
            const n = Math.max(1, Math.ceil(Math.abs(da) / STEP));
            const seq = [{ x: a.x + ux * t0, z: a.z + uz * t0 }];
            for (let j = 1; j < n; j++) {
              const ang = a0 + da * j / n;
              seq.push({ x: a.x + Cx + Math.cos(ang) * R, z: a.z + Cz + Math.sin(ang) * R });
            }
            seq.push({ x: a.x + ux * t1, z: a.z + uz * t1 });
            const skip = new Set(cur.skip || []);
            skip.add(k);
            detour = { seq, skip, depth: cur.depth + 1 };
            break;
          }
        }
        if (detour) {
          stack.push({ to: b, skip: detour.skip, depth: detour.depth });
          for (let j = detour.seq.length - 1; j >= 0; j--) stack.push({ to: detour.seq[j], skip: detour.skip, depth: detour.depth });
        } else {
          res.push({ x: b.x, z: b.z });
        }
      }
    }
    return res;
  }

  // Site lanes are stable while a settlement is loaded. Reuse their crossing
  // coordinates for each resident instead of intersecting every pair again.
  const crossingCache = new WeakMap();
  function crossingsFor(lanes) {
    let found = crossingCache.get(lanes);
    if (found) return found;
    found = lanes.map(() => []);
    for (let i = 0; i < lanes.length; i++) {
      const l = lanes[i], A = { x: l.a[0], z: l.a[1] }, B = { x: l.b[0], z: l.b[1] };
      for (let j = i + 1; j < lanes.length; j++) {
        const m = lanes[j];
        if (Math.max(l.a[0], l.b[0]) < Math.min(m.a[0], m.b[0]) - 1e-6 ||
            Math.max(m.a[0], m.b[0]) < Math.min(l.a[0], l.b[0]) - 1e-6 ||
            Math.max(l.a[1], l.b[1]) < Math.min(m.a[1], m.b[1]) - 1e-6 ||
            Math.max(m.a[1], m.b[1]) < Math.min(l.a[1], l.b[1]) - 1e-6) continue;
        const c = segCross(A, B, { x: m.a[0], z: m.a[1] }, { x: m.b[0], z: m.b[1] });
        if (c) { found[i].push(c); found[j].push(c); }
      }
    }
    crossingCache.set(lanes, found);
    return found;
  }

  // Shortest polyline along the lane network from `from` to `to`. The ends
  // step off the network straight to each point: from the nearest projection
  // of `from` and out to the nearest projection of `to`. Returns
  // { points: [{x,z}...], length, routed } with `from` first and `to` last;
  // when no lane path exists it falls back to a straight two-point line
  // with routed = false. opts.avoid = clearance circles from laneObstacles().
  function laneRoute(lanes, from, to, size, opts) {
    const avoid = (opts && opts.avoid) || null;
    const straight = () => ({
      points: [{ x: from.x, z: from.z }, { x: to.x, z: to.z }],
      length: dist(from.x, from.z, to.x, to.z, size), routed: false
    });
    const list = (lanes || []).filter((l) => l && l.a && l.b);
    if (!list.length) return straight();

    // work relative to `from`
    const rel = (x, z) => ({ x: wrapShort(x - from.x, size), z: wrapShort(z - from.z, size) });
    const F0 = { x: 0, z: 0 };
    const T0 = rel(to.x, to.z);
    const R = list.map((l) => ({ A: rel(l.a[0], l.a[1]), B: rel(l.b[0], l.b[1]) }));

    const X = [], Z = [], adj = [], key = new Map();
    const node = (p) => {
      const k = Math.round(p.x * 100) + ',' + Math.round(p.z * 100);
      const ex = key.get(k);
      if (ex !== undefined) { X[ex] = p.x; Z[ex] = p.z; return ex; }
      const i = X.length;
      X.push(p.x); Z.push(p.z); adj.push([]); key.set(k, i);
      return i;
    };
    const edge = (i, j) => {
      if (i === j) return;
      const w = Math.hypot(X[i] - X[j], Z[i] - Z[j]);
      adj[i].push({ j, w }); adj[j].push({ j: i, w });
    };

    // The step off the network is only ever taken to the SINGLE nearest lane
    // point of each end. Allowing every lane as an entry would let a route
    // start diagonally across a block to a parallel lane's end, cutting
    // behind houses; the nearest projection is the natural on-ramp.
    const nearestIdx = (px, pz) => {
      const arr = [];
      for (let i = 0; i < R.length; i++) {
        const A = R[i].A, B = R[i].B;
        if (Math.hypot(B.x - A.x, B.z - A.z) < 1e-6) continue;
        const q = projectSeg(A, B, px, pz);
        arr.push({ i, p: q, d: Math.hypot(q.x - px, q.z - pz) });
      }
      arr.sort((a, b) => a.d - b.d || a.i - b.i);
      return arr;
    };
    // Where the walk leaves the lane network: the nearest lane projection, or
    // the nearest one whose straight leg is not blocked (opts.blockedLeg(a, b)
    // in world coords) — e.g. an NPC on the castle green north of the keep
    // walks out to the ring lane instead of straight through the keep.
    const blockedLeg = (opts && opts.blockedLeg) || null;
    const blockedAt = (opts && opts.blockedAt) || null;
    const pickRamp = (px, pz, isTo) => {
      const arr = nearestIdx(px, pz);
      if (!arr.length) return null;
      if (blockedLeg) {
        for (const c of arr) {
          const wp = { x: wrapCoord(from.x + c.p.x, size), z: wrapCoord(from.z + c.p.z, size) };
          if (!(isTo ? blockedLeg(wp, to) : blockedLeg(from, wp))) return c;
        }
      }
      // the far end always takes its nearest ramp; a blocked start end falls
      // back to the local walk below (or to its nearest ramp when there is no
      // point test to walk with)
      return !blockedLeg || isTo ? arr[0] : null;
    };
    // Walk off a blocked spot — e.g. a yard behind a lamp post, or a doorway
    // jamb — to the nearest reachable point on any lane, around what stands
    // between. Small breadth-first grid in the relative frame, then greedy
    // line-of-sight shortcuts using the same leg test the ramps use.
    const localWalkToLane = () => {
      const CELL = 0.4, M = 30;                  // +-12 m around the start
      const pt = (i, j) => ({ x: wrapCoord(from.x + i * CELL, size), z: wrapCoord(from.z + j * CELL, size) });
      const freeMemo = new Map();
      const free = (i, j) => {
        if (Math.abs(i) > M || Math.abs(j) > M) return false;
        const k = i + ',' + j;
        let v = freeMemo.get(k);
        if (v === undefined) { v = !blockedAt(pt(i, j)); freeMemo.set(k, v); }
        return v;
      };
      const laneNear = (x, z) => {
        let best = Infinity, bi = -1, bq = null;
        for (let l = 0; l < R.length; l++) {
          const A = R[l].A, B = R[l].B;
          if (Math.hypot(B.x - A.x, B.z - A.z) < 1e-6) continue;
          const q = projectSeg(A, B, x, z);
          const d = Math.hypot(q.x - x, q.z - z);
          if (d < best) { best = d; bi = l; bq = q; }
        }
        return { d: best, i: bi, q: bq };
      };
      const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
      const prev = new Map(), seen = new Set(['0,0']), queue = [[0, 0]];
      let goal = null;
      for (let head = 0; head < queue.length && !goal; head++) {
        const ci = queue[head][0], cj = queue[head][1];
        const ld = laneNear(ci * CELL, cj * CELL);
        if (head > 0 && ld.d <= 0.4) {
          // only a cell that can actually step onto its lane point counts
          const a = pt(ci, cj);
          const b = { x: wrapCoord(from.x + ld.q.x, size), z: wrapCoord(from.z + ld.q.z, size) };
          if (!blockedLeg(a, b)) { goal = { ci, cj, ld }; break; }
        }
        for (const d of DIRS) {
          const ni = ci + d[0], nj = cj + d[1], k = ni + ',' + nj;
          if (seen.has(k) || !free(ni, nj)) continue;
          if (d[0] && d[1] && (!free(ci + d[0], cj) || !free(ci, cj + d[1]))) continue;
          seen.add(k); prev.set(k, [ci, cj]); queue.push([ni, nj]);
        }
      }
      if (!goal) return null;
      const cells = [];
      for (let ci = goal.ci, cj = goal.cj; ; ) {
        cells.push([ci, cj]);
        if (!ci && !cj) break;
        const p = prev.get(ci + ',' + cj);
        if (!p) return null;
        ci = p[0]; cj = p[1];
      }
      cells.reverse();
      const rel = cells.map((c) => ({ x: c[0] * CELL, z: c[1] * CELL }));
      const outRel = [];
      let at = 0;
      while (at < rel.length - 1) {
        let far = rel.length - 1;
        for (; far > at + 1; far--) {
          const a = { x: wrapCoord(from.x + rel[at].x, size), z: wrapCoord(from.z + rel[at].z, size) };
          const b = { x: wrapCoord(from.x + rel[far].x, size), z: wrapCoord(from.z + rel[far].z, size) };
          if (!blockedLeg(a, b)) break;
        }
        outRel.push(rel[far]); at = far;
      }
      return { laneIdx: goal.ld.i, proj: goal.ld.q, path: outRel };
    };
    let walk = null;
    let nf = pickRamp(F0.x, F0.z, false);
    if (!nf && blockedAt && blockedLeg) {
      walk = localWalkToLane();
      if (walk) nf = { i: walk.laneIdx, p: walk.proj, d: Math.hypot(walk.proj.x, walk.proj.z) };
    }
    if (!nf) nf = nearestIdx(F0.x, F0.z)[0] || null;
    const nt = pickRamp(T0.x, T0.z, true);
    if (!nf || !nt) return straight();

    const crossings = !size && list.length === lanes.length ? crossingsFor(lanes) : null;
    for (let i = 0; i < R.length; i++) {
      const A = R[i].A, B = R[i].B;
      if (Math.hypot(B.x - A.x, B.z - A.z) < 1e-6) continue;
      // split points on this lane: endpoints, crossings, and the projections
      const pts = [A, B];
      if (i === nf.i) pts.push(nf.p);
      if (i === nt.i) pts.push(nt.p);
      if (crossings) {
        for (const c of crossings[i]) pts.push(rel(c.x, c.z));
      } else for (let j = 0; j < R.length; j++) {
        if (j === i) continue;
        const c = segCross(A, B, R[j].A, R[j].B);
        if (c) pts.push(c);
      }
      const vx = B.x - A.x, vz = B.z - A.z, l2 = vx * vx + vz * vz;
      const sorted = pts.map((p) => ({ p, t: ((p.x - A.x) * vx + (p.z - A.z) * vz) / l2 })).sort((a, b) => a.t - b.t);
      let prev = -1;
      for (const s of sorted) {
        const n = node(s.p);
        if (prev >= 0 && prev !== n) edge(prev, n);
        prev = n;
      }
    }

    // Dijkstra from the on-ramp to the off-ramp, strictly along lanes
    const startNode = node(nf.p), endNode = node(nt.p);
    const n = X.length;
    const best = new Float64Array(n).fill(Infinity);
    const prevN = new Int32Array(n).fill(-1);
    const done = new Uint8Array(n);
    best[startNode] = nf.d;
    for (let iter = 0; iter < n; iter++) {
      let u = -1, du = Infinity;
      for (let i = 0; i < n; i++) if (!done[i] && best[i] < du) { du = best[i]; u = i; }
      if (u < 0) break;
      done[u] = 1;
      if (u === endNode) break;
      for (const e of adj[u]) {
        const nd = du + e.w;
        if (nd < best[e.j] - 1e-9) { best[e.j] = nd; prevN[e.j] = u; }
      }
    }
    if (!done[endNode] || best[endNode] === Infinity) return straight();   // districts cut by walls: no lane path

    const chain = [];
    for (let u = endNode; u >= 0; u = prevN[u]) chain.push(u);
    chain.reverse();
    let points = [{ x: from.x, z: from.z }];
    const push = (p) => {
      const l = points[points.length - 1];
      if (dist(l.x, l.z, p.x, p.z, size) > 0.02) points.push({ x: wrapCoord(p.x, size), z: wrapCoord(p.z, size) });
    };
    if (walk) for (const p of walk.path) push({ x: from.x + p.x, z: from.z + p.z });
    for (const u of chain) push({ x: from.x + X[u], z: from.z + Z[u] });
    push({ x: to.x, z: to.z });
    if (avoid && avoid.length) points = avoidCircles(points, avoid, size);
    let length = 0;
    for (let i = 1; i < points.length; i++) length += dist(points[i - 1].x, points[i - 1].z, points[i].x, points[i].z, size);
    return { points, length, routed: true };
  }

  // Where a building's residents step out into the street: the lane point in
  // front of the door, or (for lane-less sites such as inns) 2.4 m straight
  // out from the entry steps.
  function streetPoint(lanes, door, size) {
    const q = nearestLanePoint(lanes, door.outside.x, door.outside.z, size);
    if (q && q.d <= 8) return q;
    return { x: wrapCoord(door.outside.x + door.out.x * 2.4, size), z: wrapCoord(door.outside.z + door.out.z * 2.4, size) };
  }

  // Full route from an outdoor point to the interior spot: along the lanes to
  // the street point by the door, in to the steps, across the sill and in.
  // Returns { points, street }.
  function enterRoute(lanes, door, from, size, opts) {
    const street = streetPoint(lanes, door, size);
    const sp = { x: street.x, z: street.z };
    const leg = laneRoute(lanes, from, sp, size, opts);
    const out = [];
    const push = (p) => {
      const l = out[out.length - 1];
      if (!l || dist(l.x, l.z, p.x, p.z, size) > 0.02) out.push({ x: wrapCoord(p.x, size), z: wrapCoord(p.z, size) });
    };
    for (const p of leg.points) push(p);
    push(door.outside); push(door.sill); push(door.inside);
    return { points: out, street: sp, routed: leg.routed };
  }

  // Route from the interior spot back out to the street point (reverse of the
  // final approach; the caller then resumes ordinary wandering).
  function exitRoute(door, size) {
    return [door.inside, door.sill, door.outside].map((p) => ({ x: wrapCoord(p.x, size), z: wrapCoord(p.z, size) }));
  }

  // Roles with a home door to step through. Guards patrol, adventurers roam
  // and fairies never live indoors.
  const HOMED_ROLES = {
    chief: 1, prefect: 1, innkeeper: 1, blacksmith: 1, merchant: 1,
    farmer: 1, villager: 1, villager_m: 1
  };

  // Pick the building a resident belongs to: the nearest inhabited building
  // of its own site (preferring the chief's house/prefecture for the chief and
  // prefect, and the inn for the innkeeper; public non-residential buildings
  // are not homes for other roles). Returns { building, door } or null.
  //
  // With opts.lanes the candidate must be reachable on foot from opts.from
  // (default the NPC's home spot) along the lane network: walled city
  // districts cut apart by masonry have no lane path between them, and a
  // resident should not be handed a door in another district. The winning
  // candidate's enterRoute is returned as `route` so the caller can walk it
  // straight away. If no candidate is reachable, the best-scoring one is
  // returned with route.routed === false for the caller to decide.
  function homeFor(npc, buildings, size, opts) {
    const phys = (opts && opts.phys) || P;
    if (!npc || !phys || !phys.doorInfo || !buildings) return null;
    if (!HOMED_ROLES[npc.role]) return null;
    const wx = npc.homeX !== undefined ? npc.homeX : npc.x;
    const wz = npc.homeZ !== undefined ? npc.homeZ : npc.z;
    if (wx === undefined || wz === undefined) return null;
    const role = npc.role, lead = role === 'chief' || role === 'prefect';
    const cand = [];
    for (const b of buildings) {
      if (!b || b.kind !== 'building' || b.abandoned) continue;
      if (npc.siteId && b.siteId && b.siteId !== npc.siteId) continue;
      const door = phys.doorInfo(b);
      if (!door) continue;
      let score = dist(wx, wz, b.x, b.z, size);
      if (lead && b.chief) score -= 1000;
      else if (role === 'innkeeper' && b.inn) score -= 1000;
      else if (!lead && b.public && !b.inn) score += 80;
      cand.push({ b, door, score });
    }
    if (!cand.length) return null;
    cand.sort((a, b) => a.score - b.score);
    const lanes = opts && opts.lanes;
    if (!lanes) return { building: cand[0].b, door: cand[0].door };
    const from = (opts && opts.from) || { x: wx, z: wz };
    let first = null;
    for (const c of cand) {
      const route = enterRoute(lanes, c.door, from, size, opts.routeOpts);
      const res = { building: c.b, door: c.door, route };
      if (route.routed) return res;
      if (!first) first = res;
    }
    return first;
  }

  return {
    wrapShort, wrapCoord, nearestLanePoint, laneRoute, streetPoint,
    enterRoute, exitRoute, homeFor, HOMED_ROLES, laneObstacles, avoidCircles
  };
});
