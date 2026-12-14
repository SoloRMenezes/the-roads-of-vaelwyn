/*
 * Vaelwyn renderer.
 * Turns a generated region (src/world.js) into PlayCanvas entities.
 * Buildings, props and ruins stay as individual entities so they can be selected
 * and moved; vegetation is merged per asset per tile for draw-call performance.
 */
(function (root) {
  'use strict';

  const ASSETS = [
    'Wall_Plaster_Straight', 'Wall_Plaster_Door_Flat', 'Wall_Plaster_Window_Wide_Flat',
    'Roof_RoundTiles_4x4', 'Roof_Front_Brick4', 'Floor_WoodDark',
    'CommonTree_1', 'CommonTree_2', 'CommonTree_3', 'Pine_1', 'Pine_2',
    'Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3',
    'Bush_Common', 'Bush_Common_Flowers', 'well', 'lamp'
  ];

  // half-extent pivot data measured from the GLBs; used to sit props on the ground
  const GROUND_OFFSET = {
    CommonTree_1: 3.363, CommonTree_2: 3.485, CommonTree_3: 4.11,
    Pine_1: 3.529, Pine_2: 3.548,
    Rock_Medium_1: 0.62, Rock_Medium_2: 0.5, Rock_Medium_3: 0.66,
    Bush_Common: 0.79, Bush_Common_Flowers: 0.79,
    well: 0.757, lamp: 0.625
  };

  const V = {};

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
    const e = new pc.Entity(name);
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
  function buildSky(pc, app, sunDir, horizon) {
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
        // colour ramp with a warm glow toward the sun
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

  // ---- terrain ---------------------------------------------------------
  function terrainColour(x, z, y, slope, world, out) {
    const s = world.seed;
    const n1 = 0.5 + 0.5 * Math.sin(x * 0.13 + s) * Math.cos(z * 0.11 - s * 0.5);
    const n2 = 0.5 + 0.5 * Math.sin((x + z) * 0.037);
    const mudDist = world.riverDist(x, z);

    // base grass
    let r = 0.36, g = 0.56, b = 0.24;
    r *= 0.86 + n1 * 0.3;
    g *= 0.86 + n2 * 0.26;
    b *= 0.9 + n2 * 0.2;

    // mud / sand near water
    const bank = Math.max(0, 1 - mudDist / (16 * world.scale));
    const bank2 = bank * bank;
    r = r * (1 - bank2 * 0.75) + 0.55 * bank2 * 0.75;
    g = g * (1 - bank2 * 0.75) + 0.46 * bank2 * 0.75;
    b = b * (1 - bank2 * 0.75) + 0.32 * bank2 * 0.75;

    // trodden earth fading out from the road edges
    const rd = world.roadDist(x, z);
    const verge = Math.max(0, 1 - Math.max(0, rd - 3.2) / 1.9);
    if (verge > 0) {
      const v = verge * verge * 0.5;
      r = r * (1 - v) + 0.56 * v;
      g = g * (1 - v) + 0.5 * v;
      b = b * (1 - v) + 0.38 * v;
    }

    // exposed rock on slopes and heights
    const rockT = Math.max(0, Math.min(1, (slope - 0.16) / 0.34 + (y > 9 ? (y - 9) / 12 : 0)));
    const rr = 0.53 + n2 * 0.08, rg = 0.51 + n1 * 0.07, rb = 0.47 + n1 * 0.06;
    r = r * (1 - rockT) + rr * rockT;
    g = g * (1 - rockT) + rg * rockT;
    b = b * (1 - rockT) + rb * rockT;

    // wet bed under the river
    if (y < world.waterLevel - 0.1) {
      const wet = Math.min(1, (world.waterLevel - y) * 1.6);
      r = r * (1 - wet * 0.6) + 0.3 * wet * 0.6;
      g = g * (1 - wet * 0.6) + 0.34 * wet * 0.6;
      b = b * (1 - wet * 0.6) + 0.28 * wet * 0.6;
    }

    // baked contact darkening in hollows, brightening on ridges
    const shade = (0.9 + Math.min(0.18, y * 0.006)) * 0.55;
    out[0] = Math.min(255, r * 255 * shade) | 0;
    out[1] = Math.min(255, g * 255 * shade) | 0;
    out[2] = Math.min(255, b * 255 * shade) | 0;
    out[3] = 255;
  }

  function buildTerrain(pc, app, world, grassTex) {
    const n = world.grid.n, step = world.step, half = world.half;
    const h = world.grid.heights;
    const verts = n * n;
    const positions = new Float32Array(verts * 3);
    const normals = new Float32Array(verts * 3);
    const uvs = new Float32Array(verts * 2);
    const colors = new Uint8Array(verts * 4);
    const tmp = [0, 0, 0, 255];
    const nrm = { x: 0, y: 1, z: 0 };

    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        const x = i * step - half, z = j * step - half, y = h[k];
        positions[k * 3] = x;
        positions[k * 3 + 1] = y;
        positions[k * 3 + 2] = z;
        uvs[k * 2] = x / 7.5;
        uvs[k * 2 + 1] = z / 7.5;

        const iL = Math.max(0, i - 1), iR = Math.min(n - 1, i + 1);
        const jD = Math.max(0, j - 1), jU = Math.min(n - 1, j + 1);
        const hx = h[j * n + iR] - h[j * n + iL];
        const hz = h[jU * n + i] - h[jD * n + i];
        const nx = -hx, ny = (iR - iL) * step * 0.5 + (jU - jD) * step * 0.5, nz = -hz;
        const len = Math.hypot(nx, ny, nz) || 1;
        normals[k * 3] = nx / len;
        normals[k * 3 + 1] = ny / len;
        normals[k * 3 + 2] = nz / len;

        terrainColour(x, z, y, 1 - ny / len, world, tmp);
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

    const material = mat(pc, { r: 1, g: 1, b: 1, vertexColor: true, map: grassTex, roughness: 1 });
    const e = meshEntity(pc, app, 'Terrain', positions, indices, material, {
      normals, uvs, colors, castShadows: false, receiveShadows: true
    });
    return e;
  }

  // ---- roads / plaza ---------------------------------------------------
  function stripGeometry(points, width, liftFn, uvScale) {
    const positions = [], uvs = [], indices = [];
    let dist = 0;
    for (let i = 0; i < points.length; i++) {
      const [x, z] = points[i];
      const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const l = Math.hypot(dx, dz) || 1;
      if (i) dist += Math.hypot(x - points[i - 1][0], z - points[i - 1][1]);
      for (const side of [-1, 1]) {
        const xx = x + side * (-dz / l) * width * 0.5;
        const zz = z + side * (dx / l) * width * 0.5;
        positions.push(xx, liftFn(xx, zz), zz);
        uvs.push(side === -1 ? 0 : width / uvScale, dist / uvScale);
      }
      if (i) {
        const k = i * 2;
        indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
      }
    }
    return { positions: new Float32Array(positions), uvs: new Float32Array(uvs), indices };
  }

  function buildRoads(pc, app, world, cobbleTex) {
    const group = new pc.Entity('Roads');
    const bridgeHalf = world.bridge.length * 0.5;
    const material = mat(pc, {
      r: 0.92, g: 0.87, b: 0.79, map: cobbleTex, mapTiling: 1, roughness: 0.95
    });
    const dirtMat = mat(pc, { r: 0.52, g: 0.44, b: 0.34, map: cobbleTex, mapTiling: 1, roughness: 1 });

    const plazaR = world.town.plazaRadius + 0.4;
    for (const road of world.roads) {
      // Sample the centreline, then cut it into runs. Cobbled streets stop at
      // the square so the plaza reads as one paved space; tracks never enter it.
      const runs = [];
      let run = [];
      const cutAtSquare = road.surface !== 'dirt';
      for (let i = 1; i < road.points.length; i++) {
        const a = road.points[i - 1], b = road.points[i];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const count = Math.max(2, Math.ceil(len / world.step));
        for (let s = i === 1 ? 0 : 1; s <= count; s++) {
          const f = s / count;
          const x = a[0] + (b[0] - a[0]) * f, z = a[1] + (b[1] - a[1]) * f;
          const onBridge = Math.abs(x - world.bridge.x) < bridgeHalf && Math.abs(z - world.bridge.z) < world.bridge.width;
          const inSquare = cutAtSquare && Math.hypot(x, z) < plazaR;
          if (onBridge || inSquare || Math.abs(x) > world.half - 3 || Math.abs(z) > world.half - 3) {
            if (run.length > 1) runs.push(run);
            run = [];
            continue;
          }
          run.push([x, z]);
        }
      }
      if (run.length > 1) runs.push(run);
      if (!runs.length) continue;
      runs.forEach((pts, k) => {
        const g = stripGeometry(pts, road.width, (x, z) => world.height(x, z) + 0.05, 2.6);
        const e = meshEntity(pc, app, 'road-' + road.id + '-' + k, g.positions, g.indices,
          road.surface === 'dirt' ? dirtMat : material, { uvs: g.uvs, castShadows: false });
        group.addChild(e);
      });
    }

    // Town square: a cobbled disc that follows the ground so it never floats.
    // Roads are sampled and cut at plazaRadius + 0.4, so the disc is drawn a
    // little wider than that to overlap their ends — otherwise a ring of bare
    // grass shows between the street cobbles and the square.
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
    // The fan has to wind the same way as the rings, or back-face culling
    // punches a hole at the centre of the square.
    for (let s = 0; s < segs; s++) indices.push(0, 1 + s + 1, 1 + s);
    for (let r = 1; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        const a = 1 + (r - 1) * (segs + 1) + s;
        const b = a + segs + 1;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const plaza = meshEntity(pc, app, 'town-square', new Float32Array(positions), indices, material, {
      uvs: new Float32Array(uvs), castShadows: false
    });
    group.addChild(plaza);

    return { group, material, dirtMat };
  }

  // ---- water -----------------------------------------------------------
  function buildWater(pc, app, world, waterTex) {
    const group = new pc.Entity('River');
    const width = 17 * world.scale;
    const g = stripGeometry(world.riverPoints, width, () => world.waterLevel, 9);
    const material = mat(pc, {
      r: 0.42, g: 0.66, b: 0.72, map: waterTex, mapTiling: 1, roughness: 0.18,
      metalness: 0.1, opacity: 0.88, depthWrite: false
    });
    material.diffuseMapTiling = new pc.Vec2(3, 22);
    material.update();
    const e = meshEntity(pc, app, 'water', g.positions, g.indices, material, {
      uvs: g.uvs, castShadows: false
    });
    e.render.meshInstances[0].depthWrite = false;
    group.addChild(e);
    return { group, material };
  }

  // ---- bridge ----------------------------------------------------------
  function buildBridge(pc, app, world) {
    const group = new pc.Entity('Bridge');
    const b = world.bridge;
    const wood = mat(pc, { r: 0.42, g: 0.3, b: 0.2, roughness: 0.95 });
    const stone = mat(pc, { r: 0.58, g: 0.56, b: 0.52, roughness: 0.95 });

    const deck = new pc.Entity('deck');
    deck.addComponent('render', { type: 'box', material: wood, castShadows: true });
    deck.setLocalScale(b.length, 0.3, b.width);
    deck.setLocalPosition(b.x, b.y - 0.15, b.z);
    group.addChild(deck);

    for (const side of [-1, 1]) {
      const rail = new pc.Entity('rail');
      rail.addComponent('render', { type: 'box', material: stone, castShadows: true });
      rail.setLocalScale(b.length, 0.75, 0.24);
      rail.setLocalPosition(b.x, b.y + 0.45, b.z + side * (b.width / 2 - 0.12));
      group.addChild(rail);
    }
    for (const side of [-1, 1]) {
      const pier = new pc.Entity('pier');
      pier.addComponent('render', { type: 'box', material: stone, castShadows: true });
      pier.setLocalScale(1.1, b.y + 1.6, b.width + 0.2);
      pier.setLocalPosition(b.x + side * b.length * 0.3, (b.y - 1.6) / 2 - 0.2, b.z);
      group.addChild(pier);
    }
    return group;
  }

  // ---- buildings -------------------------------------------------------
  /*
   * Panel parts are 2m wide; a house is built from whole panels so nothing
   * overlaps. Roof is scaled from its 5.5m base to overhang the footprint.
   */
  function buildHouse(pc, app, templates, o, detail) {
    const root = new pc.Entity(o.id);
    const W = o.width || 4.4, D = o.depth || 4.2, storeys = (detail && detail.storeys) || 1;
    const storeyH = 3.12;
    const panelTint = o.tint || { wall: 1, roof: 1, roofHue: [1, 1, 1] };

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
      // The ground storey sits straight on the terrain, so it needs no boards;
      // upper storeys get an inset floor so boards never poke through the walls.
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
        place('wall-front',
          isDoor ? 'Wall_Plaster_Door_Flat' : isWindow ? 'Wall_Plaster_Window_Wide_Flat' : 'Wall_Plaster_Straight',
          cx, base + storeyH / 2, D / 2, 0, panelW / 2, 1, 1);
        place('wall-back', (x + storey) % 2 === 0 ? 'Wall_Plaster_Window_Wide_Flat' : 'Wall_Plaster_Straight',
          cx, base + storeyH / 2, -D / 2, 0, panelW / 2, 1, 1);
      }
      for (let z = 0; z < panelsZ; z++) {
        const cz = -D / 2 + panelD * (z + 0.5);
        place('wall-left', (z + storey) % 2 === 0 ? 'Wall_Plaster_Window_Wide_Flat' : 'Wall_Plaster_Straight',
          -W / 2, base + storeyH / 2, cz, -90, panelD / 2, 1, 1);
        place('wall-right', (z + storey) % 2 === 1 ? 'Wall_Plaster_Window_Wide_Flat' : 'Wall_Plaster_Straight',
          W / 2, base + storeyH / 2, cz, 90, panelD / 2, 1, 1);
      }
    }

    // roof: hipped tile roof scaled to the footprint with a modest overhang
    const roofTop = storeys * storeyH;
    const roofXZ = (W + 0.85) / 5.514;
    const roofY = (D + 0.85) / 5.524;
    const roofVert = 0.46;
    place('roof', 'Roof_RoundTiles_4x4', 0, roofTop + 2.061 * roofVert - 0.06, 0, 0, roofXZ, roofVert, roofY);

    // stone plinth so a house on sloping ground never shows daylight underneath
    const shared = V.shared || (V.shared = {});
    if (!shared.stone) shared.stone = mat(pc, { r: 0.58, g: 0.56, b: 0.52, roughness: 0.95 });
    if (!shared.footing) shared.footing = mat(pc, { r: 0.42, g: 0.39, b: 0.34, roughness: 1 });
    const plinth = new pc.Entity('plinth');
    plinth.addComponent('render', { type: 'box', castShadows: false, receiveShadows: true, material: shared.footing });
    plinth.setLocalScale(W + 0.12, 1.6, D + 0.12);
    plinth.setLocalPosition(0, -0.88, 0);
    root.addChild(plinth);

    // chimney: a stone stack on the back slope
    const chimney = new pc.Entity('chimney');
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
        const name = mi.material && mi.material.name || '';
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

  // ---- vegetation: hardware instancing ---------------------------------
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
    const e = new pc.Entity(name);
    e.addComponent('render', { meshInstances: mis, castShadows: false, receiveShadows: true });
    for (const mi of mis) mi.node = e;
    return e;
  }

  function buildVegetation(pc, app, world, templates) {
    const group = new pc.Entity('Vegetation');
    const items = world.objects.filter((o) => ['tree', 'rock', 'bush'].includes(o.kind));
    const tiles = 3;
    const tileSize = world.size / tiles;
    const buckets = new Map();

    for (const o of items) {
      if (!templates[o.asset]) continue;
      const tx = Math.max(0, Math.min(tiles - 1, Math.floor((o.x + world.half) / tileSize)));
      const tz = Math.max(0, Math.min(tiles - 1, Math.floor((o.z + world.half) / tileSize)));
      const key = tx + ',' + tz + ':' + o.asset;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(o);
    }

    let batches = 0, instances = 0;
    const pos = new pc.Vec3(), rot = new pc.Quat(), scl = new pc.Vec3(), m4 = new pc.Mat4();
    for (const [key, list] of buckets) {
      const asset = key.split(':')[1];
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
      const centre = new pc.Vec3();
      for (const o of list) centre.add(new pc.Vec3(o.x, o.y, o.z));
      centre.mulScalar(1 / list.length);
      const bounds = new pc.BoundingBox(
        centre.clone(),
        new pc.Vec3(tileSize * 0.75, 40, tileSize * 0.75)
      );
      const e = instancedEntity(pc, app, asset + '-' + key.split(':')[0], geoms, matrices, bounds);
      group.addChild(e);
      batches += geoms.length;
    }
    return { group, meshes: batches, instances };
  }

  // ---- static merge within a single prop/house root -------------------
  function mergeEntity(pc, app, root, label) {
    // Bake parts into the root's LOCAL space. templateGeometry reads world
    // transforms, so the root is flattened first and restored afterwards;
    // otherwise the root transform would be applied a second time at draw time.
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

  // ---- props -----------------------------------------------------------
  function buildProps(pc, app, world, templates) {
    const group = new pc.Entity('Props');
    const map = new Map();
    for (const o of world.objects) {
      if (o.kind === 'building' || o.kind === 'ruin') continue;
      if (['tree', 'rock', 'bush'].includes(o.kind)) continue;
      const t = templates[o.asset];
      if (!t) continue;
      const e = t.clone();
      e.name = o.id;
      e.enabled = true;
      const off = GROUND_OFFSET[o.asset] || 0;
      e.setLocalPosition(o.x, o.y + off * (o.scale || 1) - (o.sink || 0), o.z);
      e.setLocalEulerAngles(o.tilt || 0, o.rotation || 0, 0);
      e.setLocalScale(o.scale || 1, o.scale || 1, o.scale || 1);
      group.addChild(e);
      e.syncHierarchy();
      mergeEntity(pc, app, e, o.id);
      map.set(o.id, e);
    }
    return { group, map };
  }

  function buildRuins(pc, app, world, templates) {
    const group = new pc.Entity('Ruins');
    const map = new Map();
    for (const o of world.objects) {
      if (o.kind !== 'ruin') continue;
      const t = templates[o.asset];
      if (!t) continue;
      const e = t.clone();
      e.name = o.id;
      e.enabled = true;
      const off = GROUND_OFFSET[o.asset] || 1.562;
      e.setLocalPosition(o.x, o.y + off * (o.scale || 1) - (o.sink || 0), o.z);
      e.setLocalEulerAngles(o.tilt || 0, o.rotation || 0, 0);
      e.setLocalScale(o.scale || 1, o.scale || 1, o.scale || 1);
      group.addChild(e);
      e.syncHierarchy();
      mergeEntity(pc, app, e, o.id);
      map.set(o.id, e);
    }
    return { group, map };
  }

  // ---- ground cover ----------------------------------------------------
  function buildTufts(pc, app, world, tuftTex, count) {
    const group = new pc.Entity('Ground cover');
    const mat = new pc.StandardMaterial();
    mat.diffuse = new pc.Color(0.5, 0.6, 0.36);
    mat.diffuseMap = tuftTex;
    mat.opacityMap = tuftTex;
    mat.alphaTest = 0.42;
    mat.opacityMapChannel = 'a';
    mat.useLighting = true;
    mat.cull = pc.CULLFACE_NONE;
    mat.roughness = 1;
    mat.update();

    // two crossed quads, 0.5m wide, 0.55m tall, pivot at the base
    const positions = [], uvs = [], indices = [];
    const w = 0.3, hgt = 0.46;
    const quads = [
      [[-w, 0, 0], [w, 0, 0], [w, hgt, 0], [-w, hgt, 0]],
      [[0, 0, -w], [0, 0, w], [0, hgt, w], [0, hgt, -w]]
    ];
    quads.forEach((q, qi) => {
      const base = qi * 4;
      for (const p of q) positions.push(p[0], p[1], p[2]);
      uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    });
    const normals = new Float32Array(positions.length);
    for (let i = 0; i < normals.length; i += 3) { normals[i] = 0; normals[i + 1] = 1; normals[i + 2] = 0; }

    const geoms = [{
      material: mat,
      positions: new Float32Array(positions),
      normals,
      uvs: new Float32Array(uvs),
      indices
    }];

    const rand = mulberryRange(world.seed ^ 0x51ed);
    let placed = 0;
    const tiles = 3, tileSize = world.size / tiles;
    const bucket = new Map();
    for (let i = 0; i < count * 4 && placed < count; i++) {
      const x = (rand() - 0.5) * (world.size - 12);
      const z = (rand() - 0.5) * (world.size - 12);
      if (world.surface(x, z) !== 'organic') continue;
      if (world.slope(x, z) > 0.3) continue;
      const y = world.height(x, z);
      const tx = Math.max(0, Math.min(tiles - 1, Math.floor((x + world.half) / tileSize)));
      const tz = Math.max(0, Math.min(tiles - 1, Math.floor((z + world.half) / tileSize)));
      const key = tx + ',' + tz;
      if (!bucket.has(key)) bucket.set(key, []);
      bucket.get(key).push({ x, y, z, s: 0.6 + rand() * 0.75, r: rand() * 360 });
      placed++;
    }

    const pos = new pc.Vec3(), rot = new pc.Quat(), scl = new pc.Vec3(), m4 = new pc.Mat4();
    for (const [key, list] of bucket) {
      const matrices = [];
      for (const t of list) {
        pos.set(t.x, t.y, t.z);
        rot.setFromEulerAngles(0, t.r, 0);
        scl.set(t.s, t.s * (0.9 + (t.s % 0.25)), t.s);
        matrices.push(m4.clone().setTRS(pos, rot, scl));
      }
      const centre = new pc.Vec3();
      for (const t of list) centre.add(new pc.Vec3(t.x, t.y, t.z));
      centre.mulScalar(1 / list.length);
      const bounds = new pc.BoundingBox(centre.clone(), new pc.Vec3(tileSize * 0.75, 30, tileSize * 0.75));
      group.addChild(instancedEntity(pc, app, 'tufts-' + key, geoms, matrices, bounds));
    }
    return { group, count: placed };
  }

  function mulberryRange(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- public create ---------------------------------------------------
  V.create = async function (pc, app, world, hooks) {
    hooks = hooks || {};
    const device = app.graphicsDevice;
    const Tex = root.VaelwynTextures;

    // lighting + atmosphere
    app.scene.ambientLight = new pc.Color(0.3, 0.34, 0.4);
    app.scene.fog.type = pc.FOG_EXP2;
    app.scene.fog.color = new pc.Color(0.7, 0.79, 0.85);
    app.scene.fog.density = 0.0024;
    app.scene.toneMapping = pc.TONEMAP_ACES;
    app.scene.gammaCorrection = pc.GAMMA_SRGB;
    app.scene.exposure = 0.95;

    const sunDir = new pc.Vec3(0.55, 0.62, 0.55).normalize();
    const sun = new pc.Entity('Sun');
    sun.addComponent('light', {
      type: 'directional', color: new pc.Color(1.0, 0.94, 0.82), intensity: 1.95,
      castShadows: true, shadowDistance: 95, shadowResolution: 2048,
      normalOffsetBias: 0.06, shadowBias: 0.12, numCascades: 2, cascadeDistribution: 0.5
    });
    sun.rotate(52, 28, 0);
    app.root.addChild(sun);

    const fill = new pc.Entity('Sky fill');
    fill.addComponent('light', {
      type: 'directional', color: new pc.Color(0.62, 0.74, 0.92), intensity: 0.32, castShadows: false
    });
    fill.rotate(-40, 200, 0);
    app.root.addChild(fill);

    const sky = buildSky(pc, app, sunDir, true);
    app.root.addChild(sky);

    // textures
    const grassTex = Tex.grass(pc, device);
    const waterTex = Tex.water(pc, device);
    const treeMat = mat(pc, { r: 1, g: 1, b: 1, roughness: 1 });
    const stoneMat = mat(pc, { r: 0.6, g: 0.58, b: 0.55, roughness: 0.9 });
    V.shared = { stone: stoneMat, roof: treeMat };

    // templates from container assets
    const templates = hooks.templates || {};

    const regionRoot = new pc.Entity('Vaelwyn');
    app.root.addChild(regionRoot);
    const terrain = buildTerrain(pc, app, world, grassTex);
    regionRoot.addChild(terrain);
    const roads = buildRoads(pc, app, world, hooks.cobbleTexture || null);
    regionRoot.addChild(roads.group);
    const water = buildWater(pc, app, world, waterTex);
    regionRoot.addChild(water.group);
    const bridge = buildBridge(pc, app, world);
    regionRoot.addChild(bridge);

    const buildings = new pc.Entity('Buildings');
    regionRoot.addChild(buildings);
    const buildingMap = new Map();
    for (const o of world.objects) {
      if (o.kind !== 'building') continue;
      const house = buildHouse(pc, app, templates, o, o);
      buildings.addChild(house);
      house.syncHierarchy();
      mergeEntity(pc, app, house, o.id);
      tintHouse(house, o.tint);
      buildingMap.set(o.id, house);
    }

    const props = buildProps(pc, app, world, templates);
    regionRoot.addChild(props.group);
    const ruins = buildRuins(pc, app, world, templates);
    regionRoot.addChild(ruins.group);

    const veg = buildVegetation(pc, app, world, templates);
    regionRoot.addChild(veg.group);

    const tufts = buildTufts(pc, app, world, Tex.tuft(pc, device), hooks.tuftCount || 5200);
    regionRoot.addChild(tufts.group);

    // soft ground shadow blobs under props would help but cost draw calls; skip.

    let t = 0;
    const yOffset = new pc.Vec2(0, 0);
    return {
      root: regionRoot, terrain, roads, water, bridge, buildings, props, ruins, veg, tufts,
      maps: { buildings: buildingMap, props: props.map, ruins: ruins.map },
      sun,
      stats: { batches: veg.meshes, instances: veg.instances, tufts: tufts.count },
      objectEntity(id) {
        return buildingMap.get(id) || props.map.get(id) || ruins.map.get(id) || null;
      },
      update(dt) {
        t += dt;
        // drift the water texture so the river reads as moving
        if (water.material.diffuseMap) {
          water.material.diffuseMapOffset = new pc.Vec2(Math.sin(t * 0.05) * 0.02, -t * 0.06);
          water.material.update();
        }
        // gentle sky follow so the dome never clips the far plane
        if (hooks.camera) sky.setPosition(hooks.camera.getPosition());
      }
    };
  };

  V.ASSETS = ASSETS;
  V.GROUND_OFFSET = GROUND_OFFSET;
  V.buildHouse = buildHouse;
  V.mat = mat;
  V.templateGeometry = templateGeometry;
  root.VaelwynRender = V;
})(typeof globalThis === 'object' ? globalThis : this);
