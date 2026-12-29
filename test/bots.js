'use strict';
// Plays whole games with bots on a fast clock and checks the rules hold every second.
// Usage: node test/bots.js [games]. Some bots close the app mid-game, as real players do.
const assert = require('node:assert');
const { Game, ABILITIES, dist, bearing, move } = require('../game');
const GAMES = Number(process.argv[2]) || 200, MODES = ['last', 'pack', 'pen', 'breakout'], C = { lat: 40.78, lng: -73.96 };
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const total = { games: 0, seconds: 0, catches: 0, reveals: 0, abilities: 0, away: 0, wins: {}, refused: 0 };

function play(seed) {
  const r = rng(seed), pick = (a) => a[Math.floor(r() * a.length)], clock = { t: 1.7e12 };
  const g = new Game({ now: () => clock.t, random: r, emit: (m) => { if (m.kind === 'reveal') total.reveals++; } });
  // Rule refusals are normal ("You are too far away"); anything else is a bug.
  const attempt = (f) => { try { f(); return true; } catch (e) { if (e.constructor !== Error) throw e; total.refused++; return false; } };
  const n = 2 + Math.floor(r() * 24), people = Array.from({ length: n }, (_, i) => g.addPlayer({ name: 'P' + i })), host = people[0];
  const mode = MODES[seed % 4];
  g.setPoint(host, 'center', C);
  if (r() < 0.4) g.setPoint(host, 'moveTo', move(C, r() * 360, 200));
  g.setPoint(host, 'pen', move(C, 90, 60)); g.setPoint(host, 'exit', move(C, 200, 150));
  g.setSettings(host, {
    mode, radius: pick([150, 300, 500]), shrinkTo: pick([25, 50, 100]), headStart: pick([0, 1]), length: pick([5, 10, 20]), reveal: pick([10, 30, 60, 180]),
    hunters: 1 + Math.floor(r() * Math.min(5, n - 1)), lastLive: pick([0, 0, 1, 2]), startPoints: pick([0, 4, 10]), dropEvery: pick([0, 2]), blur: pick(['off', 'choice', 'all']),
    twoWay: r() < 0.3, anon: r() < 0.3, trails: r() < 0.7, motion: r() < 0.7, fightBack: r() < 0.7, abilities: r() < 0.85, nearAlerts: r() < 0.7, zoneAlerts: r() < 0.7,
  });
  for (let i = 0; i < 3; i++) g.addZone(host, { kind: pick(['safe', 'off']), ...move(C, r() * 360, r() * 200), r: 25 });
  for (const p of people) { g.setLook(p, { blur: r() < 0.3 }); p.at = move(C, r() * 360, r() * 100); g.setPos(p, { ...p.at, acc: 5 }); }
  g.start(host);
  const limit = g.endsAt + 3000;
  while (g.playing) {
    clock.t += 1000; total.seconds++;
    assert.ok(clock.t < limit, `game ${seed} never ended`);
    for (const p of people) {
      if (p.awayUntil > clock.t) continue;
      if (r() < 0.002) { p.awayUntil = clock.t + 5000 + r() * 120e3; p.online = false; p.seen = clock.t; total.away++; continue; }
      p.online = true;
      if (!g.playing || !p.team) continue;
      const v = g.viewFor(p), foe = v.marks.filter((m) => m.kind !== 'mate' && m.team === 'runner').sort((a, b) => dist(p.at, a) - dist(p.at, b))[0];
      let dir = (p.dir = r() < 0.05 || p.dir === undefined ? r() * 360 : p.dir), a = g.area();
      if (p.team === 'hunter' && foe) dir = bearing(p.at, foe);
      else if (dist(p.at, a) > a.r * 0.9) dir = bearing(p.at, a);
      else if (p.team === 'runner' && g.exitOpen) dir = bearing(p.at, g.exit);
      else if (p.team === 'runner' && v.jailed && r() < 0.5) dir = bearing(p.at, g.pen);
      p.at = move(p.at, dir, p.team === 'hunter' ? 3 : 2);
      g.setPos(p, { ...move(p.at, r() * 360, r() * 6), acc: 3 + r() * 15, battery: 50 });
      if (v.me.canFree) attempt(() => g.free(p));
      if (v.me.claim) g.answerClaim(p, r() < 0.8);
      if (r() < 0.02) if (attempt(() => g.use(p, pick(Object.keys(ABILITIES).filter((k) => ABILITIES[k].team === p.team))))) total.abilities++;
      if (p.team === 'hunter' && g.phase === 'seeking') {
        const near = people.find((q) => q.team === 'runner' && q.status === 'in' && dist(p.at, q.at) < 8);
        if (near) attempt(() => g.claim(p, near.pid));
      }
    }
    if (g.playing && r() < 0.003) attempt(() => g.event(host, pick(['reveal', 'floodlight', 'drop', 'prize', 'addtime'])));
    if (r() < 0.0005 && g.playing) { const p = pick(people); if (p !== host) { g.removePlayer(p.pid); people.splice(people.indexOf(p), 1); } }
    g.tick();
    check(g, seed, clock.t);
    if (g.endsAt + 3000 > limit) break; // "Add 5 minutes" moved the end; finish the rest below.
  }
  while (g.playing) { clock.t += 1000; g.tick(); check(g, seed, clock.t); assert.ok(clock.t < g.endsAt + 3000, `game ${seed} never ended`); }
  assert.ok(g.result && g.result.table.length, `game ${seed} has no result`);
  for (const p of g.players.values()) { assert.equal(p.pos, null); assert.equal(p.history.length, 0); }
  total.games++; total.catches += g.result.table.reduce((s, p) => s + p.catches, 0);
  const k = `${mode}: ${g.result.winner || 'nobody'}`; total.wins[k] = (total.wins[k] || 0) + 1;
  g.backToLobby(g.players.get(g.hostPid)); assert.equal(g.phase, 'lobby');
}
function check(g, seed, t) {
  if (!g.playing) return;
  assert.ok(g.players.has(g.hostPid), `game ${seed} lost its host`);
  for (const me of g.players.values()) {
    const v = g.viewFor(me), text = JSON.stringify(v);
    assert.ok(!text.includes(me.secret), 'secret leaked');
    assert.ok(me.points >= 0, 'negative points');
    if (!me.team) continue;
    for (const p of g.players.values()) {
      if (p === me || p.team === me.team || !p.pos || p.status !== 'in') continue;
      const allowed = (p.team === 'runner' && g.liveReason(p, t)) || (me.shadow?.pid === p.pid && me.shadow.until > t) || (p.team === 'hunter' && me.lookoutUntil > t);
      const pinged = p.lastPing && p.lastPing.lat === p.pos.lat;
      if (!allowed && !pinged) assert.ok(!text.includes(`"lat":${p.pos.lat},"lng":${p.pos.lng}`), `game ${seed}: ${me.name} was sent ${p.name}'s hidden position`);
      if (g.usesBlur(p)) assert.ok(!text.includes(`"lat":${p.pos.lat},"lng":${p.pos.lng}`), `game ${seed}: exact spot sent for a blurred player`);
      if (g.settings.anon && p.team === 'runner') assert.ok(!v.marks.some((m) => m.pid === p.pid), `game ${seed}: anonymous runner named`);
    }
  }
}
for (let i = 0; i < GAMES; i++) play((Number(process.argv[3]) || 0) + i);
console.log(JSON.stringify(total, null, 1));
