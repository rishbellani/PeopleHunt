'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const { Game } = require('./game');

const PORT = process.env.PORT || 3000, PUB = path.join(__dirname, 'public');
const MAX_PARTIES = 500, IDLE_MS = 60 * 60e3, HOST_GONE_MS = 60e3;
const games = new Map(); // access token -> party. Every party is separate; nothing is written to disk.

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
  // The access link is in the address, so other sites (such as the map tiles) only ever get the origin.
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: https://tile.openstreetmap.org https://*.tile.opentopomap.org; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};
const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (p === '/api/pos' && req.method === 'POST') { readPos(req, res); return; }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  if (p === '/health') { res.writeHead(200).end('ok'); return; }
  if (p === '/' || /^\/j\/[\w-]+$/.test(p)) p = '/index.html';
  const file = path.join(PUB, path.normalize(p));
  if (p.includes('\0') || !file.startsWith(PUB + path.sep)) { res.writeHead(404).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found'); return; }
    res.writeHead(200, {
      ...HEADERS, 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': p.startsWith('/vendor/') ? 'public, max-age=604800' : 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
});

// Locked phones can't keep a socket open, so the phone app posts its position here and gets back any alerts it missed.
function readPos(req, res) {
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (d) => { body += d; if (body.length > 2048) req.destroy(); });
  req.on('end', () => {
    let m = null;
    try { m = JSON.parse(body); } catch { /* handled below */ }
    const g = m && games.get(String(m.token)), p = g && g.players.get(String(m.pid));
    if (!p || p.secret !== m.secret) { res.writeHead(403).end(); return; }
    const t = Date.now();
    if (t - (p.posted || 0) >= 1000) { p.posted = t; g.touched = t; p.seen = t; p.online = true; g.setPos(p, m); }
    const notes = (p.missed || []).filter((n) => t - n.at < 60e3); p.missed = [];
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ notes }));
  });
}

const wss = new WebSocketServer({ server, maxPayload: 4096 });
const send = (ws, m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };

let noteId = 0;
function newGame() {
  if (games.size >= MAX_PARTIES) throw new Error('The server is full right now. Try again in a few minutes.');
  const socks = new Map(); // player id -> socket
  const g = new Game({
    emit(text, to) {
      const msg = { ...text, id: ++noteId }, t = Date.now();
      for (const p of g.players.values()) {
        if (to !== 'all' && to !== p.pid && to !== p.team) continue;
        const ws = socks.get(p.pid);
        if (ws) send(ws, { t: 'note', ...msg });
        // A phone that is posting is locked and its socket may be stalled, so queue the alert too. The app skips repeats by id.
        if (!p.bot && msg.kind !== 'info' && (!ws || t - (p.posted || 0) < 15e3)) p.missed = [...(p.missed || []), { ...msg, at: t }].slice(-5);
      }
    },
  });
  g.socks = socks;
  games.set(g.token, g);
  return g;
}
const push = (g) => {
  for (const p of g.players.values()) { const ws = g.socks.get(p.pid); if (ws) send(ws, { t: 'state', ...g.viewFor(p) }); }
};
function attach(ws, g, p) {
  const old = g.socks.get(p.pid);
  if (old && old !== ws) { old.game = null; send(old, { t: 'gone', text: 'You opened this party somewhere else.' }); old.close(); }
  ws.game = g; ws.player = p; p.online = true; p.seen = Date.now(); g.socks.set(p.pid, ws);
  send(ws, { t: 'welcome', token: g.token, pid: p.pid, secret: p.secret });
}
function drop(g, pid, text) {
  const ws = g.socks.get(pid);
  g.socks.delete(pid); g.removePlayer(pid);
  if (ws) { ws.game = null; ws.player = null; if (text) send(ws, { t: 'gone', text }); }
  if (!g.hostPid) games.delete(g.token);
}
function enter(ws, m) {
  if (ws.game) return;
  let g, p;
  if (m.t === 'host') { g = newGame(); p = g.addPlayer({ name: m.name, icon: m.icon, color: m.color }); }
  else {
    g = games.get(String(m.token));
    if (!g) {
      if (++ws.misses > 8) return ws.close();
      return send(ws, { t: 'gone', text: 'That party doesn\u2019t exist any more. Ask the host for a new access link.' });
    }
    if (m.t === 'join') p = g.addPlayer({ name: m.name, icon: m.icon, color: m.color });
    else {
      p = g.players.get(String(m.pid));
      if (!p || p.secret !== m.secret) return send(ws, { t: 'gone', text: 'You\u2019re no longer in that party.' });
    }
  }
  attach(ws, g, p); g.touched = Date.now();
  if (m.t === 'resume') {
    g.returned(p);
    for (const n of (p.missed || []).slice(-2)) if (Date.now() - n.at < 120e3) send(ws, { t: 'note', ...n });
    p.missed = [];
  }
  push(g);
}

const actions = {
  set: (g, p, m) => g.setSettings(p, m.settings), point: (g, p, m) => g.setPoint(p, m.which, m.at),
  zone: (g, p, m) => g.addZone(p, m.zone || {}), unzone: (g, p, m) => g.removeZone(p, m.id),
  want: (g, p, m) => g.setWant(p, m.pid, m.want), look: (g, p, m) => g.setLook(p, m), bot: (g, p) => g.addBot(p),
  start: (g, p) => g.start(p), lobby: (g, p) => g.backToLobby(p), event: (g, p, m) => g.event(p, m.name, m.pid),
  use: (g, p, m) => g.use(p, m.name), claim: (g, p, m) => g.claim(p, m.pid), answer: (g, p, m) => g.answerClaim(p, m.yes === true),
  caught: (g, p) => g.caught(p, null), free: (g, p) => g.free(p),
  kick: (g, p, m) => { g.needHost(p); if (m.pid !== p.pid) drop(g, m.pid, 'The host removed you from the party.'); },
  leave: (g, p) => drop(g, p.pid),
};

wss.on('connection', (ws) => {
  ws.alive = true; ws.budget = 40; ws.misses = 0;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  ws.on('message', (raw) => {
    if (--ws.budget < 0) return;
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    try {
      if (m.t === 'host' || m.t === 'join' || m.t === 'resume') return enter(ws, m);
      const g = ws.game, p = ws.player;
      if (!g) return;
      g.touched = Date.now();
      if (m.t === 'pos') return g.setPos(p, m);
      if (!Object.hasOwn(actions, m.t)) return;
      actions[m.t](g, p, m);
      push(g);
    } catch (e) { send(ws, { t: 'error', text: e.message }); }
  });
  ws.on('close', () => {
    const g = ws.game, p = ws.player;
    if (!g || g.socks.get(p.pid) !== ws) return;
    g.socks.delete(p.pid); p.online = false; p.seen = Date.now(); push(g);
  });
});

setInterval(() => {
  const t = Date.now();
  for (const ws of wss.clients) ws.budget = Math.min(40, ws.budget + 15);
  for (const [token, g] of games) {
    try {
      if (!g.socks.size && t - g.touched > IDLE_MS) { games.delete(token); continue; }
      // A host who drops out hands over to someone still connected, so no party depends on one phone.
      for (const p of g.players.values()) if (!p.bot && p.online && !g.socks.has(p.pid) && t - p.seen > 30e3) p.online = false;
      const host = g.players.get(g.hostPid);
      if (g.socks.size && (!host || (!host.online && t - host.seen > HOST_GONE_MS))) g.passHost();
      g.tick(); push(g);
    } catch (e) { console.error('tick failed:', e); }
  }
}, 1000);
setInterval(() => {
  for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
}, 20e3);

server.listen(PORT, () => console.log(`Peoplehunt is running on http://localhost:${PORT}`));
