/*
 * Vaelwyn map helpers — the geometry and bookkeeping behind the minimap and
 * the full-screen continent map, kept free of PlayCanvas, the DOM and the
 * canvas so the rules can be tested in node (tests/mapui.test.cjs).
 *
 *  - rotation maths for the player-centred minimap (the arrow always points
 *    up; terrain, roads, markers and the compass rotate with the view);
 *  - custom markers: validation, add / rename / remove, nearest pick;
 *  - what the map is allowed to reveal: major cities are common knowledge,
 *    every other site waits for exploration, a chart or the grand atlas;
 *  - zoom/pan clamping inside one continent;
 *  - greedy label placement that keeps names from overlapping each other or
 *    the symbols they belong to at any zoom.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynMap = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const MAX_MARKERS = 80;
  const MAX_NAME = 36;

  // ---- rotation (minimap) ---------------------------------------------------
  // Screen offsets are (u right, v down). World forward at yaw is
  // (-sin yaw, -cos yaw) and must map to (0, -1) on screen so the traveller's
  // arrow always points up.
  function rotOffset(dx, dz, rad) {
    const c = Math.cos(rad), s = Math.sin(rad);
    return { u: dx * c - dz * s, v: dx * s + dz * c };
  }
  function unrotOffset(u, v, rad) {
    const c = Math.cos(rad), s = Math.sin(rad);
    return { dx: u * c + v * s, dz: -u * s + v * c };
  }
  // Screen position of a world compass point (N/E/S/W) on the minimap ring.
  function compassScreen(letter, rad, radius) {
    const dir = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] }[letter] || [0, -1];
    const p = rotOffset(dir[0] * radius, dir[1] * radius, rad);
    return { x: p.u, y: p.v };
  }

  // ---- custom markers -------------------------------------------------------
  function cleanName(name, fallback) {
    let s = String(name == null ? '' : name).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
    if (!s) s = fallback || '';
    return s;
  }
  function validCoord(v, half) {
    return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= (half || 1e9);
  }
  // Stored markers survive saves and reloads: keep only well-formed entries.
  function sanitizeMarkers(raw, half) {
    const out = [];
    if (!Array.isArray(raw)) return out;
    const seen = new Set();
    for (const m of raw) {
      if (!m || typeof m !== 'object') continue;
      if (!validCoord(m.x, half) || !validCoord(m.z, half)) continue;
      let id = String(m.id == null ? '' : m.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, x: m.x, z: m.z, name: cleanName(m.name, 'Marker') });
      if (out.length >= MAX_MARKERS) break;
    }
    return out;
  }
  function nextMarkerId(markers) {
    let best = 0;
    for (const m of markers || []) {
      const n = /^m(\d+)$/.exec(m.id || '');
      if (n) best = Math.max(best, parseInt(n[1], 10));
    }
    return 'm' + (best + 1);
  }
  function addMarker(markers, x, z, name, half) {
    const list = Array.isArray(markers) ? markers : [];
    if (list.length >= MAX_MARKERS) return { markers: list, marker: null, reason: 'full' };
    if (!validCoord(x, half) || !validCoord(z, half)) return { markers: list, marker: null, reason: 'coords' };
    const id = nextMarkerId(list);
    const marker = { id, x, z, name: cleanName(name, 'Marker ' + id.slice(1)) };
    return { markers: list.concat([marker]), marker, reason: null };
  }
  function renameMarker(markers, id, name) {
    return (markers || []).map((m) => (m.id === id ? { id: m.id, x: m.x, z: m.z, name: cleanName(name, m.name) } : m));
  }
  function removeMarker(markers, id) {
    return (markers || []).filter((m) => m.id !== id);
  }
  function findMarker(markers, id) {
    return (markers || []).find((m) => m.id === id) || null;
  }
  // Nearest marker to a world point within maxDist metres (already wrapped
  // deltas, or the caller's own distance function via distFn).
  function nearestMarker(markers, x, z, maxDist, distFn) {
    let best = null, bestD = maxDist;
    for (const m of markers || []) {
      const d = distFn ? distFn(x, z, m.x, m.z) : Math.hypot(m.x - x, m.z - z);
      if (d <= bestD) { best = m; bestD = d; }
    }
    return best ? { marker: best, dist: bestD } : null;
  }

  // ---- what the map reveals ------------------------------------------------
  // Major cities (and the home town) are known to everyone from the start;
  // showing them on the map never kindles their waypoint, so fast travel
  // still has to be earned. Everything else follows exploration rules.
  function isMajor(kind) {
    return kind === 'city' || kind === 'home';
  }
  function placeKnown(place, explorationKnown) {
    if (!place) return false;
    if (isMajor(place.kind)) return true;
    return !!explorationKnown;
  }

  // ---- view clamping --------------------------------------------------------
  // bounds: { minX, maxX, minZ, maxZ } in the same frame as (x, z); the view
  // shows W x H pixels at `scale` pixels per metre.
  function clampScale(scale, bounds, W, H, maxScale) {
    const bw = Math.max(1, bounds.maxX - bounds.minX), bh = Math.max(1, bounds.maxZ - bounds.minZ);
    const fit = Math.min(W / bw, H / bh);
    const hi = Math.max(fit * 1.001, maxScale || 1.6);
    return Math.min(hi, Math.max(fit * 0.98, Number.isFinite(scale) ? scale : fit));
  }
  function clampCenter(x, z, scale, bounds, W, H, margin) {
    const m = margin === undefined ? 40 : margin;
    const hw = W / (2 * scale), hh = H / (2 * scale);
    const loX = bounds.minX - m, hiX = bounds.maxX + m, loZ = bounds.minZ - m, hiZ = bounds.maxZ + m;
    let cx, cz;
    if (hiX - loX <= hw * 2) cx = (loX + hiX) / 2;
    else cx = Math.min(hiX - hw, Math.max(loX + hw, x));
    if (hiZ - loZ <= hh * 2) cz = (loZ + hiZ) / 2;
    else cz = Math.min(hiZ - hh, Math.max(loZ + hh, z));
    return { x: cx, z: cz };
  }
  // Zoom about a screen anchor: keeps the world point under the cursor fixed.
  // Returns the new { x, z, scale } (x, z in the view's own frame, before clamping).
  function zoomAt(view, anchorX, anchorY, W, H, newScale) {
    const wx = view.x + (anchorX - W / 2) / view.scale;
    const wz = view.z + (anchorY - H / 2) / view.scale;
    return { x: wx - (anchorX - W / 2) / newScale, z: wz - (anchorY - H / 2) / newScale, scale: newScale };
  }

  // ---- label placement ------------------------------------------------------
  function rectsOverlap(a, b, pad) {
    const p = pad || 0;
    return !(a.x + a.w + p <= b.x || b.x + b.w + p <= a.x || a.y + a.h + p <= b.y || b.y + b.h + p <= a.y);
  }
  // Candidate label boxes around an anchor (icon centre at px, py). Each entry
  // is the label rect {x, y, w, h} and the text anchor {tx, ty, align}.
  function labelCandidates(px, py, w, h, gap) {
    const g = gap === undefined ? 6 : gap;
    const half = h / 2;
    return [
      { x: px + g, y: py - half, w, h, tx: px + g, ty: py, align: 'left' },
      { x: px - g - w, y: py - half, w, h, tx: px - g, ty: py, align: 'right' },
      { x: px - w / 2, y: py - g - h, w, h, tx: px, ty: py - g - half, align: 'center' },
      { x: px - w / 2, y: py + g, w, h, tx: px, ty: py + g + half, align: 'center' },
      { x: px + g * 0.7, y: py - g - h, w, h, tx: px + g * 0.7, ty: py - g - half, align: 'left' },
      { x: px + g * 0.7, y: py + g, w, h, tx: px + g * 0.7, ty: py + g + half, align: 'left' }
    ];
  }
  // items: [{ id, text, px, py, w, h, priority, gap, force }] where w/h are the
  // measured text size. `blocked` rects are already taken (icons, player,
  // canvas edges are handled here). Returns placed labels keyed by item id:
  // [{ id, tx, ty, align, x, y, w, h }]. When `force` is set the first
  // candidate is used even if it collides (selected marker / player marker).
  function layoutLabels(items, W, H, blocked, pad) {
    const taken = (blocked || []).slice();
    const order = items.slice().sort((a, b) => (b.priority - a.priority) || (a.py - b.py) || (a.px - b.px));
    const out = [];
    for (const it of order) {
      const cands = labelCandidates(it.px, it.py, it.w, it.h, it.gap === undefined ? 6 : it.gap);
      let chosen = null;
      for (const c of cands) {
        if (c.x < 2 || c.y < 2 || c.x + c.w > W - 2 || c.y + c.h > H - 2) continue;
        let hit = false;
        for (const t of taken) { if (rectsOverlap(c, t, pad === undefined ? 2 : pad)) { hit = true; break; } }
        if (!hit) { chosen = c; break; }
      }
      if (!chosen && it.force) {
        // nothing is free: use the least-crowded spot (in-frame preferred)
        let best = null, bestHits = Infinity;
        for (const c of cands) {
          let hits = 0;
          if (c.x < 2 || c.y < 2 || c.x + c.w > W - 2 || c.y + c.h > H - 2) hits += 1000;
          for (const t of taken) { if (rectsOverlap(c, t, pad === undefined ? 2 : pad)) hits++; }
          if (hits < bestHits) { best = c; bestHits = hits; }
        }
        chosen = best;
      }
      if (!chosen) continue;
      taken.push(chosen);
      out.push({ id: it.id, tx: chosen.tx, ty: chosen.ty, align: chosen.align, x: chosen.x, y: chosen.y, w: it.w, h: it.h });
    }
    // return in input order so callers can zip with their draw list
    const byId = new Map(out.map((l) => [l.id, l]));
    return items.map((it) => byId.get(it.id)).filter(Boolean);
  }

  // ---- persistence shape ----------------------------------------------------
  function serializeTarget(t) {
    if (!t || (t.kind !== 'custom' && t.kind !== 'site') || typeof t.id !== 'string' || !t.id) return null;
    return { kind: t.kind, id: t.id.slice(0, 40) };
  }
  function sanitizeTarget(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if ((raw.kind === 'custom' || raw.kind === 'site') && typeof raw.id === 'string' && raw.id.length && raw.id.length <= 40) {
      return { kind: raw.kind, id: raw.id };
    }
    return null;
  }

  return {
    MAX_MARKERS, MAX_NAME,
    rotOffset, unrotOffset, compassScreen,
    cleanName, sanitizeMarkers, nextMarkerId, addMarker, renameMarker, removeMarker, findMarker, nearestMarker,
    isMajor, placeKnown,
    clampScale, clampCenter, zoomAt,
    rectsOverlap, labelCandidates, layoutLabels,
    serializeTarget, sanitizeTarget
  };
});
