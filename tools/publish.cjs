/*
 * Publish the playable game to GitHub Pages.
 *
 *   node tools/publish.cjs            # build dist/ and push it to gh-pages
 *   node tools/publish.cjs --dry      # only build + verify dist/
 *
 * The source branch (main) keeps its git-ignored assets out of git; this tool
 * copies the runtime files that exist on disk right now — index.html, src/,
 * vendor/playcanvas.js and the built assets/ — into dist/, checks that every
 * model the renderer, characters and animation bank expect is present, and
 * force-pushes dist/ as the single commit of the gh-pages branch. GitHub Pages
 * serves that branch at https://solormenezes.github.io/the-roads-of-vaelwyn/.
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

function fail(msg) { console.error('publish: ' + msg); process.exit(1); }

function copyDir(rel, filter) {
  const from = path.join(ROOT, rel);
  if (!fs.existsSync(from)) fail('missing ' + rel + ' — build the assets first (see README)');
  const walk = (src, dst) => {
    fs.mkdirSync(dst, { recursive: true });
    for (const e of fs.readdirSync(src, { withFileTypes: true })) {
      if (e.name === '.DS_Store') continue;
      const s = path.join(src, e.name), d = path.join(dst, e.name);
      if (e.isDirectory()) walk(s, d);
      else if (!filter || filter(e.name, s)) fs.copyFileSync(s, d);
    }
  };
  walk(from, path.join(DIST, rel));
}

// ---- 1. gather runtime files
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });
fs.copyFileSync(path.join(ROOT, 'index.html'), path.join(DIST, 'index.html'));
fs.writeFileSync(path.join(DIST, '.nojekyll'), '');
fs.mkdirSync(path.join(DIST, 'vendor'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'vendor/playcanvas.js'), path.join(DIST, 'vendor/playcanvas.js'));
copyDir('src', (name) => name.endsWith('.js'));
// world models + cobblestone live at the top of assets/ (the .txt licence records are local only)
fs.mkdirSync(path.join(DIST, 'assets'), { recursive: true });
for (const f of fs.readdirSync(path.join(ROOT, 'assets'))) {
  if (f.endsWith('.glb') || f.endsWith('.png')) fs.copyFileSync(path.join(ROOT, 'assets', f), path.join(DIST, 'assets', f));
}
copyDir('assets/chars');
copyDir('assets/weapons');
copyDir('assets/audio');
copyDir('assets/anim');

// ---- 2. verify everything the runtime asks for is in dist/
const renderer = fs.readFileSync(path.join(ROOT, 'src/renderer.js'), 'utf8');
const list = renderer.match(/const ASSETS = \[([\s\S]*?)\];/);
if (!list) fail('could not read ASSETS from src/renderer.js');
const names = (list[1].match(/'([^']+)'/g) || []).map((s) => s.slice(1, -1));
const missing = names.filter((n) => !fs.existsSync(path.join(DIST, 'assets', n + '.glb')));
if (missing.length) fail('missing world models: ' + missing.join(', '));
for (const g of ['male', 'female']) for (const o of ['peasant', 'ranger']) {
  if (!fs.existsSync(path.join(DIST, 'assets/chars', g + '_' + o + '.glb'))) fail('missing character ' + g + '_' + o + '.glb (python3 extract-more.py chars)');
}
const prog = fs.readFileSync(path.join(ROOT, 'src/progression.js'), 'utf8');
const fitBlock = prog.slice(prog.indexOf('const WEAPON_FIT'), prog.indexOf('function weaponCategory'));
const weaponIds = [...fitBlock.matchAll(/^\s{4}([a-z]\w*):\s*\{ cat:/gm)].map((m) => m[1]);
const noW = weaponIds.filter((id) => !fs.existsSync(path.join(DIST, 'assets/weapons', id + '.glb')));
if (noW.length) fail('missing weapons: ' + noW.join(', '));
if (!fs.existsSync(path.join(DIST, 'assets/anim/anim.json'))) fail('missing assets/anim/anim.json (python3 extract-more.py anims)');
const audio = fs.readdirSync(path.join(DIST, 'assets/audio')).filter((f) => f.endsWith('.mp3'));
if (audio.length < 50) fail('too few audio clips in assets/audio (' + audio.length + ')');

// ---- 3. size report
let files = 0, bytes = 0;
(function count(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) count(p); else { files++; bytes += fs.statSync(p).size; }
  }
})(DIST);
console.log(`publish: dist/ has ${files} files, ${(bytes / 1048576).toFixed(1)} MB (${names.length} world models, ${weaponIds.length} weapons, ${audio.length} audio clips)`);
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
console.log('publish: pushed gh-pages. The site rebuilds at ' + URL + ' (give Pages a minute on the first deploy).');
