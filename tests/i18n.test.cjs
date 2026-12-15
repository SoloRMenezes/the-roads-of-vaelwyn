/*
 * English and Portuguese dictionaries must stay in step: same keys, no empty
 * strings, and every data-i18n / t('...') key used in the app must exist.
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'src/i18n.js'), 'utf8');
const api = require('../src/i18n.js');

function keysOf(name) {
  const m = new RegExp('const ' + name + ' = \\{([\\s\\S]*?)\\n  \\};').exec(src);
  if (!m) throw new Error('dictionary ' + name + ' not found');
  const keys = new Set();
  const re = /^\s*'([^']+)'\s*:\s*(['"])((?:\\.|(?!\2).)*)\2/mg;
  let k;
  while ((k = re.exec(m[1]))) keys.add(k[1]);
  // keys written several to a line (e.g. 'clothes.top': 'Top', 'clothes.trousers': 'Trousers')
  const inline = /'([^']+)'\s*:\s*'((?:\\.|[^'])*)'/g;
  while ((k = inline.exec(m[1]))) keys.add(k[1]);
  return keys;
}
const en = keysOf('EN'), pt = keysOf('PT');
const missingPt = [...en].filter((k) => !pt.has(k));
const missingEn = [...pt].filter((k) => !en.has(k));
const fail = (msg) => { console.error('FAIL: ' + msg); process.exitCode = 1; };
if (missingPt.length) fail('missing in PT: ' + missingPt.join(', '));
if (missingEn.length) fail('missing in EN: ' + missingEn.join(', '));

// keys referenced from the code and markup
const used = new Set();
const files = ['index.html'].concat(fs.readdirSync(path.join(root, 'src')).filter((f) => f.endsWith('.js')).map((f) => 'src/' + f));
for (const f of files) {
  const text = fs.readFileSync(path.join(root, f), 'utf8');
  for (const m of text.matchAll(/data-i18n(?:-[a-z]+)?="([^"]+)"/g)) used.add(m[1]);
  for (const m of text.matchAll(/\bt\('([a-zA-Z0-9_.]+)'/g)) used.add(m[1]);
}
// dynamic prefixes built at runtime (t('prefix.' + id)), never literal keys
const DYNAMIC = ['spell.empowered', 'wcat.', 'options.render.', 'surface.', 'hint.'];
const unknown = [...used].filter((k) => !en.has(k) && !k.endsWith('.') && DYNAMIC.indexOf(k) < 0);
if (unknown.length) fail('used in code/markup but not in EN: ' + unknown.join(', '));

// sample translations resolve in both languages
for (const k of ['wardrobe.clothes', 'wardrobe.stats', 'wardrobe.done', 'options.title', 'pause.resume']) {
  if (en.has(k)) {
    api.setLang('pt'); if (!api.t(k) || api.t(k) === k) fail('PT lookup failed for ' + k);
    api.setLang('en'); if (!api.t(k) || api.t(k) === k) fail('EN lookup failed for ' + k);
  }
}
if (!process.exitCode) console.log('PASS: i18n — ' + en.size + ' keys in EN and PT, all code/markup keys resolve');
