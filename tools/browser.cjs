/*
 * Shared headless-Chrome launcher for the Vaelwyn browser tools.
 *
 * Uses the Mac's own GPU through ANGLE Metal by default: it is fast and
 * representative of the target M1 laptop, and recent Chrome builds otherwise
 * fall back to a very slow software GL path in headless mode. Set
 * VAELWYN_SOFTWARE_GL=1 to force SwiftShader (e.g. to test the software
 * fallback or on a machine without Metal).
 */
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function launchArgs(extra = []) {
  // --no-proxy-server: the Mac may advertise a PAC/WPAD script that makes
  // Chrome stall several seconds on new loopback connections.
  const base = process.env.VAELWYN_SOFTWARE_GL
    ? ['--enable-webgl', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-proxy-server']
    : ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-gpu', '--no-proxy-server'];
  return base.concat(extra);
}

function launch(chromium, extra = []) {
  return chromium.launch({ executablePath: CHROME, headless: true, args: launchArgs(extra) });
}

module.exports = { CHROME, launchArgs, launch };
