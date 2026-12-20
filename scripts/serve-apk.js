// Serves the release APK on the home network, so the phone can install it from
// Chrome without a USB cable. Only the APK and a one-button page are served,
// never the rest of the folder. Stop it with Ctrl+C.
//
//   npm run serve-apk            (port 8000)
//   npm run serve-apk -- 8080    (another port)

/* global __dirname */
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const root = path.resolve(__dirname, '..');
const apk = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
const port = Number(process.argv[2]) || 8000;

if (!fs.existsSync(apk)) {
  console.error(`No APK at ${apk}\nBuild it first: .\\scripts\\build-android.ps1`);
  process.exit(1);
}

/** Newest modification time of the app's own code and config, to warn about a stale APK. */
function newestSourceTime() {
  let newest = 0;
  const visit = (p) => {
    const stat = fs.statSync(p);
    if (stat.isDirectory()) fs.readdirSync(p).forEach((name) => visit(path.join(p, name)));
    else newest = Math.max(newest, stat.mtimeMs);
  };
  ['src', 'App.tsx', 'app.config.js', 'package.json', 'plugins']
    .map((p) => path.join(root, p))
    .filter((p) => fs.existsSync(p))
    .forEach(visit);
  return newest;
}

/** Home-network IPv4 addresses, skipping loopback and virtual adapters (WSL, Hyper-V, VirtualBox, VPNs). */
function lanAddresses() {
  const virtual = /vethernet|virtualbox|vmware|wsl|hyper-v|loopback|tailscale|zerotier|vpn/i;
  const found = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (virtual.test(name)) continue;
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) found.push({ name, address: a.address });
    }
  }
  // Typical home routers hand out 192.168.x.x; list those first.
  return found.sort((a, b) => Number(b.address.startsWith('192.168.')) - Number(a.address.startsWith('192.168.')));
}

const stat = fs.statSync(apk);
const sizeMb = (stat.size / (1024 * 1024)).toFixed(1);
const builtAt = stat.mtime.toLocaleString();

const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Install Pantry</title>
<style>
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
         background: #14342B; color: #fff; font-family: system-ui, sans-serif; }
  main { padding: 24px; max-width: 420px; text-align: center; }
  h1 { font-size: 32px; margin: 0 0 8px; }
  p { color: #A9C2B8; line-height: 1.5; }
  a.btn { display: block; margin: 24px 0; padding: 18px; border-radius: 12px; background: #F2C230;
          color: #14342B; font-size: 18px; font-weight: 700; text-decoration: none; }
</style></head>
<body><main>
  <h1>Pantry</h1>
  <p>Built ${builtAt} · ${sizeMb} MB</p>
  <a class="btn" href="/pantry.apk">Download and install</a>
  <p>When the download finishes, tap it to install. The first time, Android asks to allow
  Chrome to install apps: allow it, then go back and tap Install. Your pantry data is kept.</p>
</main></body></html>`;

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/' || url === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(page);
  } else if (url === '/pantry.apk') {
    console.log(`${new Date().toLocaleTimeString()}  ${req.socket.remoteAddress} is downloading the APK`);
    res.writeHead(200, {
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Length': stat.size,
      'Content-Disposition': 'attachment; filename="pantry.apk"',
    });
    fs.createReadStream(apk).pipe(res);
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
});

server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${port} is busy. Try: npm run serve-apk -- 8080` : error.message);
  process.exit(1);
});

server.listen(port, '0.0.0.0', () => {
  const addresses = lanAddresses();
  if (!addresses.length) {
    console.error('No home-network address found. Is the PC connected to Wi-Fi or Ethernet?');
    process.exit(1);
  }
  const url = `http://${addresses[0].address}:${port}`;

  console.log(`\nPantry APK, built ${builtAt} (${sizeMb} MB)`);
  if (newestSourceTime() > stat.mtimeMs) {
    console.log('Note: the code changed after this APK was built. Rebuild to get the latest changes.');
  }
  console.log('\nOn the phone (same Wi-Fi), scan this or open the address in Chrome:\n');
  try {
    require('qrcode-terminal').generate(url, { small: true });
  } catch {
    // No QR library: the address below is enough.
  }
  console.log(`  ${url}\n`);
  if (addresses.length > 1) {
    console.log('If that does not open, try another address of this PC:');
    addresses.slice(1).forEach((a) => console.log(`  http://${a.address}:${port}   (${a.name})`));
    console.log('');
  }
  console.log('If Windows asks, allow Node.js on Private networks. Ctrl+C to stop.\n');
});
