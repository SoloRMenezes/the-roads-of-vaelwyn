/*
 * Vaelwyn renderer — streamed.
 * Turns chunk records from src/world.js into PlayCanvas entities around the camera.
 * Each chunk's terrain, road strips, water ribbon, vegetation and ground cover are
 * built when it comes into range and destroyed when it leaves. Settlements (houses,
 * props, ruins) stay as individual entities so they can be selected and moved.
 */
(function (root) {
  'use strict';

  const ASSETS = [
    'Wall_Plaster_Straight', 'Wall_Plaster_Door_Flat', 'Wall_Plaster_Window_Wide_Flat',
    'Roof_RoundTiles_4x4', 'Roof_Front_Brick4', 'Floor_WoodDark',
    'CommonTree_1', 'CommonTree_2', 'CommonTree_3', 'Pine_1', 'Pine_2',
    'Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3',
    'Bush_Common', 'Bush_Common_Flowers', 'well', 'lamp',
    // settlement dressing from the approved new packs (see docs/new-assets-audit.md)
    'stall', 'stall_small', 'crate', 'basket', 'haybale', 'sack', 'cauldron',
    'firewood', 'signpost', 'mktable', 'itable', 'shelf', 'pot', 'barrel',
    'noticeboard', 'waypoint'
  ];

  // The bundled GLBs are authored with the base of each piece at y = 0
  // (trees and rocks dip a little below it, which reads as roots/embedding).
  // Ground offsets are therefore zero; only the per-object sink lowers a model.
  const GROUND_OFFSET = {};

  // House panels are authored 3.12 m tall with a 2.15 m door opening; scaling
  // them 1.15 vertically gives a 3.59 m storey and a 2.42 m doorway so the
  // tallest traveller (2.08 m with hair and the 1.08 height slider) has headroom.
  const HOUSE_STOREY_SCALE = 1.15;
  const HOUSE_STOREY_H = 3.12 * HOUSE_STOREY_SCALE;
  const HOUSE_DOOR_TOP = 2.15 * HOUSE_STOREY_SCALE;

  const V = {};
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;

  function mat(pc, o) {
    const m = new pc.StandardMaterial();
    m.useFog = true;
    m.diffuse = new pc.Color(o.r, o.g, o.b);
    m.diffuseVertexColor = !!o.vertexColor;
    if (o.map) m.diffuseMap = o.map;
    if (o.mapTiling) m.diffuseMapTiling = new pc.Vec2(o.mapTiling, o.mapTiling);
    if (o.emissive) {
      m.emissive = new pc.Color(o.emissive[0], o.emissive[1], o.emissive[2]);
      m.emissiveIntensity = o.emissiveIntensity === undefined ? 1 : o.emissiveIntensity;
    }
    m.useLighting = o.unlit ? false : true;
    if (o.unlit) m.emissive = m.diffuse.clone();
    m.roughness = o.roughness === undefined ? 0.92 : o.roughness;
    m.metalness = o.metalness || 0;
    if (o.opacity !== undefined) {
      m.opacity = o.opacity;
      m.blendType = pc.BLEND_NORMAL;
      m.depthWrite = o.depthWrite === undefined ? false : o.depthWrite;
    }
    if (o.cull === false) m.cull = pc.CULLFACE_NONE;
    m.update();
    return m;
  }

  function meshEntity(pc, app, name, positions, indices, material, opts) {
    opts = opts || {};
    const mesh = new pc.Mesh(app.graphicsDevice);
    mesh.setPositions(positions);
    if (opts.normals) mesh.setNormals(opts.normals);
    else mesh.setNormals(pc.calculateNormals(positions, indices));
    if (opts.uvs) mesh.setUvs(0, opts.uvs);
    if (opts.colors) mesh.setColors32(opts.colors);
    mesh.setIndices(indices.length > 65535 * 3 ? new Uint32Array(indices) : new Uint16Array(indices));
    mesh.update();
    const e = new pc.Entity(name, app);
    e.addComponent('render', {
      meshInstances: [new pc.MeshInstance(mesh, material, e)],
      castShadows: opts.castShadows !== undefined ? opts.castShadows : true,
      receiveShadows: opts.receiveShadows !== false
    });
    e.render.meshInstances[0].castShadow = opts.castShadows !== undefined ? opts.castShadows : true;
    return e;
  }

  // ---- template geometry extraction (per material, in template space) ----
  function templateGeometry(template) {
    if (template.__geomCache) return template.__geomCache;
    template.syncHierarchy();
    const meshes = template.findComponents('render').flatMap((r) => r.meshInstances);
    const groups = new Map();
    for (const mi of meshes) {
      const material = mi.material;
      if (!groups.has(material)) groups.set(material, { positions: [], normals: [], uvs: [], indices: [], count: 0 });
      const g = groups.get(material);
      const m = mi.node.getWorldTransform();
      const d = m.data;
      const nv = mi.mesh.vertexBuffer.numVertices;
      const pos = new Float32Array(nv * 3);
      const nrm = new Float32Array(nv * 3);
      const uv = new Float32Array(nv * 2);
      mi.mesh.getPositions(pos);
      mi.mesh.getNormals(nrm);
      mi.mesh.getUvs(0, uv);
      const base = g.count;
      for (let i = 0; i < nv; i++) {
        const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
        g.positions.push(
          d[0] * x + d[4] * y + d[8] * z + d[12],
          d[1] * x + d[5] * y + d[9] * z + d[13],
          d[2] * x + d[6] * y + d[10] * z + d[14]
        );
        let nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2];
        if (!Number.isFinite(nx) || (nx === 0 && ny === 0 && nz === 0)) { nx = 0; ny = 1; nz = 0; }
        g.normals.push(
          d[0] * nx + d[4] * ny + d[8] * nz,
          d[1] * nx + d[5] * ny + d[9] * nz,
          d[2] * nx + d[6] * ny + d[10] * nz
        );
        g.uvs.push(uv[i * 2], uv[i * 2 + 1]);
      }
      const num = mi.mesh.indexBuffer[0] ? mi.mesh.indexBuffer[0].numIndices : nv;
      const idx = new Uint32Array(num);
      mi.mesh.getIndices(idx);
      for (let i = 0; i < num; i++) g.indices.push(idx[i] + base);
      g.count += nv;
    }
    const out = [];
    for (const [material, g] of groups) {
      if (!g.indices.length) continue;
      out.push({
        material,
        positions: new Float32Array(g.positions),
        normals: new Float32Array(g.normals),
        uvs: new Float32Array(g.uvs),
        indices: g.indices.length > 65535 ? new Uint32Array(g.indices) : new Uint16Array(g.indices)
      });
    }
    template.__geomCache = out;
    return out;
  }

  // ---- sky -------------------------------------------------------------
  function buildSky(pc, app, sunDir) {
    const rings = 18, segs = 32, radius = 1400;
    const positions = [], indices = [], colors = [], uvs = [];
    const zenith = [0.35, 0.52, 0.78];
    const mid = [0.62, 0.76, 0.88];
    const low = [0.86, 0.86, 0.8];
    for (let r = 0; r <= rings; r++) {
      const t = r / rings;              // 0 = horizon, 1 = zenith
      const phi = t * Math.PI * 0.5;
      for (let s = 0; s <= segs; s++) {
        const theta = (s / segs) * Math.PI * 2;
        const y = Math.sin(phi) * radius - 200;
        const rad = Math.cos(phi) * radius;
        const x = Math.cos(theta) * rad, z = Math.sin(theta) * rad;
        positions.push(x, y, z);
        uvs.push(s / segs, t);
        const a = Math.pow(t, 0.55);
        let cr = low[0] * (1 - a) + mid[0] * a;
        let cg = low[1] * (1 - a) + mid[1] * a;
        let cb = low[2] * (1 - a) + mid[2] * a;
        const b = Math.pow(t, 1.4);
        cr = cr * (1 - b) + zenith[0] * b;
        cg = cg * (1 - b) + zenith[1] * b;
        cb = cb * (1 - b) + zenith[2] * b;
        const dot = Math.max(0, (x * sunDir.x + y * sunDir.y + z * sunDir.z) / radius);
        const glow = Math.pow(dot, 12) * 0.9 + Math.pow(dot, 3) * 0.18;
        colors.push(
          Math.min(255, (cr + glow) * 255) | 0,
          Math.min(255, (cg + glow * 0.92) * 255) | 0,
          Math.min(255, (cb + glow * 0.72) * 255) | 0,
          255
        );
      }
    }
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        const a = r * (segs + 1) + s;
        const b = a + segs + 1;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const material = mat(pc, { r: 1, g: 1, b: 1, vertexColor: true, unlit: true, roughness: 1, cull: false });
    const e = meshEntity(pc, app, 'Sky', new Float32Array(positions), indices, material, {
      uvs: new Float32Array(uvs), colors: new Uint8Array(colors), castShadows: false, receiveShadows: false
    });
    e.render.meshInstances[0].depthWrite = false;
    e.render.meshInstances[0].cull = false;
    return e;
  }

  // ---- shared materials --------------------------------------------------
  function makeMaterials(pc, app, world, hooks) {
    const Tex = root.VaelwynTextures;
    const device = app.graphicsDevice;
    const grassTex = Tex.grass(pc, device);
    const waterTex = Tex.water(pc, device);
    const tuftTex = Tex.tuft(pc, device);

    const terrain = mat(pc, { r: 1, g: 1, b: 1, vertexColor: true, map: grassTex, roughness: 1 });
    const road = mat(pc, { r: 0.92, g: 0.87, b: 0.79, map: hooks.cobbleTexture || null, roughness: 0.95 });
    const dirt = mat(pc, { r: 0.52, g: 0.44, b: 0.34, map: hooks.cobbleTexture || null, roughness: 1 });
    const water = mat(pc, {
      r: 0.42, g: 0.66, b: 0.72, map: waterTex, roughness: 0.18,
      metalness: 0.12, opacity: 0.86, depthWrite: false
    });
    const stone = mat(pc, { r: 0.58, g: 0.56, b: 0.52, roughness: 0.95 });
    const wood = mat(pc, { r: 0.42, g: 0.3, b: 0.2, roughness: 0.95 });
    const footing = mat(pc, { r: 0.42, g: 0.39, b: 0.34, roughness: 1 });
    V.shared = { stone, footing, roof: stone };

    // Ground cover: one low-poly tuft model (a small fan of tapered, upright,
    // outward-leaning blades with the root at y = 0). No alpha cards and no
    // flipped quads: each blade is real geometry, so it reads correctly from
    // every angle. A tiny wind shader is shared by every biome tint; the
    // height fraction in uv.x drives the bend, so roots stay planted.
    const WIND_VS = `
      precision highp float;
      attribute vec3 aPosition;
      attribute vec3 aNormal;
      attribute vec2 aUv0;
      uniform mat4 matrix_model;
      uniform mat4 matrix_viewProjection;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uTint;
      uniform vec3 uCameraPos;
      varying vec3 vColor;
      varying float vFog;
      #ifdef INSTANCING
        attribute vec4 instance_line1;
        attribute vec4 instance_line2;
        attribute vec4 instance_line3;
        attribute vec4 instance_line4;
      #endif
      void main(void) {
        #ifdef INSTANCING
          mat4 inst = mat4(instance_line1, instance_line2, instance_line3, instance_line4);
        #else
          mat4 inst = mat4(1.0);
        #endif
        mat4 worldM = matrix_model * inst;
        vec4 wp = worldM * vec4(aPosition, 1.0);
        float scale = length(inst[1].xyz);
        float bend = aUv0.x * aUv0.x;
        float phase = wp.x * 0.33 + wp.z * 0.27 + inst[3].x * 0.7;
        float gust = sin(uTime * 1.25 + phase) * 0.6 + sin(uTime * 2.3 + phase * 1.9 + aUv0.y * 6.0) * 0.25;
        float amp = (0.11 * gust + 0.055) * bend * scale;
        wp.x += amp * 0.8;
        wp.z += amp * 0.55;
        wp.y -= abs(amp) * 0.22;
        vec3 n = normalize(mat3(worldM) * aNormal);
        float ndl = max(dot(n, normalize(uSunDir)), 0.0);
        float lit = 0.45 + 0.72 * ndl + 0.24 * aUv0.x;
        vColor = uTint * lit;
        float d = distance(wp.xyz, uCameraPos);
        vFog = 1.0 - exp(-0.000018 * d * d);
        gl_Position = matrix_viewProjection * wp;
      }`;
    const WIND_FS = `
      precision highp float;
      uniform vec3 uFogColor;
      varying vec3 vColor;
      varying float vFog;
      void main(void) {
        vec3 col = mix(vColor, uFogColor, clamp(vFog, 0.0, 1.0) * 0.85);
        gl_FragColor = vec4(pow(col, vec3(0.4545)), 1.0);
      }`;
    const SUN_DIR = [0.55, 0.62, 0.55];
    const sunLen = Math.hypot(SUN_DIR[0], SUN_DIR[1], SUN_DIR[2]);
    const windMats = [];
    const makeTuftMat = (r, g, b) => {
      const m = new pc.ShaderMaterial({
        uniqueName: 'vaelwyn-grass',
        vertexGLSL: WIND_VS,
        fragmentGLSL: WIND_FS,
        attributes: {
          aPosition: pc.SEMANTIC_POSITION,
          aNormal: pc.SEMANTIC_NORMAL,
          aUv0: pc.SEMANTIC_TEXCOORD0,
          instance_line1: pc.SEMANTIC_ATTR11,
          instance_line2: pc.SEMANTIC_ATTR12,
          instance_line3: pc.SEMANTIC_ATTR14,
          instance_line4: pc.SEMANTIC_ATTR15
        }
      });
      m.cull = pc.CULLFACE_NONE;
      m.setParameter('uTime', 0);
      m.setParameter('uSunDir', [SUN_DIR[0] / sunLen, SUN_DIR[1] / sunLen, SUN_DIR[2] / sunLen]);
      m.setParameter('uTint', [r, g, b]);
      m.setParameter('uCameraPos', [0, 0, 0]);
      m.setParameter('uFogColor', [0.7, 0.79, 0.85]);
      m.update();
      windMats.push(m);
      return m;
    };

    // One tuft: 5 tapered blades (3 triangles each), roots on the ground.
    const gt = { p: [], n: [], uv: [], idx: [] };
    const BLADES = 6;
    for (let bi = 0; bi < BLADES; bi++) {
      const a = (bi / BLADES) * Math.PI * 2 + bi * 0.41 + 0.3;
      const ra = 0.022 + (bi % 3) * 0.02;            // root offset from tuft centre
      const h = 0.15 + (bi % 4) * 0.032 + (bi % 2) * 0.022; // 0.15 .. 0.27 m
      const lean = 0.035 + (bi % 3) * 0.02;
      const dirX = Math.cos(a), dirZ = Math.sin(a);
      const perpX = -dirZ, perpZ = dirX;
      const bx = dirX * ra, bz = dirZ * ra;
      const w0 = 0.015, w1 = 0.008;
      // base-left, base-right, mid-left, mid-right, tip
      const bL = [bx - perpX * w0, 0, bz - perpZ * w0];
      const bR = [bx + perpX * w0, 0, bz + perpZ * w0];
      const mx = bx + dirX * lean * 0.42, mz = bz + dirZ * lean * 0.42, my = h * 0.56;
      const mL = [mx - perpX * w1, my, mz - perpZ * w1];
      const mR = [mx + perpX * w1, my, mz + perpZ * w1];
      const tip = [bx + dirX * lean, h, bz + dirZ * lean];
      const base = gt.p.length / 3;
      const vs = [bL, bR, mR, mL, tip];
      const hs = [0, 0, 0.56, 0.56, 1];
      for (let k = 0; k < vs.length; k++) {
        gt.p.push(vs[k][0], vs[k][1], vs[k][2]);
        // normals tilt up and slightly outward so the tuft lights softly
        const nx = dirX * 0.32, ny = 1, nz = dirZ * 0.32;
        const nl = Math.hypot(nx, ny, nz);
        gt.n.push(nx / nl, ny / nl, nz / nl);
        gt.uv.push(hs[k], bi * 0.17);
      }
      gt.idx.push(base, base + 1, base + 2, base, base + 2, base + 3, base + 3, base + 2, base + 4);
    }
    const tuftGeo = {
      positions: new Float32Array(gt.p), normals: new Float32Array(gt.n),
      uvs: new Float32Array(gt.uv), indices: gt.idx
    };
    const tuftMat = makeTuftMat(0.5, 0.6, 0.36);
    const geomFor = (material) => [Object.assign({ material }, tuftGeo)];

    const tuftSets = new Map();
    // grass-tinted materials for a biome: [darker base, sunlit] geometry pairs
    const tuftSetFor = (grass) => {
      const key = grass.map((v) => v.toFixed(3)).join(',');
      if (tuftSets.has(key)) return tuftSets.get(key);
      const tint = (k, s) => clamp(grass[k] * s, 0, 1);
      const base = makeTuftMat(tint(0, 0.42), tint(1, 0.46), tint(2, 0.36));
      const lit = makeTuftMat(tint(0, 0.6), tint(1, 0.64), tint(2, 0.46));
      const set = { base: geomFor(base), lit: geomFor(lit) };
      tuftSets.set(key, set);
      return set;
    };

    const mats = {
      grassTex, waterTex, tuftTex, terrain, road, dirt, water, stone, wood, footing, tuftMat,
      tuftGeo, tuftSetFor, bridgeWood: wood, bridgeStone: stone, windMats,
      updateWind(time, cameraPos, fog) {
        for (const m of windMats) {
          m.setParameter('uTime', time);
          if (cameraPos) m.setParameter('uCameraPos', [cameraPos.x, cameraPos.y, cameraPos.z]);
          if (fog) m.setParameter('uFogColor', [fog.r, fog.g, fog.b]);
        }
      }
    };
    return mats;
  }

  // ---- terrain colour (biome-aware) ---------------------------------------
  function terrainColour(x, z, y, sl, world, biome, out) {
    const s = world.seed;
    const gr = biome.grass;
    const n1 = 0.5 + 0.5 * Math.sin(x * 0.13 + s) * Math.cos(z * 0.11 - s * 0.5);
    const n2 = 0.5 + 0.5 * Math.sin((x + z) * 0.037);
    let r = gr[0] * (0.86 + n1 * 0.3), g = gr[1] * (0.86 + n2 * 0.26), b = gr[2] * (0.9 + n2 * 0.2);

    // mud / sand near water; wider and darker in the fens
    const rd = world.riverDist(x, z);
    const mudW = biome.id === 'wetland' ? 22 : 16;
    const bank = Math.max(0, 1 - rd / mudW);
    const b2 = Math.min(1, bank * bank * (biome.id === 'wetland' ? 1.15 : 1)) * 0.75;
    r = r * (1 - b2) + 0.52 * b2;
    g = g * (1 - b2) + 0.44 * b2;
    b = b * (1 - b2) + 0.31 * b2;

    // trodden earth fading out from the road edges
    const rdist = world.roadDist(x, z);
    const verge = Math.max(0, 1 - Math.max(0, rdist - 3.2) / 1.9);
    if (verge > 0) {
      const v = verge * verge * 0.5;
      r = r * (1 - v) + 0.56 * v;
      g = g * (1 - v) + 0.5 * v;
      b = b * (1 - v) + 0.38 * v;
    }

    // exposed rock on slopes and high ground; highland grass gives way sooner
    const high = biome.id === 'highland';
    const rockT = clamp((sl - (high ? 0.09 : 0.16)) / 0.34 + (high ? clamp((y - 15) / 12, 0, 1) * 0.9 : clamp((y - 20) / 16, 0, 1)), 0, 1);
    const rr = 0.53 + n2 * 0.08, rg = 0.51 + n1 * 0.07, rb = 0.47 + n1 * 0.06;
    r = r * (1 - rockT) + rr * rockT;
    g = g * (1 - rockT) + rg * rockT;
    b = b * (1 - rockT) + rb * rockT;

    // wet bed under the river
    if (y < world.waterLevel - 0.1) {
      const wet = Math.min(1, (world.waterLevel - y) * 1.6) * 0.6;
      r = r * (1 - wet) + 0.3 * wet;
      g = g * (1 - wet) + 0.34 * wet;
      b = b * (1 - wet) + 0.28 * wet;
    }

    // baked contact darkening in hollows, brightening on ridges
    const shade = (0.9 + Math.min(0.18, y * 0.006)) * 0.55;
    out[0] = Math.min(255, r * 255 * shade) | 0;
    out[1] = Math.min(255, g * 255 * shade) | 0;
    out[2] = Math.min(255, b * 255 * shade) | 0;
    out[3] = 255;
  }

  // One chunk of terrain as a mesh in chunk-local space (0..64 m).
  function buildTerrainChunk(pc, app, world, chunk, mats) {
    const n = world.grid, step = world.step, x0 = chunk.x0, z0 = chunk.z0;
    const h = chunk.grid.heights;
    const verts = n * n;
    const positions = new Float32Array(verts * 3);
    const normals = new Float32Array(verts * 3);
    const uvs = new Float32Array(verts * 2);
    const colors = new Uint8Array(verts * 4);
    const tmp = [0, 0, 0, 255];

    // extended height ring so normals at the chunk edge agree with the neighbours
    const E = n + 2;
    const ext = new Float32Array(E * E);
    for (let j = -1; j <= n; j++) {
      for (let i = -1; i <= n; i++) {
        if (i >= 0 && i < n && j >= 0 && j < n) ext[(j + 1) * E + (i + 1)] = h[j * n + i];
        else ext[(j + 1) * E + (i + 1)] = world.height(x0 + i * step, z0 + j * step);
      }
    }

    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        const x = i * step, z = j * step;
        positions[k * 3] = x;
        positions[k * 3 + 1] = h[k];
        positions[k * 3 + 2] = z;
        uvs[k * 2] = (x0 + x) / 7.5;
        uvs[k * 2 + 1] = (z0 + z) / 7.5;
        const hx = ext[(j + 1) * E + (i + 2)] - ext[(j + 1) * E + i];
        const hz = ext[(j + 2) * E + (i + 1)] - ext[j * E + (i + 1)];
        const nx = -hx, ny = 2 * step, nz = -hz;
        const len = Math.hypot(nx, ny, nz) || 1;
        normals[k * 3] = nx / len;
        normals[k * 3 + 1] = ny / len;
        normals[k * 3 + 2] = nz / len;
        terrainColour(x0 + x, z0 + z, h[k], 1 - ny / len, world, chunk.biome, tmp);
        colors[k * 4] = tmp[0];
        colors[k * 4 + 1] = tmp[1];
        colors[k * 4 + 2] = tmp[2];
        colors[k * 4 + 3] = 255;
      }
    }

    const indices = [];
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = j * n + i;
        indices.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
      }
    }
    return meshEntity(pc, app, 'terrain', positions, indices, mats.terrain, {
      normals, uvs, colors, castShadows: false, receiveShadows: true
    });
  }

  // ---- ribbons (roads, lanes, water) --------------------------------------
  // points: [[x, z, s?], ...] in world space. The optional third value is the
  // distance along the source curve; using it for V keeps the paving pattern
  // continuous across chunk borders. opts.lead / opts.trail are neighbour points
  // outside the run used only for the end cross-sections, so two chunks cut at
  // the same border emit an identical seam edge. Each kept stretch is a single
  // miter-joined strip (shared vertices) subdivided every maxStep metres so it
  // hugs the terrain. keep(midX, midZ) decides if a piece is drawn.
  // Returns world-space geometry, or null when nothing is kept.
  function makeRibbon(points, width, lift, uvScale, keep, opts) {
    opts = opts || {};
    const maxStep = opts.maxStep || 2;
    const half = width * 0.5;
    const positions = [], uvs = [], indices = [];
    if (!points || points.length < 2) return null;
    const src = points.map((p) => ({ x: p[0], z: p[1], s: Number.isFinite(p[2]) ? p[2] : null }));
    let acc = 0;
    for (let i = 0; i < src.length; i++) {
      if (i > 0) acc += Math.hypot(src[i].x - src[i - 1].x, src[i].z - src[i - 1].z);
      if (src[i].s === null) src[i].s = acc;
    }
    // subdivide the polyline so no straight piece is longer than maxStep
    const samples = [];
    for (let i = 0; i < src.length - 1; i++) {
      const a = src[i], b = src[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 1e-6) continue;
      const n = Math.max(1, Math.ceil(len / maxStep));
      for (let k = 0; k < n; k++) {
        const t = k / n;
        samples.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, s: a.s + (b.s - a.s) * t });
      }
    }
    const lastSrc = src[src.length - 1];
    samples.push({ x: lastSrc.x, z: lastSrc.z, s: lastSrc.s });
    if (samples.length < 2) return null;

    // group kept pieces into contiguous runs; only a run touching the ends of
    // the polyline borrows the lead/trail cross-section direction
    const runs = [];
    let cur = null;
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i], b = samples[i + 1];
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      if (keep && !keep(mx, mz)) { cur = null; continue; }
      if (!cur) {
        cur = { pts: [a], lead: i === 0 && opts.lead ? { x: opts.lead[0], z: opts.lead[1] } : null, trail: null };
        runs.push(cur);
      }
      cur.pts.push(b);
    }
    const lastSample = samples[samples.length - 1];
    for (const run of runs) {
      const endPt = run.pts[run.pts.length - 1];
      if (opts.trail && Math.abs(endPt.x - lastSample.x) < 1e-9 && Math.abs(endPt.z - lastSample.z) < 1e-9) {
        run.trail = { x: opts.trail[0], z: opts.trail[1] };
      }
    }

    for (const run of runs) {
      const pts = run.pts, n = pts.length;
      if (n < 2) continue;
      const base = positions.length / 3;
      for (let i = 0; i < n; i++) {
        const p = pts[i];
        const prev = i > 0 ? pts[i - 1] : run.lead;
        const next = i < n - 1 ? pts[i + 1] : run.trail;
        let tx = 0, tz = 0;
        if (prev) { const l = Math.hypot(p.x - prev.x, p.z - prev.z) || 1; tx += (p.x - prev.x) / l; tz += (p.z - prev.z) / l; }
        if (next) { const l = Math.hypot(next.x - p.x, next.z - p.z) || 1; tx += (next.x - p.x) / l; tz += (next.z - p.z) / l; }
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl; tz /= tl;
        const nx = -tz, nz = tx;
        const lx = p.x - nx * half, lz = p.z - nz * half;
        const rx = p.x + nx * half, rz = p.z + nz * half;
        positions.push(lx, lift(lx, lz), lz, rx, lift(rx, rz), rz);
        const v = p.s / uvScale;
        uvs.push(0, v, width / uvScale, v);
      }
      for (let i = 0; i < n - 1; i++) {
        const a = base + i * 2;
        indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
      }
    }
    if (!indices.length) return null;
    return { positions: new Float32Array(positions), uvs: new Float32Array(uvs), indices };
  }

  // Road runs inside a chunk, clipped to the chunk rect so neighbours meet cleanly.
  function buildChunkRoads(pc, app, world, chunk, mats) {
    const x0 = chunk.x0, z0 = chunk.z0, size = world.chunkSize, x1 = x0 + size, z1 = z0 + size;
    const b = world.bridge;
    const plazaR = world.town.plazaRadius + 0.4;
    const parts = [];
    const inRect = (x, z, pad) => x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad;
    const lift = (x, z) => world.height(x, z) + 0.05;
    const addRibbon = (pts, width, surface, keep, uvScale, opts) => {
      const g = makeRibbon(pts, width, lift, uvScale || 2.6, keep, opts);
      if (!g) return;
      // to chunk-local coordinates
      for (let i = 0; i < g.positions.length; i += 3) { g.positions[i] -= x0; g.positions[i + 2] -= z0; }
      const e = meshEntity(pc, app, 'road', g.positions, g.indices, surface === 'dirt' ? mats.dirt : mats.road, {
        uvs: g.uvs, castShadows: false
      });
      parts.push(e);
    };

    // The hand-built great roads only exist inside the home valley; beyond it
    // the continental road network from the settlement lattice takes over.
    const midX = x0 + size / 2, midZ = z0 + size / 2;
    const nearHome = !world.torusDistance || world.torusDistance(0, 0, midX, midZ) < 4700;

    if (nearHome) {
      // great east-west road: z = roadEW(x)
      const zA = world.roadEW(x0), zB = world.roadEW(x1);
      if (Math.abs(zA - z0 - size / 2) < size / 2 + 8 || Math.abs(zB - z0 - size / 2) < size / 2 + 8) {
        const pts = [];
        for (let k = 0; k <= size / 2; k++) { const x = x0 + k * 2; pts.push([x, world.roadEW(x), x]); }
        addRibbon(pts, 7, 'cobblestone', (mx, mz) => {
          if (world.roadEWAmp && world.roadEWAmp(mx) <= 0.02) return false;
          if (Math.abs(mx - b.x) < b.length / 2 && Math.abs(mz - b.z) < 6) return false;
          if (Math.hypot(mx, mz) < plazaR) return false;
          return true;
        }, undefined, {
          lead: [x0 - 2, world.roadEW(x0 - 2)],
          trail: [x1 + 2, world.roadEW(x1 + 2)]
        });
      }
      // great north-south road: x = roadNS(z)
      const xA = world.roadNS(z0), xB = world.roadNS(z1);
      if (Math.abs(xA - x0 - size / 2) < size / 2 + 8 || Math.abs(xB - x0 - size / 2) < size / 2 + 8) {
        const pts = [];
        for (let k = 0; k <= size / 2; k++) { const z = z0 + k * 2; pts.push([world.roadNS(z), z, z]); }
        addRibbon(pts, 6, 'cobblestone', (mx, mz) => Math.hypot(mx, mz) >= plazaR && (!world.roadEWAmp || world.roadEWAmp(mz) > 0.02), undefined, {
          lead: [world.roadNS(z0 - 2), z0 - 2],
          trail: [world.roadNS(z1 + 2), z1 + 2]
        });
      }
    }
    // town lanes, hamlet dirt lanes and site lanes
    const lanes = (nearHome ? world.town.lanes.map((l) => ({ a: l.a, b: l.b, width: l.width, surface: l.surface, cut: l.surface !== 'dirt' })) : [])
      .concat(world.lanesForChunk(chunk.cx, chunk.cz));
    for (const lane of lanes) {
      const ax = lane.a[0], az = lane.a[1], bx = lane.b[0], bz = lane.b[1];
      if (Math.max(ax, bx) < x0 - 4 || Math.min(ax, bx) > x1 + 4 || Math.max(az, bz) < z0 - 12 || Math.min(az, bz) > z1 + 12) continue;
      // clip the lane to the chunk along its axis
      const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1;
      const ux = dx / len, uz = dz / len;
      let t0 = 0, t1 = len;
      if (Math.abs(ux) > 1e-6) {
        const ta = (x0 - ax) / ux, tb = (x1 - ax) / ux;
        t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb));
      }
      if (Math.abs(uz) > 1e-6) {
        const ta = (z0 - az) / uz, tb = (z1 - az) / uz;
        t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb));
      }
      if (t1 - t0 < 0.5) continue;
      const pts = [];
      const sA = Number.isFinite(lane.sA) ? lane.sA : 0;
      const sB = Number.isFinite(lane.sB) ? lane.sB : len;
      const steps = Math.max(1, Math.ceil((t1 - t0) / 2));
      for (let i = 0; i <= steps; i++) {
        const t = t0 + ((t1 - t0) * i) / steps;
        pts.push([ax + ux * t, az + uz * t, sA + ((sB - sA) * t) / len]);
      }
      const cut = lane.cut;
      addRibbon(pts, lane.width, lane.surface, cut ? (mx, mz) => Math.hypot(mx, mz) >= plazaR : null, 2.2);
    }
    // continental roads between settlement sites
    const groads = world.roadsForChunk ? world.roadsForChunk(chunk.cx, chunk.cz) : [];
    for (const gr of groads) {
      const dry = (mx, mz) => world.height(mx, mz) > world.waterLevel + 0.05;
      addRibbon(gr.points, gr.width, gr.surface, dry, 3.0, { lead: gr.lead, trail: gr.trail });
    }
    return parts;
  }

  // Water ribbon of the river inside a chunk, clamped to the chunk rect in x.
  function buildChunkWater(pc, app, world, chunk, mats) {
    const x0 = chunk.x0, z0 = chunk.z0, size = world.chunkSize, x1 = x0 + size, z1 = z0 + size;
    const hw = 8.5;
    const rows = [];
    for (let z = z0; z <= z1 + 1e-6; z += 4) {
      const cx = world.river(z);
      // the home river fades out beyond the valley; do not draw water on dry continents
      if (world.riverDist(cx, z) > 18 || cx + hw < x0 || cx - hw > x1) { rows.push(null); continue; }
      rows.push([clamp(cx - hw, x0, x1), clamp(cx + hw, x0, x1), z]);
    }
    const positions = [], uvs = [], indices = [];
    let base = 0;
    const y = world.waterLevel;
    for (let i = 0; i < rows.length - 1; i++) {
      const a = rows[i], b = rows[i + 1];
      if (!a || !b) continue;
      // rows are [xL, xR, z]; tangent along +z: corner order mirrors makeRibbon (side -1 = +x? keep the same winding)
      // winding for +z travel: (xR,z0) (xL,z0) (xR,z1) (xL,z1), facing up
      const pts = [[a[1], a[2]], [a[0], a[2]], [b[1], b[2]], [b[0], b[2]]];
      for (const p of pts) {
        positions.push(p[0] - x0, y, p[1] - z0);
        uvs.push(p[0] / 5, p[1] / 5);
      }
      indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
      base += 4;
    }
    if (!indices.length) return null;
    const e = meshEntity(pc, app, 'water', new Float32Array(positions), indices, mats.water, {
      uvs: new Float32Array(uvs), castShadows: false
    });
    e.render.meshInstances[0].depthWrite = false;
    return e;
  }

  // A flat sea sheet over a near chunk whose terrain dips below the water line
  // (oceans, coastal bays). Returns a chunk-local mesh entity or null.
  function buildChunkSea(pc, app, world, chunk, mats) {
    if (world.torusDistance && world.torusDistance(0, 0, chunk.x0 + world.chunkSize / 2, chunk.z0 + world.chunkSize / 2) < 3000) return null;
    const h = chunk.grid.heights;
    let low = false;
    for (let i = 0; i < h.length; i++) if (h[i] < world.waterLevel - 0.03) { low = true; break; }
    if (!low) return null;
    const size = world.chunkSize, y = world.waterLevel;
    const positions = new Float32Array([0, y, 0, size, y, 0, 0, y, size, size, y, size]);
    const normals = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
    const uvs = new Float32Array([
      chunk.x0 / 5, chunk.z0 / 5, (chunk.x0 + size) / 5, chunk.z0 / 5,
      chunk.x0 / 5, (chunk.z0 + size) / 5, (chunk.x0 + size) / 5, (chunk.z0 + size) / 5
    ]);
    const e = meshEntity(pc, app, 'sea', positions, [0, 2, 1, 2, 3, 1], mats.water, { normals, uvs, castShadows: false });
    e.render.meshInstances[0].depthWrite = false;
    return e;
  }

  // ---- low-detail outer ring chunk ------------------------------------------
  // 9x9 coarse terrain grid, biome-coloured, plus a sea sheet over ocean.
  function buildFarChunk(pc, app, world, cx, cz, mats) {
    const n = world.coarseGrid, step = world.coarseStep;
    const x0 = cx * world.chunkSize, z0 = cz * world.chunkSize;
    const g = world.sampleCoarse(cx, cz);
    const h = g.heights;
    const positions = new Float32Array(n * n * 3);
    const normals = new Float32Array(n * n * 3);
    const uvs = new Float32Array(n * n * 2);
    const colors = new Uint8Array(n * n * 4);
    const tmp = [0, 0, 0, 255];
    let anyWater = false;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        const lx = i * step, lz = j * step;
        const wx = x0 + lx, wz = z0 + lz;
        const y = h[k];
        if (y < world.waterLevel - 0.02) anyWater = true;
        positions[k * 3] = lx; positions[k * 3 + 1] = y; positions[k * 3 + 2] = lz;
        uvs[k * 2] = wx / 7.5; uvs[k * 2 + 1] = wz / 7.5;
        const i0 = Math.max(0, i - 1), i1 = Math.min(n - 1, i + 1);
        const j0 = Math.max(0, j - 1), j1 = Math.min(n - 1, j + 1);
        const hx = (h[j * n + i1] - h[j * n + i0]) / ((i1 - i0) * step || 1);
        const hz = (h[j1 * n + i] - h[j0 * n + i]) / ((j1 - j0) * step || 1);
        const nx = -hx, ny = 1, nz = -hz, len = Math.hypot(nx, ny, nz) || 1;
        normals[k * 3] = nx / len; normals[k * 3 + 1] = ny / len; normals[k * 3 + 2] = nz / len;
        const biome = world.biomeAt(wx, wz);
        terrainColour(wx, wz, y, 1 - ny / len, world, biome, tmp);
        colors[k * 4] = tmp[0]; colors[k * 4 + 1] = tmp[1]; colors[k * 4 + 2] = tmp[2]; colors[k * 4 + 3] = 255;
      }
    }
    const indices = [];
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = j * n + i;
        indices.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
      }
    }
    const root = new pc.Entity('far-' + cx + ',' + cz, app);
    const terrain = meshEntity(pc, app, 'terrain', positions, indices, mats.terrain, {
      normals, uvs, colors, castShadows: false, receiveShadows: true
    });
    terrain.setPosition(x0, 0, z0);
    root.addChild(terrain);
    if (anyWater) {
      const size = world.chunkSize, y = world.waterLevel;
      const wp = new Float32Array([0, y, 0, size, y, 0, 0, y, size, size, y, size]);
      const wn = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
      const wuv = new Float32Array([x0 / 5, z0 / 5, (x0 + size) / 5, z0 / 5, x0 / 5, (z0 + size) / 5, (x0 + size) / 5, (z0 + size) / 5]);
      const sea = meshEntity(pc, app, 'sea', wp, [0, 2, 1, 2, 3, 1], mats.water, { normals: wn, uvs: wuv, castShadows: false });
      sea.render.meshInstances[0].depthWrite = false;
      sea.setPosition(x0, 0, z0);
      root.addChild(sea);
    }
    return { key: cx + ',' + cz, cx, cz, root };
  }

  // Town square: cobbles overlapping the street ends, built once around the origin.
  function buildPlaza(pc, app, world, mats) {
    const R = world.town.plazaRadius + 2.8, rings = 14, segs = 44;
    const positions = [], uvs = [], indices = [];
    positions.push(0, world.height(0, 0) + 0.08, 0);
    uvs.push(0.5, 0.5);
    for (let r = 1; r <= rings; r++) {
      const rad = (r / rings) * R;
      for (let s = 0; s <= segs; s++) {
        const t = (s / segs) * Math.PI * 2;
        const x = Math.cos(t) * rad, z = Math.sin(t) * rad;
        positions.push(x, world.height(x, z) + 0.08, z);
        uvs.push(x / 2.6, z / 2.6);
      }
    }
    for (let s = 0; s < segs; s++) indices.push(0, 1 + s + 1, 1 + s);
    for (let r = 1; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        const a = 1 + (r - 1) * (segs + 1) + s;
        const b = a + segs + 1;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    return meshEntity(pc, app, 'town-square', new Float32Array(positions), indices, mats.road, {
      uvs: new Float32Array(uvs), castShadows: false
    });
  }

  // ---- the river bridge (deck, rails, piers) --------------------------------
  function buildBridge(pc, app, world, mats) {
    const group = new pc.Entity('Bridge', app);
    const b = world.bridge;
    const wood = mats.bridgeWood, stone = mats.bridgeStone;

    const deck = new pc.Entity('deck', app);
    deck.addComponent('render', { type: 'box', material: wood, castShadows: true, receiveShadows: true });
    deck.setLocalPosition(b.x, b.y - 0.15, b.z);
    deck.setLocalScale(b.length, 0.3, b.width);
    group.addChild(deck);

    for (const side of [-1, 1]) {
      const rail = new pc.Entity('rail', app);
      rail.addComponent('render', { type: 'box', material: stone, castShadows: true, receiveShadows: true });
      rail.setLocalPosition(b.x, b.y + 0.42, b.z + side * (b.width / 2 - 0.14));
      rail.setLocalScale(b.length, 0.78, 0.28);
      group.addChild(rail);
    }
    for (const side of [-1, 1]) {
      const pier = new pc.Entity('pier', app);
      pier.addComponent('render', { type: 'box', material: stone, castShadows: true, receiveShadows: true });
      pier.setLocalPosition(b.x + side * b.length * 0.3, (b.y - 2.2 - 2.4) / 2, b.z);
      pier.setLocalScale(1.2, b.y + 2.2 + 2.4, b.width + 0.3);
      group.addChild(pier);
    }
    return group;
  }

  // ---- buildings ---------------------------------------------------------
  /*
   * Panel parts are 2m wide; a house is built from whole panels so nothing
   * overlaps. Roof is scaled from its 5.5m base to overhang the footprint.
   */
  function buildHouse(pc, app, templates, o, detail) {
    const root = new pc.Entity(o.id, app);
    const W = o.width || 4.4, D = o.depth || 4.2, storeys = (detail && detail.storeys) || 1;
    const STOREY_SCALE = HOUSE_STOREY_SCALE;
    const storeyH = HOUSE_STOREY_H;

    const place = (name, asset, x, y, z, yaw, sx, sy, sz) => {
      const t = templates[asset];
      if (!t) return null;
      const e = t.clone();
      e.name = name;
      e.enabled = true;
      e.setLocalPosition(x, y, z);
      e.setLocalEulerAngles(0, yaw || 0, 0);
      e.setLocalScale(sx || 1, sy || 1, sz || 1);
      root.addChild(e);
      return e;
    };

    const panelsX = Math.max(1, Math.round(W / 2));
    const panelsZ = Math.max(1, Math.round(D / 2));
    const panelW = W / panelsX;
    const panelD = D / panelsZ;

    for (let storey = 0; storey < storeys; storey++) {
      const base = storey * storeyH;
      if (storey > 0) {
        const inset = 0.16;
        const fw = W - inset * 2, fd = D - inset * 2;
        for (let x = 0; x < panelsX; x++) {
          for (let z = 0; z < panelsZ; z++) {
            place('floor', 'Floor_WoodDark',
              -fw / 2 + (fw / panelsX) * (x + 0.5), base - 0.04,
              -fd / 2 + (fd / panelsZ) * (z + 0.5),
              0, fw / panelsX / 2, 1, fd / panelsZ / 2);
          }
        }
      }
      for (let x = 0; x < panelsX; x++) {
        const cx = -W / 2 + panelW * (x + 0.5);
        const isDoor = storey === 0 && x === 0;
        const isWindow = !isDoor && (x + storey) % 2 === 0;
        // wall panels are authored bottom-anchored (y 0..3.12), so they sit at `base`
        place('wall-front',
          isDoor ? 'Wall_Plaster_Door_Flat' : isWindow ? 'Wall_Plaster_Window_Wide_Flat' : 'Wall_Plaster_Straight',
          cx, base, D / 2, 0, panelW / 2, STOREY_SCALE, 1);
        place('wall-back', (x + storey) % 2 === 0 ? 'Wall_Plaster_Window_Wide_Flat' : 'Wall_Plaster_Straight',
          cx, base, -D / 2, 0, panelW / 2, STOREY_SCALE, 1);
      }
      for (let z = 0; z < panelsZ; z++) {
        const cz = -D / 2 + panelD * (z + 0.5);
        place('wall-left', (z + storey) % 2 === 0 ? 'Wall_Plaster_Window_Wide_Flat' : 'Wall_Plaster_Straight',
          -W / 2, base, cz, -90, panelD / 2, STOREY_SCALE, 1);
        place('wall-right', (z + storey) % 2 === 1 ? 'Wall_Plaster_Window_Wide_Flat' : 'Wall_Plaster_Straight',
          W / 2, base, cz, 90, panelD / 2, STOREY_SCALE, 1);
      }
    }

    // roof: the 4x4 tile roof is authored with its eaves skirt at y = -0.52 and
    // apex at 3.73. Scaled vertically, its skirt should wrap the top wall course.
    const roofTop = storeys * storeyH;
    const roofXZ = (W + 0.85) / 5.514;
    const roofY = (D + 0.85) / 5.524;
    const roofVert = 0.46;
    place('roof', 'Roof_RoundTiles_4x4', 0, roofTop + 0.08, 0, 0, roofXZ, roofVert, roofY);

    const shared = V.shared || (V.shared = {});
    if (!shared.stone) shared.stone = mat(pc, { r: 0.58, g: 0.56, b: 0.52, roughness: 0.95 });
    if (!shared.footing) shared.footing = mat(pc, { r: 0.42, g: 0.39, b: 0.34, roughness: 1 });
    const plinth = new pc.Entity('plinth', app);
    plinth.addComponent('render', { type: 'box', castShadows: false, receiveShadows: true, material: shared.footing });
    plinth.setLocalScale(W + 0.12, 1.6, D + 0.12);
    plinth.setLocalPosition(0, -0.88, 0);
    root.addChild(plinth);

    const chimney = new pc.Entity('chimney', app);
    chimney.addComponent('render', { type: 'box', castShadows: true, receiveShadows: true, material: shared.stone });
    chimney.setLocalScale(0.55, 1.5, 0.55);
    chimney.setLocalPosition(W * 0.18, roofTop + 1.5, -D * 0.3);
    root.addChild(chimney);

    root.setLocalPosition(o.x, o.y, o.z);
    root.setLocalEulerAngles(0, o.rotation || 0, 0);
    root.setLocalScale((o.scale || 1) * 0.98, (o.scale || 1) * 0.98, (o.scale || 1) * 0.98);
    return root;
  }

  // tint a merged house so the town is not all one colour
  function tintHouse(root, tint) {
    if (!tint) return;
    for (const r of root.findComponents('render')) {
      for (const mi of r.meshInstances) {
        const name = (mi.material && mi.material.name) || '';
        if (/RoundTiles|Roof/i.test(name)) {
          mi.material = mi.material.clone();
          mi.material.diffuse = new pc.Color(
            mi.material.diffuse.r * tint.roofHue[0],
            mi.material.diffuse.g * tint.roofHue[1],
            mi.material.diffuse.b * tint.roofHue[2]
          );
          mi.material.update();
        } else if (/Plaster|Brick/i.test(name)) {
          mi.material = mi.material.clone();
          mi.material.diffuse = new pc.Color(
            mi.material.diffuse.r * tint.wall,
            mi.material.diffuse.g * tint.wall,
            mi.material.diffuse.b * tint.wall * 0.98
          );
          mi.material.update();
        }
      }
    }
  }

  // ---- hardware instancing ------------------------------------------------
  function instancedEntity(pc, app, name, geoms, matrices, bounds) {
    const device = app.graphicsDevice;
    const format = pc.VertexFormat.getDefaultInstancingFormat(device);
    const data = new Float32Array(matrices.length * 16);
    for (let i = 0; i < matrices.length; i++) data.set(matrices[i].data, i * 16);
    const vb = new pc.VertexBuffer(device, format, matrices.length, { usage: pc.BUFFER_STATIC, data });

    const mis = [];
    for (const g of geoms) {
      const mesh = new pc.Mesh(device);
      mesh.setPositions(g.positions);
      mesh.setNormals(g.normals);
      mesh.setUvs(0, g.uvs);
      mesh.setIndices(g.indices.length > 65535 ? new Uint32Array(g.indices) : new Uint16Array(g.indices));
      mesh.update();
      const mi = new pc.MeshInstance(mesh, g.material, null);
      mi.setInstancing(vb);
      mi.instancingCount = matrices.length;
      mi.castShadow = false;
      mi.receiveShadow = true;
      if (bounds) mi.aabb = bounds;
      mis.push(mi);
    }
    const e = new pc.Entity(name, app);
    e.addComponent('render', { meshInstances: mis, castShadows: false, receiveShadows: true });
    for (const mi of mis) mi.node = e;
    return e;
  }

  // ---- static merge within a single prop/house root -------------------
  function mergeEntity(pc, app, root, label) {
    // Bake parts into the root's LOCAL space (flatten the root first, restore after).
    const pos = root.getLocalPosition().clone();
    const euler = root.getLocalEulerAngles().clone();
    const scale = root.getLocalScale().clone();
    root.setLocalPosition(0, 0, 0);
    root.setLocalEulerAngles(0, 0, 0);
    root.setLocalScale(1, 1, 1);
    root.syncHierarchy();
    root.__geomCache = null;
    const geoms = templateGeometry(root);
    root.setLocalPosition(pos);
    root.setLocalEulerAngles(euler);
    root.setLocalScale(scale);
    if (!geoms.length) return root;
    for (const child of root.children.slice()) child.destroy();
    const mis = [];
    for (const g of geoms) {
      const mesh = new pc.Mesh(app.graphicsDevice);
      mesh.setPositions(g.positions);
      mesh.setNormals(g.normals);
      mesh.setUvs(0, g.uvs);
      mesh.setIndices(g.indices.length > 65535 ? new Uint32Array(g.indices) : new Uint16Array(g.indices));
      mesh.update();
      const mi = new pc.MeshInstance(mesh, g.material, root);
      mi.castShadow = true;
      mi.receiveShadow = true;
      mis.push(mi);
    }
    root.addComponent('render', { meshInstances: mis, castShadows: true, receiveShadows: true });
    root.name = label || root.name;
    return root;
  }

  function mulberry(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- per-chunk vegetation and ground cover --------------------------------
  function buildChunkVegetation(pc, app, world, chunk, templates, bounds) {
    const group = new pc.Entity('veg', app);
    const buckets = new Map();
    for (const o of chunk.objects) {
      if (o.kind !== 'tree' && o.kind !== 'rock' && o.kind !== 'bush') continue;
      if (!templates[o.asset]) continue;
      if (!buckets.has(o.asset)) buckets.set(o.asset, []);
      buckets.get(o.asset).push(o);
    }
    let batches = 0, instances = 0;
    const pos = new pc.Vec3(), rot = new pc.Quat(), scl = new pc.Vec3(), m4 = new pc.Mat4();
    for (const [asset, list] of buckets) {
      const geoms = templateGeometry(templates[asset]);
      if (!geoms.length) continue;
      const off = GROUND_OFFSET[asset] || 0;
      const matrices = [];
      for (const o of list) {
        const sc = o.scale || 1;
        const sink = o.sink || (o.kind === 'rock' ? 0.3 : 0.02);
        pos.set(o.x, o.y + off * sc - sink, o.z);
        rot.setFromEulerAngles(0, o.rotation || 0, 0);
        scl.set(sc, sc, sc);
        matrices.push(m4.clone().setTRS(pos, rot, scl));
        instances++;
      }
      const e = instancedEntity(pc, app, asset + '-' + chunk.cx + '-' + chunk.cz, geoms, matrices, bounds);
      group.addChild(e);
      batches += geoms.length;
    }
    return { group, batches, instances };
  }

  function buildChunkTufts(pc, app, world, chunk, mats, perChunk, bounds) {
    const cx = chunk.cx, cz = chunk.cz;
    const rand = mulberry((Math.imul((world.seed ^ 0x51ed) >>> 0, 2654435761) ^
      Math.imul(cx + 31, 83492791) ^ Math.imul(cz - 17, 51329773)) >>> 0);
    const size = world.chunkSize;
    const buckets = [[], []];
    const pos = new pc.Vec3(), rot = new pc.Quat(), scl = new pc.Vec3(), m4 = new pc.Mat4();
    const biome = chunk.biome;
    const noGrass = biome.id === 'ocean' || biome.id === 'desert' || biome.id === 'snowy';
    // The town biome is only the disc around Hollowmere, but a whole chunk that
    // straddles it is tagged 'town'; those chunks still grow grass outside the
    // town radius, so test the biome per accepted tuft instead of skipping.
    const mixedTown = biome.id === 'town';
    const NO_GRASS = { town: 1, ocean: 1, desert: 1, snowy: 1 };
    let grass = null;
    if (!noGrass && perChunk > 0) {
      let made = 0;
      const tries = perChunk * 4;
      for (let i = 0; i < tries && made < perChunk; i++) {
        const x = chunk.x0 + 0.8 + rand() * (size - 1.6);
        const z = chunk.z0 + 0.8 + rand() * (size - 1.6);
        let s = 0.78 + rand() * 0.62;
        const r = rand() * 360;
        const lit = rand() < 0.42 ? 1 : 0;
        // surface() already rejects roads, water, mud, rock and steep slopes
        if (world.surface(x, z) !== 'organic') continue;
        // thin and shorten the grass as it meets a road or settlement edge
        const rd = world.roadDist ? world.roadDist(x, z) : 9;
        if (rd < 3.15) continue;
        if (rd < 5.4) s *= 0.55 + (rd - 3.15) / 2.25 * 0.4;
        const site = world.siteAt ? world.siteAt(x, z, 0.4) : null;
        if (site && site.inhabited && Math.hypot(world.wrapDelta(x, site.x), world.wrapDelta(z, site.z)) < site.radius * 0.55) {
          if (rand() < 0.72) continue;
          s *= 0.62;
        }
        let bi = biome;
        if (mixedTown) {
          bi = world.biomeAt(x, z);
          if (NO_GRASS[bi.id]) continue;
        }
        if (bi !== biome) grass = bi.grass;
        const y = world.height(x, z) + 0.01;
        pos.set(x, y, z);
        rot.setFromEulerAngles(0, r, 0);
        scl.set(s, s * (0.9 + (s % 0.25)), s);
        buckets[lit].push(m4.clone().setTRS(pos, rot, scl));
        made++;
      }
    }
    if (!buckets[0].length && !buckets[1].length) return { entities: [], count: 0 };
    const set = mats.tuftSetFor((mixedTown && grass) || biome.grass);
    const entities = [];
    if (buckets[0].length) entities.push(instancedEntity(pc, app, 'tufts-' + cx + '-' + cz, set.base, buckets[0], bounds));
    if (buckets[1].length) entities.push(instancedEntity(pc, app, 'tufts-lit-' + cx + '-' + cz, set.lit, buckets[1], bounds));
    return { entities, count: buckets[0].length + buckets[1].length };
  }

  // ---- one chunk record -> PlayCanvas entities --------------------------------
  function buildChunk(pc, app, world, chunk, templates, mats, perChunkTufts) {
    const key = chunk.cx + ',' + chunk.cz;
    const size = world.chunkSize;
    const root = new pc.Entity('chunk-' + key, app);
    const bounds = new pc.BoundingBox(
      new pc.Vec3(chunk.x0 + size / 2, 10, chunk.z0 + size / 2),
      new pc.Vec3(size * 0.82, 90, size * 0.82)
    );

    const terrain = buildTerrainChunk(pc, app, world, chunk, mats);
    terrain.setPosition(chunk.x0, 0, chunk.z0);
    root.addChild(terrain);

    const roadParts = buildChunkRoads(pc, app, world, chunk, mats);
    if (roadParts.length) {
      const roadGroup = new pc.Entity('roads', app);
      roadGroup.setPosition(chunk.x0, 0, chunk.z0);
      root.addChild(roadGroup);
      for (const part of roadParts) roadGroup.addChild(part);
    }

    const water = buildChunkWater(pc, app, world, chunk, mats);
    if (water) {
      water.setPosition(chunk.x0, 0, chunk.z0);
      root.addChild(water);
    }
    const sea = buildChunkSea(pc, app, world, chunk, mats);
    if (sea) root.addChild(sea);

    const maps = { buildings: new Map(), props: new Map(), ruins: new Map() };
    let objects = 0;
    const placeTemplate = (o, defaultOff) => {
      const t = templates[o.asset];
      if (!t) return null;
      const e = t.clone();
      e.name = o.id;
      e.enabled = true;
      const off = GROUND_OFFSET[o.asset] !== undefined ? GROUND_OFFSET[o.asset] : defaultOff;
      e.setLocalPosition(o.x, o.y + off * (o.scale || 1) - (o.sink || 0) + (o.lift || 0), o.z);
      e.setLocalEulerAngles(o.tilt || 0, o.rotation || 0, 0);
      e.setLocalScale(o.scale || 1, o.scale || 1, o.scale || 1);
      root.addChild(e);
      e.syncHierarchy();
      mergeEntity(pc, app, e, o.id);
      return e;
    };
    for (const o of chunk.objects) {
      if (o.kind === 'building') {
        const house = buildHouse(pc, app, templates, o, o);
        root.addChild(house);
        house.syncHierarchy();
        mergeEntity(pc, app, house, o.id);
        tintHouse(house, o.tint);
        maps.buildings.set(o.id, house);
        objects++;
      } else if (o.kind === 'prop') {
        const e = placeTemplate(o, 0);
        if (e) { maps.props.set(o.id, e); objects++; }
      } else if (o.kind === 'ruin') {
        // ruin walls, stones and altars are all bottom-anchored too
        const e = placeTemplate(o, 0);
        if (e) { maps.ruins.set(o.id, e); objects++; }
      } else if (o.kind === 'waypoint') {
        // settlement waypoint: a rune-marked stone that marks a fast-travel point
        const e = placeTemplate(o, 0);
        if (e) { maps.props.set(o.id, e); objects++; }
      }
    }

    const veg = buildChunkVegetation(pc, app, world, chunk, templates, bounds);
    root.addChild(veg.group);
    const tufts = buildChunkTufts(pc, app, world, chunk, mats, perChunkTufts, bounds);
    for (const te of tufts.entities) root.addChild(te);

    return {
      key, cx: chunk.cx, cz: chunk.cz, root, maps,
      batches: veg.batches, instances: veg.instances, tufts: tufts.count, objects
    };
  }

  // ---- public create ---------------------------------------------------
  V.create = async function (pc, app, world, hooks) {
    hooks = hooks || {};
    const templates = hooks.templates || {};

    // lighting + atmosphere
    app.scene.ambientLight = new pc.Color(0.3, 0.34, 0.4);
    app.scene.fog.type = pc.FOG_EXP2;
    app.scene.fog.color = new pc.Color(0.7, 0.79, 0.85);
    app.scene.fog.density = hooks.fogDensity || 0.0042;
    app.scene.toneMapping = pc.TONEMAP_ACES;
    app.scene.gammaCorrection = pc.GAMMA_SRGB;
    app.scene.exposure = 0.95;

    const sunDir = new pc.Vec3(0.55, 0.62, 0.55).normalize();
    const sun = new pc.Entity('Sun', app);
    sun.addComponent('light', {
      type: 'directional', color: new pc.Color(1.0, 0.94, 0.82), intensity: 1.95,
      castShadows: true, shadowDistance: 100, shadowResolution: 2048,
      normalOffsetBias: 0.06, shadowBias: 0.12, numCascades: 2, cascadeDistribution: 0.5
    });
    sun.rotate(52, 28, 0);

    // Everything this build creates hangs off one stage entity, so destroying
    // the stage (when the region is rebuilt for new options) also removes the
    // lights and sky dome instead of stacking duplicate suns in the scene.
    const stage = new pc.Entity('VaelwynStage', app);
    app.root.addChild(stage);
    stage.addChild(sun);

    const fill = new pc.Entity('Sky fill', app);
    fill.addComponent('light', {
      type: 'directional', color: new pc.Color(0.62, 0.74, 0.92), intensity: 0.32, castShadows: false
    });
    fill.rotate(-40, 200, 0);
    stage.addChild(fill);

    const sky = buildSky(pc, app, sunDir);
    stage.addChild(sky);

    const mats = makeMaterials(pc, app, world, hooks);

    const regionRoot = new pc.Entity('Vaelwyn', app);
    stage.addChild(regionRoot);
    regionRoot.addChild(buildPlaza(pc, app, world, mats));
    regionRoot.addChild(buildBridge(pc, app, world, mats));

    let radius = hooks.radius === undefined
      ? ((world.config && world.config.radius !== undefined) ? world.config.radius : 2)
      : hooks.radius;
    const perChunkTufts = clamp(Math.round((hooks.tuftCount || 5200) / Math.pow(radius * 2 + 1, 2)), 64, 9000);

    const chunks = new Map();
    const farChunks = new Map();
    const farRoot = new pc.Entity('VaelwynFar', app);
    regionRoot.addChild(farRoot);
    const stats = { chunks: 0, farChunks: 0, batches: 0, instances: 0, tufts: 0, objects: 0 };

    function addChunk(cx, cz) {
      const key = cx + ',' + cz;
      if (chunks.has(key)) return;
      // a near chunk replaces its low-detail far copy
      if (farChunks.has(key)) removeFarChunk(key);
      const chunk = world.chunkData(cx, cz);
      const rec = buildChunk(pc, app, world, chunk, templates, mats, perChunkTufts);
      chunks.set(key, rec);
      regionRoot.addChild(rec.root);
    }

    function removeChunk(key) {
      const rec = chunks.get(key);
      if (!rec) return;
      chunks.delete(key);
      if (rec.root) {
        regionRoot.removeChild(rec.root);
        rec.root.destroy();
      }
    }

    function addFarChunk(cx, cz) {
      const key = cx + ',' + cz;
      if (farChunks.has(key) || chunks.has(key)) return;
      const rec = buildFarChunk(pc, app, world, cx, cz, mats);
      farChunks.set(key, rec);
      farRoot.addChild(rec.root);
    }

    function removeFarChunk(key) {
      const rec = farChunks.get(key);
      if (!rec) return;
      farChunks.delete(key);
      if (rec.root) {
        farRoot.removeChild(rec.root);
        rec.root.destroy();
      }
    }

    function recount() {
      let batches = 0, instances = 0, tufts = 0, objects = 0;
      for (const rec of chunks.values()) {
        batches += rec.batches;
        instances += rec.instances;
        tufts += rec.tufts;
        objects += rec.objects;
      }
      stats.chunks = chunks.size;
      stats.farChunks = farChunks.size;
      stats.batches = batches;
      stats.instances = instances;
      stats.tufts = tufts;
      stats.objects = objects;
    }

    function sync() {
      const active = world.active;
      if (!active) return;
      for (const key of Array.from(chunks.keys())) if (!active.has(key)) removeChunk(key);
      for (const a of active.values()) {
        const key = a.cx + ',' + a.cz;
        if (!chunks.has(key)) addChunk(a.cx, a.cz);
      }
      const farActive = world.farActive;
      if (farActive) {
        for (const key of Array.from(farChunks.keys())) if (!farActive.has(key) || chunks.has(key)) removeFarChunk(key);
        for (const a of farActive.values()) {
          const key = a.cx + ',' + a.cz;
          if (!farChunks.has(key) && !chunks.has(key)) addFarChunk(a.cx, a.cz);
        }
      }
      recount();
    }

    // rebuild every live chunk from scratch (after overrides changed)
    function refresh() {
      for (const key of Array.from(chunks.keys())) removeChunk(key);
      for (const key of Array.from(farChunks.keys())) removeFarChunk(key);
      sync();
    }

    sync();

    let t = 0;
    let lastDemon = null;
    const api = {
      root: stage, regionRoot, farRoot, sky, sun, fill, chunks, farChunks, stats, radius,
      objectEntity(id) {
        for (const rec of chunks.values()) {
          const e = rec.maps.buildings.get(id) || rec.maps.props.get(id) || rec.maps.ruins.get(id);
          if (e) return e;
        }
        return null;
      },
      sync, refresh,
      update(dt, focus) {
        t += dt;
        // drift the water texture so the river and sea read as moving
        if (mats.water.diffuseMap) {
          mats.water.diffuseMapOffset = new pc.Vec2(Math.sin(t * 0.05) * 0.02, -t * 0.06);
          mats.water.update();
        }
        // the sky dome follows the camera so it never clips the far plane
        const camPos = hooks.camera ? hooks.camera.getPosition() : null;
        if (hooks.camera) sky.setPosition(camPos);
        if (mats.updateWind) mats.updateWind(t, camPos, app.scene.fog.color);
        let changed = false;
        if (focus && Number.isFinite(focus.x) && Number.isFinite(focus.z)) {
          const res = world.update(focus.x, focus.z, api.radius);
          if (res && ((res.loaded && res.loaded.length) || (res.removed && res.removed.length) ||
            (res.farLoaded && res.farLoaded.length) || (res.farRemoved && res.farRemoved.length))) changed = true;

          // Demon Realm atmosphere: ashen fog, low red sun, dimmer ambient light
          if (world.continentAt) {
            const cont = world.continentAt(focus.x, focus.z);
            const demon = !!(cont && cont.demon);
            if (demon !== lastDemon) {
              lastDemon = demon;
              const scene = app.scene;
              if (demon) {
                scene.fog.color = new pc.Color(0.34, 0.16, 0.16);
                scene.ambientLight = new pc.Color(0.27, 0.15, 0.16);
                if (sun.light) { sun.light.color = new pc.Color(1.0, 0.6, 0.48); sun.light.intensity = 1.3; }
                if (fill.light) fill.light.color = new pc.Color(0.78, 0.32, 0.34);
              } else {
                scene.fog.color = new pc.Color(0.7, 0.79, 0.85);
                scene.ambientLight = new pc.Color(0.3, 0.34, 0.4);
                if (sun.light) { sun.light.color = new pc.Color(1.0, 0.94, 0.82); sun.light.intensity = 1.95; }
                if (fill.light) fill.light.color = new pc.Color(0.62, 0.74, 0.92);
              }
            }
          }
        }
        if (changed || chunks.size !== world.active.size || (world.farActive && farChunks.size !== world.farActive.size)) sync();
        return changed;
      }
    };
    return api;
  };

  V.ASSETS = ASSETS;
  V.GROUND_OFFSET = GROUND_OFFSET;
  V.HOUSE_STOREY_SCALE = HOUSE_STOREY_SCALE;
  V.HOUSE_STOREY_H = HOUSE_STOREY_H;
  V.HOUSE_DOOR_TOP = HOUSE_DOOR_TOP;
  V.makeRibbon = makeRibbon;
  V.buildHouse = buildHouse;
  V.mat = mat;
  V.templateGeometry = templateGeometry;
  root.VaelwynRender = V;
})(typeof globalThis === 'object' ? globalThis : this);
