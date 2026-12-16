/*
 * Tiny loopback static server for the Vaelwyn preview and browser tests.
 *
 *   node tools/serve.cjs [port] [root]
 *
 * Unlike `python3 -m http.server` it speaks HTTP/1.1 with keep-alive, honours
 * Range requests and has a large connection backlog, so Chrome's burst of
 * script/asset requests never gets dropped (dropped SYNs caused multi-second
 * stalls and occasional missing scripts).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const port = Number(process.argv[2]) || 8811;
const root = path.resolve(process.argv[3] || path.join(__dirname, '..'));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
  '.wav': 'audio/wav', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8'
};
const BLOCKED = new Set(['.zip', '.rar', '.7z', '.env']);

// On a busy or nearly full disk the first read of a large GLB can fail with
// ETIMEDOUT/EAGAIN. Retrying once or twice turns that into a short delay
// instead of a response that never ends (which stalled page loads).
function readFileRetry(file, attempts, cb) {
  let n = 0;
  const go = () => {
    fs.readFile(file, (err, buf) => {
      if (!err) return cb(null, buf);
      n++;
      if (n < attempts) return setTimeout(go, 250 * n);
      cb(err);
    });
  };
  go();
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  let urlPath;
  try { urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch (e) { res.writeHead(400); return res.end(); }
  if (urlPath.endsWith('/')) urlPath += 'index.html';
  const file = path.resolve(root, '.' + urlPath);
  if (!file.startsWith(root + path.sep) || urlPath.split('/').some((seg) => seg.startsWith('.')) || BLOCKED.has(path.extname(file).toLowerCase())) {
    res.writeHead(404); return res.end('Not found');
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
    readFileRetry(file, 4, (rerr, buf) => {
      if (rerr) { try { res.writeHead(500); res.end('Read failed'); } catch (e) { /* ignore */ } return; }
      const size = buf.length;
      const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (m && (m[1] || m[2])) {
        let start, end;
        if (m[1] === '') { start = Math.max(0, size - Number(m[2])); end = size - 1; }
        else { start = Number(m[1]); end = m[2] ? Math.min(size - 1, Number(m[2])) : size - 1; }
        if (start > end || start >= size) { res.writeHead(416, { 'Content-Range': 'bytes */' + size }); return res.end(); }
        res.writeHead(206, { ...headers, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${size}` });
        return res.end(req.method === 'HEAD' ? undefined : buf.subarray(start, end + 1));
      }
      res.writeHead(200, { ...headers, 'Content-Length': size });
      res.end(req.method === 'HEAD' ? undefined : buf);
    });
  });
});
server.requestTimeout = 0;
server.keepAliveTimeout = 65000;
server.listen(port, '127.0.0.1', () => console.log(`Vaelwyn static server: http://127.0.0.1:${port}/  (root: ${root})`));
