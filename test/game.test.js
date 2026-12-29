'use strict';
const test = require('node:test'), assert = require('node:assert');
const { Game, dist, move } = require('../game');
const C = { lat: 40, lng: -75 };

function setup(settings = {}, runners = 2) {
  const c = { t: 1e12 }, notes = [];
  const g = new Game({ now: () => c.t, emit: (m, to) => notes.push({ ...m, to }) });
  const h = g.addPlayer({ name: 'Hana' });
  const rs = Array.from({ length: runners }, (_, i) => g.addPlayer({ name: 'R' + i }));
  g.setPoint(h, 'center', C);
  g.setSettings(h, { headStart: 0, dropEvery: 0, shrinkTo: 100, ...settings });
  g.setWant(h, h.pid, 'hunter'); rs.forEach((r) => g.setWant(h, r.pid, 'runner'));
  const at = (p, deg, m, acc = 5) => g.setPos(p, { ...move(C, deg, m), acc });
  const wait = (s, keep) => { for (let i = 0; i < s; i++) { c.t += 1000; keep?.(); g.tick(); } };
  const see = (me, p) => g.viewFor(me).marks.find((m) => m.pid === p.pid);
  return { g, c, h, rs, r: rs[0], at, wait, see, notes };
}

test('hunters never receive a runner position before a reveal', () => {
  const { g, h, r, at, wait, see } = setup({ reveal: 60 });
  g.start(h); at(h, 0, 0); at(r, 90, 300); wait(30, () => at(r, 90, 300));
  assert.equal(see(h, r), undefined);
  assert.ok(!JSON.stringify(g.viewFor(h)).includes(String(r.pos.lng)));
  wait(31, () => at(r, 90, 300));
  assert.equal(see(h, r).kind, 'ping'); assert.equal(r.points, 3); assert.ok(g.viewFor(r).me.lastPing);
});
test('lie low skips a reveal and a false trail moves it', () => {
  const { g, h, r, rs, at, wait, see } = setup({ reveal: 30, startPoints: 5 });
  g.start(h); at(r, 90, 100); at(rs[1], 0, 100); g.use(r, 'lielow'); g.use(rs[1], 'falsetrail');
  wait(31); assert.equal(see(h, r), undefined); assert.ok(dist(see(h, rs[1]), rs[1].pos) > 100);
  wait(31); assert.ok(dist(see(h, r), r.pos) < 1);
});
test('anonymous pings carry no identity', () => {
  const { g, h, r, at, wait } = setup({ reveal: 30, anon: true });
  g.start(h); at(r, 90, 100); wait(31);
  const m = g.viewFor(h).marks.find((x) => x.team === 'runner');
  assert.equal(m.pid, undefined); assert.equal(m.name, 'Runner');
});
test('blur shows a circle that contains the player but is not centred on them', () => {
  const { g, h, r, at, wait, see } = setup({ reveal: 30, blur: 'choice' });
  g.setLook(r, { blur: true }); g.start(h); at(r, 90, 100); wait(31);
  const m = see(h, r); assert.ok(m.r > 0 && dist(m, r.pos) <= m.r && dist(m, r.pos) > 20);
});
test('catching needs range, a confirmation, and no safe zone', () => {
  const { g, h, r, at, wait } = setup();
  g.addZone(h, { kind: 'safe', ...move(C, 0, 200), r: 30 });
  g.start(h); at(h, 0, 0); at(r, 0, 150); assert.throws(() => g.claim(h, r.pid), /too far/);
  at(h, 0, 195); at(r, 0, 200); g.tick(); assert.throws(() => g.claim(h, r.pid), /safe zone/);
  at(h, 90, 0); at(r, 90, 10); g.tick(); g.claim(h, r.pid);
  assert.equal(g.viewFor(r).me.claim.by, 'Hana'); g.answerClaim(r, false); assert.equal(r.status, 'in');
  g.claim(h, r.pid); wait(21); assert.equal(r.status, 'out'); assert.equal(h.catches, 1);
});
test('safe zone cover runs out after 90 seconds', () => {
  const { g, h, r, at, wait } = setup();
  g.addZone(h, { kind: 'safe', ...C, r: 30 }); g.start(h); at(r, 0, 0); at(h, 0, 5);
  wait(60); assert.ok(g.sheltered(r)); wait(40); assert.ok(!g.sheltered(r));
});
test('pack mode turns runners into hunters and ends when none are left', () => {
  const { g, h, rs } = setup({ mode: 'pack' });
  g.start(h); g.caught(rs[0], h); assert.equal(rs[0].team, 'hunter'); assert.equal(g.phase, 'seeking');
  g.caught(rs[1], rs[0]); assert.equal(g.result.winner, 'hunter'); assert.equal(rs[0].pos, null);
});
test('jail mode: a teammate at the jail frees everyone', () => {
  const { g, h, rs, at } = setup({ mode: 'pen' });
  assert.throws(() => g.start(h), /jail/); g.setPoint(h, 'pen', C); g.start(h);
  g.caught(rs[0], h); assert.equal(rs[0].status, 'jailed');
  at(rs[1], 0, 200); assert.throws(() => g.free(rs[1]), /Get to the jail/);
  at(rs[1], 0, 10); g.free(rs[1]); assert.equal(rs[0].status, 'in');
});
test('breakout: runners win by reaching the open exit', () => {
  const { g, h, rs, at, wait } = setup({ mode: 'breakout', length: 5 });
  g.setPoint(h, 'exit', move(C, 0, 100)); g.start(h); at(rs[0], 0, 100); at(rs[1], 180, 200);
  wait(10); assert.equal(rs[0].status, 'in'); wait(171); assert.equal(rs[0].status, 'escaped');
  wait(121); assert.equal(g.result.winner, 'runner');
});
test('out of bounds, floodlight and last runners are shown live', () => {
  const { g, h, r, rs, at, wait, see } = setup({ radius: 200, lastLive: 1 });
  g.start(h); at(r, 90, 300); at(rs[1], 0, 10); wait(12, () => at(r, 90, 300)); assert.equal(see(h, r).why, 'out');
  g.event(h, 'floodlight'); assert.equal(see(h, rs[1]).why, 'floodlight');
  wait(62); g.caught(r, h); assert.equal(see(h, rs[1]).why, 'last');
});
test('shaking off a hunter blocks their catch', () => {
  const { g, h, r, at } = setup({ startPoints: 5 });
  g.start(h); at(h, 0, 0); at(r, 0, 10); g.use(r, 'shakeoff'); assert.throws(() => g.claim(h, r.pid), /shaken off/);
});
test('shadow, lookout, scent and flare', () => {
  const { g, c, h, r, rs, at, see, notes } = setup({ startPoints: 10 });
  g.start(h); at(h, 0, 0); at(r, 90, 100); at(rs[1], 0, 300);
  g.use(h, 'scent'); assert.match(notes.at(-1).text, /100 m east/);
  g.use(h, 'shadow'); assert.equal(see(h, r).kind, 'live'); assert.equal(see(h, rs[1]), undefined);
  g.use(r, 'lookout'); assert.equal(see(r, h).kind, 'live');
  c.t += 31e3; assert.equal(see(h, r), undefined); assert.equal(see(r, h), undefined);
  g.use(h, 'flare'); assert.equal(see(h, r).kind, 'ping'); assert.throws(() => g.use(h, 'flare'), /points/);
});
test('the area moves and shrinks; zones, nearness and drops raise alerts', () => {
  const { g, c, h, r, at, notes, wait } = setup({ radius: 400, shrinkTo: 50, length: 10 });
  g.setPoint(h, 'moveTo', move(C, 90, 200)); g.addZone(h, { kind: 'safe', ...move(C, 90, 80), r: 30, name: 'Pond' });
  g.start(h); at(h, 0, 0); at(r, 90, 80); wait(1);
  assert.ok(notes.some((n) => n.text === 'R0 entered Pond.'));
  assert.ok(notes.some((n) => n.to === r.pid && /hunter is nearby/.test(n.text)));
  g.event(h, 'drop'); g.setPos(r, { lat: g.drops[0].lat, lng: g.drops[0].lng, acc: 5 }); wait(1); assert.equal(r.points, 5);
  c.t = g.startedAt + 300e3; const a = g.area(); assert.ok(Math.abs(a.r - 300) < 1 && Math.abs(dist(a, C) - 100) < 1);
});
test('trails, speed and direction', () => {
  const { g, h, r, at, wait, see } = setup({ reveal: 20 });
  g.start(h); let d = 0; wait(45, () => at(r, 90, (d += 2)));
  const m = see(h, r);
  assert.ok(Math.abs(m.motion.speed - 7.2) < 0.6 && Math.abs(m.motion.dir - 90) < 2); assert.equal(m.trail.length, 2);
});
test('only the host changes settings, bad input is contained, and the host can hand over', () => {
  const { g, h, r } = setup();
  assert.throws(() => g.setSettings(r, { radius: 100 }), /host/);
  g.setSettings(h, { radius: 1e9, mode: 'x', constructor: 1 });
  assert.equal(g.settings.radius, 5000); assert.equal(g.settings.mode, 'last');
  assert.throws(() => g.setPoint(h, 'center', { lat: 'a', lng: 0 }));
  g.start(h); assert.throws(() => g.addPlayer({ name: 'late' }), /already started/);
  g.removePlayer(h.pid); assert.equal(g.hostPid, r.pid); assert.equal(g.phase, 'done');
});
test('closing the app for a while keeps your place, and the founder gets hosting back', () => {
  const { g, c, h, r, rs, at, wait, see } = setup({ reveal: 60 });
  r.online = false; r.seen = c.t - 30e3; rs[1].online = false; rs[1].seen = c.t - 600e3;
  g.start(h); assert.equal(r.team, 'runner'); assert.equal(rs[1].team, null); assert.ok(g.players.has(rs[1].pid));
  at(r, 90, 100); wait(61); assert.equal(see(h, r).lost, true);
  r.online = true; h.online = false; g.passHost(); assert.notEqual(g.hostPid, h.pid); h.online = true; g.returned(h); assert.equal(g.hostPid, h.pid);
});
