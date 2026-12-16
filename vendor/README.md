# Vendored runtime

`playcanvas.js` is the unmodified PlayCanvas Engine **2.24.4** release build
(`node_modules/playcanvas/build/playcanvas.js`), MIT licensed. It lives here so
the game runs from a plain static checkout (and from GitHub Pages) without
`npm install`; `package.json` keeps the same version for local `npm ci` work.
Update it by copying the new `node_modules/playcanvas/build/playcanvas.js` over
this file.
