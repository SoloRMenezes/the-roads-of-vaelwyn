/* Anime-inspired workings. Each entry uses the normal spell forms unless it
 * declares a utility effect handled by the world. Learned at market stalls. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynFrieren = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const spells = {};
  function add(id, name, element, form, cost, power, range, radius, description, extra = {}) {
    spells[id] = Object.assign({ name, element, form, cost, power, range, radius, description,
      price: 12 + Math.ceil(cost / 3) }, extra);
  }
  add('waterlash','Water Lash','water','tether',13,17,20,2,'A stream of water lashes a target.',{status:'wet',push:4});
  add('freeze','Stillwater Frost','water','field',17,12,16,5,'A freezing field slows enemies.',{status:'chill',duration:5});
  add('icearrows','Ice Arrows','water','projectile',18,12,34,1.3,'A fan of frozen arrows.',{status:'chill',volley:4,speed:40,noGravity:true});
  add('petalsteel','Steel Petals','plant','projectile',19,13,28,1.5,'Launch sharpened metallic petals.',{volley:5,speed:38,noGravity:true});
  add('rockshot','Stone Volley','earth','projectile',17,18,30,1.8,'Hurl a spread of stones.',{volley:3});
  add('cutting','Severing Arc','arcane','beam',18,32,28,1.4,'A thin cutting arc of mana.');
  add('earthwave','Earth Surge','earth','cone',19,28,15,6,'A wave of earth drives foes back.',{push:8});
  add('tornado','Whirling Gale','wind','field',22,24,17,5,'A swirling field catches and chills foes.',{status:'chill',duration:4});
  add('windfire','Firewind','fire','cone',20,32,17,6,'A gust fans conjured fire.',{status:'burn',push:4});
  add('judgement','Judgement Lights','light','projectile',21,15,36,2,'Three lights burst on impact.',{volley:3,speed:38,noGravity:true});
  add('manasphere','Mana Orb','arcane','projectile',18,30,36,3,'A sphere of concentrated mana bursts on impact.');
  add('threads','Mana Threads','arcane','tether',14,9,22,2,'Threads bind a target in place.',{status:'entangle',duration:4});
  add('stonepuppet','Stone Marionette','earth','tether',18,15,22,2,'Stone bindings pin a target.',{status:'entangle',duration:5});
  add('bloodbind','Crimson Bind','arcane','tether',20,13,20,2,'A crimson spell restrains its target.',{status:'entangle',duration:4});
  add('spears','Goddess Spears','light','projectile',22,19,32,2,'Three luminous spears strike in a spread.',{volley:3,speed:40,noGravity:true});
  add('barrier','Sanctuary Barrier','light','self',19,0,0,0,'A strong protective ward.',{armour:0.45,duration:9});
  add('wardbreak','Ward Break','arcane','pulse',16,0,12,7,'Dispel your active ward to restore a little mana.',{effect:'convertWard'});
  add('healing','Restoration','light','self',20,0,0,0,'Restore 30 health.',{effect:'heal'});
  add('antidote','Antidote','plant','self',12,0,0,0,'Restore 12 health and clear your current ward to reset protection.',{effect:'antidote'});
  add('levitation','Levitation','wind','flight',16,0,0,0,'Rise on a current of air.',{flight:10,duration:10});
  add('swiftwind','Gale Sprint','wind','self',12,0,0,0,'Move quickly for a short time.',{haste:1.9,duration:5});
  add('bogpull','Rescue Current','wind','tether',14,0,18,2,'Pull nearby hostile creatures towards the caster.',{effect:'pull'});
  add('cursebreak','Awakening Rite','light','pulse',14,0,12,6,'Remove binding and slowing effects from nearby foes.',{effect:'cleanse'});
  add('disguise','Veil of Faces','arcane','self',16,0,0,0,'Mask your presence from enemies for 12 seconds.',{effect:'veil',duration:12});
  add('illusion','Mirage Veil','light','self',13,0,0,0,'Distort your presence to reduce enemy awareness.',{effect:'veil',duration:7});
  add('obedience','Quiet Command','arcane','tether',16,0,20,2,'Pacify a targeted foe for six seconds.',{effect:'pacify',duration:6});
  add('curse','Sluggish Curse','arcane','tether',15,8,20,2,'Slow a target with a lingering curse.',{status:'chill'});
  add('hairbind','Silken Binding','plant','tether',13,8,19,2,'Fine strands hold a target.',{status:'entangle'});
  add('fog','Mist Veil','water','field',14,0,14,6,'Create a temporary veil that masks your presence.',{effect:'veil',duration:10});
  add('clearmist','Clear Mist','wind','pulse',9,0,10,5,'Clear your concealment and recover a little mana.',{effect:'clearVeil'});
  add('detectmana','Mana Sight','arcane','pulse',12,0,35,35,'Sense nearby hostile creatures.',{effect:'scan'});
  add('tracks','Trace Sight','light','pulse',10,0,28,28,'Reveal the distance and direction of the nearest hostile.',{effect:'scan'});
  add('jewels','Lost Trinket Search','light','pulse',10,0,25,25,'Find the nearest dropped item.',{effect:'items'});
  add('ore','Mineral Sight','earth','pulse',10,0,30,30,'Find nearby rocks and mineral deposits.',{effect:'rocks'});
  add('bloomfield','Flower Field','plant','field',15,0,16,7,'Grow a broad patch of flowers.',{effect:'flowers',duration:25});
  add('shavedice','Shaved Ice','water','field',10,0,12,3,'Conjure a temporary pile of ice crystals.',{effect:'frost'});
  add('cleanse','Cleansing Light','light','self',9,0,0,0,'Recover a small amount of health.',{effect:'clean'});
  add('doorseal','Door Seal','arcane','tether',13,0,12,1,'Seal a nearby door shut until it is unsealed.',{effect:'seal'});
  add('unseal','Unsealing Rite','arcane','tether',10,0,12,1,'Remove a magical seal from a nearby door.',{effect:'unseal'});
  add('bendsprouts','Garden Guidance','plant','tether',12,0,20,2,'Move your nearby conjured plants to the point you aim at.',{effect:'plants'});
  return spells;
});
