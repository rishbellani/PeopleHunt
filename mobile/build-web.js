'use strict';
// Copies the web app into mobile/www and adds the phone-only code.
// PEOPLEHUNT_SERVER (or server.txt) is the address of the party server, e.g. https://peoplehunt.example.com
const fs = require('fs'), path = require('path'), esbuild = require('esbuild');
const pub = path.join(__dirname, '../public'), www = path.join(__dirname, 'www'), file = path.join(__dirname, 'server.txt');
const server = (process.env.PEOPLEHUNT_SERVER || (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '')).trim().replace(/\/+$/, '');
if (server && !/^https:\/\/[\w.-]+(:\d+)?$/.test(server)) { console.error('The server address must look like https://name.example.com'); process.exit(1); }
// Publik's app token is public by design. Without the file, the app is built with no publik sign-in. PUBLIK_OFF=1 does the same, for the tests with bots.
const tokenFile = path.join(__dirname, 'publik-app-token.txt'), token = fs.existsSync(tokenFile) && !process.env.PUBLIK_OFF ? fs.readFileSync(tokenFile, 'utf8').trim() : '';
fs.rmSync(www, { recursive: true, force: true });
fs.cpSync(pub, www, { recursive: true });
fs.rmSync(path.join(www, 'sw.js')); fs.rmSync(path.join(www, 'manifest.webmanifest'));
esbuild.buildSync({ entryPoints: [path.join(__dirname, 'src/native.js')], bundle: true, minify: true, format: 'iife', target: ['chrome80', 'safari15'], define: { __SERVER__: JSON.stringify(server), __PUBLIK_TOKEN__: JSON.stringify(token), __VERSION__: JSON.stringify(require('./package.json').version) }, outfile: path.join(www, 'native.js') });
const csp = "default-src 'self'; img-src 'self' data: https://tile.openstreetmap.org https://*.tile.opentopomap.org; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self' https: wss:; frame-src https://publikhq.com; base-uri 'none'; form-action 'none'";
let html = fs.readFileSync(path.join(www, 'index.html'), 'utf8');
html = html.replace(/<link rel="manifest"[^>]*>\n/, '').replace('<title>', `<meta http-equiv="Content-Security-Policy" content="${csp}">\n<meta name="referrer" content="strict-origin-when-cross-origin">\n<title>`)
  .replace('<script src="/app.js">', '<script src="/native.js"></script>\n<script src="/app.js">');
fs.writeFileSync(path.join(www, 'index.html'), html);
console.log(token ? 'Publik sign-in: on' : 'Publik sign-in: off (no publik-app-token.txt)');
console.log(server ? `Party server: ${server}` : 'No party server set: the app will ask for its address.');
