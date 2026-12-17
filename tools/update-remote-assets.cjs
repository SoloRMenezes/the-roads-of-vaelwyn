// Refresh after publishing: git fetch origin gh-pages && node tools/update-remote-assets.cjs origin/gh-pages
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const ref = process.argv[2] || 'origin/gh-pages';
function listAssets(dir, prefix) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const name = prefix + '/' + entry.name;
    return entry.isDirectory() ? listAssets(path.join(dir, entry.name), name) : [name];
  });
}
if (ref.startsWith('-') && ref !== '--dist') throw new Error('Invalid Git ref');
const paths = (ref === '--dist' ? listAssets(path.join(root, 'dist/assets'), 'assets') :
  execFileSync('git', ['ls-tree', '-r', '--name-only', ref, '--', 'assets'], {
    cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024
  }).trim().split('\n').filter(Boolean)).sort();
if (!paths.length) throw new Error('No published assets found');
const manifest = path.join(root, 'remote-assets.json');
fs.writeFileSync(manifest + '.tmp', JSON.stringify(paths, null, 2) + '\n');
fs.renameSync(manifest + '.tmp', manifest);
console.log('Recorded ' + paths.length + ' published assets from ' + ref);
