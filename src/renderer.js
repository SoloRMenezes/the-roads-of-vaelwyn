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
    'noticeboard', 'waypoint',
    // interior floors, doors and furniture (enterable houses)
    'Floor_Brick', 'Floor_WoodLight', 'Door_4_Flat',
    'bed', 'wardrobe', 'table', 'bench', 'stool', 'candelabra', 'bookshelf',
    'chandelier', 'walltorch',
    // settlement building, walls, fences, farm dressing and ruins
    'sw_cottage', 'sw_barn', 'sw_windmill', 'sw_watchtower', 'sw_chapel',
    'sw_shrine', 'sw_market', 'sw_tent', 'sw_fence', 'sw_bench', 'sw_cart',
    'sw_wheelbarrow', 'sw_hay', 'sw_scarecrow', 'sw_trough', 'sw_coop',
    'sw_dummy', 'sw_rowboat', 'sw_hedge', 'sw_bridge',
    // fortification emplacements and coastal harbour dressing (Siege Blocks, Stylized Pirate Props)
    'siege_launcher', 'siege_ball', 'siege_brick',
    'harbour_plank', 'harbour_post', 'harbour_anchor', 'harbour_rope',
    'harbour_cannon', 'harbour_flag', 'harbour_chest', 'harbour_rum',
    'kk_wall_broken', 'kk_wall_cracked', 'kk_wall_half', 'kk_pillar',
    'kk_column', 'kk_rubble_large', 'kk_rubble_half', 'kk_chest'
  ];

  // The bundled GLBs are authored with the base of each piece at y = 0
  // (trees and rocks dip a little below it, which reads as roots/embedding).
  // Ground offsets are therefore zero; only the per-object sink lowers a model.
  const GROUND_OFFSET = {};

  // House panels are authored 3.12 m tall with a 2.15 m door opening; scaling
  // them 1.32 vertically gives extra jumping clearance so the
  // tallest traveller (2.08 m with hair and the 1.08 height slider) has headroom.
  const HOUSE_STOREY_SCALE = 1.55;
  const HOUSE_STOREY_H = 3.12 * HOUSE_STOREY_SCALE;
  const HOUSE_DOOR_TOP = 2.15 * HOUSE_STOREY_SCALE;

  // These models are used only inside houses. Shared ruin furniture stays in ASSETS.
  const INTERIOR_ASSETS = ['Floor_WoodDark', 'Floor_Brick', 'Floor_WoodLight',
    'bed', 'candelabra', 'chandelier', 'walltorch'];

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
      if (o.emissiveMap) m.emissiveMap = o.emissiveMap;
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
    mesh.setIndices(opts.indices32 || indices.length > 65535 * 3 ? new Uint32Array(indices) : new Uint16Array(indices));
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
    const mesh = e.render.meshInstances[0].mesh;
    const pos = new Float32Array(positions);
    const tint = new Uint8Array(colors);
    // Refresh the dome only a few times per second. Its geometry follows the camera.
    e.updateAtmosphere = (state, demon) => {
      const d = state.daylight;
      const horizon = 1 - Math.min(1, Math.abs(state.y) * 3);
      for (let i = 0, j = 0; i < pos.length; i += 3, j += 4) {
        const h = Math.max(0, Math.min(1, (pos[i + 1] + 200) / radius));
        const dot = Math.max(0, (pos[i] * state.x + pos[i + 1] * state.y + pos[i + 2] * state.z) / radius);
        const glow = Math.pow(dot, 12) * d * 0.7;
        const day = [0.83 - h * 0.47, 0.86 - h * 0.34, 0.84 - h * 0.06];
        const night = [0.10 - h * 0.06, 0.14 - h * 0.08, 0.24 - h * 0.10];
        for (let k = 0; k < 3; k++) {
          let value = night[k] * (1 - d) + day[k] * d + glow * [1, 0.83, 0.6][k];
          value += horizon * d * [0.10, 0.015, -0.035][k] * (1 - h);
          if (demon) value *= [0.85, 0.58, 0.58][k];
          tint[j + k] = Math.round(Math.max(0, Math.min(1, value)) * 255);
        }
      }
      mesh.setColors32(tint);
      mesh.update();
    };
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
      r: 0.78, g: 0.90, b: 0.96, map: waterTex, roughness: 0.18,
      metalness: 0.08, opacity: 0.94, depthWrite: false,
      emissive: [0.32, 0.60, 0.72], emissiveMap: waterTex
    });
    const stone = mat(pc, { r: 0.58, g: 0.56, b: 0.52, roughness: 0.95 });
    // Intact fortification masonry: one procedural coursed-ashlar map tinted
    // per wall class (warm sandstone town ring, cool grey granite city ring,
    // lighter inner ring, warm-brown dividing and castle walls). Vertex colours
    // from src/wallmesh.js add per-piece brightness and ground darkening.
    const wallTex = Tex.ashlar ? Tex.ashlar(pc, device) : null;
    const wallTint = {
      town: [0.98, 0.91, 0.8], city: [0.8, 0.84, 0.9], inner: [0.92, 0.88, 0.82], divide: [0.9, 0.83, 0.74]
    };
    const wallMats = {};
    for (const k of Object.keys(wallTint)) {
      const t = wallTint[k];
      wallMats[k] = mat(pc, { r: t[0], g: t[1], b: t[2], map: wallTex, vertexColor: true, roughness: 0.97 });
    }
    const wood = mat(pc, { r: 0.42, g: 0.3, b: 0.2, roughness: 0.95 });
    const footing = mat(pc, { r: 0.42, g: 0.39, b: 0.34, roughness: 1 });
    V.shared = { stone, footing, roof: stone, plasterTex: Tex.plaster(pc, device), plasterMats: new Map(),
      keepStone: mat(pc, { r: 0.78, g: 0.75, b: 0.69, map: wallTex, roughness: 0.97 }) };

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
      uniform vec3 uLight;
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
        vColor = uTint * lit * uLight;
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
      m.setParameter('uLight', [1, 1, 1]);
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
      grassTex, waterTex, tuftTex, terrain, road, dirt, water, stone, wood, footing, tuftMat, wallTex, wallMats,
      tuftGeo, tuftSetFor, bridgeWood: wood, bridgeStone: stone, windMats,
      setWindLight(state) {
        const d = state.daylight, sign = state.y >= 0 ? 1 : -1;
        for (const m of windMats) {
          m.setParameter('uSunDir', [state.x * sign, state.y * sign, state.z * sign]);
          m.setParameter('uLight', [0.10 + d * 0.90, 0.13 + d * 0.87, 0.23 + d * 0.77]);
        }
      },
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

    // Snow settles on high shoulders and retreats from steep rock faces.
    const snow = clamp((y - 230 - 100 * sl + 22 * (n1 - 0.5)) / 130, 0, 1);
    const snowT = snow * snow * (3 - 2 * snow);
    r = r * (1 - snowT) + (0.83 + n1 * 0.07) * snowT;
    g = g * (1 - snowT) + (0.88 + n1 * 0.06) * snowT;
    b = b * (1 - snowT) + (0.92 + n1 * 0.05) * snowT;

    // wet bed under the river
    if (y < world.waterLevel - 0.1) {
      const wet = Math.min(1, (world.waterLevel - y) * 1.6) * 0.6;
      r = r * (1 - wet) + 0.3 * wet;
      g = g * (1 - wet) + 0.34 * wet;
      b = b * (1 - wet) + 0.28 * wet;
    }

    // baked contact darkening in hollows, brightening on ridges
    const shade = clamp(0.9 + y * 0.006, 0.55, 1.08) * 0.55;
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

  // Structural dimensions for a road bridge. Supports are slender piers under
  // the span, never cross-river walls that dam the channel or block the current.
  function globalBridgeParts(b, waterLevel) {
    const deck = { thickness: 0.48 };
    const rail = { height: 0.52, thickness: 0.2 };
    const bottom = waterLevel - (b.length > 80 ? 7 : 3.2);
    const count = b.length < 26 ? 0 : Math.min(14, Math.max(1, Math.floor((b.length - 8) / 20)));
    const supports = [];
    for (let i = 0; i < count; i++) {
      supports.push({
        x: -b.length / 2 + (i + 1) * b.length / (count + 1),
        bottom, height: Math.max(0.7, b.y - deck.thickness - bottom), width: 1.6, depth: 1.6
      });
    }
    return { deck, rail, supports };
  }

  // Road runs inside a chunk, clipped to the chunk rect so neighbours meet cleanly.
  function buildChunkRoads(pc, app, world, chunk, mats) {
    const x0 = chunk.x0, z0 = chunk.z0, size = world.chunkSize, x1 = x0 + size, z1 = z0 + size;
    const b = world.bridge;
    const plazaR = world.town.plazaRadius + 0.4;
    const parts = [];
    const inRect = (x, z, pad) => x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad;
    // Keep paving visibly clear of the terrain triangles even where the grade bends.
    const lift = (x, z) => world.height(x, z) + 0.12;
    const addRibbon = (pts, width, surface, keep, uvScale, opts, bump) => {
      // branch roads ride 2 cm above the main carriageway so the T-junction
      // overlap never z-fights and reads as one continuous paved surface
      const liftFn = bump ? (x, z) => lift(x, z) + bump : lift;
      const g = makeRibbon(pts, width, liftFn, uvScale || 2.6, keep, opts);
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
      addRibbon(gr.points, gr.width, gr.surface, dry, 3.0, { lead: gr.lead, trail: gr.trail }, gr.branch ? 0.04 : 0);
    }
    // global bridges where a road link crosses a river: stone deck, rails and
    // piers over the open channel; the road ribbon stops at the abutments
    const gbridges = world.bridgesForChunk ? world.bridgesForChunk(chunk.cx, chunk.cz) : [];
    for (const b of gbridges) {
      const wx = world.wrapDelta ? world.wrapDelta(midX, b.x) + midX : b.x;
      const wz = world.wrapDelta ? world.wrapDelta(midZ, b.z) + midZ : b.z;
      if (wx + b.length / 2 < x0 - 8 || wx - b.length / 2 > x1 + 8 || wz + b.length / 2 < z0 - 8 || wz - b.length / 2 > z1 + 8) continue;
      // Clip the deck to this chunk along its axis. Long causeways remain
      // visible even when their centre chunk is outside the streaming radius.
      let lo = -b.length / 2, hi = b.length / 2;
      for (const [center, dir, min, max] of [[wx, b.tx, x0, x1], [wz, b.tz, z0, z1]]) {
        if (Math.abs(dir) < 1e-8) {
          if (center < min || center >= max) { hi = lo; break; }
        } else {
          const a = (min - center) / dir, c = (max - center) / dir;
          lo = Math.max(lo, Math.min(a, c)); hi = Math.min(hi, Math.max(a, c));
        }
      }
      if (hi - lo < 0.01) continue;
      const offset = (lo + hi) / 2, length = hi - lo;
      const group = new pc.Entity('gribridge-' + b.id, app);
      group.setLocalPosition(wx - x0, 0, wz - z0);
      group.setLocalEulerAngles(0, b.rot, 0);
      const structure = globalBridgeParts(b, world.waterLevel);
      const deck = new pc.Entity('deck', app);
      deck.addComponent('render', { type: 'box', material: mats.bridgeStone, castShadows: true, receiveShadows: true });
      deck.setLocalPosition(offset, b.y - structure.deck.thickness / 2, 0);
      deck.setLocalScale(length, structure.deck.thickness, b.width);
      group.addChild(deck);
      const paving = makeRibbon([
        [wx + b.tx * lo, wz + b.tz * lo, lo + b.length / 2],
        [wx + b.tx * hi, wz + b.tz * hi, hi + b.length / 2]
      ], b.width - 0.45, () => b.y + 0.025, 3, null);
      if (paving) {
        for (let i = 0; i < paving.positions.length; i += 3) {
          paving.positions[i] -= x0; paving.positions[i + 2] -= z0;
        }
        parts.push(meshEntity(pc, app, 'bridge-paving', paving.positions, paving.indices, mats.road,
          { uvs: paving.uvs, castShadows: false }));
      }
      for (const side of [-1, 1]) {
        const rail = new pc.Entity('rail', app);
        rail.addComponent('render', { type: 'box', material: mats.bridgeStone, castShadows: true, receiveShadows: true });
        rail.setLocalPosition(offset, b.y + structure.rail.height / 2, side * (b.width / 2 - structure.rail.thickness / 2));
        rail.setLocalScale(length, structure.rail.height, structure.rail.thickness);
        group.addChild(rail);
      }
      for (let i = 0; i < structure.supports.length; i++) {
        const support = structure.supports[i];
        if (support.x < lo || support.x >= hi) continue;
        const pier = new pc.Entity('pier-' + i, app);
        pier.addComponent('render', { type: 'box', material: mats.bridgeStone, castShadows: true, receiveShadows: true });
        pier.setLocalPosition(support.x, support.bottom + support.height / 2, 0);
        pier.setLocalScale(support.width, support.height, support.depth);
        group.addChild(pier);
      }
      parts.push(group);
    }
    return parts;
  }

  // Polygonize the river core so the visible water covers the carved channel on every continent.
  function riverWaterGeometry(world, chunk, spacing) {
    const size = world.chunkSize;
    const x0 = chunk.x0 === undefined ? chunk.cx * size : chunk.x0;
    const z0 = chunk.z0 === undefined ? chunk.cz * size : chunk.z0;
    const grid = chunk.grid && world.grid && chunk.grid.heights;
    const cells = grid ? Math.round(Math.sqrt(grid.length)) - 1 : Math.max(8, Math.ceil(size / (spacing || 2)));
    const step = size / cells, side = cells + 1;
    const empty = () => ({ positions: new Float32Array(0), uvs: new Float32Array(0), indices: new Uint32Array(0), cells, step });
    if (grid && !grid.some(h => h < world.waterLevel)) return empty();
    if (grid && grid.every(h => h < world.waterLevel)) {
      const y = world.waterLevel;
      return {
        positions: new Float32Array([0, y, 0, 0, y, size, size, y, 0, size, y, size]),
        uvs: new Float32Array([x0 / 5, z0 / 5, x0 / 5, (z0 + size) / 5,
          (x0 + size) / 5, z0 / 5, (x0 + size) / 5, (z0 + size) / 5]),
        indices: new Uint32Array([0, 1, 2, 2, 1, 3]), cells, step
      };
    }
    const field = new Float32Array(side * side);
    // Clip the single water surface against the terrain, including seas and
    // lakes. River-only overlays and full-chunk sheets overlap at coastlines.
    const terrain = !!grid || typeof world.height === 'function';
    const threshold = terrain ? 0 : 0.05, y = world.waterLevel;
    for (let j = 0; j <= cells; j++) for (let i = 0; i <= cells; i++) {
      const x = x0 + i * step, z = z0 + j * step;
      if (grid) field[j * side + i] = y - grid[j * side + i];
      else if (terrain) field[j * side + i] = y - world.height(x, z);
      else {
        const r = world.riverAt ? world.riverAt(x, z) : null;
        field[j * side + i] = r ? r.core : 0;
      }
    }
    const positions = [], uvs = [], indices = [];
    function clip(triangle) {
      const out = [];
      for (let i = 0; i < triangle.length; i++) {
        const a = triangle[(i + triangle.length - 1) % triangle.length];
        const b = triangle[i];
        const ain = a.v >= threshold, bin = b.v >= threshold;
        if (ain !== bin) {
          const t = (threshold - a.v) / (b.v - a.v);
          out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
        }
        if (bin) out.push(b);
      }
      return out;
    }
    function emit(poly) {
      if (poly.length < 3) return;
      const base = positions.length / 3;
      for (const p of poly) {
        positions.push(p.x - x0, y, p.z - z0);
        uvs.push(p.x / 5, p.z / 5);
      }
      for (let i = 1; i < poly.length - 1; i++) indices.push(base, base + i, base + i + 1);
    }
    for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
      const x = x0 + i * step, z = z0 + j * step;
      const a = field[j * side + i], b = field[j * side + i + 1];
      const c = field[(j + 1) * side + i], d = field[(j + 1) * side + i + 1];
      // Clockwise in x/z keeps the generated face normal pointing upward.
      if (terrain) {
        emit(clip([{ x, z, v: a }, { x, z: z + step, v: c }, { x: x + step, z, v: b }]));
        emit(clip([{ x: x + step, z, v: b }, { x, z: z + step, v: c }, { x: x + step, z: z + step, v: d }]));
      } else {
        emit(clip([{ x, z, v: a }, { x, z: z + step, v: c }, { x: x + step, z: z + step, v: d }]));
        emit(clip([{ x, z, v: a }, { x: x + step, z: z + step, v: d }, { x: x + step, z, v: b }]));
      }
    }
    return { positions: new Float32Array(positions), uvs: new Float32Array(uvs), indices: new Uint32Array(indices), cells, step };
  }
  function buildChunkWater(pc, app, world, chunk, mats) {
    const geo = riverWaterGeometry(world, chunk, 2);
    if (!geo.indices.length) return null;
    const e = meshEntity(pc, app, 'water', geo.positions, geo.indices, mats.water, {
      uvs: geo.uvs, castShadows: false
    });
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
      // Clip to the same coarse triangles as the far terrain at the shoreline.
      const geo = riverWaterGeometry(world, { x0, z0, grid: g }, step);
      if (geo.indices.length) {
        const sea = meshEntity(pc, app, 'sea', geo.positions, geo.indices, mats.water, {
          uvs: geo.uvs, castShadows: false
        });
        sea.render.meshInstances[0].depthWrite = false;
        sea.setPosition(x0, 0, z0);
        root.addChild(sea);
      }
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
   * Enterable houses. Walls, doorway, floors, staircase, hearth and furniture
   * come from the same pure layout the physics colliders use
   * (VaelwynPhysics.houseLayout), so what you see is exactly what you collide
   * with: an open front door, a walkable ground floor, a staircase to each
   * upper storey and furniture you can bump into.
   */
  // Soft additive flame billboards for hearths, torches and candles. A small
  // procedural teardrop glow drawn on black, shown on two crossed quads so it
  // reads from every angle and never looks like a flat unlit cone.
  function flameAssets(pc, device) {
    const shared = V.shared || (V.shared = {});
    if (shared.flameMat) return shared;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 64, 64);
    ctx.save();
    ctx.translate(32, 32);
    ctx.scale(0.62, 1.0);
    const g = ctx.createRadialGradient(0, 4, 2, 0, 4, 30);
    g.addColorStop(0, 'rgba(255, 252, 225, 1)');
    g.addColorStop(0.28, 'rgba(255, 214, 110, 0.95)');
    g.addColorStop(0.58, 'rgba(255, 120, 24, 0.55)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 4, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    const tex = new pc.Texture(device, {
      width: 64, height: 64, format: pc.PIXELFORMAT_RGBA8,
      mipmaps: true, minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR, magFilter: pc.FILTER_LINEAR,
      addressU: pc.ADDRESS_CLAMP_TO_EDGE, addressV: pc.ADDRESS_CLAMP_TO_EDGE
    });
    tex.setSource(c);
    const m = new pc.StandardMaterial();
    m.useLighting = false;
    m.useFog = false;
    m.diffuse = new pc.Color(1, 1, 1);
    m.diffuseMap = tex;
    m.emissive = new pc.Color(1, 1, 1);
    m.emissiveMap = tex;
    m.emissiveIntensity = 1.6;
    m.blendType = pc.BLEND_ADDITIVE;
    m.depthWrite = false;
    m.cull = pc.CULLFACE_NONE;
    m.__noShadow = true;
    m.update();
    shared.flameMat = m;
    // unit mesh: base at y = 0, 1 m tall, two crossed vertical quads
    const pos = [], uvs = [], idx = [];
    for (let k = 0; k < 2; k++) {
      const a = k * Math.PI / 2;
      const cx = Math.cos(a) * 0.5, cz = Math.sin(a) * 0.5;
      const b = pos.length / 3;
      pos.push(-cx, 0, -cz, cx, 0, cz, cx, 1, cz, -cx, 1, -cz);
      uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    // geometry arrays are shared; the Mesh itself is per flame entity so that
    // destroying a streamed-out chunk never frees another chunk's flames
    shared.flameGeo = {
      pos: new Float32Array(pos),
      nrm: new Float32Array(pos.map((v, i) => (i % 3 === 1 ? 1 : 0))),
      uvs: new Float32Array(uvs),
      idx: new Uint16Array(idx)
    };
    return shared;
  }

  // Batch field tiles by chunk. Each tile follows the terrain at its corners
  // so the crop rows remain above the ground on the edge of a settlement.
  function buildCropFields(pc, app, world, fields) {
    if (!fields.length) return null;
    const shared = V.shared || (V.shared = {});
    if (!shared.cropMaterial) shared.cropMaterial = mat(pc, { r: 0.76, g: 0.59, b: 0.24, roughness: 1, cull: false });
    if (!shared.fieldSoil) shared.fieldSoil = mat(pc, { r: 0.46, g: 0.39, b: 0.16, roughness: 1, cull: false });
    const soil = [], soilIdx = [], plants = [], plantIdx = [];
    for (const o of fields) {
      const h = o.fieldHalf || 4.5, a = (o.rotation || 0) * Math.PI / 180;
      const c = Math.cos(a), s = Math.sin(a);
      const point = (u, v) => [o.x + u * c + v * s, o.z - u * s + v * c];
      const corners = [[-h, -h], [h, -h], [-h, h], [h, h]].map(([u, v]) => {
        const [x, z] = point(u, v);
        return world.height(x, z) + 0.10;
      });
      const base = (u, v) => {
        const t = (u + h) / (2 * h), q = (v + h) / (2 * h);
        return (corners[0] * (1 - t) + corners[1] * t) * (1 - q) +
          (corners[2] * (1 - t) + corners[3] * t) * q;
      };
      const k = soil.length / 3;
      for (const [u, v] of [[-h, -h], [h, -h], [-h, h], [h, h]]) {
        const [x, z] = point(u, v);
        soil.push(x, base(u, v), z);
      }
      soilIdx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      for (let row = 0; row < 6; row++) for (let col = 0; col < 10; col++) {
        const j = ((row * 73 + col * 37 + 19) % 101) / 101;
        const u = -h + (row + 0.5) * 2 * h / 6;
        const v = -h + (col + 0.5 + j * 0.18) * 2 * h / 10;
        const [x, z] = point(u, v), y = base(u, v) - 0.03;
        const n = plants.length / 3, high = 0.68 + j * 0.25;
        plants.push(x - 0.065 * c, y, z + 0.065 * s, x + 0.065 * c, y, z - 0.065 * s,
          x + 0.08 * s, y + high, z + 0.08 * c);
        plantIdx.push(n, n + 1, n + 2);
      }
    }
    const group = new pc.Entity('crop-fields', app);
    group.addChild(meshEntity(pc, app, 'field-soil', soil, soilIdx, shared.fieldSoil, { castShadows: false }));
    group.addChild(meshEntity(pc, app, 'field-crops', plants, plantIdx, shared.cropMaterial, { castShadows: false }));
    return group;
  }

  function addFlame(pc, app, root, name, x, y, z, w, h) {
    const fa = flameAssets(pc, app.graphicsDevice);
    const geo = fa.flameGeo;
    const mesh = new pc.Mesh(app.graphicsDevice);
    mesh.setPositions(geo.pos);
    mesh.setNormals(geo.nrm);
    mesh.setUvs(0, geo.uvs);
    mesh.setIndices(geo.idx);
    mesh.update();
    const e = new pc.Entity(name, app);
    e.addComponent('render', {
      meshInstances: [new pc.MeshInstance(mesh, fa.flameMat, e)],
      castShadows: false, receiveShadows: false
    });
    e.render.meshInstances[0].castShadow = false;
    e.setLocalPosition(x, y, z);
    e.setLocalScale(w, h, w);
    root.addChild(e);
    return e;
  }

  function houseLayoutFor(o, shellOnly) {
    const P = V.physics || (typeof VaelwynPhysics !== 'undefined' ? VaelwynPhysics : null);
    return P && P.houseLayout ? P.houseLayout(o, shellOnly) : null;
  }

  function buildHouse(pc, app, templates, o, detail) {
    const root = new pc.Entity(o.id, app);
    const L = houseLayoutFor(o, detail === false);
    if (!L) return root;
    const W = L.W, D = L.D, storeys = L.storeys;
    const H = L.H;
    const INSET = 0.16;

    const place = (name, asset, x, y, z, yaw, sx, sy, sz) => {
      const t = templates[asset];
      if (!t) return null;
      const e = t.clone();
      e.name = name;
      e.enabled = true;
      e.setLocalPosition(x, y, z);
      e.setLocalEulerAngles(0, yaw || 0, 0);
      e.setLocalScale(sx || 1, sy || 1, sz || 1);
      if (asset.startsWith('Wall_Plaster')) {
        const shared = V.shared;
        for (const component of e.findComponents('render')) for (const mi of component.meshInstances) {
          const original = mi.material;
          if (!/plaster/i.test(original.name || '')) continue;
          if (o.castleKeep) {
            mi.material = shared.keepStone;
            continue;
          }
          if (!shared.plasterMats.has(original)) {
            const material = original.clone();
            material.diffuseMap = shared.plasterTex;
            material.update();
            shared.plasterMats.set(original, material);
          }
          mi.material = shared.plasterMats.get(original);
        }
      }
      root.addChild(e);
      return e;
    };

    const shared = V.shared;
    if (!shared.facade) {
      shared.facade = mat(pc, { r: 0.73, g: 0.67, b: 0.57, map: shared.plasterTex, roughness: 0.94 });
      shared.facade.name = 'Plaster facade';
      shared.trim = mat(pc, { r: 0.36, g: 0.25, b: 0.15, roughness: 0.92 });
      shared.windowGlass = mat(pc, { r: 0.34, g: 0.53, b: 0.57, roughness: 0.22, opacity: 0.68 });
    }
    const facadeParts = new Map();
    const faces = [
      [[1,0,0], [[1,-1,-1],[1,1,-1],[1,1,1],[1,-1,1]]],
      [[-1,0,0], [[-1,-1,1],[-1,1,1],[-1,1,-1],[-1,-1,-1]]],
      [[0,1,0], [[-1,1,-1],[-1,1,1],[1,1,1],[1,1,-1]]],
      [[0,-1,0], [[-1,-1,1],[-1,-1,-1],[1,-1,-1],[1,-1,1]]],
      [[0,0,1], [[1,-1,1],[1,1,1],[-1,1,1],[-1,-1,1]]],
      [[0,0,-1], [[-1,-1,-1],[-1,1,-1],[1,1,-1],[1,-1,-1]]]
    ];
    const facadeBox = (x, y, z, w, h, d, material) => {
      if (!facadeParts.has(material)) facadeParts.set(material, { p: [], n: [], uv: [], i: [] });
      const g = facadeParts.get(material);
      for (const [normal, corners] of faces) {
        const i = g.p.length / 3;
        for (const [a,b,c] of corners) {
          g.p.push(x + a * w / 2, y + b * h / 2, z + c * d / 2);
          g.n.push(...normal);
        }
        g.uv.push(0,0, 0,1, 1,1, 1,0);
        g.i.push(i,i+1,i+2, i,i+2,i+3);
      }
    };
    // Solid wall pieces share the collider's thickness and leave real openings.
    const wallPanel = (x, z, alongX, width, base, opening, outward) => {
      const thickness = 0.38, wall = o.castleKeep ? shared.keepStone : shared.facade;
      const piece = (u, y, w, h, depth, material, offset = 0) => {
        if (w <= 0.001 || h <= 0.001) return;
        facadeBox(x + (alongX ? u : offset), base + y, z + (alongX ? offset : u),
          alongX ? w : depth, h, alongX ? depth : w, material);
      };
      if (!opening) {
        piece(0, H / 2, width, H, thickness, wall);
        return;
      }
      const door = opening === 'door';
      const ow = door ? L.gapHalf * 2 : Math.min(width * 0.58, 1.65);
      const bottom = door ? 0 : 1.25, top = door ? HOUSE_DOOR_TOP : 3.05;
      const side = (width - ow) / 2;
      piece(-(ow + side) / 2, H / 2, side, H, thickness, wall);
      piece((ow + side) / 2, H / 2, side, H, thickness, wall);
      if (bottom) piece(0, bottom / 2, ow, bottom, thickness, wall);
      piece(0, (top + H) / 2, ow, H - top, thickness, wall);
      const trim = shared.trim, face = outward * (thickness / 2 + 0.025);
      for (const sign of [-1, 1])
        piece(sign * (ow / 2 - 0.045), (bottom + top) / 2, 0.09, top - bottom, 0.08, trim, face);
      piece(0, top - 0.045, ow, 0.09, 0.08, trim, face);
      if (!door) {
        piece(0, (bottom + top) / 2, ow - 0.12, top - bottom - 0.12, 0.035, shared.windowGlass);
        piece(0, bottom + 0.045, ow + 0.12, 0.09, 0.12, trim, face);
        piece(0, (bottom + top) / 2, 0.055, top - bottom, 0.06, trim, face);
      }
    };

    // floor tiling inside a rectangle: 2 x 2 m tiles rescaled to fit cleanly
    const tileFloor = (x0, z0, x1, z1, y, asset) => {
      const w = x1 - x0, d = z1 - z0;
      if (w < 0.05 || d < 0.05) return;
      const nx = Math.max(1, Math.round(w / 2)), nz = Math.max(1, Math.round(d / 2));
      const tw = w / nx, td = d / nz;
      for (let ix = 0; ix < nx; ix++) {
        for (let iz = 0; iz < nz; iz++) {
          place('floor', asset, x0 + tw * (ix + 0.5), y, z0 + td * (iz + 0.5), 0, tw / 2, 1, td / 2);
        }
      }
    };

    const doorIdx = (L.panelsX - 1) / 2;
    for (let k = 0; k < storeys; k++) {
      const base = k * H;
      const ins = k === 0 ? 0 : INSET;
      const hw = W / 2 - ins, hd = D / 2 - ins;
      const pW = (2 * hw) / L.panelsX;
      const pD = (2 * hd) / L.panelsZ;
      // front and back walls
      for (let i = 0; i < L.panelsX; i++) {
        const cx = -hw + pW * (i + 0.5);
        const isDoor = k === 0 && i === doorIdx && !L.abandoned;
        // ground floor: every front panel beside the door is a window; upper
        // storeys alternate windows and plaster so they do not look repetitious
        const isWinF = !isDoor && (k === 0 ? true : (i + k) % 2 === 1);
        wallPanel(cx, hd - 0.10, true, pW, base, isDoor ? 'door' : isWinF ? 'window' : null, 1);
        const isWinB = (i + k) % 2 === 0;
        wallPanel(cx, -hd + 0.10, true, pW, base, isWinB ? 'window' : null, -1);
      }
      // side walls (panel runs along local x, so length scale is pD / 2)
      for (let j = 0; j < L.panelsZ; j++) {
        const cz = -hd + pD * (j + 0.5);
        const sideWidth = pD - (j === 0 ? 0.29 : 0) - (j === L.panelsZ - 1 ? 0.29 : 0);
        const sideZ = cz + (j === 0 ? 0.145 : 0) - (j === L.panelsZ - 1 ? 0.145 : 0);
        wallPanel(-hw + 0.10, sideZ, false, sideWidth, base, (j + k) % 2 === 1 ? 'window' : null, -1);
        wallPanel(hw - 0.10, sideZ, false, sideWidth, base, (j + k) % 2 === 0 ? 'window' : null, 1);
      }
    }
    for (const [material, g] of facadeParts)
      root.addChild(meshEntity(pc, app, 'facade', g.p, g.i, material, { normals: g.n, uvs: g.uv, castShadows: material !== shared.windowGlass }));

    // floors: ground floor uses the house's own finish; upper floors are wood
    const F = L.floorTop;
    if (detail !== false && !L.collapsed) {
      const groundAsset = L.floorKind === 'stone' ? 'Floor_Brick' : 'Floor_WoodDark';
      if (L.floorKind === 'wood' || L.floorKind === 'stone') {
        tileFloor(L.innerL, L.innerB, L.innerR, L.innerF, F - 0.01, groundAsset);
      }
      for (const uf of L.upperFloors) {
        tileFloor(uf.x - uf.halfW, uf.z - uf.halfD, uf.x + uf.halfW, uf.z + uf.halfD, uf.y - 0.01,
          L.floorKind === 'stone' ? 'Floor_WoodLight' : 'Floor_WoodDark');
      }
    }

    // furniture from the shared layout
    for (const f of detail === false ? [] : L.furniture) {
      const sc = f.scale || 1;
      // Furniture pivots differ between imported models. Ground the actual
      // geometry on the shared floor height; wall and ceiling fittings retain
      // their authored attachment points.
      let y = f.y;
      if (!['walltorch', 'chandelier', 'candelabra'].includes(f.asset) && templates[f.asset]) {
        const t = templates[f.asset];
        if (t.__floorMin === undefined) {
          let min = Infinity;
          for (const g of templateGeometry(t)) for (let i = 1; i < g.positions.length; i += 3) min = Math.min(min, g.positions[i]);
          t.__floorMin = Number.isFinite(min) ? min : 0;
        }
        y -= t.__floorMin * sc;
      }
      place(f.asset, f.asset, f.x, y, f.z, f.rot || 0, sc, sc, sc);
    }

    // roof: the 4x4 tile roof is authored with its eaves skirt at y = -0.52 and
    // apex at 3.73. Scaled vertically, its skirt should wrap the top wall course.
    const roofTop = storeys * H;
    const style = o.houseStyle || 0;
    const turnRoof = style % 2 === 1;
    const roofXZ = ((turnRoof ? D : W) + 0.85) / 5.514;
    const roofY = ((turnRoof ? W : D) + 0.85) / 5.524;
    const roofVert = 0.38 + (Math.floor(style / 2) % 5) * 0.075;
    if (o.castleKeep) {
      // A flat stone roof and parapet give the keep a defensive silhouette.
      const stone = V.shared.keepStone;
      if (!shared.castleSlate) shared.castleSlate = mat(pc, { r: 0.19, g: 0.24, b: 0.29, roughness: 0.88 });
      const block = (x, y, z, w, h, d) => {
        const e = new pc.Entity('keep-masonry', app);
        e.addComponent('render', { type: 'box', material: stone, castShadows: true, receiveShadows: true });
        e.setLocalPosition(x, y, z);
        e.setLocalScale(w, h, d);
        root.addChild(e);
      };
      block(0, roofTop + 0.05, 0, W + 0.5, 0.3, D + 0.5);
      for (const x of [-W / 2, W / 2]) for (const z of [-D / 2, D / 2]) {
        block(x, (roofTop + 5.8) / 2, z, 2.36, roofTop + 5.8, 2.36);
        block(x, roofTop + 5.75, z, 2.7, 0.24, 2.7);
        for (const dx of [-0.88, 0.88]) for (const dz of [-0.88, 0.88])
          block(x + dx, roofTop + 6.14, z + dz, 0.65, 0.65, 0.65);
        const cap = new pc.Entity('keep-tower-roof', app);
        cap.addComponent('render', { type: 'cone', material: shared.castleSlate, castShadows: true, receiveShadows: true });
        cap.setLocalPosition(x, roofTop + 8.15, z);
        cap.setLocalScale(2.7, 3.6, 2.7);
        root.addChild(cap);
      }
      for (const sign of [-1, 1]) {
        block(0, roofTop + 0.5, sign * (D / 2 - 0.16), W + 0.3, 0.7, 0.5);
        block(sign * (W / 2 - 0.16), roofTop + 0.5, 0, 0.5, 0.7, D);
        const nx = Math.round(W / 1.8), nz = Math.round(D / 1.8);
        for (let i = 0; i < nx; i++)
          block(-W / 2 + (i + 0.5) * W / nx, roofTop + 1.12, sign * (D / 2 - 0.16), W / nx * 0.58, 0.65, 0.5);
        for (let i = 0; i < nz; i++)
          block(sign * (W / 2 - 0.16), roofTop + 1.12, -D / 2 + (i + 0.5) * D / nz, 0.5, 0.65, D / nz * 0.58);
      }
    } else {
      place('roof', 'Roof_RoundTiles_4x4', 0, roofTop + 0.08, 0, turnRoof ? 90 : 0, roofXZ, roofVert, roofY);
    }

    if (!shared.stone) shared.stone = mat(pc, { r: 0.58, g: 0.56, b: 0.52, roughness: 0.95 });
    if (!shared.footing) shared.footing = mat(pc, { r: 0.42, g: 0.39, b: 0.34, roughness: 1 });
    // foundation skirt under the floor (never rises above the threshold)
    const plinth = new pc.Entity('plinth', app);
    plinth.addComponent('render', { type: 'box', castShadows: false, receiveShadows: true, material: shared.footing });
    plinth.setLocalScale(W + 0.12, 1.6, D + 0.12);
    plinth.setLocalPosition(0, -0.82, 0);
    root.addChild(plinth);

    if (!o.castleKeep) {
      const chimney = new pc.Entity('chimney', app);
      chimney.addComponent('render', { type: 'box', castShadows: true, receiveShadows: true, material: shared.stone });
      chimney.setLocalScale(0.55, 1.5, 0.55);
      const hx = L.hearth ? L.hearth.x : W * 0.18;
      const hz = L.hearth ? L.hearth.z : -D * 0.3;
      chimney.setLocalPosition(hx, roofTop + 1.5, hz);
      root.addChild(chimney);
    }

    // interior extras (stairs, floors, hearth, flames) join the same merge pass
    addHouseExtras(pc, app, root, o, L, detail === false);

    root.setLocalPosition(o.x, o.y, o.z);
    root.setLocalEulerAngles(0, o.rotation || 0, 0);
    root.setLocalScale((o.scale || 1) * 0.98, (o.scale || 1) * 0.98, (o.scale || 1) * 0.98);
    return root;
  }

  // interior extras built with the house and baked into its merged meshes:
  // box stairs, threshold and entry steps, ceilings, the hearth firebox and
  // additive flame billboards
  function addHouseExtras(pc, app, root, o, L, exteriorOnly) {
    if (!L || L.collapsed) return;
    const shared = V.shared || (V.shared = {});
    const hm = shared.house || (shared.house = {
      stone: shared.stone || mat(pc, { r: 0.58, g: 0.56, b: 0.52, roughness: 0.95 }),
      hearth: mat(pc, { r: 0.46, g: 0.43, b: 0.4, roughness: 0.98 }),
      soot: mat(pc, { r: 0.07, g: 0.06, b: 0.055, roughness: 1 }),
      wood: mat(pc, { r: 0.36, g: 0.25, b: 0.15, roughness: 0.88 }),
      plaster: mat(pc, { r: 0.73, g: 0.67, b: 0.57, map: shared.plasterTex, roughness: 0.94 }),
      grass: mat(pc, { r: 0.27, g: 0.36, b: 0.17, roughness: 1 }),
      earth: mat(pc, { r: 0.31, g: 0.24, b: 0.16, roughness: 1 }),
      rug: mat(pc, { r: 0.39, g: 0.16, b: 0.12, roughness: 1 }),
      water: mat(pc, { r: 0.26, g: 0.48, b: 0.55, roughness: 0.25 }),
      flame: mat(pc, { r: 1.0, g: 0.56, b: 0.16, emissive: [1.0, 0.44, 0.1], emissiveIntensity: 2.6, unlit: true }),
      ember: mat(pc, { r: 1.0, g: 0.32, b: 0.08, emissive: [1.0, 0.28, 0.05], emissiveIntensity: 2.0, unlit: true })
    });
    const F = L.floorTop, H = L.H;
    const box = (name, material, x, y, z, sx, sy, sz, cast) => {
      const e = new pc.Entity(name, app);
      e.addComponent('render', { type: 'box', material, castShadows: cast !== false, receiveShadows: true });
      e.setLocalPosition(x, y, z);
      e.setLocalScale(sx, sy, sz);
      root.addChild(e);
      return e;
    };

    const style = o.houseStyle || 0;
    if (style) {
      // Timber courses and window shutters distinguish the exterior families.
      if (style % 3 !== 0) {
        for (let k = 1; k < L.storeys; k++) {
          const y = k * H;
          box('front-course', hm.wood, 0, y, L.D / 2 + 0.04, L.W + 0.12, 0.14, 0.18);
          box('back-course', hm.wood, 0, y, -L.D / 2 - 0.04, L.W + 0.12, 0.14, 0.18);
        }
      }
      if (style >= 5) {
        for (const x of [-L.W / 2 + 0.1, L.W / 2 - 0.1]) {
          box('corner-post', hm.wood, x, L.storeys * H / 2, L.D / 2 + 0.08,
            0.22, L.storeys * H, 0.22);
        }
      }
      if (style >= 10) {
        // A shallow canopy above the entrance leaves the doorway clear.
        box('entrance-canopy', hm.wood, 0, 2.95, L.D / 2 + 0.55, 2.25, 0.16, 1.12);
      }
    }
    if (exteriorOnly) return;
    for (const w of L.boxesForRooms || []) {
      box('interior-wall', o.castleKeep ? V.shared.keepStone : hm.plaster, w.x, (w.base + w.top) / 2, w.z,
        w.halfW * 2, w.top - w.base, w.halfD * 2, true);
    }
    // Timber trim makes the open internal doorways readable from either side.
    for (const d of L.internalDoors || []) {
      const alongX = d.axis === 'x', half = d.width / 2;
      for (const side of [-1, 1]) {
        const x = d.x + (alongX ? side * half : 0);
        const z = d.z + (alongX ? 0 : side * half);
        box('door-jamb', hm.wood, x, F + (d.y || 0) + 1.17, z, alongX ? 0.09 : 0.24, 2.34, alongX ? 0.24 : 0.09, false);
      }
      box('door-lintel', hm.wood, d.x, F + (d.y || 0) + 2.34, d.z,
        alongX ? d.width + 0.09 : 0.24, 0.10, alongX ? 0.24 : d.width + 0.09, false);
    }
    for (const d of L.decor || []) {
      if (d.kind === 'rug') {
        box('woven-rug-border', hm.wood, d.x, d.y + 0.008, d.z, d.w, 0.016, d.d, false);
        box('woven-rug', hm.rug, d.x, d.y + 0.018, d.z, d.w - 0.12, 0.012, d.d - 0.12, false);
      } else if (d.kind === 'counter') {
        box('kitchen-cabinet', hm.wood, d.x, d.y + 0.39, d.z, d.w - 0.04, 0.78, d.d, true);
        box('kitchen-worktop', hm.hearth, d.x, d.y + 0.82, d.z, d.w + 0.04, 0.08, d.d + 0.04, true);
        for (const side of [-1, 1]) {
          box('cabinet-handle', hm.hearth, d.x + d.w / 2, d.y + 0.55, d.z + side * d.d / 4,
            0.06, 0.05, 0.18, false);
        }
      }
    }
    for (const f of L.fixtures || []) {
      const { x, z, y, w, d } = f;
      const h = f.kind === 'bath' ? 0.55 : 0.85;
      box('fixture-base', hm.stone, x, y + h / 2 - 0.05, z, w, h - 0.1, d, true);
      box('fixture-rim', hm.plaster, x, y + h - 0.05, z, w + 0.04, 0.10, d + 0.04, false);
      box('fixture-water', hm.water, x, y + h + 0.005, z, w - 0.20, 0.015, d - 0.20, false);
    }

    // organic floors and the ceiling get a thin slab of their own material
    if (L.floorKind === 'grass' || L.floorKind === 'earth') {
      const x0 = L.innerL, x1 = L.innerR, z0 = L.innerB, z1 = L.innerF;
      box('floor-finish', L.floorKind === 'grass' ? hm.grass : hm.earth,
        (x0 + x1) / 2, F - 0.03, (z0 + z1) / 2, x1 - x0, 0.06, z1 - z0, false);
    }
    // ceiling over the top storey (so the roof interior is never visible)
    box('ceiling', hm.plaster, 0, L.storeys * H - 0.04, 0, L.W - 0.5, 0.08, L.D - 0.5, false);

    // threshold across the doorway + two stone entry steps matching the colliders
    box('threshold', hm.wood, L.doorX, F - 0.03, (L.innerF + L.D / 2 + 0.12) / 2,
      L.gapHalf * 2 + 0.12, 0.06, (L.D / 2 + 0.12) - L.innerF, false);
    for (let i = 0; i < 2; i++) {
      const top = F - 0.15 * (i + 1);
      const hw = L.gapHalf + 0.12 + i * 0.14;
      box('entry-step', hm.stone, L.doorX, top - 0.4, L.D / 2 + 0.29 + i * 0.32, hw * 2, 0.8, 0.32, false);
    }

    // staircase: solid wooden treads, a riser board per step and a handrail
    for (const st of L.stairs) {
      const rise = st.top - (st.base + 0.02);
      box('stair-tread', hm.wood, st.x, st.top - 0.035, st.z, L.stairWidth, 0.07, L.stairRun + 0.05, true);
      box('stair-riser', hm.wood, st.x, st.top - 0.07 - rise / 2, st.z - L.stairRun / 2 + 0.02,
        L.stairWidth, Math.max(0.04, rise - 0.03), 0.04, true);
      // side stringer/rail against the wall
      const railX = st.x - L.stairWidth / 2 + 0.04;
      box('stair-post', hm.wood, railX, st.top + 0.42, st.z, 0.07, 0.84, 0.07, false);
    }
    // handrail sloping along the flight (top-most flight visible on each storey)
    for (let k = 1; k < L.storeys; k++) {
      const y0 = (k - 1) * H + F + 0.9, y1 = k * H + F + 0.9;
      const z0 = L.stairStartZ - 0.02, z1 = L.stairEndZ + 0.02;
      const len = Math.hypot(y1 - y0, z1 - z0);
      const rail = box('stair-rail', hm.wood, L.stairX - L.stairWidth / 2 + 0.04,
        (y0 + y1) / 2, (z0 + z1) / 2, 0.08, 0.08, len, false);
      rail.setLocalEulerAngles(Math.atan2(y1 - y0, z0 - z1) * 180 / Math.PI, 0, 0);
      // landing guard rail on the open side of the stairwell
      box('landing-rail', hm.wood, L.stairX - L.stairWidth / 2 + 0.04,
        k * H + F + 0.9, (L.upperF + L.stairStartZ) / 2, 0.08, 0.08,
        Math.max(0.3, L.upperF - L.stairStartZ), false);
    }

    // hearth: stone surround with a dark firebox, logs, flames and a spill light
    if (L.hearth) {
      const h = L.hearth;
      const cx = h.x, cz = h.z;
      const hw = h.w / 2, hd = h.d / 2, top = F + h.h;
      // back slab, two jambs, lintel, mantel and hearth stone
      box('hearth-back', hm.hearth, cx, F + h.h / 2, cz - hd + 0.09, h.w, h.h, 0.18, true);
      box('hearth-jamb-l', hm.hearth, cx - hw + 0.12, F + h.h / 2, cz, 0.24, h.h, h.d, true);
      box('hearth-jamb-r', hm.hearth, cx + hw - 0.12, F + h.h / 2, cz, 0.24, h.h, h.d, true);
      box('hearth-lintel', hm.hearth, cx, top - 0.2, cz, h.w, 0.4, h.d, true);
      box('hearth-mantel', hm.hearth, cx, top + 0.04, cz + 0.02, h.w + 0.18, 0.12, h.d + 0.12, true);
      box('hearth-floor', hm.hearth, cx, F + 0.035, cz + 0.04, h.w - 0.1, 0.07, h.d - 0.04, false);
      box('firebox', hm.soot, cx, F + 0.42, cz - hd + 0.19, h.w - 0.5, 0.78, 0.04, false);
      // logs and flame
      box('log-a', hm.soot, cx - 0.05, F + 0.11, cz + 0.03, 0.5, 0.11, 0.11, false).setLocalEulerAngles(0, 28, 0);
      box('log-b', hm.soot, cx + 0.04, F + 0.2, cz + 0.02, 0.42, 0.1, 0.1, false).setLocalEulerAngles(0, -34, 14);
      addFlame(pc, app, root, 'flame', cx - 0.12, F + 0.16, cz + 0.03, 0.30, 0.46);
      addFlame(pc, app, root, 'flame', cx + 0.03, F + 0.16, cz + 0.05, 0.40, 0.62);
      addFlame(pc, app, root, 'flame', cx + 0.16, F + 0.16, cz + 0.01, 0.24, 0.4);
      // embers rising a little above the logs
      box('ember-a', hm.ember, cx - 0.04, F + 0.3, cz + 0.06, 0.05, 0.05, 0.05, false);
      box('ember-b', hm.ember, cx + 0.14, F + 0.5, cz + 0.03, 0.04, 0.04, 0.04, false);
    }

    // flames on wall torches and candelabras, plus small lights upstairs.
    // The emitter sits at the torch bowl / top candle in model space, rotated
    // with the piece so the flame lands on the wick rather than beside it.
    for (const f of L.furniture) {
      const sc = f.scale || 1;
      const th = (f.rot || 0) * Math.PI / 180;
      const c = Math.cos(th), sn = Math.sin(th);
      const emit = f.asset === 'walltorch' ? [0.29, 0.49, 0] : f.asset === 'candelabra' ? [-0.02, 0.49, 0] : null;
      if (!emit) continue;
      const ex = (emit[0] * c + emit[2] * sn) * sc;
      const ez = (-emit[0] * sn + emit[2] * c) * sc;
      const ey = emit[1] * sc;
      if (f.asset === 'walltorch') {
        addFlame(pc, app, root, 'torch-flame', f.x + ex, f.y + ey - 0.06 * sc, f.z + ez, 0.2 * sc, 0.34 * sc);
      } else {
        addFlame(pc, app, root, 'candle-flame', f.x + ex, f.y + ey - 0.05 * sc, f.z + ez, 0.11 * sc, 0.23 * sc);
      }
    }
    for (const f of L.furniture) {
      if (f.asset === 'chandelier') {
        addFlame(pc, app, root, 'chandelier-glow', f.x, f.y + 0.16, f.z, 0.5, 0.5);
      }
    }
  }

  // warm point lights for a finished house: added after the geometry merge (the
  // merge removes child entities, and lights are not render components). These
  // are kept few and shadowless so the interior stays readable without a cost.
  function addHouseLights(pc, app, root, L) {
    if (!L || L.collapsed) return;
    const F = L.floorTop, H = L.H;
    if (L.hearth) {
      const h = L.hearth;
      const light = new pc.Entity('hearth-light', app);
      light.addComponent('light', {
        type: 'omni', color: new pc.Color(1.0, 0.66, 0.38), intensity: 2.0, range: 8.5, castShadows: false
      });
      light.setLocalPosition(h.x + 0.12, F + 0.7, h.z + 0.62);
      root.addChild(light);
    }
    for (let k = 1; k < L.storeys; k++) {
      const u = new pc.Entity('upper-light', app);
      u.addComponent('light', {
        type: 'omni', color: new pc.Color(1.0, 0.78, 0.52), intensity: 1.0, range: 5.5, castShadows: false
      });
      u.setLocalPosition(L.upperL + 1.4, k * H + F + 1.7, L.upperB + 2.0);
      root.addChild(u);
    }
  }

  // tint a merged house so the town is not all one colour
  function tintHouse(root, tint) {
    if (!tint) return;
    const owned = [];
    for (const r of root.findComponents('render')) {
      for (const mi of r.meshInstances) {
        const name = (mi.material && mi.material.name) || '';
        if (/RoundTiles|Roof/i.test(name)) {
          mi.material = mi.material.clone();
          owned.push(mi.material);
          mi.material.diffuse = new pc.Color(
            mi.material.diffuse.r * tint.roofHue[0],
            mi.material.diffuse.g * tint.roofHue[1],
            mi.material.diffuse.b * tint.roofHue[2]
          );
          mi.material.update();
        } else if (/Plaster/i.test(name)) {
          mi.material = mi.material.clone();
          owned.push(mi.material);
          mi.material.diffuse = new pc.Color(
            mi.material.diffuse.r * tint.wall,
            mi.material.diffuse.g * tint.wall,
            mi.material.diffuse.b * tint.wall * 0.98
          );
          mi.material.update();
        }
      }
    }
    if (owned.length) root.once('destroy', () => { for (const material of owned) material.destroy(); });
  }

  // ---- hardware instancing ------------------------------------------------
  function instancedEntity(pc, app, name, geoms, matrices, bounds, castShadows = false) {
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
      mi.castShadow = castShadows;
      mi.receiveShadow = true;
      if (bounds) mi.aabb = bounds;
      mis.push(mi);
    }
    const e = new pc.Entity(name, app);
    e.addComponent('render', { meshInstances: mis, castShadows, receiveShadows: true });
    for (const mi of mis) mi.node = e;
    // PlayCanvas does not free an instancing buffer with its entity
    // (InstancingData._destroyVertexBuffer defaults to false), so chunk
    // streaming would leak GPU memory unless the entity releases it here.
    e.once('destroy', () => { try { vb.destroy(); } catch (err) { /* device already gone */ } });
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
      const noShadow = !!g.material.__noShadow;
      mi.castShadow = !noShadow;
      mi.receiveShadow = !noShadow;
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
      const e = instancedEntity(pc, app, asset + '-' + chunk.cx + '-' + chunk.cz, geoms, matrices, bounds, list[0].kind === 'tree');
      group.addChild(e);
      batches += geoms.length;
    }
    return { group, batches, instances };
  }

  // Intact fortification masonry (inhabited town and city walls, inner rings,
  // dividing walls and gatehouses): chunk-local merged meshes from
  // src/wallmesh.js, one draw per wall class per chunk. Geometry is built in
  // metres with world-scale UVs, so texel density is uniform on every face.
  function buildChunkWalls(pc, app, chunk, mats) {
    const WM = root.VaelwynWallMesh;
    if (!WM || !mats.wallMats) return { group: null, batches: 0, count: 0 };
    const res = WM.build(chunk.objects, chunk.x0, chunk.z0);
    if (!res.batches) return { group: null, batches: 0, count: 0 };
    const group = new pc.Entity('walls', app);
    // the builder emits chunk-local coordinates, so the group sits on the
    // chunk origin (the chunk root itself is at world zero, like the props)
    group.setPosition(chunk.x0, 0, chunk.z0);
    for (const cls of Object.keys(res.byClass)) {
      const g = res.byClass[cls];
      const material = mats.wallMats[cls] || mats.wallMats.town;
      const e = meshEntity(pc, app, 'walls-' + cls + '-' + chunk.cx + '-' + chunk.cz,
        g.positions, Array.from(g.indices), material,
        { normals: g.normals, uvs: g.uvs, colors: g.colors, indices32: g.verts > 65535 });
      group.addChild(e);
    }
    return { group, batches: res.batches, count: res.count };
  }

  // Shared street furniture meshes. Model in metres at the standard village
  // scale, then instance them with the same scale used by collision.
  function streetFurnitureGeometry(pc, app, mats) {
    const iron = mat(pc, { r: 0.19, g: 0.20, b: 0.19, metalness: 0.7, roughness: 0.5 });
    const glass = mat(pc, { r: 0.92, g: 0.69, b: 0.31, emissive: [0.85, 0.40, 0.09], emissiveIntensity: 0.65 });
    const stone = mats.stone, wood = mats.wood;
    function model(name, build) {
      const root = new pc.Entity(name, app);
      function part(type, material, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
        const e = new pc.Entity(type, app);
        e.addComponent('render', { type, material });
        e.setLocalPosition(x, y, z); e.setLocalScale(sx, sy, sz);
        e.setLocalEulerAngles(rx, ry, rz); root.addChild(e);
      }
      build(part);
      mergeEntity(pc, app, root, name);
      const geometry = templateGeometry(root);
      root.destroy();
      return geometry;
    }
    const lamp = model('Street lantern', part => {
      part('cylinder', iron, 0, 0.12, 0, 0.42, 0.24, 0.42);
      part('cylinder', iron, 0, 0.38, 0, 0.23, 0.44, 0.23);
      part('cylinder', iron, 0, 1.77, 0, 0.12, 2.7, 0.12);
      for (const y of [0.61, 2.82]) part('cylinder', iron, 0, y, 0, 0.21, 0.1, 0.21);
      part('box', iron, 0.25, 2.94, 0, 0.62, 0.09, 0.09);
      part('box', iron, 0.22, 2.77, 0, 0.39, 0.055, 0.055, 0, 0, 38);
      part('box', glass, 0.51, 3.19, 0, 0.25, 0.35, 0.25);
      for (const x of [0.36, 0.66]) for (const z of [-0.15, 0.15])
        part('box', iron, x, 3.19, z, 0.035, 0.44, 0.035);
      part('box', iron, 0.51, 2.97, 0, 0.36, 0.065, 0.36);
      part('box', iron, 0.51, 3.42, 0, 0.40, 0.09, 0.40);
      part('cylinder', iron, 0.51, 3.51, 0, 0.16, 0.14, 0.16);
    });
    const well = model('Stone well', part => {
      const count = 12, radius = 1.15;
      for (let i = 0; i < count; i++) {
        const a = i * Math.PI * 2 / count;
        for (let row = 0; row < 3; row++) {
          const b = a + (row % 2) * Math.PI / count;
          part('box', stone, Math.cos(b) * radius, 0.14 + row * 0.23, Math.sin(b) * radius,
            0.63, 0.23, 0.37, 0, -b * 180 / Math.PI - 90, 0);
        }
        part('box', stone, Math.cos(a) * radius, 0.77, Math.sin(a) * radius,
          0.66, 0.14, 0.46, 0, -a * 180 / Math.PI - 90, 0);
      }
      for (const x of [-1.12, 1.12]) part('box', wood, x, 1.61, 0, 0.18, 2.05, 0.18);
      part('box', wood, 0, 2.43, 0, 2.55, 0.18, 0.18);
      part('cylinder', wood, 0, 1.87, 0, 0.18, 2.22, 0.18, 0, 0, 90);
      part('box', wood, 0, 1.38, 0, 0.035, 0.9, 0.035);
      part('cylinder', wood, 0, 0.99, 0, 0.30, 0.32, 0.30);
      for (const z of [-0.66, 0.66])
        part('box', wood, 0, 2.74, z, 2.95, 0.13, 1.46, z < 0 ? -25 : 25);
    });
    return { lamp, well };
  }

  // Settlement dressing, walls, fences, farm props and ruins repeat heavily
  // around a settlement, so they are instanced per asset per chunk (one draw
  // per material instead of one entity per prop). Wells, lamps and waypoints
  // stay individual entities.
  function buildPropBatches(pc, app, templates, chunk, bounds, mats) {
    const group = new pc.Entity('props', app);
    const buckets = new Map();
    for (const o of chunk.objects) {
      if (o.kind !== 'prop' && o.kind !== 'ruin') continue;
      if (!mats.streetGeo[o.asset] && !templates[o.asset]) continue;
      if (!buckets.has(o.asset)) buckets.set(o.asset, []);
      buckets.get(o.asset).push(o);
    }
    const ids = new Set();
    const pos = new pc.Vec3(), rot = new pc.Quat(), scl = new pc.Vec3(), m4 = new pc.Mat4();
    let batches = 0;
    for (const [asset, list] of buckets) {
      if (!list.length) continue;
      const geoms = mats.streetGeo[asset] || templateGeometry(templates[asset]);
      if (!geoms.length) { for (const o of list) ids.add(o.id); continue; }
      const off = GROUND_OFFSET[asset] || 0;
      const matrices = [];
      for (const o of list) {
        const sc = (o.scale || 1) / (asset === 'lamp' ? 2.78 : asset === 'well' ? 1.98 : 1), sy = sc * (o.sy || 1);
        pos.set(o.x, o.y + off * sc - (o.sink || 0) + (o.lift || 0), o.z);
        rot.setFromEulerAngles(o.tilt || 0, o.rotation || 0, 0);
        scl.set(sc, sy, sc);
        matrices.push(m4.clone().setTRS(pos, rot, scl));
        ids.add(o.id);
      }
      // small clusters are still cheaper as one instanced call than as entities
      const e = instancedEntity(pc, app, asset + '-' + chunk.cx + '-' + chunk.cz, geoms, matrices, bounds);
      group.addChild(e);
      batches += geoms.length;
    }
    return { group, batches, ids };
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
        if (site && site.inhabited && Math.hypot(world.wrapDelta(x, site.x), world.wrapDelta(z, site.z)) < site.radius * (site.kind === 'village' ? 0.99 : 0.84)) continue;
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
    const doorStates = new Map();
    function attachHouseDoor(house, o, templates) {
      const L = houseLayoutFor(o, true);
      if (!L || L.abandoned || L.collapsed || !templates['Door_4_Flat']) return;
      const leaf = templates['Door_4_Flat'].clone();
      leaf.name = 'interactive-door'; leaf.enabled = true; leaf.setLocalScale(1,1.12,1);
      house.addChild(leaf);
      positionDoor(leaf, L, doorStates.get(o.id) === true);
    }
    function positionDoor(leaf, L, open) {
      leaf.setLocalPosition(open ? L.gapHalf + 0.16 : 0, -0.01, L.D / 2 + 0.16 + (open ? 0.55 : 0));
      leaf.setLocalEulerAngles(0, open ? 92 : 0, 0);
    }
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

    const maps = { buildings: new Map(), props: new Map(), ruins: new Map() };
    const houseDetails = new Map();
    const batchedProps = buildPropBatches(pc, app, templates, chunk, bounds, mats);
    root.addChild(batchedProps.group);
    const fortWalls = buildChunkWalls(pc, app, chunk, mats);
    if (fortWalls.group) root.addChild(fortWalls.group);
    let objects = fortWalls.count;
    const fields = chunk.objects.filter(o => o.kind === 'crop');
    const fieldGroup = buildCropFields(pc, app, world, fields);
    if (fieldGroup) root.addChild(fieldGroup);
    const placeTemplate = (o, defaultOff) => {
      const t = templates[o.asset];
      if (!t) return null;
      const e = t.clone();
      e.name = o.id;
      e.enabled = true;
      const off = GROUND_OFFSET[o.asset] !== undefined ? GROUND_OFFSET[o.asset] : defaultOff;
      e.setLocalPosition(o.x, o.y + off * (o.scale || 1) - (o.sink || 0) + (o.lift || 0), o.z);
      e.setLocalEulerAngles(o.tilt || 0, o.rotation || 0, 0);
      const psc = o.scale || 1;
      e.setLocalScale(psc, psc * (o.sy || 1), psc);
      root.addChild(e);
      e.syncHierarchy();
      mergeEntity(pc, app, e, o.id);
      return e;
    };
    for (const o of chunk.objects) {
      if (o.kind === 'building') {
        const house = buildHouse(pc, app, templates, o, false);
        root.addChild(house);
        house.syncHierarchy();
        mergeEntity(pc, app, house, o.id);
        attachHouseDoor(house, o, templates);
        tintHouse(house, o.tint);
        maps.buildings.set(o.id, house);
        houseDetails.set(o.id, { o, shell: house, full: null });
        objects++;
      } else if (o.kind === 'bridge') {
        const deck = new pc.Entity(o.id, app);
        deck.addComponent('render', { type: 'box', material: mats.bridgeStone, castShadows: true, receiveShadows: true });
        deck.setLocalPosition(o.x, o.y - 0.24, o.z);
        deck.setLocalEulerAngles(0, o.rot || 0, 0);
        deck.setLocalScale(o.length, 0.48, o.width);
        root.addChild(deck);
        objects++;
      } else if (o.kind === 'crop') {
        objects++;
      } else if (o.kind === 'prop') {
        if (batchedProps.ids.has(o.id)) { objects++; continue; }
        const e = placeTemplate(o, 0);
        if (e) { maps.props.set(o.id, e); objects++; }
      } else if (o.kind === 'ruin') {
        // ruin walls, stones and altars are all bottom-anchored too
        if (batchedProps.ids.has(o.id)) { objects++; continue; }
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
      key, cx: chunk.cx, cz: chunk.cz, root, maps, houseDetails,
      batches: veg.batches + batchedProps.batches + fortWalls.batches, instances: veg.instances, tufts: tufts.count, objects
    };
  }

  // ---- public create ---------------------------------------------------
  V.create = async function (pc, app, world, hooks) {
    doorStates.clear();
    hooks = hooks || {};
    const templates = hooks.templates || {};
    V.physics = hooks.physics || (typeof VaelwynPhysics !== 'undefined' ? VaelwynPhysics : null);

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

    const clock = new root.VaelwynDayNight.Clock();
    const skyBodies = new pc.Entity('Sun and moon', app);
    stage.addChild(skyBodies);
    function makeBody(name, color, size) {
      const body = new pc.Entity(name, app);
      const material = mat(pc, { r: color[0], g: color[1], b: color[2], unlit: true });
      material.useFog = false; material.depthWrite = true; material.update();
      body.addComponent('render', { type: 'sphere', material, castShadows: false, receiveShadows: false });
      body.setLocalScale(size, size, size);
      skyBodies.addChild(body);
      return body;
    }
    const sunBody = makeBody('Sun disc', [1, 0.87, 0.60], 32);
    const moonBody = makeBody('Moon disc', [0.68, 0.78, 1], 24);
    const lightRotation = new pc.Quat(), down = new pc.Vec3(0, -1, 0), ray = new pc.Vec3();
    const fill = new pc.Entity('Sky fill', app);
    fill.addComponent('light', {
      type: 'directional', color: new pc.Color(0.62, 0.74, 0.92), intensity: 0.32, castShadows: false
    });
    fill.rotate(-40, 200, 0);
    stage.addChild(fill);

    const sky = buildSky(pc, app, sunDir);
    stage.addChild(sky);

    const mats = makeMaterials(pc, app, world, hooks);
    mats.streetGeo = streetFurnitureGeometry(pc, app, mats);
    // A small light pool illuminates nearby lanterns after dusk. The lantern
    // meshes remain instanced even when a light is outside the pool.
    const lanternLights = [];
    for (let i = 0; i < 6; i++) {
      const light = new pc.Entity('Lantern light ' + i, app);
      light.addComponent('light', { type: 'omni', color: new pc.Color(1, 0.65, 0.28),
        intensity: 1.7, range: 8, castShadows: false });
      light.enabled = false; stage.addChild(light); lanternLights.push(light);
    }
    let nextLanternScan = 0;
    function updateLanterns(focus, darkness) {
      if (!focus || darkness < 0.1) {
        for (const light of lanternLights) light.enabled = false;
        return;
      }
      const nearest = [];
      const delta = world.wrapDelta || ((a, b) => b - a);
      for (const o of world.objects) {
        if (o.kind !== 'prop' || o.asset !== 'lamp') continue;
        const dx = delta(focus.x, o.x), dz = delta(focus.z, o.z), dist = dx * dx + dz * dz;
        if (dist > 900) continue;
        nearest.push({ o, dist, x: focus.x + dx, z: focus.z + dz });
      }
      nearest.sort((a, b) => a.dist - b.dist);
      for (let i = 0; i < lanternLights.length; i++) {
        const light = lanternLights[i], item = nearest[i];
        light.enabled = !!item;
        if (!item) continue;
        const o = item.o, sc = (o.scale || 1) / 2.78, a = (o.rotation || 0) * Math.PI / 180;
        light.setPosition(item.x + 0.51 * Math.cos(a) * sc, o.y + 3.19 * sc, item.z - 0.51 * Math.sin(a) * sc);
        light.light.intensity = 1.7 * darkness;
      }
    }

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
      nextHouseScan = 0;
      houseCandidates = [];
      for (const key of Array.from(chunks.keys())) removeChunk(key);
      for (const key of Array.from(farChunks.keys())) removeFarChunk(key);
      sync();
    }

    sync();

    let t = 0, nextAtmosphere = 0;
    let lastDemon = null, nextHouseScan = 0, houseCandidates = [];
    let interiorAssetsReady = false, interiorAssetsRequested = false;
    function updateHouseDetails(focus, rescan) {
      // Scan chunks occasionally, then test only nearby footprints each frame.
      if (rescan || t >= nextHouseScan) {
        houseCandidates = [];
        for (const rec of chunks.values()) for (const [id, h] of rec.houseDetails) {
          const dx = world.wrapDelta(focus.x, h.o.x), dz = world.wrapDelta(focus.z, h.o.z);
          const reach = 20 + Math.max(h.o.width || 6, h.o.depth || 4.8) * (h.o.scale || 1);
          if (h.full || dx * dx + dz * dz < reach * reach) houseCandidates.push({ rec, id, h });
        }
        nextHouseScan = t + 0.3;
      }
      const P = V.physics || (typeof VaelwynPhysics !== 'undefined' ? VaelwynPhysics : null);
      if (!P || !P.insideHouse) return;
      for (const { rec, id, h } of houseCandidates) {
        const inside = P.insideHouse(h.o, focus, world.wrapDelta.bind(world), h.full ? 0.2 : 0);
        if (inside && !h.full) {
          if (!interiorAssetsReady && hooks.loadInteriorAssets) {
            if (!interiorAssetsRequested) {
              interiorAssetsRequested = true;
              hooks.loadInteriorAssets().then(() => { interiorAssetsReady = true; })
                .catch(e => { console.warn('Interior assets unavailable', e); interiorAssetsReady = true; });
            }
            continue;
          }
          const house = buildHouse(pc, app, templates, h.o, true);
          rec.root.addChild(house);
          house.syncHierarchy();
          mergeEntity(pc, app, house, id);
          attachHouseDoor(house, h.o, templates);
          tintHouse(house, h.o.tint);
          addHouseLights(pc, app, house, houseLayoutFor(h.o));
          h.full = house; h.shell.enabled = false;
          rec.maps.buildings.set(id, house);
        } else if (!inside && h.full) {
          h.full.destroy(); h.full = null; h.shell.enabled = true;
          rec.maps.buildings.set(id, h.shell);
        }
      }
    }
    const api = {
      clock, root: stage, regionRoot, farRoot, sky, sun, fill, chunks, farChunks, stats, radius,
      setDoor(id, open) {
        doorStates.set(id, open);
        const house = this.objectEntity(id), leaf = house && house.findByName('interactive-door');
        if (leaf) {
          const o = world.objects.find(o => o.id === id);
          const L = o && houseLayoutFor(o);
          if (L) positionDoor(leaf, L, open);
        }
      },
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
        clock.advance(dt);
        if (t >= nextAtmosphere) {
          nextAtmosphere = t + 0.25;
          const state = clock.sample(), demon = !!lastDemon, d = state.daylight, m = state.moonlight;
          const cameraPos = hooks.camera ? hooks.camera.getPosition() : null;
          if (cameraPos) skyBodies.setPosition(cameraPos);
          sunBody.setLocalPosition(state.x * 500, state.y * 500, state.z * 500);
          moonBody.setLocalPosition(-state.x * 500, -state.y * 500, -state.z * 500);
          sunBody.enabled = state.y > -0.025;
          moonBody.enabled = state.y < 0.025;
          const sign = state.y >= 0 ? 1 : -1;
          ray.set(-state.x * sign, -state.y * sign, -state.z * sign);
          sun.setRotation(lightRotation.setFromDirections(down, ray));
          sun.light.color = demon ? new pc.Color(1, 0.60, 0.48) :
            sign > 0 ? new pc.Color(1, 0.94, 0.82) : new pc.Color(0.55, 0.68, 1);
          sun.light.intensity = sign > 0 ? d * (demon ? 1.3 : 1.95) : m * 0.32;
          const scene = app.scene;
          scene.ambientLight = demon
            ? new pc.Color(0.07 + d * 0.20, 0.045 + d * 0.105, 0.06 + d * 0.10)
            : new pc.Color(0.065 + d * 0.235, 0.085 + d * 0.255, 0.15 + d * 0.25);
          scene.fog.color = demon
            ? new pc.Color(0.09 + d * 0.25, 0.045 + d * 0.115, 0.06 + d * 0.10)
            : new pc.Color(0.09 + d * 0.61, 0.12 + d * 0.67, 0.21 + d * 0.64);
          fill.light.intensity = 0.10 + d * 0.22;
          sky.updateAtmosphere(state, demon);
          mats.setWindLight(state);
        }
        if (t >= nextLanternScan) {
          nextLanternScan = t + 0.75;
          updateLanterns(focus, 1 - clock.sample().daylight);
        }
        // drift the water texture so the river and sea read as moving
        if (mats.water.diffuseMap) {
          mats.water.diffuseMapOffset = new pc.Vec2(Math.sin(t * 0.05) * 0.02, -t * 0.06);
          mats.water.emissiveMapOffset = mats.water.diffuseMapOffset;
          mats.water.update();
        }
        // the sky dome follows the camera so it never clips the far plane
        const camPos = hooks.camera ? hooks.camera.getPosition() : null;
        if (hooks.camera) { sky.setPosition(camPos); skyBodies.setPosition(camPos); }
        if (mats.updateWind) mats.updateWind(t, camPos, app.scene.fog.color);
        let changed = false;
        if (focus && Number.isFinite(focus.x) && Number.isFinite(focus.z)) {
          // At height the low-detail outer ring widens (never the full-detail
          // near chunks) so a flying traveller still has ground under the
          // whole vista; the ring grows one chunk for every 32 m above 24 m
          // and stops three chunks beyond the ground view.
          let farR;
          if (Number.isFinite(focus.y) && world.height) {
            const agl = focus.y - world.height(focus.x, focus.z);
            const base = Math.max(api.radius + 2, 7);
            farR = base + Math.min(3, Math.max(0, Math.floor((agl - 24) / 64)));
          }
          const res = world.update(focus.x, focus.z, api.radius, farR);
          if (res && ((res.loaded && res.loaded.length) || (res.removed && res.removed.length) ||
            (res.farLoaded && res.farLoaded.length) || (res.farRemoved && res.farRemoved.length))) changed = true;

          if (world.continentAt) {
            const cont = world.continentAt(focus.x, focus.z);
            const demon = !!(cont && cont.demon);
            if (demon !== lastDemon) { lastDemon = demon; nextAtmosphere = 0; }
          }
        }
        if (changed || chunks.size !== world.active.size || (world.farActive && farChunks.size !== world.farActive.size)) sync();
        if (focus) updateHouseDetails(focus, changed);
        return changed;
      }
    };
    return api;
  };

  V.ASSETS = ASSETS;
  V.INTERIOR_ASSETS = INTERIOR_ASSETS;
  V.GROUND_OFFSET = GROUND_OFFSET;
  V.HOUSE_STOREY_SCALE = HOUSE_STOREY_SCALE;
  V.HOUSE_STOREY_H = HOUSE_STOREY_H;
  V.HOUSE_DOOR_TOP = HOUSE_DOOR_TOP;
  V.makeRibbon = makeRibbon;
  V.buildHouse = buildHouse;
  V.mat = mat;
  V.templateGeometry = templateGeometry;
  V.riverWaterGeometry = riverWaterGeometry;
  V.globalBridgeParts = globalBridgeParts;
  V.buildChunkWalls = buildChunkWalls;
  root.VaelwynRender = V;
})(typeof globalThis === 'object' ? globalThis : this);
