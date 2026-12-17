/*
 * Publish the playable game to GitHub Pages.
 *
 *   node tools/publish.cjs            # build dist/ and push it to gh-pages
 *   node tools/publish.cjs --dry      # only build + verify dist/
 *
 * The source branch (main) keeps its git-ignored assets out of git; this tool
 * copies the runtime files that exist on disk right now — index.html, src/,
 * vendor/playcanvas.js and the built assets/ — into dist/, runs
 * tools/optimize-assets.py over dist/ (shared WebP textures instead of each
 * GLB embedding multi-megabyte PNGs, ~190 MB down to ~30 MB), checks that
 * every model the renderer, characters and animation bank expect is present
 * and that every external texture resolves, and force-pushes dist/ as the
 * single commit of the gh-pages branch. GitHub Pages serves that branch at
 * https://solormenezes.github.io/the-roads-of-vaelwyn/.
 *
 * `--dry` builds and checks dist/ without pushing; `--no-opt` skips the
 * texture pass (useful when debugging the optimizer).
 *
 * Run `python3 extract-more.py all` and `python3 extract-new.py` first if the
 * asset folders are missing.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const REMOTE = 'https://github.com/SoloRMenezes/the-roads-of-vaelwyn.git';
const URL = 'https://solormenezes.github.io/the-roads-of-vaelwyn/';
const dry = process.argv.includes('--dry');
const noOpt = process.argv.includes('--no-opt');

function fail(msg) { console.error('publish: ' + msg); process.exit(1); }

// Cold reads on a nearly full / slow volume can report a transient timeout
// (ETIMEDOUT / EAGAIN) on the first touch of a multi-megabyte file. Retrying
// with a short pause lets the page cache catch up instead of aborting the
// publish half-way through.
function pause(ms) { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch (e) { /* ignore */ } }
function retryIo(fn) {
  let last;
  for (let i = 0; i < 8; i++) {
    try { return fn(); } catch (e) {
      last = e;
      if (!['ETIMEDOUT', 'EAGAIN', 'EBUSY', 'EIO', 'EPIPE'].includes(e.code) && !/timed out/i.test(e.message || '')) throw e;
      pause(250 * (i + 1));
    }
  }
  throw last;
}
const copyFile = (src, dst) => retryIo(() => fs.copyFileSync(src, dst));
const readFile = (src, enc) => retryIo(() => fs.readFileSync(src, enc));

function copyDir(rel, filter) {
  const from = path.join(ROOT, rel);
  if (!fs.existsSync(from)) fail('missing ' + rel + ' — build the assets first (see README)');
  const walk = (src, dst) => {
    fs.mkdirSync(dst, { recursive: true });
    for (const e of fs.readdirSync(src, { withFileTypes: true })) {
      if (e.name === '.DS_Store') continue;
      const s = path.join(src, e.name), d = path.join(dst, e.name);
      if (e.isDirectory()) walk(s, d);
      else if (!filter || filter(e.name, s)) copyFile(s, d);
    }
  };
  walk(from, path.join(DIST, rel));
}

// ---- 1. gather runtime files
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
copyFile(path.join(ROOT, 'index.html'), path.join(DIST, 'index.html'));
fs.writeFileSync(path.join(DIST, '.nojekyll'), '');
fs.mkdirSync(path.join(DIST, 'vendor'), { recursive: true });
copyFile(path.join(ROOT, 'vendor/playcanvas.js'), path.join(DIST, 'vendor/playcanvas.js'));
copyDir('src', (name) => name.endsWith('.js'));
// world models + cobblestone live at the top of assets/ (the .txt licence records are local only)
fs.mkdirSync(path.join(DIST, 'assets'), { recursive: true });
for (const f of fs.readdirSync(path.join(ROOT, 'assets'))) {
  if (f.endsWith('.glb') || f.endsWith('.png')) copyFile(path.join(ROOT, 'assets', f), path.join(DIST, 'assets', f));
}
copyDir('assets/chars');
copyDir('assets/weapons');
copyDir('assets/audio');
copyDir('assets/anim');
// rigged NPCs, animals and monsters load on demand from assets/npc/<model>.{glb,json}
copyDir('assets/npc');
// spell particle sprites (CC0, tools/extract-vfx.py) load from assets/vfx/<key>.png
copyDir('assets/vfx', (name) => name.endsWith('.png'));

function measure(dir) {
  let files = 0, bytes = 0;
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else { files++; bytes += fs.statSync(p).size; }
    }
  })(dir);
  return { files, bytes };
}
const rawSize = measure(DIST);

// ---- 1b. slim the published assets (shared WebP textures, GLBs repointed)
if (!noOpt) {
  try {
    execFileSync('python3', [path.join(ROOT, 'tools/optimize-assets.py'), DIST], { stdio: 'inherit' });
  } catch (e) {
    fail('asset optimizer failed — dist/ was built unoptimized; is cwebp installed? (brew install webp)');
  }
}

// ---- 2. verify everything the runtime asks for is in dist/
const renderer = fs.readFileSync(path.join(ROOT, 'src/renderer.js'), 'utf8');
const list = renderer.match(/const ASSETS = \[([\s\S]*?)\];/);
if (!list) fail('could not read ASSETS from src/renderer.js');
const names = (list[1].match(/'([^']+)'/g) || []).map((s) => s.slice(1, -1));
const missing = names.filter((n) => !fs.existsSync(path.join(DIST, 'assets', n + '.glb')));
if (missing.length) fail('missing world models: ' + missing.join(', '));
for (const g of ['male', 'female']) {
  if (!fs.existsSync(path.join(DIST, 'assets/chars', g + '.glb'))) fail('missing character ' + g + '.glb (python3 extract-more.py chars)');
}
const prog = fs.readFileSync(path.join(ROOT, 'src/progression.js'), 'utf8');
const fitBlock = prog.slice(prog.indexOf('const WEAPON_FIT'), prog.indexOf('function weaponCategory'));
const weaponIds = [...fitBlock.matchAll(/^\s{4}([a-z]\w*):\s*\{ cat:/gm)].map((m) => m[1]);
const noW = weaponIds.filter((id) => !fs.existsSync(path.join(DIST, 'assets/weapons', id + '.glb')));
if (noW.length) fail('missing weapons: ' + noW.join(', '));
if (!fs.existsSync(path.join(DIST, 'assets/anim/anim.json'))) fail('missing assets/anim/anim.json (python3 extract-more.py anims)');
const npcModels = ['fairy', 'farmer', 'horse', 'hp_cow', 'hp_dog', 'hp_horse', 'hp_pig', 'hp_sheep', 'imp', 'knight', 'puglin', 'rooster', 'stag', 'sw_cow', 'sw_goat', 'sw_pig', 'sw_sheep', 'villager_woman', 'wolf_alpha', 'wolf_grey', 'wolf_pup', 'wolf_white'];
for (const m of npcModels) {
  if (!fs.existsSync(path.join(DIST, 'assets/npc', m + '.glb'))) fail('missing assets/npc/' + m + '.glb (python3 extract-npc.py)');
  if (!fs.existsSync(path.join(DIST, 'assets/npc', m + '.json'))) fail('missing assets/npc/' + m + '.json clip bank (python3 extract-npc.py)');
}
const audio = fs.readdirSync(path.join(DIST, 'assets/audio')).filter((f) => f.endsWith('.mp3'));
if (audio.length < 50) fail('too few audio clips in assets/audio (' + audio.length + ')');
const vfxSrc = fs.readFileSync(path.join(ROOT, 'src/vfx.js'), 'utf8');
const vfxBlock = vfxSrc.slice(vfxSrc.indexOf('const TEX_KEYS = ['), vfxSrc.indexOf('];', vfxSrc.indexOf('const TEX_KEYS = [')));
const vfxKeys = (vfxBlock.match(/'([^']+)'/g) || []).map((s) => s.slice(1, -1));
if (vfxKeys.length < 30) fail('could not read TEX_KEYS from src/vfx.js (' + vfxKeys.length + ')');
const vfxMissing = vfxKeys.filter((k) => !fs.existsSync(path.join(DIST, 'assets/vfx', k + '.png')));
if (vfxMissing.length) fail('missing spell particle sprites: ' + vfxMissing.join(', ') + ' (python3 tools/extract-vfx.py)');
if (!fs.existsSync(path.join(DIST, 'assets/cobblestone.webp')) && !fs.existsSync(path.join(DIST, 'assets/cobblestone.png'))) fail('missing assets/cobblestone.png');
// every GLB image must now be an external file that exists next to the GLB
let imgRefs = 0;
for (const sub of ['assets', 'assets/chars', 'assets/weapons', 'assets/npc']) {
  const dir = path.join(DIST, sub);
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.glb')) continue;
    const p = path.join(dir, f);
    const b = readFile(p);
    if (b.toString('ascii', 0, 4) !== 'glTF') fail(f + ' is not a GLB');
    const jlen = b.readUInt32LE(12);
    const doc = JSON.parse(b.toString('utf8', 20, 20 + jlen));
    for (const im of doc.images || []) {
      if (im.uri && im.bufferView === undefined) {
        imgRefs++;
        if (!fs.existsSync(path.resolve(dir, im.uri))) fail(f + ': missing texture ' + im.uri);
      }
    }
    for (const bv of doc.bufferViews || []) {
      if ((bv.byteOffset || 0) % 4) fail(f + ': misaligned bufferView');
    }
  }
}
if (!noOpt && imgRefs < 100) fail('optimizer did not externalize textures (found ' + imgRefs + ' image URIs)');

// ---- 3. size report
const { files, bytes } = measure(DIST);
console.log(`publish: dist/ has ${files} files, ${(bytes / 1048576).toFixed(1)} MB (${names.length} world models, ${weaponIds.length} weapons, ${audio.length} audio clips, ${vfxKeys.length} spell sprites, ${imgRefs} shared texture refs)`);
if (!noOpt) console.log(`publish: sized ${(rawSize.bytes / 1048576).toFixed(1)} MB -> ${(bytes / 1048576).toFixed(1)} MB after texture optimization`);
if (dry) { console.log('publish: dry run, nothing pushed'); process.exit(0); }

// ---- 4. push dist/ as the gh-pages branch
const git = (args, cwd) => execFileSync('git', args, { cwd: cwd || DIST, stdio: ['ignore', 'pipe', 'inherit'] });
git(['init', '-q', '-b', 'gh-pages']);
git(['config', 'user.name', 'Vaelwyn Publish']);
git(['config', 'user.email', 'publish@localhost']);
git(['add', '-A']);
const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
git(['commit', '-q', '-m', 'Publish The Roads of Vaelwyn (' + stamp + ' UTC)']);
git(['push', '-q', '--force', REMOTE, 'gh-pages:gh-pages']);
// Only advertise assets after the published branch has been pushed.
execFileSync(process.execPath, [path.join(ROOT, 'tools/update-remote-assets.cjs'), '--dist'], { stdio: 'inherit' });
console.log('publish: pushed gh-pages. The site rebuilds at ' + URL + ' (give Pages a minute on the first deploy).');
