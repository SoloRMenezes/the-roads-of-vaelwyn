/*
 * Vaelwyn VFX — pooled sprite particles for spells, impacts and environment
 * feedback. Engine-coupled (uses PlayCanvas), but it never touches the DOM or
 * the game state: the game feeds it particle descriptions and calls update().
 *
 * One dynamic mesh per (texture, blend mode) batch: CPU billboards / ground
 * quads are packed into vertex buffers each frame, so hundreds of particles
 * cost a handful of draw calls. Particles are stored in a flat ring-like pool
 * with a hard cap that scales with the VFX quality setting; distant particles
 * are culled. Textures are the CC0 alpha sprites extracted from the Brackeys
 * VFX bundle into assets/vfx/ (tools/extract-vfx.py).
 */
(function (root) {
  'use strict';

  const TEX_KEYS = [
    'flame_01', 'flame_02', 'flame_04', 'flame_05', 'flame_06',
    'fire_01', 'fire_02',
    'smoke_01', 'smoke_05', 'smoke_07_strong',
    'spark_01', 'spark_02', 'spark_05',
    'star_01', 'star_03', 'star_08',
    'slash_01', 'slash_03',
    'magic_01', 'magic_02', 'magic_03', 'magic_04',
    'symbol_02',
    'circle_01', 'circle_02', 'circle_04',
    'twirl_01', 'twirl_02', 'twirl_03',
    'trace_01', 'trace_04', 'trace_06',
    'light_01', 'light_02',
    'flare_01',
    'dirt_01',
    'effect_02', 'effect_03',
    'scorch_01'
  ];

  const QUALITY_FRAC = [0.35, 0.65, 1.0];
  const QUALITY_CAP = [150, 340, 760];
  const MAX_QUADS = 384;        // per (texture, blend) batch
  const CULL_DIST = 110;        // metres from the camera
  const CULL_DIST2 = CULL_DIST * CULL_DIST;

  const VFX = {
    ready: false,
    pc: null,
    app: null,
    camera: null,
    base: 'assets/vfx/',
    quality: 2,
    textures: {},
    failedTextures: [],
    parts: [],
    cullDist: CULL_DIST
  };

  let batches = Object.create(null);
  let batchList = [];
  let tmpR = null, tmpU = null;
  const zeroVec = [0, 0, 0];

  // ------------------------------------------------------------- shaders
  const SPRITE_VS = `
    precision highp float;
    attribute vec3 aPosition;
    attribute vec2 aUv0;
    attribute vec4 aColor;
    uniform vec3 uCamPos;
    varying vec2 vUv;
    varying vec4 vColor;
    varying float vFade;
    void main(void) {
      vUv = aUv0;
      vColor = aColor;
      float d = distance(aPosition, uCamPos);
      vFade = 1.0 - clamp((d - 58.0) / 50.0, 0.0, 1.0);
      gl_Position = matrix_viewProjection * vec4(aPosition, 1.0);
    }`;
  // additive blending in PlayCanvas is ONE, ONE: premultiply rgb by alpha
  const SPRITE_FS_ADD = `
    precision highp float;
    uniform sampler2D uMap;
    varying vec2 vUv;
    varying vec4 vColor;
    varying float vFade;
    void main(void) {
      vec4 t = texture2D(uMap, vUv);
      float a = t.a * vColor.a * vFade;
      if (a < 0.003) discard;
      gl_FragColor = vec4(t.rgb * vColor.rgb * a, a);
    }`;
  const SPRITE_FS_NORMAL = `
    precision highp float;
    uniform sampler2D uMap;
    varying vec2 vUv;
    varying vec4 vColor;
    varying float vFade;
    void main(void) {
      vec4 t = texture2D(uMap, vUv);
      float a = t.a * vColor.a * vFade;
      if (a < 0.003) discard;
      gl_FragColor = vec4(t.rgb * vColor.rgb, a);
    }`;

  // ------------------------------------------------------------- init / load
  VFX.init = function (pcRef, appRef, cameraRef, opts) {
    VFX.pc = pcRef;
    VFX.app = appRef;
    VFX.camera = cameraRef || null;
    opts = opts || {};
    if (opts.base) VFX.base = opts.base;
    if (opts.quality !== undefined) VFX.quality = clampInt(opts.quality, 0, 2);
    VFX.ready = false;
    return VFX;
  };

  VFX.load = function () {
    if (!VFX.app || !VFX.pc) return Promise.resolve(false);
    const pc = VFX.pc;
    const app = VFX.app;
    const jobs = TEX_KEYS.map((key) => new Promise((ok) => {
      app.assets.loadFromUrl(VFX.base + key + '.png', 'texture', (err, asset) => {
        if (err || !asset || !asset.resource) {
          VFX.failedTextures.push(key);
          ok(false);
          return;
        }
        const t = asset.resource;
        t.name = key;
        try {
          t.addressU = pc.ADDRESS_CLAMP_TO_EDGE;
          t.addressV = pc.ADDRESS_CLAMP_TO_EDGE;
          t.minFilter = pc.FILTER_LINEAR_MIPMAP_LINEAR;
          t.magFilter = pc.FILTER_LINEAR;
        } catch (e) { /* default sampling is fine */ }
        VFX.textures[key] = t;
        ok(true);
      });
    }));
    return Promise.all(jobs).then(() => {
      VFX.ready = Object.keys(VFX.textures).length > 0;
      return VFX.ready;
    });
  };

  VFX.setQuality = function (q) {
    VFX.quality = clampInt(q, 0, 2);
    const cap = QUALITY_CAP[VFX.quality];
    if (VFX.parts.length > cap) VFX.parts.splice(0, VFX.parts.length - cap);
  };

  VFX.setCamera = function (cam) { VFX.camera = cam; };

  function clampInt(v, a, b) {
    v = Number(v);
    if (!Number.isFinite(v)) return a;
    v = Math.round(v);
    return v < a ? a : v > b ? b : v;
  }

  // ------------------------------------------------------------- batch meshes
  function ensureBatch(texKey, blend) {
    const key = texKey + '|' + blend;
    let b = batches[key];
    if (b) return b;
    const pc = VFX.pc;
    const app = VFX.app;
    if (!pc || !app || !VFX.textures[texKey]) return null;
    const mesh = new pc.Mesh(app.graphicsDevice);
    const pos = new Float32Array(MAX_QUADS * 4 * 3);
    const uv = new Float32Array(MAX_QUADS *4 * 2);
    const col = new Float32Array(MAX_QUADS * 4 * 4);
    const idx = new Uint16Array(MAX_QUADS * 6);
    for (let q = 0; q < MAX_QUADS; q++) {
      const v = q * 4, i = q * 6;
      idx[i] = v; idx[i + 1] = v + 1; idx[i + 2] = v + 2;
      idx[i + 3] = v; idx[i + 4] = v + 2; idx[i + 5] = v + 3;
    }
    mesh.setPositions(pos);
    mesh.setUvs(0, uv);
    mesh.setColors(col);
    mesh.setIndices(idx);
    mesh.update(pc.PRIMITIVE_TRIANGLES, false);
    const mat = new pc.ShaderMaterial({
      uniqueName: 'vaelwyn-vfx-' + blend,
      vertexGLSL: SPRITE_VS,
      fragmentGLSL: blend === 'add' ? SPRITE_FS_ADD : SPRITE_FS_NORMAL,
      attributes: {
        aPosition: pc.SEMANTIC_POSITION,
        aUv0: pc.SEMANTIC_TEXCOORD0,
        aColor: pc.SEMANTIC_COLOR
      }
    });
    mat.blendType = blend === 'add' ? pc.BLEND_ADDITIVE : pc.BLEND_NORMAL;
    mat.depthWrite = false;
    mat.depthTest = true;
    mat.cull = pc.CULLFACE_NONE;
    mat.setParameter('uMap', VFX.textures[texKey]);
    mat.setParameter('uCamPos', [0, 0, 0]);
    mat.update();
    const e = new pc.Entity('vfx-' + key, app);
    e.addComponent('render', {
      meshInstances: [new pc.MeshInstance(mesh, mat, e)],
      castShadows: false,
      receiveShadows: false
    });
    const mi = e.render.meshInstances[0];
    mi.castShadow = false;
    mi.receiveShadow = false;
    mi.cull = false;
    e.enabled = false;
    app.root.addChild(e);
    b = {
      key, mesh, entity: e, mat, pos, uv, col, used: 0, prevUsed: 0
    };
    batches[key] = b;
    batchList.push(b);
    return b;
  }

  // ------------------------------------------------------------- emission
  function rnd(a, b, r) {
    if (Array.isArray(a)) {
      const lo = Number(a[0]);
      const hi = a.length > 1 ? Number(a[1]) : lo;
      return lo + (hi - lo) * r;
    }
    return a;
  }
  function rndPick(a, r) {
    if (Array.isArray(a) && a.length && (Array.isArray(a[0]) || typeof a[0] === 'string' || typeof a[0] === 'boolean')) {
      return a[Math.floor(r * a.length) % a.length];
    }
    return a;
  }
  function colourOf(c, alphaDef) {
    if (!c) return [1, 1, 1, alphaDef === undefined ? 1 : alphaDef];
    if (Array.isArray(c[0])) c = c[Math.floor(Math.random() * c.length) % c.length];
    return [Number(c[0]), Number(c[1]), Number(c[2]), c.length > 3 ? Number(c[3]) : (alphaDef === undefined ? 1 : alphaDef)];
  }
  function vecOf(v, def) {
    if (!v) return def;
    if (Array.isArray(v)) return { x: v[0], y: v[1], z: v[2] };
    return v;
  }

  VFX.q = function (n) {
    if (!n) return 1;
    return Math.max(1, Math.round(n * QUALITY_FRAC[VFX.quality]));
  };

  // Spawn one particle from a resolved description.
  VFX.spawn = function (p) {
    if (!VFX.ready) return null;
    const cap = QUALITY_CAP[VFX.quality];
    if (VFX.parts.length >= cap) VFX.parts.splice(0, VFX.parts.length - cap + 1);
    const part = {
      tex: p.tex,
      blend: p.blend === 'normal' ? 'normal' : 'add',
      x: p.x, y: p.y, z: p.z,
      vx: p.vx || 0, vy: p.vy || 0, vz: p.vz || 0,
      ax: p.ax || 0, ay: p.ay || 0, az: p.az || 0,
      drag: p.drag || 0,
      t: 0,
      life: Math.max(0.02, p.life || 0.5),
      s0: p.s0 === undefined ? 0.4 : p.s0,
      s1: p.s1 === undefined ? 0.12 : p.s1,
      ease: p.ease || 1,
      c0: p.c0,
      c1: p.c1,
      rot: p.rot || 0,
      rotV: p.rotV || 0,
      flat: !!p.flat,
      aspect: p.aspect || 1,
      fadeIn: p.fadeIn || 0,
      groundSnap: p.groundSnap || null
    };
    VFX.parts.push(part);
    return part;
  };

  /*
   * Emit a burst. Numeric fields accept a number or [min, max] range.
   *   tex, count, x/y/z, radius, jitter:[x,y,z], dir:[x,y,z], angle,
   *   speed, vel:{x,y,z}, gravity, accel:{x,y,z}, drag, life,
   *   size / size1 (or endSize), ease, color / colors, color1,
   *   rot, rotV, flat, aspect, blend, fadeIn, raw
   */
  VFX.emit = function (spec) {
    if (!VFX.ready || !spec) return 0;
    const rawCount = spec.count === undefined ? 1 : spec.count;
    if (rawCount <= 0) return 0;
    const count = spec.raw ? rawCount : Math.max(1, Math.round(rawCount * QUALITY_FRAC[VFX.quality]));
    const baseDir = vecOf(spec.dir, { x: 0, y: 1, z: 0 });
    const bdx = baseDir.x, bdy = baseDir.y, bdz = baseDir.z;
    for (let i = 0; i < count; i++) {
      const r = Math.random();
      const tex = rndPick(spec.tex || 'star_01', Math.random());
      if (!VFX.textures[tex]) continue;
      let x = rnd(spec.x === undefined ? 0 : spec.x, 0, Math.random());
      let y = rnd(spec.y === undefined ? 0 : spec.y, 0, Math.random());
      let z = rnd(spec.z === undefined ? 0 : spec.z, 0, Math.random());
      // ensure ranges on x/y/z work even when they are arrays (rnd above returns a value)
      if (spec.radius) {
        const a = Math.random() * Math.PI * 2;
        const rr = Math.sqrt(Math.random()) * rnd(spec.radius, 0, Math.random());
        x += Math.cos(a) * rr;
        z += Math.sin(a) * rr;
      }
      if (spec.jitter) {
        const j = spec.jitter;
        x += (Math.random() - 0.5) * (j[0] || 0);
        y += (Math.random() - 0.5) * (j[1] || 0);
        z += (Math.random() - 0.5) * (j[2] || 0);
      }
      if (spec.groundSnap) {
        const gy = spec.groundSnap(x, z);
        if (gy !== null && gy !== undefined) y = gy;
      }
      let vx = 0, vy = 0, vz = 0;
      if (spec.vel) {
        const v = spec.vel;
        vx = rnd(v.x || 0, 0, Math.random());
        vy = rnd(v.y || 0, 0, Math.random());
        vz = rnd(v.z || 0, 0, Math.random());
      } else if (spec.speed !== undefined) {
        const sp = rnd(spec.speed, 0, Math.random());
        let dx = bdx, dy = bdy, dz = bdz;
        if (spec.angle) {
          // spread inside a cone around dir: add two tangent perturbations
          let t1x, t1y, t1z;
          if (Math.abs(dy) < 0.9) { t1x = -dz; t1y = 0; t1z = dx; }
          else { t1x = 1; t1y = 0; t1z = 0; }
          const l1 = Math.hypot(t1x, t1y, t1z) || 1;
          t1x /= l1; t1y /= l1; t1z /= l1;
          const t2x = dy * t1z - dz * t1y, t2y = dz * t1x - dx * t1z, t2z = dx * t1y - dy * t1x;
          const spread = Math.sin(rnd(spec.angle, 0, Math.random())) * (0.35 + Math.random() * 0.65);
          const phi = Math.random() * Math.PI * 2;
          dx += (t1x * Math.cos(phi) + t2x * Math.sin(phi)) * spread;
          dy += (t1y * Math.cos(phi) + t2y * Math.sin(phi)) * spread;
          dz += (t1z * Math.cos(phi) + t2z * Math.sin(phi)) * spread;
          const dl = Math.hypot(dx, dy, dz) || 1;
          dx /= dl; dy /= dl; dz /= dl;
        }
        vx = dx * sp; vy = dy * sp; vz = dz * sp;
      }
      if (spec.orbit) {
        // circular launch around y axis at the emitter
        const o = spec.orbit;
        const a = (o.phase || 0) + (i / count) * Math.PI * 2;
        const rr = rnd(o.radius || 1, 0, Math.random());
        const sp = rnd(o.speed || 2, 0, Math.random());
        x += Math.cos(a) * rr; z += Math.sin(a) * rr;
        vx += -Math.sin(a) * sp; vz += Math.cos(a) * sp;
        if (o.up) vy += rnd(o.up, 0, Math.random());
      }
      const g = spec.gravity || 0;
      const acc = spec.accel || zeroVec;
      const life = Math.max(0.03, rnd(spec.life === undefined ? 0.55 : spec.life, 0, Math.random()));
      const size0 = rnd(spec.size === undefined ? 0.4 : spec.size, 0, Math.random());
      let size1;
      if (spec.size1 !== undefined) size1 = rnd(spec.size1, 0, Math.random());
      else if (spec.endSize !== undefined) size1 = size0 * spec.endSize;
      else size1 = size0 * 0.3;
      const c0 = spec.colors ? colourOf(spec.colors, 1) : colourOf(spec.color || [1, 1, 1, 1], 1);
      let c1;
      if (spec.color1) c1 = colourOf(spec.color1, 0);
      else if (spec.colors) {
        const c = colourOf(spec.colors, 1);
        c1 = [c[0], c[1], c[2], 0];
      } else c1 = [c0[0], c0[1], c0[2], 0];
      VFX.spawn({
        tex,
        blend: spec.blend || 'add',
        x, y, z, vx, vy, vz,
        ax: acc.x || 0, ay: (acc.y || 0) + g, az: acc.z || 0,
        drag: spec.drag || 0,
        life, s0: size0, s1: size1,
        ease: spec.ease || 1,
        c0, c1,
        rot: rnd(spec.rot === undefined ? 0 : spec.rot, 0, Math.random()),
        rotV: rnd(spec.rotV === undefined ? 0 : spec.rotV, 0, Math.random()),
        flat: !!spec.flat,
        aspect: spec.aspect || 1,
        fadeIn: spec.fadeIn || 0
      });
    }
    return count;
  };

  // ------------------------------------------------------------- update / render
  VFX.update = function (dt) {
    if (!VFX.ready) return;
    dt = Math.min(0.06, Math.max(0, dt || 0));
    const cam = VFX.camera;
    let rx = 1, ry = 0, rz = 0, ux = 0, uy = 1, uz = 0;
    let cxp = 0, cyp = 0, czp = 0;
    if (cam) {
      const p = cam.getPosition();
      cxp = p.x; cyp = p.y; czp = p.z;
      const R = cam.right, U = cam.up;
      rx = R.x; ry = R.y; rz = R.z;
      ux = U.x; uy = U.y; uz = U.z;
    }
    // integrate
    const parts = VFX.parts;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.t += dt;
      if (p.t >= p.life) {
        parts[i] = parts[parts.length - 1];
        parts.pop();
        continue;
      }
      if (p.ax || p.ay || p.az) {
        p.vx += p.ax * dt; p.vy += p.ay * dt; p.vz += p.az * dt;
      }
      if (p.drag) {
        const m = Math.exp(-p.drag * dt);
        p.vx *= m; p.vy *= m; p.vz *= m;
      }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.rot += p.rotV * dt;
      if (cam) {
        const dx = p.x - cxp, dy = p.y - cyp, dz = p.z - czp;
        if (dx * dx + dy * dy + dz * dz > CULL_DIST2) {
          parts[i] = parts[parts.length - 1];
          parts.pop();
        }
      }
    }
    // reset batch usage
    for (let i = 0; i < batchList.length; i++) {
      const b = batchList[i];
      b.prevUsed = b.used;
      b.used = 0;
    }
    // pack quads
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      const b = ensureBatch(p.tex, p.blend);
      if (!b) continue;
      if (b.used >= MAX_QUADS) continue;
      const k = p.t / p.life;
      const kk = Math.pow(k, p.ease);
      const size = p.s0 + (p.s1 - p.s0) * kk;
      const hw = size * 0.5 * p.aspect, hh = size * 0.5;
      if (hw <= 0.0001 || hh <= 0.0001) continue;
      let a = p.c0[3] + (p.c1[3] - p.c0[3]) * k;
      if (p.fadeIn > 0 && k < p.fadeIn) a *= k / p.fadeIn;
      if (a <= 0.004) continue;
      const cr = p.c0[0] + (p.c1[0] - p.c0[0]) * k;
      const cg = p.c0[1] + (p.c1[1] - p.c0[1]) * k;
      const cb = p.c0[2] + (p.c1[2] - p.c0[2]) * k;
      const q = b.used++;
      const v = q * 4;
      const po = v * 3, to = v * 2, co = v * 4;
      const cs = Math.cos(p.rot), sn = Math.sin(p.rot);
      if (p.flat) {
        // lies on the XZ plane, rotated around Y
        const ax = cs * hw, az = sn * hw;         // local X axis (world)
        const bx = -sn * hh, bz = cs * hh;        // local Z axis (world)
        const P = b.pos;
        P[po] = p.x - ax - bx; P[po + 1] = p.y; P[po + 2] = p.z - az - bz;
        P[po + 3] = p.x + ax - bx; P[po + 4] = p.y; P[po + 5] = p.z + az - bz;
        P[po + 6] = p.x + ax + bx; P[po + 7] = p.y; P[po + 8] = p.z + az + bz;
        P[po + 9] = p.x - ax + bx; P[po + 10] = p.y; P[po + 11] = p.z - az + bz;
      } else {
        // camera-facing quad rotated in the view plane
        const ax = (cs * rx + sn * ux) * hw, ay = (cs * ry + sn * uy) * hw, az = (cs * rz + sn * uz) * hw;
        const bx = (-sn * rx + cs * ux) * hh, by = (-sn * ry + cs * uy) * hh, bz = (-sn * rz + cs * uz) * hh;
        const P = b.pos;
        P[po] = p.x - ax - bx; P[po + 1] = p.y - ay - by; P[po + 2] = p.z - az - bz;
        P[po + 3] = p.x + ax - bx; P[po + 4] = p.y + ay - by; P[po + 5] = p.z + az - bz;
        P[po + 6] = p.x + ax + bx; P[po + 7] = p.y + ay + by; P[po + 8] = p.z + az + bz;
        P[po + 9] = p.x - ax + bx; P[po + 10] = p.y - ay + by; P[po + 11] = p.z - az + bz;
      }
      const T = b.uv;
      T[to] = 0; T[to + 1] = 0;
      T[to + 2] = 1; T[to + 3] = 0;
      T[to + 4] = 1; T[to + 5] = 1;
      T[to + 6] = 0; T[to + 7] = 1;
      const C = b.col;
      for (let j = 0; j < 4; j++) {
        const o = co + j * 4;
        C[o] = cr; C[o + 1] = cg; C[o + 2] = cb; C[o + 3] = a;
      }
    }
    // upload batches that changed
    for (let i = 0; i < batchList.length; i++) {
      const b = batchList[i];
      if (b.used === 0 && b.prevUsed === 0) continue;
      // collapse unused quads to the origin (zero-area triangles)
      const P = b.pos;
      for (let q = b.used; q < b.prevUsed; q++) {
        const po = q * 4 * 3;
        P[po] = P[po + 1] = P[po + 2] = 0;
        P[po + 3] = P[po + 4] = P[po + 5] = 0;
        P[po + 6] = P[po + 7] = P[po + 8] = 0;
        P[po + 9] = P[po + 10] = P[po + 11] = 0;
      }
      b.mesh.setPositions(b.pos);
      b.mesh.setUvs(0, b.uv);
      b.mesh.setColors(b.col);
      b.mesh.update(pc.PRIMITIVE_TRIANGLES, false);
      b.mat.setParameter('uCamPos', [cxp, cyp, czp]);
      b.entity.enabled = b.used > 0;
      b.prevUsed = b.used;
    }
    // batches left untouched this frame must still switch off if they emptied
    for (let i = 0; i < batchList.length; i++) {
      const b = batchList[i];
      if (b.used === 0 && b.entity.enabled && b.prevUsed === 0) b.entity.enabled = false;
    }
  };

  VFX.clear = function () {
    VFX.parts.length = 0;
    for (let i = 0; i < batchList.length; i++) {
      const b = batchList[i];
      b.used = 0; b.prevUsed = 0;
      b.entity.enabled = false;
      b.pos.fill(0);
      b.col.fill(0);
      b.mesh.setPositions(b.pos);
      b.mesh.setUvs(0, b.uv);
      b.mesh.setColors(b.col);
      b.mesh.update(VFX.pc.PRIMITIVE_TRIANGLES, false);
    }
  };

  VFX.count = function () { return VFX.parts.length; };

  VFX.stats = function () {
    return {
      ready: VFX.ready,
      quality: VFX.quality,
      textures: Object.keys(VFX.textures).length,
      failed: VFX.failedTextures.slice(),
      active: VFX.parts.length,
      capacity: QUALITY_CAP[VFX.quality],
      batches: batchList.length
    };
  };

  root.VaelwynVFX = VFX;
})(typeof window !== 'undefined' ? window : globalThis);
