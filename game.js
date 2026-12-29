'use strict';
// Peoplehunt rules engine. No networking in here: the server feeds it positions
// and actions, and asks viewFor(player) what that player is allowed to see.
const crypto = require('crypto');

const LIMITS = {
  radius: [50, 5000], shrinkTo: [10, 100], headStart: [0, 20], length: [5, 180],
  reveal: [10, 1800], hunters: [1, 20], lastLive: [0, 5], startPoints: [0, 10],
  dropEvery: [0, 30], nearDist: [20, 500],
};
const ENUMS = { mode: ['last', 'pack', 'pen', 'breakout'], blur: ['off', 'choice', 'all'] };
const BOOLS = ['twoWay', 'anon', 'trails', 'motion', 'fightBack', 'abilities', 'nearAlerts', 'zoneAlerts'];
const DEFAULTS = {
  mode: 'last', radius: 400, shrinkTo: 40, headStart: 3, length: 30, reveal: 180, hunters: 1,
  lastLive: 0, startPoints: 2, dropEvery: 5, nearDist: 100, blur: 'choice',
  twoWay: false, anon: false, trails: true, motion: true, fightBack: true,
  abilities: true, nearAlerts: true, zoneAlerts: true,
};
const ABILITIES = {
  lielow: { team: 'runner', cost: 3 }, falsetrail: { team: 'runner', cost: 2 },
  lookout: { team: 'runner', cost: 3 }, shakeoff: { team: 'runner', cost: 3 },
  scent: { team: 'hunter', cost: 2 }, flare: { team: 'hunter', cost: 4 },
  shadow: { team: 'hunter', cost: 4 },
};
const COLORS = ['#7a1fa2', '#0b6e4f', '#0b5fa5', '#c2185b', '#a34700', '#00727a', '#4a4e57', '#6b5b00'];
const ICONS = ['triangle', 'ring', 'diamond', 'cross', 'star', 'bolt', 'leaf', 'wave'];
const MAX_PLAYERS = 60, MAX_ZONES = 12;
const CATCH_M = 40, SHAKE_M = 40, DROP_M = 25, EXIT_M = 25, BLUR_M = 90, SHELTER_MS = 90e3, STALE_MS = 60e3;
const AWAY_MS = 120e3, LOST_MS = 45e3;

const id = (n = 6) => crypto.randomBytes(n).toString('base64url');
const rad = (d) => (d * Math.PI) / 180;
function dist(a, b) {
  const x = rad(b.lng - a.lng) * Math.cos(rad((a.lat + b.lat) / 2)), y = rad(b.lat - a.lat);
  return Math.hypot(x, y) * 6371000;
}
function bearing(a, b) {
  const x = rad(b.lng - a.lng) * Math.cos(rad((a.lat + b.lat) / 2)), y = rad(b.lat - a.lat);
  return (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;
}
function move(p, deg, m) {
  return {
    lat: p.lat + (m * Math.cos(rad(deg))) / 111195,
    lng: p.lng + (m * Math.sin(rad(deg))) / (111195 * Math.cos(rad(p.lat))),
  };
}
const validPt = (p) => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 85 && Math.abs(p.lng) <= 180;
const cleanText = (s, max) => String(s ?? '').replace(/\p{C}/gu, '').replace(/\s+/g, ' ').trim().slice(0, max);
const fail = (msg) => { throw new Error(msg); };

class Game {
  constructor({ now = Date.now, random = Math.random, emit = () => {} } = {}) {
    this.now = now; this.random = random; this.emit = emit;
    this.token = id(12);
    this.players = new Map();
    this.settings = { ...DEFAULTS };
    this.center = null; this.moveTo = null; this.exit = null; this.pen = null;
    this.zones = [];
    this.phase = 'lobby';
    this.hostPid = null;
    this.founder = null;
    this.result = null;
    this.touched = now();
    this.resetRound();
  }
  resetRound() {
    this.startedAt = this.seekAt = this.endsAt = this.nextReveal = this.nextDrop = 0;
    this.floodUntil = 0; this.prize = null; this.drops = []; this.claims = new Map(); this.exitOpen = false;
  }

  // ---- people ----
  addPlayer({ name, icon, color, bot = false }) {
    if (this.players.size >= MAX_PLAYERS) fail('This party is full.');
    if (this.playing) fail('This game has already started. Ask the host to let you in next round.');
    const n = this.players.size;
    const p = {
      pid: id(), secret: id(18), name: cleanText(name, 20) || 'Player ' + (n + 1),
      icon: ICONS.includes(icon) ? icon : ICONS[n % ICONS.length],
      color: COLORS.includes(color) ? color : COLORS[n % COLORS.length],
      bot, online: true, seen: this.now(), want: bot ? 'runner' : 'either', blur: false, battery: null, pos: null,
    };
    this.clearRound(p);
    this.players.set(p.pid, p);
    if (!this.hostPid && !bot) this.hostPid = p.pid;
    if (!bot) this.founder ||= p.pid;
    return p;
  }
  clearRound(p) {
    Object.assign(p, {
      team: null, status: 'in', points: 0, history: [], pings: [], lastPing: null, lieLow: false, decoy: false,
      lookoutUntil: 0, shadow: null, stunnedUntil: 0, inside: new Set(), outSince: 0, inSafe: false,
      shelterSince: 0, leftSafe: 0, near: 0, catches: 0, caughtAt: 0, startedAs: null, blurOff: null,
    });
  }
  removePlayer(pid) {
    const p = this.players.get(pid);
    if (!p) return;
    this.players.delete(pid);
    this.claims.delete(pid);
    if (this.prize === pid) this.prize = null;
    for (const q of this.players.values()) if (q.shadow?.pid === pid) q.shadow = null;
    if (this.hostPid === pid) this.passHost();
    if (this.playing) this.checkEnd();
  }
  passHost() {
    const people = [...this.players.values()].filter((p) => !p.bot);
    const next = people.find((p) => p.online) || people[0];
    this.hostPid = next ? next.pid : null;
    if (next) this.say(`${next.name} is now the host.`);
  }
  // Someone who comes back after closing the app gets the host role back if the party was theirs.
  returned(p) {
    if (p.pid !== this.founder || p.pid === this.hostPid) return;
    this.hostPid = p.pid; this.say(`${p.name} is back as host.`);
  }
  get playing() { return this.phase === 'hiding' || this.phase === 'seeking'; }
  team(t, active = true) { return [...this.players.values()].filter((p) => p.team === t && (!active || p.status === 'in')); }
  say(text, to = 'all', kind = 'info') { this.emit({ text, kind }, to); }

  // ---- lobby ----
  needHost(p) { if (p.pid !== this.hostPid) fail('Only the host can do that.'); }
  needLobby() { if (this.phase !== 'lobby') fail('You can only change that in the lobby.'); }
  setLook(p, m) {
    if (m.name !== undefined) p.name = cleanText(m.name, 20) || p.name;
    if (ICONS.includes(m.icon)) p.icon = m.icon;
    if (COLORS.includes(m.color)) p.color = m.color;
    if (typeof m.blur === 'boolean') p.blur = m.blur;
  }
  setWant(p, pid, want) {
    this.needLobby();
    if (pid !== p.pid) this.needHost(p);
    const q = this.players.get(pid);
    if (q && !q.bot && ['either', 'runner', 'hunter'].includes(want)) q.want = want;
  }
  setSettings(p, s) {
    this.needHost(p); this.needLobby();
    for (const [k, v] of Object.entries(s || {})) {
      if (Object.hasOwn(LIMITS, k) && Number.isFinite(v)) this.settings[k] = Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], v));
      else if (Object.hasOwn(ENUMS, k) && ENUMS[k].includes(v)) this.settings[k] = v;
      else if (BOOLS.includes(k) && typeof v === 'boolean') this.settings[k] = v;
    }
  }
  setPoint(p, which, pt) {
    this.needHost(p); this.needLobby();
    if (!['center', 'moveTo', 'exit', 'pen'].includes(which)) fail('Unknown map point.');
    if (pt !== null && !validPt(pt)) fail('That is not a valid place.');
    this[which] = pt && { lat: pt.lat, lng: pt.lng };
  }
  addZone(p, z) {
    this.needHost(p); this.needLobby();
    if (this.zones.length >= MAX_ZONES) fail(`You can have up to ${MAX_ZONES} extra zones.`);
    if (!validPt(z) || !['safe', 'off'].includes(z.kind)) fail('That zone is not valid.');
    const label = z.kind === 'safe' ? 'Safe zone' : 'Off-limits';
    this.zones.push({
      id: id(4), kind: z.kind, lat: z.lat, lng: z.lng, r: Math.min(1000, Math.max(10, Number(z.r) || 40)),
      color: COLORS.includes(z.color) ? z.color : z.kind === 'safe' ? COLORS[1] : COLORS[3],
      name: cleanText(z.name, 20) || `${label} ${this.zones.filter((q) => q.kind === z.kind).length + 1}`,
    });
  }
  removeZone(p, zid) { this.needHost(p); this.needLobby(); this.zones = this.zones.filter((z) => z.id !== zid); }
  addBot(p) {
    this.needHost(p); this.needLobby();
    if (!this.center) fail('Set the play area first.');
    const used = new Set([...this.players.values()].map((q) => q.name));
    const name = ['Bot Alder', 'Bot Birch', 'Bot Cedar', 'Bot Elm', 'Bot Hazel', 'Bot Rowan'].find((n) => !used.has(n));
    if (!name) fail('That is enough practice bots.');
    this.addPlayer({ name, bot: true });
  }

  start(p) {
    this.needHost(p); this.needLobby();
    const s = this.settings, all = [...this.players.values()].filter((q) => q.online || this.now() - q.seen < AWAY_MS);
    if (!this.center) fail('Set the play area on the map first.');
    if (all.length < 2) fail('You need at least two players. Share the access link, or add a practice bot.');
    if (s.mode === 'pen' && !this.pen) fail('Jail mode needs a jail on the map.');
    if (s.mode === 'breakout' && !this.exit) fail('Breakout mode needs an exit on the map.');
    const hunters = all.filter((q) => q.want === 'hunter');
    const either = all.filter((q) => q.want === 'either');
    for (let i = either.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [either[i], either[j]] = [either[j], either[i]];
    }
    const target = Math.min(s.hunters, all.length - 1);
    while (hunters.length < target && either.length) hunters.push(either.pop());
    if (!hunters.length) fail('Someone has to be a hunter. Change a role in the player list.');
    if (hunters.length === all.length) fail('Someone has to be a runner. Change a role in the player list.');
    this.resetRound();
    const t = this.now();
    // People who left their phone a while ago sit this round out, but keep their place in the party.
    for (const q of this.players.values()) this.clearRound(q);
    for (const q of all) {
      q.team = q.startedAs = hunters.includes(q) ? 'hunter' : 'runner';
      q.points = s.startPoints;
      if (q.bot) q.pos = { ...move(this.center, this.random() * 360, this.random() * s.radius * 0.6), acc: 5, at: t };
    }
    this.phase = 'hiding'; this.result = null;
    this.startedAt = t; this.seekAt = t + s.headStart * 60e3; this.endsAt = this.seekAt + s.length * 60e3;
    this.nextReveal = this.seekAt + s.reveal * 1000;
    this.nextDrop = s.abilities && s.dropEvery ? this.seekAt + s.dropEvery * 60e3 : 0;
    this.say('The game is on. Runners, get going!', 'runner', 'big');
    if (s.headStart) this.say('The game is on. Hunters, wait for the head start to end.', 'hunter', 'big');
    this.tick();
  }
  backToLobby(p) {
    this.needHost(p);
    if (this.phase !== 'done') fail('The game is still running.');
    this.phase = 'lobby'; this.result = null; this.resetRound();
    for (const q of this.players.values()) this.clearRound(q);
  }

  // ---- the play area over time ----
  area(t = this.now()) {
    if (!this.center) return null;
    const s = this.settings;
    const f = this.playing ? Math.min(1, Math.max(0, (t - this.seekAt) / (this.endsAt - this.seekAt))) : 0;
    const to = this.moveTo || this.center;
    return {
      lat: this.center.lat + (to.lat - this.center.lat) * f, lng: this.center.lng + (to.lng - this.center.lng) * f,
      r: s.radius * (1 - f * (1 - s.shrinkTo / 100)),
    };
  }

  // ---- positions ----
  setPos(p, m) {
    if (!validPt(m) || this.phase === 'done') return;
    const t = this.now();
    p.pos = { lat: m.lat, lng: m.lng, acc: Math.min(500, Math.max(1, Number(m.acc) || 30)), at: t };
    p.seen = t;
    if (Number.isFinite(m.battery) && m.battery >= 0 && m.battery <= 100) p.battery = Math.round(m.battery);
    if (this.playing && (!p.history.length || t - p.history.at(-1).at >= 4000)) {
      p.history.push({ lat: m.lat, lng: m.lng, at: t });
      if (p.history.length > 400) p.history.shift();
    }
  }
  motion(p) {
    const h = p.history, a = h.at(-1);
    if (!a || this.now() - a.at > 30e3) return null;
    const b = h.findLast((q) => a.at - q.at >= 8000);
    if (!b || a.at - b.at > 60e3) return null;
    const v = dist(b, a) / ((a.at - b.at) / 1000);
    return v < 0.4 ? { speed: 0, dir: null } : { speed: Math.round(v * 36) / 10, dir: Math.round(bearing(b, a)) };
  }
  usesBlur(p) { return this.settings.blur === 'all' || (this.settings.blur === 'choice' && p.blur); }
  // One offset per player per round: fresh random offsets would average out to the true spot.
  shown(p, pt) {
    if (!this.usesBlur(p)) return { lat: pt.lat, lng: pt.lng, r: 0 };
    p.blurOff ||= { deg: this.random() * 360, m: (0.3 + 0.6 * this.random()) * BLUR_M };
    return { ...move(pt, p.blurOff.deg, p.blurOff.m), r: BLUR_M };
  }

  ping(p, force) {
    if (!p.pos) return;
    if (!force && p.lieLow) { p.lieLow = false; this.say('You lay low: that reveal skipped you.', p.pid); return; }
    let pt = p.pos, mo = this.motion(p);
    if (!force && p.decoy) {
      p.decoy = false;
      pt = move(p.pos, this.random() * 360, 120 + this.random() * 120);
      const a = this.area();
      if (dist(a, pt) > a.r) pt = move(a, bearing(a, pt), a.r * 0.9);
      if (mo?.dir != null) mo = { speed: mo.speed, dir: Math.floor(this.random() * 360) };
      this.say('Your false trail worked: they were shown the wrong place.', p.pid);
    }
    p.lastPing = { ...this.shown(p, pt), at: this.now(), motion: mo, lost: this.now() - p.pos.at > LOST_MS };
    p.pings.push({ lat: p.lastPing.lat, lng: p.lastPing.lng });
    if (p.pings.length > 50) p.pings.shift();
  }
  reveal(force = false) {
    const s = this.settings;
    for (const p of this.team('runner')) this.ping(p, force);
    if (s.twoWay) for (const p of this.team('hunter')) this.ping(p, true);
    if (!force) for (const p of this.players.values()) if (p.status === 'in' && p.team) p.points += 1;
    this.say(s.twoWay ? 'Reveal! Everyone\u2019s position was just shown.' : 'Reveal! Runner positions were just shown.', 'all', 'reveal');
  }

  // Why hunters can see this runner live, if they can.
  liveReason(p, t = this.now()) {
    if (this.phase !== 'seeking' || p.status !== 'in' || p.team !== 'runner' || !p.pos) return null;
    if (this.floodUntil > t) return 'floodlight';
    if (p.outSince && t - p.outSince > 10e3) return 'out';
    if (this.settings.lastLive && this.team('runner').length <= this.settings.lastLive) return 'last';
    return null;
  }
  sheltered(p, t = this.now()) { return p.inSafe && t - p.shelterSince < SHELTER_MS && this.floodUntil <= t; }

  // ---- catching ----
  claim(h, pid) {
    const t = this.now(), r = this.players.get(pid);
    if (this.phase !== 'seeking') fail('The hunt has not started yet.');
    if (h.team !== 'hunter' || h.status !== 'in') fail('Only hunters can catch.');
    if (h.stunnedUntil > t) fail('You were shaken off. Wait until you can hunt again.');
    if (!r || r.team !== 'runner' || r.status !== 'in') fail('That player is not in play.');
    if (!h.pos) fail('Turn on location to catch runners.');
    if (this.sheltered(r, t)) fail('They are in a safe zone.');
    if (r.pos && t - r.pos.at < STALE_MS) {
      const slack = Math.min(40, h.pos.acc) + Math.min(40, r.pos.acc);
      if (dist(h.pos, r.pos) > CATCH_M + slack) fail('You are too far away. Get close enough to tag them.');
    }
    if (r.bot) return this.caught(r, h);
    if (this.claims.has(pid)) fail('Someone already asked them to confirm.');
    this.claims.set(pid, { by: h.pid, until: t + 20e3 });
    this.say(`Asked ${r.name} to confirm the tag.`, h.pid);
  }
  answerClaim(r, yes) {
    const c = this.claims.get(r.pid);
    if (!c) return;
    this.claims.delete(r.pid);
    const h = this.players.get(c.by);
    if (yes) this.caught(r, h);
    else if (h) this.say(`${r.name} says you didn\u2019t tag them. Sort it out in person.`, h.pid);
  }
  caught(r, h) {
    if (!r || this.phase !== 'seeking' || r.team !== 'runner' || r.status !== 'in') return;
    this.claims.delete(r.pid);
    const mode = this.settings.mode;
    if (h) { h.catches += 1; h.points += 3 + (this.prize === r.pid ? 5 : 0); }
    if (this.prize === r.pid) this.prize = null;
    r.caughtAt = this.now(); r.lastPing = null; r.pings = [];
    for (const q of this.players.values()) if (q.shadow?.pid === r.pid) q.shadow = null;
    if (mode === 'pack') { r.team = 'hunter'; r.near = 0; } else r.status = mode === 'pen' ? 'jailed' : 'out';
    const after = mode === 'pack' ? ' They\u2019re a hunter now.' : mode === 'pen' ? ' Off to jail!' : '';
    this.say(`${r.name} was caught${h ? ' by ' + h.name : ''}.${after}`, 'all', 'big');
    this.checkEnd();
  }
  atPen(p) { return !!p.pos && !!this.pen && dist(p.pos, this.pen) < 30 + Math.min(20, p.pos.acc); }
  jailed() { return this.team('runner', false).filter((q) => q.status === 'jailed'); }
  free(p) {
    if (this.phase !== 'seeking' || this.settings.mode !== 'pen' || p.team !== 'runner' || p.status !== 'in') fail('You can\u2019t do that now.');
    if (!this.atPen(p)) fail('Get to the jail first.');
    const jailed = this.jailed();
    if (!jailed.length) fail('Nobody is in jail.');
    for (const q of jailed) { q.status = 'in'; q.caughtAt = 0; }
    p.points += 3;
    this.say(`${p.name} broke everyone out of jail!`, 'all', 'big');
  }

  // ---- abilities ----
  use(p, name) {
    const a = Object.hasOwn(ABILITIES, name) ? ABILITIES[name] : null, t = this.now();
    if (!a || !this.settings.abilities) fail('That ability is not available.');
    if (this.phase !== 'seeking') fail('Abilities unlock when the hunt starts.');
    if (p.team !== a.team || p.status !== 'in') fail('That ability is not yours to use.');
    if (name === 'shakeoff' && !this.settings.fightBack) fail('Fighting back is turned off.');
    if (p.points < a.cost) fail(`You need ${a.cost} points for that.`);
    const foes = this.team(a.team === 'runner' ? 'hunter' : 'runner').filter((q) => q.pos);
    const nearest = p.pos ? foes.map((q) => ({ q, d: dist(p.pos, q.pos) })).sort((x, y) => x.d - y.d)[0] : null;
    if (name === 'lielow') {
      if (p.lieLow) fail('You are already lying low.');
      p.lieLow = true; this.say('The next reveal will skip you.', p.pid);
    } else if (name === 'falsetrail') {
      if (p.decoy) fail('Your false trail is already set.');
      p.decoy = true; this.say('The next reveal will show you somewhere else.', p.pid);
    } else if (name === 'lookout') {
      p.lookoutUntil = t + 30e3; this.say('Hunters are on your map for 30 seconds.', p.pid);
    } else if (name === 'shakeoff') {
      if (!nearest || nearest.d > SHAKE_M + Math.min(20, p.pos.acc)) fail('No hunter is close enough to shake off.');
      nearest.q.stunnedUntil = t + 45e3; this.claims.delete(p.pid);
      this.say(`${p.name} shook you off. Stand still: no catching for 45 seconds.`, nearest.q.pid, 'big');
      this.say(`${nearest.q.name} can\u2019t catch anyone for 45 seconds. Run!`, p.pid, 'big');
    } else if (name === 'scent') {
      if (!nearest) fail('No runner to pick up right now.');
      const dirs = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
      const m = Math.max(25, Math.round(nearest.d / 25) * 25), dir = dirs[Math.round(bearing(p.pos, nearest.q.pos) / 45) % 8];
      this.say(`Nearest runner: about ${m} m ${dir} of you.`, p.pid, 'big');
    } else if (name === 'flare') {
      this.reveal(true);
    } else if (name === 'shadow') {
      if (!nearest) fail('No runner to follow right now.');
      p.shadow = { pid: nearest.q.pid, until: t + 30e3 };
      this.say('You can see the nearest runner live for 30 seconds.', p.pid);
      this.say('A hunter is shadowing you for 30 seconds.', nearest.q.pid, 'warn');
    }
    p.points -= a.cost;
  }

  // ---- host events ----
  event(p, name, pid) {
    this.needHost(p);
    if (!this.playing) fail('Start the game first.');
    if (name === 'end') return this.finish('ended');
    if (name === 'addtime') { this.endsAt += 5 * 60e3; return this.say('The host added 5 minutes.'); }
    if (this.phase !== 'seeking') fail('Wait for the head start to end.');
    if (name === 'reveal') return this.reveal(true);
    if (name === 'floodlight') {
      this.floodUntil = this.now() + 60e3;
      return this.say('Floodlight! All runners are live for 60 seconds, and safe zones are off.', 'all', 'big');
    }
    if (name === 'drop') return this.spawnDrop();
    if (name === 'prize') {
      const pool = this.team('runner');
      const q = pid ? pool.find((x) => x.pid === pid) : pool[Math.floor(this.random() * pool.length)];
      if (!q) fail('Pick a runner who is still in play.');
      this.prize = q.pid;
      return this.say(`${q.name} is the prize: catching them is worth 5 extra points.`, 'all', 'big');
    }
    fail('Unknown event.');
  }
  spawnDrop() {
    const a = this.area();
    let pt = a;
    for (let i = 0; i < 25; i++) {
      pt = move(a, this.random() * 360, Math.sqrt(this.random()) * a.r * 0.85);
      if (!this.zones.some((z) => z.kind === 'off' && dist(z, pt) < z.r + 10)) break;
    }
    this.drops.push({ id: id(4), lat: pt.lat, lng: pt.lng, points: 3 });
    if (this.drops.length > 5) this.drops.shift();
    this.say('A supply drop landed. First one there gets 3 points.');
  }

  // ---- clock ----
  tick() {
    const t = this.now(), s = this.settings;
    if (!this.playing) return;
    if (this.phase === 'hiding' && t >= this.seekAt) {
      this.phase = 'seeking';
      this.say('Head start over. The hunt is on!', 'all', 'big');
    }
    this.moveBots(t);
    const seeking = this.phase === 'seeking';
    if (seeking && s.mode === 'breakout' && !this.exitOpen && t >= this.seekAt + (this.endsAt - this.seekAt) * 0.6) {
      this.exitOpen = true; this.say('The exit is open. Runners, get out!', 'all', 'big');
    }
    for (const p of [...this.players.values()]) if (p.pos && p.status === 'in' && p.team) this.checkPlace(p, t, seeking);
    if (seeking && s.nearAlerts) this.checkNear(t);
    for (const [pid, c] of [...this.claims]) if (t >= c.until) this.caught(this.players.get(pid), this.players.get(c.by));
    if (this.playing && seeking && t >= this.nextReveal) { this.reveal(); this.nextReveal = t + s.reveal * 1000; }
    if (this.playing && this.nextDrop && t >= this.nextDrop) { this.spawnDrop(); this.nextDrop = t + s.dropEvery * 60e3; }
    this.checkEnd();
    if (this.playing && t >= this.endsAt) this.finish('time');
  }
  checkPlace(p, t, seeking) {
    const s = this.settings, area = this.area(t);
    let out = dist(area, p.pos) > area.r + Math.min(30, p.pos.acc), safe = false;
    for (const z of this.zones) {
      const d = dist(z, p.pos), was = p.inside.has(z.id), isIn = d < z.r + (was ? 10 : 0);
      if (isIn && z.kind === 'off') out = true;
      if (isIn && z.kind === 'safe') safe = true;
      if (isIn === was) continue;
      if (isIn) p.inside.add(z.id); else p.inside.delete(z.id);
      if (s.zoneAlerts && seeking) this.say(`${s.anon && p.team === 'runner' ? 'A runner' : p.name} ${isIn ? 'entered' : 'left'} ${z.name}.`);
    }
    if (out && !p.outSince) {
      p.outSince = t;
      this.say(p.team === 'runner' ? 'You\u2019re out of bounds. Get back within 10 seconds or hunters will see you live.' : 'You\u2019re out of bounds. Head back in.', p.pid, 'warn');
    } else if (!out && p.outSince) { p.outSince = 0; this.say('You\u2019re back in bounds.', p.pid); }
    // The 90 s of cover only refills after 30 s outside, so nobody can hop in and out for endless shelter.
    if (safe) { p.shelterSince ||= t; p.leftSafe = 0; }
    else if (p.shelterSince) { p.leftSafe ||= t; if (t - p.leftSafe > 30e3) p.shelterSince = 0; }
    p.inSafe = safe;
    if (!seeking) return;
    const i = this.drops.findIndex((d) => dist(d, p.pos) < DROP_M);
    if (i >= 0) { const [d] = this.drops.splice(i, 1); p.points += d.points; this.say(`${p.name} grabbed the supply drop.`); }
    if (p.team === 'runner' && this.exitOpen && dist(this.exit, p.pos) < EXIT_M) {
      p.status = 'escaped'; p.points += 5; this.claims.delete(p.pid);
      if (this.prize === p.pid) this.prize = null;
      this.say(`${p.name} got out!`, 'all', 'big');
    }
  }
  checkNear(t) {
    const near = this.settings.nearDist;
    const live = [...this.players.values()].filter((p) => p.pos && p.status === 'in' && t - p.pos.at < STALE_MS);
    for (const p of live) {
      const foe = p.team === 'runner' ? 'hunter' : 'runner';
      const d = Math.min(Infinity, ...live.filter((q) => q.team === foe).map((q) => dist(p.pos, q.pos)));
      const lvl = d < near * 0.4 ? 2 : d < near ? 1 : 0;
      if (lvl > p.near) this.say(`A ${foe} is ${lvl === 2 ? 'very close!' : 'nearby.'}`, p.pid, 'warn');
      p.near = lvl;
    }
  }
  moveBots(t) {
    const a = this.area(t);
    for (const b of this.players.values()) {
      if (!b.bot || b.status !== 'in' || !b.pos) continue;
      if (b.dir === undefined || this.random() < 0.04) b.dir = this.random() * 360;
      if (dist(a, b.pos) > a.r * 0.85) b.dir = bearing(b.pos, a);
      this.setPos(b, { ...move(b.pos, b.dir, 1.3 * Math.min(5, (t - b.pos.at) / 1000)), acc: 5 });
    }
  }
  checkEnd() {
    if (!this.playing) return;
    if (!this.team('hunter', false).length) return this.finish('nohunters');
    if (!this.team('runner').length) this.finish('norunners');
  }
  finish(why) {
    const all = [...this.players.values()].filter((p) => p.team);
    const began = all.filter((p) => p.startedAs === 'runner');
    const escaped = began.filter((p) => p.status === 'escaped').length;
    let winner = null;
    if (why !== 'ended') {
      if (this.settings.mode === 'breakout' && why !== 'nohunters') winner = escaped && escaped * 2 >= began.length ? 'runner' : 'hunter';
      else winner = why === 'norunners' ? 'hunter' : 'runner';
    }
    this.result = {
      winner, why,
      table: all.map((p) => ({
        name: p.name, icon: p.icon, color: p.color, startedAs: p.startedAs, points: p.points, catches: p.catches,
        status: p.caughtAt ? 'caught' : p.status, lasted: p.caughtAt ? Math.max(0, p.caughtAt - this.seekAt) : null,
      })).sort((x, y) => y.points - x.points),
    };
    this.phase = 'done';
    // Locations are only useful during a round, so they are wiped as soon as it ends.
    for (const p of this.players.values()) {
      Object.assign(p, { history: [], pings: [], lastPing: null, pos: null, near: 0, outSince: 0, shadow: null });
    }
    this.drops = []; this.claims.clear();
    this.say('Game over!', 'all', 'big');
  }

  // ---- what one player may see ----
  viewFor(me) {
    const t = this.now(), s = this.settings, playing = this.playing;
    const active = playing && me.team && (me.status === 'in' || me.status === 'jailed');
    const marks = [];
    for (const p of this.players.values()) {
      if (p === me) continue;
      const mate = this.phase === 'lobby' || (active && p.team === me.team);
      if (mate) {
        if (p.pos) marks.push({ pid: p.pid, name: p.name, icon: p.icon, color: p.color, team: p.team, kind: 'mate', ...this.livePoint(p, true) });
        continue;
      }
      if (!playing || p.status !== 'in') continue;
      const why = this.liveReason(p, t)
        || (me.shadow?.pid === p.pid && me.shadow.until > t ? 'shadow' : null)
        || (active && p.team === 'hunter' && me.lookoutUntil > t ? 'lookout' : null);
      const who = s.anon && p.team === 'runner'
        ? { name: 'Runner', icon: 'ring', color: '#26202e' }
        : { pid: p.pid, name: p.name, icon: p.icon, color: p.color };
      if (why && p.pos) marks.push({ ...who, team: p.team, kind: 'live', why, ...this.livePoint(p, false) });
      else if (p.lastPing) {
        marks.push({
          ...who, team: p.team, kind: 'ping', lat: p.lastPing.lat, lng: p.lastPing.lng, r: p.lastPing.r, at: p.lastPing.at, lost: p.lastPing.lost,
          motion: s.motion ? p.lastPing.motion : null, trail: s.trails ? p.pings.slice(-12).map((q) => [q.lat, q.lng]) : null,
        });
      }
    }
    const claim = this.claims.get(me.pid), jailed = playing ? this.jailed().length : 0;
    return {
      now: t, token: this.token, phase: this.phase, hostPid: this.hostPid, settings: s,
      center: this.center, moveTo: this.moveTo, exit: this.exit, pen: this.pen, zones: this.zones,
      area: this.area(t), startedAt: this.startedAt, seekAt: this.seekAt, endsAt: this.endsAt,
      nextReveal: this.nextReveal, floodUntil: this.floodUntil, exitOpen: this.exitOpen, prize: this.prize, drops: this.drops,
      jailed, runnersLeft: playing ? this.team('runner').length : 0,
      players: [...this.players.values()].map((p) => ({
        pid: p.pid, name: p.name, icon: p.icon, color: p.color, want: p.want, bot: p.bot, online: p.online,
        located: !!p.pos || p.bot, team: p.team, status: p.status, battery: p.battery,
      })),
      me: {
        pid: me.pid, team: me.team, status: me.status, points: me.points, blur: me.blur, near: me.near,
        lieLow: me.lieLow, decoy: me.decoy, lookoutUntil: me.lookoutUntil, shadowUntil: me.shadow?.until || 0,
        stunnedUntil: me.stunnedUntil, outSince: me.outSince, lastPing: me.lastPing,
        shelteredUntil: this.sheltered(me, t) ? me.shelterSince + SHELTER_MS : 0,
        claim: claim ? { by: this.players.get(claim.by)?.name || 'A hunter', until: claim.until } : null,
        canFree: jailed > 0 && me.team === 'runner' && me.status === 'in' && this.atPen(me),
      },
      marks, result: this.result,
    };
  }
  livePoint(p, mate) {
    const s = this.settings, pt = this.shown(p, p.pos);
    return {
      ...pt, at: p.pos.at, lost: this.now() - p.pos.at > LOST_MS, motion: s.motion && this.playing ? this.motion(p) : null, status: p.status,
      trail: s.trails && mate && !pt.r ? p.history.slice(-60).map((q) => [q.lat, q.lng]) : null,
    };
  }
}

module.exports = { Game, ABILITIES, COLORS, ICONS, LIMITS, dist, bearing, move };
