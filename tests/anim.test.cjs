// Animation bank checks: the clips the runtime asks for are the ones
// `extract-more.py anims` bakes, loop/one-shot flags agree, and (when the
// git-ignored bank has been built) every clip covers the full 65-joint rig.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const py = fs.readFileSync(path.join(root, 'extract-more.py'), 'utf8');
const game = fs.readFileSync(path.join(root, 'src/game.js'), 'utf8');

const used = new Set((game.match(/'(?:Idle|Walk|Jog_Fwd|Sprint)_Loop'|'Jump_(?:Start|Loop|Land)'|'Sword_(?:Idle|Attack)'|'Spell_Simple_(?:Enter|Shoot|Exit)'/g) || []).map((s) => s.slice(1, -1)));
assert.ok(used.size >= 7, 'game.js requests the locomotion, jump, attack and spell clips');
const clipBlock = py.match(/ANIM_CLIPS\s*=\s*\[([\s\S]*?)\]/);
assert.ok(clipBlock, 'extract-more.py declares ANIM_CLIPS');
const baked = new Set((clipBlock[1].match(/'([^']+)'/g) || []).map((s) => s.slice(1, -1)));
for (const c of used) assert.ok(baked.has(c), 'extract-more.py bakes ' + c + ' (the runtime uses it)');
for (const c of ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Jump_Loop', 'Jump_Land', 'Sword_Attack', 'Spell_Simple_Shoot']) {
  assert.ok(baked.has(c), 'core clip ' + c + ' is baked');
}
const loopBlock = py.match(/ANIM_LOOPS\s*=\s*\{([^}]*)\}/);
assert.ok(loopBlock, 'extract-more.py declares ANIM_LOOPS');
const loops = new Set((loopBlock[1].match(/'([^']+)'/g) || []).map((s) => s.slice(1, -1)));
for (const c of loops) assert.ok(baked.has(c), 'loop clip ' + c + ' is baked');
for (const c of ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Jump_Loop']) assert.ok(loops.has(c), c + ' loops');
for (const c of ['Jump_Land', 'Sword_Attack', 'Spell_Simple_Shoot']) assert.ok(!loops.has(c), c + ' is a one-shot');

// procedural fallback stays in place if the bank fails to load
assert.ok(/if \(ANIM\.bank\) \{ updatePlayerAnim/.test(game), 'player falls back to the procedural pose without the bank');
assert.ok(/if \(!ANIM\.bank \|\| !poseAnimAt\(/.test(game), 'wardrobe preview falls back to idlePose without the bank');

const bankPath = path.join(root, 'assets/anim/anim.json');
if (fs.existsSync(bankPath)) {
  const bank = JSON.parse(fs.readFileSync(bankPath, 'utf8'));
  assert.strictEqual(bank.joints.length, 65, 'bank lists the 65 rig joints');
  for (const j of ['root', 'pelvis', 'spine_02', 'Head', 'upperarm_r', 'hand_r', 'thigh_l', 'calf_r']) assert.ok(bank.joints.indexOf(j) >= 0, 'joint ' + j + ' present');
  assert.strictEqual(bank.hipRest.length, 3, 'pelvis rest position recorded for hip scaling');
  assert.ok(bank.hipRest[2] > 0.5, 'hip rest is in the rig Z-up space');
  for (const c of baked) {
    const clip = bank.clips[c];
    assert.ok(clip, 'bank has clip ' + c);
    assert.ok(clip.dur > 0.2 && clip.dur < 4, c + ' duration ' + clip.dur + ' s is sane');
    assert.strictEqual(Object.keys(clip.rot).length, 65, c + ' has a rotation track for every joint');
    for (const k of Object.keys(clip.rot)) {
      const tr = clip.rot[k];
      assert.strictEqual(tr[1].length % 4, 0, c + ' joint ' + k + ' quats are packed x4');
      if (tr[0].length) assert.strictEqual(tr[0].length * 4, tr[1].length, c + ' joint ' + k + ' times match keys');
      else assert.strictEqual(tr[1].length, 4, c + ' constant joint ' + k + ' holds one quat');
    }
    assert.ok(clip.hip && clip.hip[1].length >= 3 && clip.hip[1].length % 3 === 0, c + ' has a pelvis translation track');
    assert.strictEqual(bank.loops[c], loops.has(c), c + ' loop flag matches ANIM_LOOPS');
  }
  console.log('PASS: anim — ' + baked.size + ' clips, ' + bank.joints.length + ' joints, loop flags + fallback checked');
} else {
  console.log('PASS: anim — clip lists + fallback checked (bank not built; run python3 extract-more.py anims)');
}
