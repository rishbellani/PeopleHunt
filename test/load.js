'use strict';
// Real connections to a running server: several parties of bots that play, drop out and come back.
// Usage: node test/load.js [address] [parties] [players each] [seconds]
const assert = require('node:assert'), WebSocket = require('ws'), { move, dist, bearing } = require('../game');
const [URL_ = 'http://localhost:3000', P = 5, N = 12, SECS = 45] = process.argv.slice(2), C = { lat: 40.78, lng: -73.96 };
const st = { joined: 0, drops: 0, back: 0, claims: 0, finished: 0, errors: {}, slowest: 0 }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
class Bot {
  constructor(name) { this.name = name; this.at = move(C, Math.random() * 360, Math.random() * 120); }
  open(first) {
    return new Promise((done, bad) => {
      const w = (this.ws = new WebSocket(URL_.replace(/^http/, 'ws'))), t0 = Date.now(), timer = setTimeout(() => bad(new Error(this.name + ' got no answer')), 20000);
      w.on('error', bad); w.on('open', () => w.send(JSON.stringify(first || { t: 'resume', ...this.id })));
      w.on('message', (d) => {
        const m = JSON.parse(d);
        if (m.t === 'welcome') this.id = { token: m.token, pid: m.pid, secret: m.secret };
        if (m.t === 'state') { this.s = m; st.slowest = Math.max(st.slowest, this.live ? 0 : Date.now() - t0); this.live = true; clearTimeout(timer); done(this); }
        if (m.t === 'error') st.errors[m.text] = (st.errors[m.text] || 0) + 1;
        if (m.t === 'gone') bad(new Error(this.name + ': ' + m.text));
      });
    });
  }
  send(m) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  async step() {
    if (this.busy || !this.s) return;
    if (Math.random() < 0.02) { this.busy = true; st.drops++; this.ws.terminate(); this.live = false; await wait(1000 + Math.random() * 5000); await this.open(); st.back++; this.busy = false; return; }
    const { me, marks, phase } = this.s, prey = marks.filter((m) => m.team === 'runner' && m.kind !== 'mate').sort((a, b) => dist(this.at, a) - dist(this.at, b))[0];
    this.at = move(this.at, me.team === 'hunter' && prey ? bearing(this.at, prey) : Math.random() * 360, 5);
    this.send({ t: 'pos', lat: this.at.lat, lng: this.at.lng, acc: 5, battery: 80 });
    if (me.claim) this.send({ t: 'answer', yes: true });
    if (phase === 'seeking' && me.team === 'hunter' && prey?.pid && dist(this.at, prey) < 30 && Math.random() < 0.3) { st.claims++; this.send({ t: 'claim', pid: prey.pid }); }
  }
}
async function party(i) {
  const host = await new Bot(`H${i}`).open({ t: 'host', name: `H${i}` }), all = [host];
  await Promise.all(Array.from({ length: N - 1 }, async (_, k) => all.push(await new Bot(`B${i}-${k}`).open({ t: 'join', token: host.id.token, name: `B${i}-${k}` }))));
  st.joined += all.length;
  host.send({ t: 'point', which: 'center', at: C }); host.send({ t: 'set', settings: { mode: ['last', 'pack'][i % 2], headStart: 0, length: 5, reveal: 10, hunters: 3 } }); host.send({ t: 'start' });
  for (let s = 0; s < SECS; s++) { await Promise.all([wait(1000)]); for (const b of all) b.step().catch((e) => { st.errors[e.message] = (st.errors[e.message] || 0) + 1; b.failed = true; }); }
  await wait(7000);
  for (const b of all) { assert.ok(!b.failed && b.s.token === host.id.token, 'a bot lost its party'); assert.equal(b.s.players.length, all.length, 'a player went missing'); }
  if (host.s.phase === 'done') st.finished++;
  for (const b of all) { b.send({ t: 'leave' }); b.ws.close(); }
}
Promise.all(Array.from({ length: Number(P) }, (_, i) => party(i))).then(() => { console.log('LOAD PASS', JSON.stringify(st)); process.exit(0); }, (e) => { console.log('LOAD FAIL', e.message, JSON.stringify(st)); process.exit(1); });
