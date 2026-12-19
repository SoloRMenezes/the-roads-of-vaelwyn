/*
 * Vaelwyn movement + collision.
 * Kinematic capsule against the generated heightfield plus per-object colliders.
 * No PlayCanvas types in here: the browser controller feeds it input, tests call it directly.
 */
(function (root, factory) {
  const trees = typeof module === 'object' && module.exports ? require('./tree-colliders.js') : root.VaelwynTreeColliders;
  const api = factory(trees);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynPhysics = api;
})(typeof globalThis === 'object' ? globalThis : this, function (trees) {
  'use strict';

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // Deterministic interior layout of a house, in the building's unscaled local
  // space (the renderer scales the whole house by HOUSE_SCALE = 0.98). Shared by
  // physics colliders and the renderer so walls, doors, stairs, floors and
  // furniture line up exactly. Pure data.
  const HOUSE_SCALE = 0.98;
  const HOUSE_STOREY_H = 3.12 * 1.55; // extra clearance for jumping below floors
  const HOUSE_FLOOR_TOP = 0.085;   // interior floor surface above the house base
  const HOUSE_WALL_PIVOT = 0.09;   // wall panel pivot inside the outer boundary
  const HOUSE_WALL_INNER = 0.29;   // wall inner face inside the outer boundary
  const HOUSE_WALL_HALF_T = 0.19;  // collider half thickness
  const HOUSE_UPPER_INSET = 0.16;  // upper storeys are inset by this much
  const STAIR_WIDTH = 1.05;
  const HOUSE_DOOR_HALF = 0.65;    // door opening in panel units (panel is 2 m wide)

  function houseLayout(o, shellOnly = false) {
    const W = Math.max(5.2, o.width || 6);
    const D = Math.max(4.4, o.depth || 4.8);
    const storeys = Math.max(1, o.storeys || 1);
    const abandoned = !!o.abandoned;   // an abandoned shell has no door: solid front wall
    const H = HOUSE_STOREY_H;
    const stairSteps = D < 7 ? 10 : 14;
    const stairRun = D < 7 ? (D < 5 ? 0.24 : 0.28) : Math.min(0.42, (D - 2.45) / stairSteps);
    const panelsX = W > 7.6 ? 5 : 3;
    const panelW = W / panelsX;
    const panelsZ = Math.max(1, Math.round(D / 2));
    const panelD = D / panelsZ;
    const doorX = 0;
    const gapHalf = HOUSE_DOOR_HALF * (panelW / 2);
    const F = HOUSE_FLOOR_TOP;
    const innerL = -W / 2 + HOUSE_WALL_INNER, innerR = W / 2 - HOUSE_WALL_INNER;
    const innerB = -D / 2 + HOUSE_WALL_INNER, innerF = D / 2 - HOUSE_WALL_INNER;
    const hearth = abandoned ? null : { x: innerL + 0.5, z: innerB + 0.28, w: 0.95, d: 0.5, h: 1.5 };
    const collapsed = abandoned && (o.damaged || 0) > 0.7;
    // Exterior shells do not need room planning or furniture data.
    if (shellOnly) return { W, D, storeys, H, panelsX, panelsZ, gapHalf, abandoned, collapsed, hearth };
    const boxes = [];
    const add = (x, z, halfW, halfD, base, top, wall) => boxes.push({ x, z, halfW, halfD, base, top, wall: !!wall });

    // walls of one storey: hw/hd are the outer half extents at that storey
    function storeyWalls(hw, hd, base, top, door) {
      const t = HOUSE_WALL_HALF_T, off = HOUSE_WALL_INNER - HOUSE_WALL_HALF_T;
      add(0, -hd + off, hw, t, base, top, true);
      add(-hw + off, 0, t, hd, base, top, true);
      add(hw - off, 0, t, hd, base, top, true);
      const zf = hd - off;
      if (door) {
        const lw = doorX - gapHalf + hw;
        if (lw > 0.1) add(-hw + lw / 2, zf, lw / 2, t, base, top, true);
        const rw = hw - (doorX + gapHalf);
        if (rw > 0.1) add(hw - rw / 2, zf, rw / 2, t, base, top, true);
      } else {
        add(0, zf, hw, t, base, top, true);
      }
    }
    storeyWalls(W / 2, D / 2, 0, H, !abandoned);
    if (o.castleKeep) {
      for (const x of [-W / 2, W / 2]) for (const z of [-D / 2, D / 2])
        add(x, z, 1.35, 1.35, -0.5, storeys * H + 9.95, true);
    }

    // interior floor slab (walkable surface at F above the house base)
    add(0, 0, W / 2 - HOUSE_WALL_INNER + 0.05, D / 2 - HOUSE_WALL_INNER + 0.05, -0.5, F);
    // threshold across the doorway, flush with the floor, so there is no gap
    // between the interior slab and the entry steps
    const sillBack = D / 2 - HOUSE_WALL_INNER + 0.05, sillFront = D / 2 + 0.10;
    add(doorX, (sillBack + sillFront) / 2, gapHalf + 0.02, (sillFront - sillBack) / 2, -0.5, F);

    // two stone entry steps in front of the doorway (they show when the ground
    // outside sits lower than the house base)
    const stepTops = [F - 0.15, F - 0.30];
    for (let i = 0; i < 2; i++) {
      const hw2 = gapHalf + 0.12 + i * 0.14;
      const zc = D / 2 + HOUSE_WALL_PIVOT + 0.19 + i * 0.32;
      add(doorX, zc, hw2, 0.16, -0.8, stepTops[i]);
    }

    // staircase strip along the right-hand side, inside the inset upper walls
    const stairR = W / 2 - HOUSE_UPPER_INSET - HOUSE_WALL_INNER + 0.01;
    const stairL = stairR - STAIR_WIDTH;
    const stairX = (stairL + stairR) / 2;
    const stairStartZ = D / 2 - HOUSE_WALL_INNER - 0.75;   // where the climb starts (room to line up)
    const stairEndZ = stairStartZ - stairSteps * stairRun;

    const stairs = [];
    const upperFloors = [];
    const upperL = -W / 2 + HOUSE_UPPER_INSET + HOUSE_WALL_INNER;
    const upperR = W / 2 - HOUSE_UPPER_INSET - HOUSE_WALL_INNER;
    const upperB = -D / 2 + HOUSE_UPPER_INSET + HOUSE_WALL_INNER;
    const upperF = D / 2 - HOUSE_UPPER_INSET - HOUSE_WALL_INNER;
    for (let k = 1; k < storeys; k++) {
      storeyWalls(W / 2 - HOUSE_UPPER_INSET, D / 2 - HOUSE_UPPER_INSET, k * H, (k + 1) * H, false);
      const yBelow = (k - 1) * H + F;
      const yTop = k * H + F;
      const rise = (yTop - yBelow) / stairSteps;
      for (let i = 0; i < stairSteps; i++) {
        const cz = stairStartZ - stairRun * (i + 0.5);
        const top = yBelow + rise * (i + 1);
        const st = { x: stairX, z: cz, halfW: STAIR_WIDTH / 2, halfD: stairRun / 2 + 0.01, base: yBelow + rise * i, top, k, i };
        stairs.push(st);
        add(st.x, st.z, st.halfW, st.halfD, st.base, st.top);
      }
      // upper floor: main area left of the stairwell plus the back landing
      const mainRight = stairL, mainLeft = upperL;
      const mhw = (mainRight - mainLeft) / 2, mcx = (mainRight + mainLeft) / 2;
      const mhd = (upperF - upperB) / 2, mcz = (upperF + upperB) / 2;
      add(mcx, mcz, mhw, mhd, yTop - 0.3, yTop);
      boxes[boxes.length - 1].overhead = true;
      upperFloors.push({ x: mcx, z: mcz, halfW: mhw, halfD: mhd, y: yTop, storey: k });
      const landBack = upperB, landFront = stairEndZ + 0.12;
      if (landFront - landBack > 0.12) {
        const lhd = (landFront - landBack) / 2, lcz = (landFront + landBack) / 2;
        const lhw = (upperR - mainRight) / 2, lcx = (upperR + mainRight) / 2;
        add(lcx, lcz, lhw, lhd, yTop - 0.3, yTop);
        boxes[boxes.length - 1].overhead = true;
        upperFloors.push({ x: lcx, z: lcz, halfW: lhw, halfD: lhd, y: yTop, storey: k });
      }
    }

    // interiors: floor finish, hearth, furniture (inhabited houses only)
    const hash = (String(o.id || '') + '|' + String(o.siteId || '')).split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
    let floorKind = 'wood';
    const fh = hash % 12;
    if (o.chief || o.prefecture || storeys > 2) floorKind = 'stone';
    else if (o.settlement === 'village' || o.tier === 1) {
      if (fh < 2) floorKind = 'grass';
      else if (fh < 5) floorKind = 'stone';
    } else if (fh < 2) floorKind = 'stone';
    else if (fh < 4) floorKind = 'earth';
    if (abandoned) floorKind = 'earth';

    const furniture = [];
    const boxesForRooms = [], rooms = [], fixtures = [], decor = [], internalDoors = [];
    const push = (asset, x, y, z, rot, scale, col) => {
      const it = { asset, x, y, z, rot: rot || 0, scale: scale || 1 };
      furniture.push(it);
      if (col) add(x, z, col.hw, col.hd, y, y + col.h);
      return it;
    };

    // Room planner: footprints are kept in a list of rectangles so nothing
    // intersects the furniture, the staircase or the entrance corridor.
    let rects = [];
    const bounds = { l: innerL, r: innerR, b: innerB, f: innerF };
    const free = (x0, z0, x1, z1) => {
      if (x0 < bounds.l + 0.015 || x1 > bounds.r - 0.015 || z0 < bounds.b + 0.015 || z1 > bounds.f - 0.015) return false;
      for (const r of rects) if (x0 < r[2] && x1 > r[0] && z0 < r[3] && z1 > r[1]) return false;
      return true;
    };
    const occupy = (x0, z0, x1, z1) => rects.push([x0, z0, x1, z1]);
    // try to place a piece with footprint half extents (hw, hd) centred at (x, z)
    const put = (asset, x, z, rot, scale, hw, hd, y, colH, colInset) => {
      if (!free(x - hw, z - hd, x + hw, z + hd)) return false;
      occupy(x - hw, z - hd, x + hw, z + hd);
      const yy = (y || 0) + F;
      let col = null;
      if (colH) {
        const ins = colInset === undefined ? 0.03 : colInset;
        col = { hw: Math.max(0.1, hw - ins), hd: Math.max(0.1, hd - ins), h: colH };
      }
      push(asset, x, yy, z, rot, scale, col);
      return true;
    };

    if (hearth) {
      occupy(hearth.x - hearth.w / 2, hearth.z - hearth.d / 2, hearth.x + hearth.w / 2, hearth.z + hearth.d / 2);
      add(hearth.x, hearth.z, hearth.w / 2 + 0.02, hearth.d / 2 + 0.02, 0, F + hearth.h);

      if (W >= 10 && D >= 9) {
        // Front bedrooms and entrance open onto a cross corridor. The kitchen
        // and living room occupy the rear. Coordinates follow the front door
        // at x=0 and +z, so the plan rotates with the building.
        const t = 0.10, ceiling = H - 0.08;
        const plan = Number.isInteger(o.floorplan) ? ((o.floorplan % 5) + 5) % 5 : hash % 5;
        const frontBack = innerF - (innerF - innerB) * [0.39, 0.42, 0.41, 0.40, 0.42][plan];
        const hallBack = frontBack - Math.min(1.65, (innerF - innerB) * 0.19);
        const firstRight = -W * 0.27;
        const bathRight = -W * 0.085;
        const flexLeft = W * [0.23, 0.23, 0.20, 0.25, 0.22][plan];
        const wall = (x, z, hw, hd, base = F, top = ceiling) => {
          if (hw <= 0.001 || hd <= 0.001) return;
          boxesForRooms.push({ x, z, halfW: hw, halfD: hd, base, top });
          add(x, z, hw, hd, base, top, true);
          if (base === F) occupy(x - hw, z - hd, x + hw, z + hd);
        };
        // Openings stay clear of furniture. A lintel closes the wall above
        // each doorway, and the renderer adds timber jambs.
        const partition = (axis, fixed, lo, hi, doorAt, half = 0.62, swing = 1) => {
          const segment = (a, b, base = F, top = ceiling) => {
            if (axis === 'x') wall((a + b) / 2, fixed, (b - a) / 2, t, base, top);
            else wall(fixed, (a + b) / 2, t, (b - a) / 2, base, top);
          };
          if (doorAt == null) { segment(lo, hi); return; }
          half = Math.min(half, (hi - lo) / 2 - 0.12);
          const c = clamp(doorAt, lo + half + 0.1, hi - half - 0.1);
          segment(lo, c - half);
          segment(c + half, hi);
          segment(c - half, c + half, F + 2.35);
          internalDoors.push({ x: axis === 'x' ? c : fixed, z: axis === 'x' ? fixed : c, axis, width: half * 2, swing });
          // Leaves rest open against the adjoining room wall.
          const leafX = axis === 'x' ? c - half + 0.07 : fixed + swing * half;
          const leafZ = axis === 'x' ? fixed + swing * half : c - half + 0.07;
          add(leafX, leafZ, axis === 'x' ? 0.035 : half, axis === 'x' ? half : 0.035, F, F + 2.3);
          occupy(leafX - (axis === 'x' ? 0.04 : half), leafZ - (axis === 'x' ? half : 0.04),
            leafX + (axis === 'x' ? 0.04 : half), leafZ + (axis === 'x' ? half : 0.04));
          // Keep the approach clear on both sides of each doorway.
          const clearance = 1.2;
          if (axis === 'x') occupy(c - half, fixed - clearance, c + half, fixed + clearance);
          else occupy(fixed - clearance, c - half, fixed + clearance, c + half);
        };
        const midZ = (frontBack + innerF) / 2;
        wall(firstRight, midZ, t, (innerF - frontBack) / 2);
        wall(bathRight, midZ, t, (innerF - frontBack) / 2);
        const enclosedFlex = storeys === 1 && (plan === 1 || plan === 3);
        if (storeys === 1) wall(flexLeft, midZ, t, (innerF - frontBack) / 2);
        partition('x', frontBack, innerL, firstRight, (innerL + firstRight) / 2);
        partition('x', frontBack, firstRight, bathRight, (firstRight + bathRight) / 2);
        partition('x', frontBack, bathRight, flexLeft, 0);
        // The marked optional wall closes the flex room off the corridor.
        // Leave this span open for a stair landing or shared living space.

        if (enclosedFlex) partition('x', frontBack, flexLeft, innerR, (flexLeft + innerR) / 2);
        const rearEnd = storeys > 1 ? stairL - 0.18 : innerR;
        const rearSplit = W * [-0.025, 0.015, 0.07, -0.07, 0.035][plan];
        partition('x', hallBack, innerL, rearSplit, (innerL + rearSplit) / 2, 0.62, -1);
        partition('x', hallBack, rearSplit, rearEnd, (rearSplit + rearEnd) / 2, 0.62, -1);
        // Some houses have a broad opening between kitchen and sitting room.
        partition('z', rearSplit, innerB, hallBack, (innerB + hallBack) / 2, plan === 4 ? 1.15 : 0.62, 1);

        const room = (kind, left, right, back, front) => {
          const r = { kind, left: left + t, right: right - t, back: back + t, front: front - t };
          rooms.push(r);
          return r;
        };
        const swapped = plan === 2 || plan === 4;
        const first = room(swapped ? 'bathroom' : 'bedroom', innerL, firstRight, frontBack, innerF);
        const second = room(swapped ? 'bedroom' : 'bathroom', firstRight, bathRight, frontBack, innerF);
        const bedroom = swapped ? second : first, bath = swapped ? first : second;
        room('entrance', bathRight, flexLeft, frontBack, innerF);
        room('corridor', innerL, innerR, hallBack, frontBack);
        const kitchen = room('kitchen', innerL, rearSplit, innerB, hallBack);
        const living = room('living', rearSplit, rearEnd, innerB, hallBack);
        // Keep the entire corridor, entrance and stair approach clear.
        occupy(innerL, hallBack - t, innerR, frontBack + t);
        occupy(bathRight - t, frontBack, enclosedFlex ? flexLeft : innerR, innerF + 0.1);
        occupy(stairL - 0.03, stairEndZ - 0.14, stairR + 0.06, stairStartZ + 0.05);
        const furnish = (r, asset, candidates, hw, hd, colH, scale = 1, rot = 0) => {
          for (const [x, z] of candidates) {
            if (x - hw < r.left || x + hw > r.right || z - hd < r.back || z + hd > r.front) continue;
            if (put(asset, x, z, rot, scale, hw, hd, 0, colH)) return true;
          }
          return false;
        };
        const cx = r => (r.left + r.right) / 2, cz = r => (r.back + r.front) / 2;
        furnish(bedroom, 'bed', [[cx(bedroom), bedroom.front - 0.90], [cx(bedroom), cz(bedroom)]], 0.64, 0.89, 0.72, 0.9);
        furnish(bedroom, 'wardrobe', [[bedroom.left + 0.48, bedroom.back + 0.35]], 0.48, 0.32, 1.5, 0.75);
        const bx = cx(bath), bz = bath.front - 0.50;
        if (bath.right - bath.left >= 1.65 && free(bx - 0.82, bz - 0.38, bx + 0.82, bz + 0.38)) {
          fixtures.push({ kind: 'bath', x: bx, z: bz, y: F, w: 1.65, d: 0.78 });
          occupy(bx - 0.82, bz - 0.38, bx + 0.82, bz + 0.38);
          add(bx, bz, 0.81, 0.37, F, F + 0.55);
        }
        const basinZ = bath.front - 1.2;
        if (free(bx - 0.26, basinZ - 0.23, bx + 0.26, basinZ + 0.23)) {
          fixtures.push({ kind: 'basin', x: bx, z: basinZ, y: F, w: 0.55, d: 0.48 });
          occupy(bx - 0.26, basinZ - 0.23, bx + 0.26, basinZ + 0.23);
          add(bx, basinZ, 0.25, 0.22, F, F + 0.85);
        }
        push('cauldron', hearth.x + 0.2, F, hearth.z + 0.65, 0, 0.8, null);
        furnish(kitchen, 'table', [[cx(kitchen), cz(kitchen)], [kitchen.left + 0.7, cz(kitchen)], [cx(kitchen), cz(kitchen) - 0.7]], 0.63, 0.57, 0.74);
        furnish(kitchen, 'stool', [[cx(kitchen), cz(kitchen) + 0.9]], 0.24, 0.25, 0.45);
        // A worktop against the outer wall leaves the passage to the hall clear.
        const kx = kitchen.left + 0.32, kz = cz(kitchen);
        const kw = 0.56, kd = Math.min(1.7, (kitchen.front - kitchen.back) * 0.65);
        if (kd > 0.7 && free(kx - kw / 2, kz - kd / 2, kx + kw / 2, kz + kd / 2)) {
          decor.push({ kind: 'counter', x: kx, z: kz, y: F, w: kw, d: kd });
          occupy(kx - kw / 2, kz - kd / 2, kx + kw / 2, kz + kd / 2);
          add(kx, kz, kw / 2, kd / 2, F, F + 0.85);
        }

        furnish(living, 'bench', [[cx(living), living.back + 0.4]], 0.63, 0.27, 0.45);
        furnish(living, 'table', [[cx(living), cz(living)], [living.right - 0.6, cz(living)], [cx(living), cz(living) + 0.8]], 0.47, 0.42, 0.6, 0.75);
        furnish(living, 'stool', [[cx(living) + 0.85, cz(living)], [living.right - 0.3, cz(living) + 0.7]], 0.24, 0.25, 0.45);
        const rw = Math.min(2.6, living.right - living.left - 0.25);
        const rd = Math.min(2.0, living.front - living.back - 0.25);
        if (rw > 1 && rd > 1) decor.push({ kind: 'rug', x: cx(living), z: cz(living), y: F, w: rw, d: rd });

        if (enclosedFlex) {
          const flex = room(plan === 3 ? 'dining' : 'bedroom', flexLeft, innerR, frontBack, innerF);
          if (plan === 3) {
            const tx = cx(flex), tz = cz(flex);
            if (furnish(flex, 'table', [[tx, tz], [tx, flex.front - 0.60]], 0.63, 0.57, 0.74)) {
              furnish(flex, 'bench', [[tx, tz - 0.88], [tx, tz + 0.88]], 0.63, 0.27, 0.45);
              furnish(flex, 'stool', [[tx, tz + 0.88], [tx + 0.9, tz]], 0.24, 0.25, 0.45);
              push('candelabra', tx, F + 0.78, tz, 0, 0.55, null);
            }
          } else furnish(flex, 'bed', [[cx(flex), flex.front - 0.90]], 0.64, 0.89, 0.72, 0.9);
        } else {
          room(storeys > 1 ? 'stairs' : 'flex', flexLeft, innerR, frontBack, innerF);
        }
        push('walltorch', gapHalf + 0.55, F + 1.32, innerF - 0.11, 180, 1, null);
      } else {
      // ---- ground floor: bedroom, kitchen, living/dining ----------------
      // doorway lane and staircase strip stay clear
      occupy(-0.62, innerB + 0.5, 0.62, innerF + 0.2);
      occupy(stairL - 0.03, stairEndZ - 0.14, stairR + 0.06, stairStartZ + 0.05);

      // double bed against the back wall, right of the hearth
      for (const bx of [innerL + 2.12, innerL + 1.95]) {
        if (put('bed', bx, innerB + 0.70, 0, 1, 0.97, 0.70, 0, 0.75, 0.02)) break;
      }
      // cauldron on the kitchen side of the hearth
      put('cauldron', innerL + 0.58, innerB + 1.08, 0, 0.8, 0.42, 0.42, 0, 0);
      // dining table with a bench in front, a stool at the end and a candelabra
      let tableX = -1.32, tableZ = innerF - 1.24, tablePlaced = false;
      for (const tx of [-1.32, innerL + 0.70, -1.65, innerL + 0.95]) {
        if (tx - 0.63 > bounds.l && tx + 0.63 < bounds.r && put('table', tx, tableZ, 0, 1, 0.63, 0.57, 0, 0.74)) {
          tableX = tx; tablePlaced = true; break;
        }
      }
      if (tablePlaced) {
        put('bench', tableX, tableZ + 0.85, 0, 1, 0.63, 0.27, 0, 0.45, 0.05);
        put('stool', tableX, tableZ - 0.85, 0, 1, 0.24, 0.25, 0, 0.45, 0.08);
        push('candelabra', tableX, F + 0.78, tableZ, 0, 0.55, null);
        const rw = Math.min(1.8, (bounds.r - bounds.l) * 0.4);
        decor.push({ kind: 'rug', x: tableX, z: tableZ, y: F, w: rw, d: 1.65 });
      }
      // wardrobe: left wall behind the table, or the front-left corner
      const wSpots = [
        [innerL + 0.41, innerB + 2.55, 90], [innerL + 0.41, innerB + 1.85 + 0.66, 90],
        [innerL + 0.69, innerF - 0.41, 0], [innerL + 0.69, innerB + 2.6, 0]
      ];
      for (const [wx, wz, wrot] of wSpots) {
        const hw = wrot === 90 ? 0.41 : 0.69, hd = wrot === 90 ? 0.69 : 0.41;
        if (put('wardrobe', wx, wz, wrot, 1, hw, hd, 0, 1.9, 0.05)) break;
      }
      // bookshelf against the back wall right of the bed, when the house is wide
      for (const sx of [innerL + 4.2, innerL + 4.05]) {
        if (put('bookshelf', sx, innerB + 0.58, 0, 1, 0.93, 0.58, 0, 1.8, 0.05)) break;
      }
      // wall torch beside the door (right-hand jamb, clear of the table side)
      push('walltorch', gapHalf + 0.55, F + 1.32, innerF - 0.11, 180, 1, null);
      // chandelier hanging from the living-room ceiling (top meets the ceiling)
      const ceilY = storeys > 1 ? H + F - 0.03 : H - 0.03;
      push('chandelier', tablePlaced ? tableX : 0, ceilY - 0.80, tablePlaced ? tableZ : 0, 0, 1, null);

      }
    }
    if (!abandoned) {
      // Upper storeys have separate rooms and furniture.
      for (let k = 1; k < storeys; k++) {
        rects = [];
        bounds.l = upperL; bounds.r = upperR; bounds.b = upperB; bounds.f = upperF;
        occupy(stairL - 0.04, stairEndZ - 0.16, upperR + 0.2, upperF + 0.2);
        const y = k * H;
        if (stairL - upperL > 5 && upperF - upperB > 5) {
          const x = (upperL + stairL) / 2, z = upperB + (upperF - upperB) * 0.46;
          const half = 0.65, t = 0.10, base = y + F, top = y + H - 0.08;
          const partition = (a, b, low) => {
            if (b <= a) return;
            const w = { x: (a + b) / 2, z, halfW: (b - a) / 2, halfD: t, base: low, top };
            boxesForRooms.push(w);
            add(w.x, z, w.halfW, t, low, top, true);
            if (low === base) occupy(a, z - t, b, z + t);
          };
          partition(upperL, x - half, base);
          partition(x + half, stairL, base);
          partition(x - half, x + half, base + 2.34);
          internalDoors.push({ x, z, axis: 'x', width: half * 2, swing: 1, y });
          occupy(x - 0.72, z - 1.1, x + 0.72, z + 1.1);
        }
        for (const bx of [upperL + 0.92, upperL + 1.05]) {
          if (put('bed', bx, upperB + 0.68, 0, 0.92, 0.89, 0.64, y, 0.72, 0.02)) break;
        }
        const tz = Math.min(upperF - 0.78, upperB + 2.4);
        if (put('table', upperL + 0.70, tz, 0, 0.82, 0.52, 0.47, y, 0.64)) {
          put('stool', upperL + 0.70, tz + 0.72, 0, 1, 0.24, 0.25, y, 0, 0);
          put('bookshelf', upperR - 0.60, upperB + 0.58, 0, 0.9, 0.84, 0.53, y, 1.6);
        }
        push('walltorch', upperL + 1.6, y + F + 1.32, upperB + 0.11, 0, 1, null);
      }
    }

    // The top ceiling stops upward movement without becoming a walkable roof.
    if (!abandoned) {
      add(0, 0, W / 2 - 0.25, D / 2 - 0.25, storeys * H - 0.08, storeys * H);
      boxes[boxes.length - 1].overhead = true;
      boxes[boxes.length - 1].ceilingOnly = true;
    }
    return {
      W, D, storeys, H, panelsX, panelW, panelsZ, panelD, floorTop: F,
      doorX, gapHalf, stairX, stairL, stairR, stairStartZ, stairEndZ, stairWidth: STAIR_WIDTH, stairRun: stairRun, stairSteps,
      innerL, innerR, innerB, innerF, upperL, upperR, upperB, upperF, ceilY: storeys * H - 0.06,
      boxes, stairs, upperFloors, furniture, rooms, fixtures, decor, boxesForRooms, internalDoors, hearth, floorKind, abandoned,
      collapsed
    };
  }

  // Test the rotated footprint without constructing a room layout for every shell.
  function insideHouse(o, point, wrapDelta, margin = 0) {
    const dx = wrapDelta ? wrapDelta(point.x, o.x) : o.x - point.x;
    const dz = wrapDelta ? wrapDelta(point.z, o.z) : o.z - point.z;
    const th = (o.rotation || 0) * Math.PI / 180;
    const c = Math.cos(th), s = Math.sin(th), scale = HOUSE_SCALE * (o.scale || 1);
    const x = (-dx * c + dz * s) / scale;
    const z = (-dx * s - dz * c) / scale;
    const y = point.y === undefined ? 0 : point.y;
    return Math.abs(x) < Math.max(5.2, o.width || 6) / 2 + margin / scale &&
      Math.abs(z) < Math.max(4.4, o.depth || 4.8) / 2 + margin / scale &&
      y >= (o.y || 0) - 0.8 && y < (o.y || 0) + Math.max(1, o.storeys || 1) * HOUSE_STOREY_H * scale;
  }

  // Standard doorway of an enterable building, in world coordinates. Every
  // inhabited building (house, inn, chief's house, prefecture, castle keep)
  // shares the same front-centre door from houseLayout: `outside` is the foot
  // of the entry steps, `sill` the threshold plane and `inside` a spot just
  // inside the doorway kept free of furniture by the room planner. Abandoned
  // and collapsed shells have no door (the renderer paints a solid panel).
  // `out` is the unit vector pointing from the door straight into the street.
  function doorInfo(o) {
    if (!o) return null;
    const L = houseLayout(o);
    if (L.collapsed || L.abandoned) return null;
    const S = HOUSE_SCALE * (o.scale || 1);
    const th = ((o.rotation || 0) * Math.PI) / 180;
    const c = Math.cos(th), s = Math.sin(th);
    const pt = (lx, lz) => ({ x: o.x + (lx * c + lz * s) * S, z: o.z + (-lx * s + lz * c) * S });
    return {
      building: o.id, rotation: o.rotation || 0,
      outside: pt(0, L.D / 2 + 1.0),
      sill: pt(0, L.D / 2),
      inside: pt(0, L.innerF - 0.55),
      floorY: (o.y || 0) + L.floorTop * S,
      halfWidth: L.gapHalf * S, width: L.W * S, depth: L.D * S,
      out: { x: s, z: c }
    };
  }

  // Solid bodies for settlement dressing, walls and ruin pieces: half extents
  // (hw, hd) and height h for boxes, radius r and height h for cylinders.
  // Measured from the extracted GLB bounds (x/z centred, base at y = 0).
  const PROP_COLLIDERS = {
    sw_fence:        { hw: 1.45, hd: 0.14, h: 1.0 },    // scale 1: 2.90 × 0.28 × 1.00; collidersFor scales it (village fences use 1.18 → 1.18 m tall)
    sw_bench:        { hw: 0.7,  hd: 0.34, h: 0.85 },
    sw_trough:       { hw: 0.8,  hd: 0.3,  h: 0.6 },
    sw_hay:          { hw: 0.85, hd: 0.55, h: 1.18 },
    sw_cart:         { hw: 0.7,  hd: 1.4,  h: 1.6 },
    sw_dummy:        { hw: 0.55, hd: 0.3,  h: 1.8 },
    sw_scarecrow:    { hw: 0.55, hd: 0.25, h: 1.9 },
    sw_market:       { hw: 1.5,  hd: 1.0,  h: 3.0 },
    sw_tent:         { hw: 2.4,  hd: 2.2,  h: 4.5 },
    sw_coop:         { hw: 1.05, hd: 1.15, h: 2.0 },
    sw_cottage:      { hw: 2.9,  hd: 2.65, h: 6.0 },
    sw_barn:         { hw: 4.1,  hd: 3.6,  h: 8.0 },
    sw_windmill:     { r: 2.7,  h: 11.4 },
    sw_watchtower:   { hw: 2.5,  hd: 2.6,  h: 10.0 },
    sw_chapel:       { hw: 4.0,  hd: 4.7,  h: 9.0 },
    sw_shrine:       { hw: 0.55, hd: 0.32, h: 1.6 },
    sw_rowboat:      { hw: 1.05, hd: 1.65, h: 1.0 },
    sw_wheelbarrow:  { hw: 0.32, hd: 0.7,  h: 0.9 },
    sw_hedge:        { hw: 1.05, hd: 0.5,  h: 0.9 },
    siege_launcher:  { hw: 0.67, hd: 1.2,  h: 1.65 },
    harbour_post:    { r: 0.26,  h: 1.36 },
    harbour_cannon:  { hw: 0.33, hd: 0.7,  h: 0.64 },
    harbour_flag:    { hw: 0.3,  hd: 0.2,  h: 2.47 },
    harbour_chest:   { hw: 0.43, hd: 0.27, h: 0.54 },
    harbour_anchor:  { hw: 0.5,  hd: 0.4,  h: 1.52 },
    kk_wall_broken:  { hw: 2.0,  hd: 0.5,  h: 4.0 },
    kk_wall_cracked: { hw: 2.0,  hd: 0.65, h: 4.0 },
    kk_wall_half:    { hw: 1.0,  hd: 0.5,  h: 4.0 },
    kk_pillar:       { r: 0.75, h: 4.0 },
    kk_column:       { r: 0.35, h: 1.4 },
    kk_rubble_large: { hw: 3.4,  hd: 1.5,  h: 3.5 },
    kk_rubble_half:  { hw: 1.9,  hd: 1.4,  h: 3.5 },
    kk_chest:        { hw: 0.85, hd: 0.95, h: 0.8 },
    'Roof_Front_Brick4': { hw: 1.05, hd: 0.3, h: 2.2 }
  };

  function collidersFor(world) {
    const out = [];
    for (const o of world.objects) {
      if (o.kind === 'building') {
        const L = houseLayout(o);
        const th = ((o.rotation || 0) * Math.PI) / 180;
        const c = Math.cos(th), s = Math.sin(th);
        const S = HOUSE_SCALE * (o.scale || 1);
        if (L.collapsed) {
          // a collapsed shell stays solid
          out.push({
            type: 'box', id: o.id, x: o.x, z: o.z, yaw: -th,
            halfW: (L.W / 2 + 0.12) * S, halfD: (L.D / 2 + 0.12) * S,
            base: o.y, top: o.y + 6.4 * L.storeys * S
          });
          continue;
        }
        for (let i = 0; i < L.boxes.length; i++) {
          const b = L.boxes[i];
          const xp = b.x * S, zp = b.z * S;
          out.push({
            type: 'box', id: o.id + '-w' + i,
            x: o.x + xp * c + zp * s, z: o.z - xp * s + zp * c, yaw: -th,
            halfW: b.halfW * S, halfD: b.halfD * S,
            base: o.y + b.base * S, top: o.y + b.top * S,
            overhead: b.overhead, ceilingOnly: b.ceilingOnly,
            // walls carry the roof volume too, so the chase camera cannot
            // slip inside a roof that overhangs the wall line
            camTop: b.wall ? o.y + 6.4 * L.storeys * S : undefined
          });
        }
      } else if (o.kind === 'tree') {
        const sc = o.scale || 1, angle = (o.rotation || 0) * Math.PI / 180;
        const c = Math.cos(angle), s = Math.sin(angle), y = o.y - (o.sink || 0.02);
        const trunkH = o.asset === 'CommonTree_3' ? 7.8 : 6.5;
        out.push({ type: 'cylinder', id: o.id, x: o.x, z: o.z, radius: 0.42 * sc, base: y, top: y + trunkH * sc });
        for (const [i, b] of ((trees && trees[o.asset]) || []).entries()) {
          const [x, z, yaw, halfW, halfD, base, top] = b;
          out.push({ type: 'box', id: o.id + '-branch-' + i,
            x: o.x + (x * c + z * s) * sc, z: o.z + (-x * s + z * c) * sc,
            yaw: yaw - angle, halfW: halfW * sc, halfD: halfD * sc,
            base: y + base * sc, top: y + top * sc, overhead: true });
        }
      } else if (o.kind === 'rock') {
        const r = 0.75 * (o.scale || 1);
        out.push({ type: 'cylinder', id: o.id, x: o.x, z: o.z, radius: r, base: o.y - 0.2, top: o.y + 1.1 * (o.scale || 1) });
      } else if (o.kind === 'prop' && o.asset === 'well') {
        out.push({ type: 'cylinder', id: o.id, x: o.x, z: o.z, radius: 1.45 * (o.scale || 1) / 1.98, base: o.y, top: o.y + 3.05 * (o.scale || 1) / 1.98 });
      } else if (o.kind === 'prop' && o.asset === 'lamp') {
        out.push({ type: 'cylinder', id: o.id, x: o.x, z: o.z, radius: 0.32 * (o.scale || 1) / 2.78, base: o.y, top: o.y + 3.55 * (o.scale || 1) / 2.78 });
      } else if (o.kind === 'waypoint') {
        // the standing-stone waypoint at the heart of each settlement
        const sc = o.scale || 1;
        out.push({ type: 'cylinder', id: o.id, x: o.x, z: o.z, radius: 0.85 * sc, base: o.y, top: o.y + 2.5 * sc });
      } else if (o.kind === 'fortTower') {
        out.push({ type: 'cylinder', id: o.id, x: o.x, z: o.z, radius: o.radius + 0.4,
          base: o.y - (o.embed || 2), top: o.y + o.height + 0.95 });
      } else if (o.kind === 'wall') {
        // Intact fortification masonry (towns, cities, gatehouses). The mesh
        // is built by the renderer with Y euler = o.rotation; PlayCanvas maps
        // that to planar (cos r, −sin r) for local +x, so the collider yaw
        // must be −rotation to sit exactly on the mesh (same as houses).
        const r = ((o.rotation || 0) * Math.PI) / 180;
        const th = -r;
        const len = o.length || 5.4, thk = o.thickness || 1.4;
        if (o.gate) {
          // Gatehouse: two solid piers flank the lane and the arch/lintel is
          // solid above the clearance (the camera and projectiles cannot pass
          // through the masonry), while the opening between the piers stays
          // walkable. Pier centres sit at local ±(length/2 − pier/2) along the
          // gate tangent (local +x of the renderer mesh).
          const pier = o.pier || 1.5;
          const top = o.y + (o.height || 8) + (o.merlon || 0.9);
          for (const sgn of [-1, 1]) {
            const off = sgn * (len / 2 - pier / 2);
            out.push({
              type: 'box', id: o.id + ':pier' + (sgn < 0 ? 'a' : 'b'),
              x: o.x + off * Math.cos(r), z: o.z - off * Math.sin(r), yaw: th,
              halfW: pier / 2 + 0.1, halfD: thk / 2,
              base: o.y - (o.embed || 2.4), top
            });
          }
          out.push({
            type: 'box', id: o.id + ':arch', x: o.x, z: o.z, yaw: th,
            halfW: len / 2 + 0.3, halfD: thk / 2,
            base: o.y + (o.clearance || 4.6), top
          });
        } else {
          // continuous coverage: each box overlaps its neighbours' shared end
          // points by 16 cm, and reaches `embed` below its foot so sloping
          // ground never opens a slot under it; battlement tops are included
          out.push({
            type: 'box', id: o.id, x: o.x, z: o.z, yaw: th,
            halfW: len / 2 + 0.16, halfD: thk / 2,
            base: o.y - (o.embed || 2), top: o.y + (o.height || 7) + (o.merlon || 0.85)
          });
        }
      } else if (o.kind === 'bridge') {
        // global bridge deck: a flat box walked across above the river channel
        // (deck top = o.y; the terrain under it stays carved as the riverbed)
        out.push({
          type: 'box', id: o.id, x: o.x, z: o.z, yaw: o.yaw || 0,
          halfW: o.length / 2, halfD: o.width / 2, base: o.y - 0.9, top: o.y
        });
      } else if (o.kind === 'prop' || o.kind === 'ruin') {
        // settlement dressing, fences and ruin pieces with solid bodies.
        // Box yaw is −rotation so every rotated prop collider matches the
        // renderer's Y euler (a 45° wall probe on either side now hits).
        const col = PROP_COLLIDERS[o.asset];
        const sc = o.scale || 1, sy = sc * (o.sy || 1);   // sy: vertical stretch (tall watchtowers)
        if (col && col.r) {
          out.push({ type: 'cylinder', id: o.id, x: o.x, z: o.z, radius: col.r * sc, base: o.y, top: o.y + col.h * sy });
        } else if (col) {
          out.push({
            type: 'box', id: o.id, x: o.x, z: o.z, yaw: -((o.rotation || 0) * Math.PI) / 180,
            halfW: col.hw * sc, halfD: col.hd * sc, base: o.y, top: o.y + col.h * sy
          });
        } else if (o.kind === 'ruin') {
          out.push({
            type: 'box', id: o.id, x: o.x, z: o.z, yaw: -((o.rotation || 0) * Math.PI) / 180,
            halfW: 1.05, halfD: 0.22, base: o.y, top: o.y + 3.1
          });
        }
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
      // 8.2 m/s against 22 m/s² gravity peaks at 1.53 m: clears a 1.0 m village fence
      // with room for the capsule and the animation's take-off
      this.jumpSpeed = 8.2;
      this.gravity = 22;
      this.position = { x: world.spawn.x, y: 0, z: world.spawn.z };
      this.velocity = { x: 0, y: 0, z: 0 };
      this.grounded = true;
      this.surface = 'organic';
      this.wading = false;
      this.swimming = false;
      this.stepPhase = 0;
      this.position.y = this.groundAt(this.position.x, this.position.z) + 0.02;
      this.lastMove = { x: 0, z: 0 };
    }

    set colliders(list) {
      this._colliders = list;
      const grid = new Map(), wrap = this.world.wrap || (v => v), cell = 16;
      for (const c of list) {
        const r = (c.type === 'box' ? Math.hypot(c.halfW, c.halfD) : c.radius) + 2;
        for (let iz = Math.floor((c.z - r) / cell); iz <= Math.floor((c.z + r) / cell); iz++) {
          for (let ix = Math.floor((c.x - r) / cell); ix <= Math.floor((c.x + r) / cell); ix++) {
            const key = Math.floor(wrap((ix + 0.5) * cell) / cell) + ',' + Math.floor(wrap((iz + 0.5) * cell) / cell);
            if (!grid.has(key)) grid.set(key, []);
            grid.get(key).push(c);
          }
        }
      }
      this._colliderGrid = grid;
    }

    get colliders() { return this._colliders; }

    nearbyColliders(x, z) {
      const wrap = this.world.wrap || (v => v);
      return this._colliderGrid.get(Math.floor(wrap(x) / 16) + ',' + Math.floor(wrap(z) / 16)) || [];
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

    // Ground under the capsule: the terrain, plus any collider top at or below
    // `reachY`. Callers pass feet + stepHeight when walking so floors, door
    // steps and stair treads can be climbed, and feet + a hair when falling.
    standableAt(x, z, reachY, margin) {
      let y = this.groundAt(x, z);
      const m = margin === undefined ? this.radius * 0.6 : margin;
      for (const c0 of this.nearbyColliders(x, z)) {
        if (c0.ceilingOnly || c0.top > reachY) continue;
        if (c0.top < y - 0.5) continue;
        const c = this.relCollider(c0, x, z);
        if (c.type === 'box') {
          const cos = Math.cos(-c.yaw), sin = Math.sin(-c.yaw);
          const dx = x - c.x, dz = z - c.z;
          const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
          // supported while the capsule's core is over the tread; keeps stairs
          // from lifting the player two steps early (blocking probes use the
          // full radius so a leading edge can start the climb)
          if (Math.abs(lx) <= c.halfW + m && Math.abs(lz) <= c.halfD + m) y = Math.max(y, c.top);
        } else {
          if (Math.hypot(x - c.x, z - c.z) <= c.radius + m) y = Math.max(y, c.top);
        }
      }
      return y;
    }

    // Highest obstacle top the capsule may walk over from where it stands.
    // Normally feet + stepHeight; on stairs the capsule overlaps the next two
    // treads at once, so anything within one stride of the current support counts.
    stepCeiling(x, z, feetY) {
      const support = this.standableAt(x, z, feetY + this.stepHeight, this.radius);
      return Math.max(feetY, support) + this.stepHeight + 1e-4;
    }

    blockedByCollider(x, z, feetY) {
      let ceiling = null;
      for (const c0 of this.nearbyColliders(x, z)) {
        if (c0.ceilingOnly || feetY + this.height <= c0.base) continue;
        if (ceiling === null) ceiling = this.stepCeiling(x, z, feetY);
        if (ceiling >= c0.top) continue;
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
      let ceiling = null;
      for (let iter = 0; iter < 3; iter++) {
        let moved = false;
        for (const c0 of this.nearbyColliders(px, pz)) {
          if (c0.ceilingOnly || feetY + this.height <= c0.base) continue;
          if (ceiling === null) ceiling = this.stepCeiling(px, pz, feetY);
          if (ceiling >= c0.top) continue;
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
      // wind flight (Wind Flight / flight-woven spells): no gravity, Space
      // climbs, Ctrl/C dives and letting go hovers in place
      const fly = !!input.fly;
      // deep water is swum at a steady stroke; shallows are waded slowly
      const waterMul = this.swimming ? 0.5 : this.wading ? 0.55 : 1;
      const speed = (sprint ? this.sprintSpeed : this.speed) * waterMul * (input.speedMult || 1);

      // horizontal acceleration with ground/air friction
      const wish = input.wish || { x: 0, z: 0 };
      const wishLen = Math.hypot(wish.x, wish.z);
      const accel = this.grounded || fly ? 46 : 12;
      const targetX = wishLen > 0 ? (wish.x / wishLen) * speed : 0;
      const targetZ = wishLen > 0 ? (wish.z / wishLen) * speed : 0;
      this.velocity.x += clamp(targetX - this.velocity.x, -accel * dt, accel * dt);
      this.velocity.z += clamp(targetZ - this.velocity.z, -accel * dt, accel * dt);
      if (wishLen === 0 && (this.grounded || fly)) {
        const damp = Math.max(0, 1 - 12 * dt);
        this.velocity.x *= damp;
        this.velocity.z *= damp;
      }

      if (fly) {
        const climb = input.ascend ? 1 : input.descend ? -1 : 0;
        const targetVy = climb * (input.climbSpeed || 5.6);
        this.velocity.y += clamp(targetVy - this.velocity.y, -26 * dt, 26 * dt);
        this.grounded = false;
      } else {
        // jump (not from open water: there is nothing to push off)
        if (input.jump && this.grounded && !this.swimming) {
          this.velocity.y = this.jumpSpeed * (input.jumpMult || 1);
          this.grounded = false;
        }
        // gravity
        this.velocity.y -= this.gravity * dt;
      }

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
        if (!fly && g > feetY + this.stepHeight && w.slope(nx, nz) > this.maxSlope) return false;
        if (this.blockedByCollider(nx, nz, feetY)) return false;
        return true;
      };

      let dx = this.velocity.x * dt, dz = this.velocity.z * dt;
      // river currents: a swimmer or wader is carried downstream (drift is
      // added to the displacement so it still collides with banks and wraps)
      if (!fly && (this.swimming || this.wading) && typeof w.currentAt === 'function') {
        const cur = w.currentAt(this.position.x, this.position.z);
        if (cur && cur.speed > 0.02) { dx += cur.x * cur.speed * dt; dz += cur.z * cur.speed * dt; }
      }
      const startX = this.position.x, startZ = this.position.z;
      if (!tryMove(dx, dz)) {
        if (tryMove(dx, 0)) { dz = 0; } else if (tryMove(0, dz)) { dx = 0; } else { dx = 0; dz = 0; }
      }
      const moved = this.resolve(startX + dx, startZ + dz, feetY);
      this.position.x = wrap ? wrap(moved.x) : moved.x;
      this.position.z = wrap ? wrap(moved.z) : moved.z;

      // vertical + ground (terrain and steppable collider tops)
      this.position.y += this.velocity.y * dt;
      if (this.velocity.y > 0) {
        const oldHead = feetY + this.height;
        for (const c0 of this.nearbyColliders(this.position.x, this.position.z)) {
          if (!c0.overhead || oldHead > c0.base + 0.01 || this.position.y + this.height < c0.base) continue;
          const c = this.relCollider(c0, this.position.x, this.position.z);
          if (!collideCircleBox(this.position.x, this.position.z, this.radius, c)) continue;
          this.position.y = Math.min(this.position.y, c0.base - this.height);
        }
        if (this.position.y < feetY + this.velocity.y * dt) this.velocity.y = 0;
      }
      const wasGrounded = this.grounded;
      let ground = this.groundAt(this.position.x, this.position.z);
      const surf = w.surface(this.position.x, this.position.z);
      this.surface = surf;
      const wasSwimming = this.swimming;
      if (fly) {
        // hover: never sink into terrain or water, but no ceiling — while
        // flight is active the climber may rise as high as it can hold
        const waterFloor = w.waterLevel === undefined ? -Infinity : w.waterLevel + 0.05;
        const floorY = Math.max(ground, waterFloor);
        if (this.position.y < floorY) {
          this.position.y = floorY;
          if (this.velocity.y < 0) this.velocity.y = 0;
        }
        this.grounded = false;
        this.swimming = false;
        this.wading = false;
      } else {
        if (this.velocity.y <= 0.01) {
          const reach = Math.max(this.position.y, feetY) + (wasGrounded ? this.stepHeight : 0.05);
          const support = this.standableAt(this.position.x, this.position.z, reach);
          if (support > ground) ground = support;
        }
        if (wasGrounded && this.velocity.y <= 0.01 && ground < this.position.y && this.position.y - ground <= this.stepHeight) {
          // walking down steps: stick to the lower support instead of launching off
          this.position.y = ground;
          this.velocity.y = 0;
          this.grounded = true;
        } else if (this.position.y <= ground) {
          this.position.y = ground;
          this.velocity.y = 0;
          this.grounded = true;
        } else if (this.position.y > ground + 0.08) {
          this.grounded = false;
        }

        // water and surface bookkeeping: chest-deep shallows are waded, deeper
        // water (lakes, rivers, the open ocean) is swum with the head above the
        // surface and the feet well below it
        // depth is measured to the surface actually underfoot, so a bridge
        // deck (or any collider top) over a deep channel is firm standing
        const depth = w.waterLevel - ground;
        this.swimming = surf === 'water' && depth > 1.25;
        this.wading = !this.swimming && (surf === 'water' || this.position.y < w.waterLevel - 0.15);
        if (this.swimming) {
          const floatY = w.waterLevel - 1.12;
          if (this.position.y < floatY) {
            this.position.y = floatY;
            if (this.velocity.y < 0) this.velocity.y = 0;
          }
          this.grounded = false;
        } else if (this.wading) {
          this.position.y = Math.max(this.position.y, w.waterLevel - 0.55);
        }
      }
      if (wasSwimming !== this.swimming) this.stepPhase = 0;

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

  return { Controller, collidersFor, insideHouse, collideCircleBox, collideCircleCylinder, houseLayout, doorInfo, HOUSE_SCALE, HOUSE_STOREY_H, HOUSE_FLOOR_TOP, PROP_COLLIDERS };
});
