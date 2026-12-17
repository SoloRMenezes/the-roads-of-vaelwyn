/* Original, low-poly clothing and accessories. Coordinates are in the
 * traveller's bind space. Each section follows its named rig bone. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynWearables = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const IDS = [
    'mage_robe','noble_doublet','mage_skirt','plate_greaves','mage_slippers','plate_sabatons',
    'leather_gloves','plate_gauntlets','chain_hauberk','plate_cuirass','rune_plate',
    'mage_hood','iron_helm','horned_helm','traveller_cloak','fur_cloak','royal_mantle','shadow_mantle',
    'copper_amulet','silver_pendant','rune_torque','leather_belt','studded_belt',
    'traveller_satchel','herb_pouch','scholar_satchel','wayfarer_charm','feather_charm','star_locket'
  ];
  const COLORS = {
    mage: [0.20,0.12,0.40], noble: [0.38,0.055,0.09], cloth: [0.18,0.25,0.21],
    fur: [0.50,0.40,0.29], royal: [0.46,0.06,0.13], shadow: [0.075,0.065,0.12],
    leather: [0.22,0.105,0.045], dark: [0.075,0.045,0.03], steel: [0.55,0.62,0.68],
    chain: [0.25,0.29,0.31], gold: [0.72,0.47,0.15], copper: [0.62,0.28,0.12],
    silver: [0.65,0.72,0.77], gem: [0.12,0.62,0.66], herb: [0.24,0.42,0.16]
  };
  const cache = new Map(), TAU = Math.PI * 2;
  function geometry(id) {
    if (!IDS.includes(id)) return [];
    if (cache.has(id)) return cache.get(id);
    const groups = new Map();
    function surface(bone, mat, rows, cols, point) {
      const key = bone + ':' + mat;
      let g = groups.get(key);
      if (!g) { g = { bone, mat, positions: [], indices: [] }; groups.set(key, g); }
      const start = g.positions.length / 3;
      for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
        g.positions.push(...point(i / rows, j / cols));
        if (i < rows && j < cols) {
          const a = start + i * (cols + 1) + j, b = a + cols + 1;
          g.indices.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
    // Rings are [height, x radius, depth radius, x centre, z centre].
    function rings(bone, mat, rs, a0 = 0, a1 = TAU, n = 16) {
      for (let k = 0; k < rs.length - 1; k++) {
        const a = rs[k], b = rs[k + 1];
        surface(bone, mat, 1, n, (u, v) => {
          const r = Array.from({ length: 5 }, (_, i) => (a[i] || 0) + ((b[i] || 0) - (a[i] || 0)) * u);
          const t = a1 + (a0 - a1) * v;
          return [r[3] + Math.sin(t) * r[1], r[0], r[4] + Math.cos(t) * r[2]];
        });
      }
    }
    function blob(bone, mat, x, y, z, rx, ry, rz) {
      surface(bone, mat, 6, 12, (u, v) => {
        const a = Math.PI * (0.001 + u * 0.998), t = v * TAU;
        return [x + rx * Math.sin(a) * Math.sin(t), y + ry * Math.cos(a), z + rz * Math.sin(a) * Math.cos(t)];
      });
    }
    function box(bone, mat, x, y, z, w, h, d) {
      const X = w / 2, Y = h / 2, Z = d / 2;
      for (const axis of [0,1,2]) for (const sign of [-1,1]) {
        surface(bone, mat, 1, 1, (u,v) => {
          const q = [x,y,z], half = [X,Y,Z], b = (axis+1)%3, c = (axis+2)%3;
          q[axis] += sign * half[axis]; q[b] += sign*(u*2-1)*half[b]; q[c] += (v*2-1)*half[c];
          return q;
        });
      }
    }
    function torso(mat, trim) {
      rings('spine_03', mat, [[1.05,.195,.145,0,-.015],[1.22,.235,.16,0,0],[1.39,.255,.145,0,0],[1.46,.125,.11,0,.01]]);
      rings('spine_03', trim, [[1.425,.14,.12,0,.01],[1.49,.115,.105,0,.015]]);
    }
    function buttons(mat) {
      for (let y = 1.12; y <= 1.40; y += .065) blob('spine_03', mat, 0, y, .158, .016,.016,.012);
    }
    function sleeves(mat, edge) {
      for (const side of ['l','r']) {
        const s = side === 'l' ? 1 : -1;
        blob('upperarm_'+side, mat, s*.29,1.36,.025,.17,.092,.10);
        blob('lowerarm_'+side, mat, s*.49,1.36,.025,.14,.074,.078);
        blob('lowerarm_'+side, edge, s*.60,1.36,.025,.034,.079,.083);
      }
    }
    function skirt(mat, trim) {
      rings('pelvis', mat, [[.66,.30,.19,0,-.035],[.96,.21,.15,0,-.035],[1.06,.19,.14,0,-.02]]);
      // Front and back centre panels bridge the split thigh sections.
      for (const a of [0, Math.PI]) {
        rings('pelvis', mat, [[.51,.34,.205,0,-.035],[.76,.27,.18,0,-.035]], a-.43, a+.43, 6);
        rings('pelvis', trim, [[.51,.342,.207,0,-.035],[.53,.338,.205,0,-.035]], a-.43, a+.43, 6);
      }
      rings('pelvis', trim, [[1.015,.198,.148,0,-.02],[1.06,.197,.15,0,-.02]]);
      for (const side of ['l','r']) {
        const x = side === 'l' ? .105 : -.105;
        // Split panels swing with each thigh.
        rings('thigh_'+side, mat, [[.49,.12,.15,x,-.025],[.76,.14,.17,x,-.03],[.84,.13,.16,x,-.03]], 0, TAU, 12);
        rings('thigh_'+side, trim, [[.49,.122,.152,x,-.025],[.515,.124,.154,x,-.025]], 0, TAU, 12);
      }
    }
    function greaves(mat, edge) {
      for (const side of ['l','r']) {
        const x = side === 'l' ? .10 : -.10;
        rings('calf_'+side, mat, [[.16,.085,.095,x,-.015],[.34,.10,.11,x,-.025],[.51,.115,.12,x,-.025]]);
        rings('calf_'+side, edge, [[.46,.117,.123,x,-.025],[.50,.12,.125,x,-.025]]);
        blob('calf_'+side, mat, x,.44,.075,.075,.09,.045);
      }
    }
    function shoes(mat, edge, plate) {
      for (const side of ['l','r']) {
        const x = side === 'l' ? .10 : -.10;
        blob('foot_'+side, mat, x,.095,.065,.105,.095,.225);
        blob('foot_'+side, edge, x,.12,.18,.092,.058,.10);
        if (plate) for (const z of [.08,.14,.20]) {
          box('foot_'+side, edge, x,.17,z,.16,.018,.018);
        }
      }
    }
    function gloves(mat, trim) {
      for (const side of ['l','r']) {
        const s = side === 'l' ? 1 : -1;
        blob('lowerarm_'+side, mat, s*.565,1.36,.025,.095,.078,.081);
        blob('hand_'+side, mat, s*.685,1.36,.025,.11,.057,.086);
        blob('lowerarm_'+side, trim, s*.51,1.36,.025,.022,.081,.084);
      }
    }
    function armour(mat, edge, rune) {
      rings('spine_03', mat, [[1.08,.208,.158,0,-.01],[1.23,.25,.175,0,0],[1.39,.27,.16,0,0],[1.45,.14,.125,0,.01]]);
      rings('spine_03', edge, [[1.08,.21,.162,0,-.01],[1.105,.216,.166,0,-.01]]);
      for (const side of ['l','r']) {
        const s = side === 'l' ? 1 : -1;
        rings('upperarm_'+side, mat, [[1.32,.115,.135,s*.25,.025],[1.40,.10,.125,s*.25,.025],[1.48,.045,.065,s*.24,.025]], 0, TAU, 10);
        rings('upperarm_'+side, edge, [[1.32,.117,.137,s*.25,.025],[1.34,.116,.136,s*.25,.025]], 0, TAU, 10);
      }
      // A ridged breastplate catches light along its centre.
      surface('spine_03', mat, 4, 8, (u,v) => {
        const y=1.10+u*.32, w=.12+Math.sin(u*Math.PI)*.095;
        const x=(1-2*v)*w, z=.145+(.035+Math.sin(u*Math.PI)*.018)*(1-Math.abs(2*v-1));
        return [x,y,z];
      });
      blob('spine_03', rune, 0,1.31,.202,.043,.058,.018);
    }
    function mail() {
      // Small raised links distinguish mail from solid plate.
      for (const front of [1,-1]) for (let row=0; row<6; row++) for (let col=0; col<7; col++) {
        const x=(col-3)*.052+(row%2 ? .013 : -.013), y=1.12+row*.049;
        const z=front*(.16*Math.sqrt(Math.max(.12,1-(x/.25)**2))+.008);
        surface('spine_03','silver',3,8,(u,v)=>{
          const a=v*TAU, b=u*TAU;
          return [x+(.018+.004*Math.cos(b))*Math.sin(a),y+(.021+.004*Math.cos(b))*Math.cos(a),z+front*.004*Math.sin(b)];
        });
      }
    }
    function hood(mat, trim, helm) {
      rings('Head', mat, [[1.47,.15,.15,0,.015],[1.60,.16,.17,0,.025],[1.73,.15,.16,0,.025],[1.79,.105,.115,0,.02],[1.825,.003,.003,0,.02]], .70, TAU-.70, 18);
      for (const a of [.70, TAU-.70]) {
        rings('Head', trim, [[1.47,.152,.152,0,.015],[1.60,.162,.172,0,.025],[1.73,.152,.162,0,.025],[1.79,.107,.117,0,.02]], a-.025, a+.025, 2);
      }
      rings('Head', trim, [[1.47,.153,.153,0,.015],[1.495,.154,.155,0,.015]], .70, TAU-.70, 18);
      if (helm) {
        rings('Head', mat, [[1.70,.157,.16,0,.025],[1.80,.11,.12,0,.025],[1.85,.003,.003,0,.025]]);
        rings('Head', trim, [[1.70,.16,.164,0,.025],[1.72,.157,.16,0,.025]]);
        // Brow and cheek guards leave an opening around the eyes.
        for (const a of [.70, TAU-.70]) {
          rings('Head', mat, [[1.51,.15,.15,0,.025],[1.65,.16,.17,0,.025],[1.71,.16,.16,0,.025]], a-.12, a+.12, 3);
        }
      }
    }
    function cloak(mat, trim, fur) {
      // The upper section overlaps the lower one as the spine turns.
      function drape(bone, material, rs) {
        for (let k=0;k<rs.length-1;k++) {
          const a=rs[k], b=rs[k+1];
          surface(bone,material,1,32,(u,v)=>{
            const y=a[0]+(b[0]-a[0])*u, rx=a[1]+(b[1]-a[1])*u;
            const rz=a[2]+(b[2]-a[2])*u, z=a[3]+(b[3]-a[3])*u;
            const t=4.73+(1.55-4.73)*v;
            const fold=(.012+Math.max(0,1.3-y)*.025)*Math.cos(v*Math.PI*12);
            return [Math.sin(t)*(rx+fold*.35),y,z+Math.cos(t)*(rz+fold)];
          });
        }
      }
      drape('spine_03',mat,[[.94,.34,.25,-.06],[1.23,.30,.21,-.035],[1.42,.27,.17,-.015],[1.48,.13,.12,.01]]);
      drape('pelvis',mat,[[.43,.44,.30,-.08],[.75,.39,.27,-.07],[1.02,.32,.23,-.055],[1.17,.28,.19,-.04]]);
      drape('pelvis',trim,[[.43,.441,.302,-.08],[.455,.44,.30,-.08]]);
      if (fur) rings('spine_03', fur, [[1.36,.28,.19,0,-.02],[1.45,.22,.16,0,0],[1.50,.13,.12,0,.01]]);
      blob('spine_03', trim, 0,1.43,.133,.035,.035,.017);
    }
    function necklace(mat, gem, torque) {
      rings('neck_01', mat, [[1.445,.125,.123,0,.018],[1.49,.119,.116,0,.018]], torque ? 0 : .15, torque ? TAU : TAU-.15);
      blob('spine_03', mat, 0,1.415,.148,.038,.045,.018);
      blob('spine_03', gem, 0,1.42,.165,.024,.030,.012);
    }
    function belt(mat, studs) {
      rings('pelvis', mat, [[.96,.213,.159,0,-.03],[1.035,.205,.152,0,-.025]]);
      box('pelvis', 'gold', 0,1.0,.133,.085,.065,.027);
      if (studs) for (let i = 0; i < 12; i++) {
        const a = i * TAU / 12;
        blob('pelvis','silver',Math.sin(a)*.214,1.0,Math.cos(a)*.159-.03,.014,.014,.014);
      }
    }
    function bag(mat, size, emblem) {
      const x = -.23, y = .88, z = -.10;
      box('pelvis',mat,x,y,z,size,.21,.105);
      box('pelvis','dark',x,y+.055,z+.055,size*1.04,.105,.025);
      box('pelvis',emblem,x,y+.015,z+.075,.048,.048,.018);
      rings('pelvis','leather', [[.98,.215,.16,0,-.03],[1.01,.213,.16,0,-.03]]);
    }
    function charm(mat, kind) {
      blob('pelvis','gold',.205,.98,.08,.024,.024,.024);
      if (kind === 'feather') {
        blob('pelvis',mat,.215,.89,.085,.034,.088,.018);
        box('pelvis','gold',.215,.89,.103,.009,.12,.009);
      } else {
        blob('pelvis',mat,.215,.89,.085,.052,.065,.024);
        blob('pelvis','gem',.215,.89,.108,.023,.032,.012);
      }
    }
    switch (id) {
      case 'mage_robe': torso('mage','gold'); sleeves('mage','gold'); skirt('mage','gold'); buttons('gold'); break;
      case 'noble_doublet': torso('noble','gold'); sleeves('noble','gold'); buttons('gold'); break;
      case 'mage_skirt': skirt('mage','gold'); break;
      case 'plate_greaves': greaves('steel','gold'); break;
      case 'mage_slippers': shoes('mage','gold',false); break;
      case 'plate_sabatons': shoes('steel','silver',true); break;
      case 'leather_gloves': gloves('leather','dark'); break;
      case 'plate_gauntlets': gloves('steel','gold'); break;
      case 'chain_hauberk': torso('chain','steel'); mail(); break;
      case 'plate_cuirass': armour('steel','gold','silver'); break;
      case 'rune_plate': armour('shadow','gold','gem'); break;
      case 'mage_hood': hood('mage','gold',false); break;
      case 'iron_helm': hood('steel','silver',true); break;
      case 'horned_helm':
        hood('shadow','gold',true);
        for (const s of [-1,1]) rings('Head','gold', [[1.73,.049,.048,s*.13,.015],[1.84,.033,.03,s*.17,.01],[1.93,.003,.003,s*.19,0]]);
        break;
      case 'traveller_cloak': cloak('cloth','leather'); break;
      case 'fur_cloak': cloak('leather','fur','fur'); break;
      case 'royal_mantle': cloak('royal','gold','fur'); break;
      case 'shadow_mantle': cloak('shadow','silver'); break;
      case 'copper_amulet': necklace('copper','gem',false); break;
      case 'silver_pendant': necklace('silver','silver',false); break;
      case 'rune_torque': necklace('gold','gem',true); break;
      case 'leather_belt': belt('leather',false); break;
      case 'studded_belt': belt('dark',true); break;
      case 'traveller_satchel': bag('leather',.22,'gold'); break;
      case 'herb_pouch': bag('herb',.15,'copper'); break;
      case 'scholar_satchel': bag('shadow',.25,'silver'); break;
      case 'wayfarer_charm': charm('copper'); break;
      case 'feather_charm': charm('herb','feather'); break;
      case 'star_locket': charm('gold'); break;
    }
    const result = [...groups.values()];
    for (const g of result) {
      const p = g.positions, n = new Array(p.length).fill(0), idx = g.indices;
      for (let i = 0; i < idx.length; i += 3) {
        const a=idx[i]*3, b=idx[i+1]*3, c=idx[i+2]*3;
        const x=p[b]-p[a], y=p[b+1]-p[a+1], z=p[b+2]-p[a+2];
        const X=p[c]-p[a], Y=p[c+1]-p[a+1], Z=p[c+2]-p[a+2];
        const nx=y*Z-z*Y, ny=z*X-x*Z, nz=x*Y-y*X;
        for (const v of [a,b,c]) { n[v]+=nx; n[v+1]+=ny; n[v+2]+=nz; }
      }
      for (let i=0;i<n.length;i+=3) {
        const l=Math.hypot(n[i],n[i+1],n[i+2]) || 1;
        n[i]/=l; n[i+1]/=l; n[i+2]/=l;
      }
      g.normals=n;
    }
    cache.set(id,result);
    return result;
  }
  return { IDS, COLORS, geometry };
});
