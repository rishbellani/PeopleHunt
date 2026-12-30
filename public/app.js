'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('ph.' + k)); } catch { return null; } },
  set(k, v) { try { v === null ? localStorage.removeItem('ph.' + k) : localStorage.setItem('ph.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

const COLORS = { Purple: '#7a1fa2', Green: '#0b6e4f', Blue: '#0b5fa5', Pink: '#c2185b', Rust: '#a34700', Teal: '#00727a', Grey: '#4a4e57', Olive: '#6b5b00' };
const ICONS = {
  triangle: '<path d="M12 4 21 20H3Z"/>', ring: '<circle cx="12" cy="12" r="7"/>', diamond: '<path d="M12 3 21 12 12 21 3 12Z"/>',
  cross: '<path d="M12 4V20M4 12H20"/>', star: '<path d="M12 3V21M4 7.5 20 16.5M20 7.5 4 16.5"/>', bolt: '<path d="M14 3 6 13H12L10 21 18 11H12Z"/>',
  leaf: '<path d="M5 19C4 9 10 4 20 4 20 14 15 20 5 19ZM5 19 13 11"/>', wave: '<path d="M3 9C6 5 9 5 12 9S18 13 21 9M3 17C6 13 9 13 12 17S18 21 21 17"/>',
};
const glyph = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${ICONS[n] || ICONS.ring}</svg>`;
const safeColor = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#4a4e57');
const chip = (p) => `<span class="chip" style="background:${safeColor(p.color)}">${glyph(p.icon)}</span>`;

const MODES = {
  last: ['Last one out', 'Caught runners are out. Outlast the hunters to win.'],
  pack: ['Growing pack', 'Every caught runner becomes a hunter.'],
  pen: ['Jailbreak', 'Caught runners wait in jail until a teammate reaches it.'],
  breakout: ['Breakout', 'An exit opens late in the game. Half the runners must reach it.'],
};
const ABILITIES = {
  lielow: ['runner', 3, 'Lie low', 'Skip the next reveal'], falsetrail: ['runner', 2, 'False trail', 'Next reveal shows the wrong place'],
  lookout: ['runner', 3, 'Lookout', 'See hunters for 30 seconds'], shakeoff: ['runner', 3, 'Shake off', 'Stop a close hunter for 45 seconds'],
  scent: ['hunter', 2, 'Pick up scent', 'Distance and direction to the nearest runner'], flare: ['hunter', 4, 'Flare', 'Reveal every runner now'],
  shadow: ['hunter', 4, 'Shadow', 'Follow the nearest runner for 30 seconds'],
};
const mins = (list) => list.map((n) => [n, n ? `${n} min` : 'None']);
const secs = (list) => list.map((n) => [n, n < 60 ? `${n} sec` : `${n / 60} min`]);
const SETTINGS = [
  ['The game', [
    ['mode', 'Game type', '', Object.entries(MODES).map(([k, v]) => [k, v[0]])],
    ['hunters', 'Hunters', 'Picked at random unless people choose', [1, 2, 3, 4, 5, 6, 8, 10].map((n) => [n, String(n)])],
    ['headStart', 'Head start', '', mins([0, 1, 2, 3, 5, 10, 15])],
    ['length', 'Game length', '', mins([5, 10, 15, 20, 30, 45, 60, 90, 120])],
  ]],
  ['Play area', [
    ['shrinkTo', 'Shrinks to', 'By the end of the game', [[100, 'Stays the same'], [75, '75%'], [50, '50%'], [40, '40%'], [25, '25%'], [10, '10%']]],
    ['zoneAlerts', 'Zone alerts', 'Tell everyone when a player enters or leaves a zone'],
  ]],
  ['What the map shows', [
    ['reveal', 'Reveal every', 'How often hunters see runners', secs([10, 30, 60, 120, 180, 300, 600, 900])],
    ['twoWay', 'Two-way reveals', 'Runners see hunters too'],
    ['anon', 'Anonymous reveals', 'Hide which runner is which'],
    ['trails', 'Trails', 'Show where players have been'],
    ['motion', 'Speed and direction', 'Show how fast and which way'],
    ['blur', 'Wide circles', 'Show an area instead of a spot', [['off', 'Off'], ['choice', 'Optional'], ['all', 'Everyone']]],
    ['lastLive', 'Show the last runners live', '', [[0, 'Never'], [1, 'Last 1'], [2, 'Last 2'], [3, 'Last 3']]],
  ]],
  ['Alerts and abilities', [
    ['nearAlerts', 'Nearby alerts', 'Warn players when the other team is close'],
    ['nearDist', 'Nearby means within', '', [50, 100, 150, 200, 300].map((n) => [n, `${n} m`])],
    ['abilities', 'Abilities', 'Earn points at each reveal, then spend them'],
    ['fightBack', 'Runners can fight back', 'Allows Shake off'],
    ['startPoints', 'Starting points', '', [0, 2, 4, 6, 10].map((n) => [n, String(n)])],
    ['dropEvery', 'Supply drops every', '', mins([0, 2, 5, 10, 15])],
  ]],
];

const NATIVE = window.PHNative || null;
// On the web the party server is simply this site. The phone app is told, or learns it from an access link.
let server = NATIVE ? NATIVE.server || store.get('server') || '' : location.origin;
function useServer(url) {
  if (!NATIVE || NATIVE.server) return !NATIVE || url === NATIVE.server;
  if (!/^https:\/\/[\w.-]+(:\d+)?$/.test(url)) return false;
  server = url; store.set('server', url); return true;
}
let S = null, session = store.get('session'), ws = null, offset = 0, retry = 0, retryTimer = 0, pendingJoin = null;
let look = store.get('look') || { name: '', icon: Object.keys(ICONS)[Math.floor(Math.random() * 8)], color: Object.values(COLORS)[Math.floor(Math.random() * 8)] };
// The web view can take a while to write its storage to disk, so the app also saves the party in the phone's own storage.
// Without that, a phone that closes the app early in a game would forget the party.
function keepSession(v) { if (v?.pid !== store.get('session')?.pid || !v) NATIVE?.saveSession(v); store.set('session', v); }
let invite = (location.pathname.match(/^\/j\/([\w-]+)$/) || [])[1] || null;
let here = null, geoId = null, battery = null, muted = !!store.get('muted'), tool = 'center', toolR = 50, toolColor = '#0b6e4f', audio = null, wake = null;
const now = () => Date.now() + offset;
const isHost = () => S && S.hostPid === S.me.pid;
const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// ---- connection ----
function send(m) { if (ws && ws.readyState === 1) { ws.send(JSON.stringify(m)); return true; } return false; }
function connect(first) {
  clearTimeout(retryTimer);
  if (ws && ws.readyState <= 1) { if (first && ws.readyState === 1) send(first); else if (first) pendingJoin = first; return; }
  pendingJoin = first || null;
  lastHeard = Date.now();
  const sock = ws = new WebSocket(server.replace(/^http/, 'ws'));
  sock.onopen = () => {
    if (sock !== ws) return;
    retry = 0; banner();
    if (pendingJoin) { send(pendingJoin); pendingJoin = null; } else if (session) send({ t: 'resume', ...session });
  };
  sock.onmessage = (e) => { lastHeard = Date.now(); if (sock === ws) receive(JSON.parse(e.data)); };
  sock.onclose = () => {
    if (sock !== ws) return;
    ws = null;
    if (!session && !pendingJoin) return;
    lostTimer ||= setTimeout(() => { if (session && !document.hidden) banner('Reconnecting\u2026'); }, 1500);
    const keep = pendingJoin;
    retryTimer = setTimeout(() => connect(keep), Math.min(8000, 700 * 2 ** retry++));
  };
}
// Phones cut the connection when the app is closed, often without telling the page, so an open-looking
// socket can be dead. The server speaks every second: silence means it's time for a new one.
let lastHeard = 0, lostTimer = 0, hiddenAt = 0;
function freshSocket() { const old = ws; ws = null; retry = 0; old?.close(); connect(pendingJoin); }
function checkSocket() {
  if (!session || document.hidden || !ws) return;
  if (Date.now() - lastHeard > (ws.readyState === 0 ? 15000 : 6000)) freshSocket();
}
function wentAway() { hiddenAt ||= Date.now(); }
function cameBack() {
  const away = hiddenAt ? Date.now() - hiddenAt : 0; hiddenAt = 0;
  if (session && (!ws || away > 1500)) freshSocket();
  if (!NATIVE && geoId !== null && away > 1500) { navigator.geolocation.clearWatch(geoId); geoId = null; startGps(); }
  if (!NATIVE && away > 20000 && S?.me.status === 'in' && (S.phase === 'hiding' || S.phase === 'seeking')) note('You\u2019re back. The browser can\u2019t share your location while it\u2019s closed.');
  NATIVE?.battery().then((b) => { battery = b; }).catch(() => {});
  keepAwake(); sendPos(); if (S) drawMe();
}
function receive(m) {
  if (m.t === 'welcome') {
    session = { token: m.token, pid: m.pid, secret: m.secret }; keepSession(session); invite = null;
    if (!NATIVE) history.replaceState(null, '', '/j/' + m.token); startGps();
  } else if (m.t === 'state') {
    offset = m.now - Date.now(); const was = S?.phase; S = m; render(was);
  } else if (m.t === 'note') heard(m);
  else if (m.t === 'error') note(m.text, 'error');
  else if (m.t === 'gone') { reset(); note(m.text, 'error'); }
}
function reset() {
  session = null; S = null; keepSession(null); invite = null; if (!NATIVE) history.replaceState(null, '', '/'); stopGps(); $('dlg').close(); banner();
  const old = ws; ws = null; old?.close(); showHome();
}

// ---- phone features ----
function banner(text = '') { clearTimeout(lostTimer); lostTimer = 0; gpsProblem = text.startsWith('Location') ? text : gpsProblem; const t = text || (session ? gpsProblem : ''); $('banner').hidden = !t; $('banner').textContent = t; }
let gpsProblem = '';
function onFix(lat, lng, acc) {
  const first = !here;
  here = { lat, lng, acc, at: Date.now() };
  if (gpsProblem) { gpsProblem = ''; banner(); }
  sendPos(); if (document.hidden) return;
  drawMe();
  if (first) { offerCenter(); lastFit = ''; if (S) draw(); }
}
function startGps() {
  if (NATIVE) {
    NATIVE.startGps(onFix, () => { stopGps(); banner('Location is blocked. Tap here to open settings and allow it.'); });
    NATIVE.battery().then((b) => { battery = b; }).catch(() => {});
    return;
  }
  if (geoId !== null) return;
  if (!navigator.geolocation) { banner('Location isn\u2019t available in this browser.'); return; }
  geoId = navigator.geolocation.watchPosition((p) => onFix(p.coords.latitude, p.coords.longitude, p.coords.accuracy), (e) => {
    if (e.code === 1) { stopGps(); banner('Location is blocked. Allow it for this site in your phone\u2019s settings, then reload.'); }
    else if (!here) banner('Location not found yet. Step outside or near a window.');
  }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
}
function stopGps() { NATIVE?.stopGps(); if (geoId !== null) navigator.geolocation.clearWatch(geoId); geoId = null; here = null; meLayer?.clearLayers(); }
let lastSent = 0;
function sendPos() {
  if (!here || Date.now() - lastSent < 1500 || Date.now() - here.at > 30000) return;
  const pos = { lat: here.lat, lng: here.lng, acc: here.acc, battery };
  // A locked phone's web socket stalls, so the app reports through native requests and gets missed alerts back.
  if (NATIVE && session && (document.hidden || !ws || ws.readyState !== 1)) {
    if (Date.now() - lastSent < 3000) return;
    lastSent = Date.now();
    NATIVE.post(server + '/api/pos', { ...session, ...pos }).then((r) => { (r?.notes || []).forEach(heard); }).catch(() => {});
  } else if (send({ t: 'pos', ...pos })) lastSent = Date.now();
}
$('banner').onclick = () => { if (NATIVE && gpsProblem) NATIVE.openSettings(); };
navigator.getBattery?.().then((b) => { const f = () => { battery = Math.round(b.level * 100); }; f(); b.addEventListener('levelchange', f); }).catch(() => {});
async function keepAwake() {
  const want = S && (S.phase === 'hiding' || S.phase === 'seeking');
  if (NATIVE && S) { if (S.phase === 'done') stopGps(); else if (!document.hidden) startGps(); }
  if (!want) { wake?.release().catch(() => {}); wake = null; return; }
  if (wake || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
  try { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } catch { wake = null; }
}
document.addEventListener('visibilitychange', () => { document.hidden ? wentAway() : cameBack(); });
addEventListener('pagehide', wentAway);
addEventListener('pageshow', (e) => { if (e.persisted) cameBack(); });
addEventListener('online', () => { if (session) freshSocket(); });
document.addEventListener('pointerdown', () => { try { audio ||= new AudioContext(); if (audio.state === 'suspended') audio.resume(); } catch { /* no sound */ } });
function beep(kind) {
  if (muted) return;
  if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(kind === 'warn' ? [120, 80, 120] : 180);
  if (!audio || audio.state !== 'running') return;
  (kind === 'warn' ? [740, 740] : [520, 780]).forEach((f, i) => {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.16;
    o.frequency.value = f; g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.15);
  });
}
const seen = [];
function heard(n) { if (seen.includes(n.id)) return; seen.push(n.id); if (seen.length > 60) seen.shift(); note(n.text, n.kind); }
function note(text, kind = 'info') {
  if (NATIVE && document.hidden) { if (['big', 'warn', 'reveal'].includes(kind)) NATIVE.notify(text); return; }
  const el = document.createElement('div'); el.className = 'note ' + kind; el.textContent = text;
  const box = $('notes'); box.append(el); while (box.children.length > 2) box.firstChild.remove();
  setTimeout(() => el.remove(), kind === 'info' ? 4000 : 6000);
  if (['big', 'warn', 'reveal'].includes(kind)) beep(kind);
}

// ---- screens ----
function show(id) { for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id; }
function lookPicker(el, onChange) {
  const pick = (kind, val, label, inner) => `<button type="button" class="pick" data-${kind}="${val}" aria-pressed="${look[kind] === val}" aria-label="${label}">${inner}</button>`;
  el.innerHTML = `<div class="picks" role="group" aria-label="Your symbol">${Object.keys(ICONS).map((n) => pick('icon', n, n, `<span class="chip" style="background:${safeColor(look.color)}">${glyph(n)}</span>`)).join('')}</div>
    <div class="picks" role="group" aria-label="Your color">${Object.entries(COLORS).map(([n, c]) => pick('color', c, n, `<span class="swatch" style="background:${c}"></span>`)).join('')}</div>`;
  el.onclick = (e) => {
    const b = e.target.closest('.pick'); if (!b) return;
    const kind = b.dataset.icon ? 'icon' : 'color'; look = { ...look, [kind]: b.dataset[kind] }; store.set('look', look); lookPicker(el, onChange); onChange?.();
    el.querySelector(`[data-${kind}="${look[kind]}"]`).focus();
  };
}
function showHome(joining = false) {
  show('home'); $('name').value = look.name; lookPicker($('look'));
  $('home-line').textContent = invite ? 'You\u2019ve been invited to a party. Pick a name and jump in.' : 'Hide and chase across a real place. Everyone plays on their own phone.';
  $('home-actions').hidden = !!invite || joining; $('invite-actions').hidden = !invite; $('join-form').hidden = !!invite || !joining; $('link-error').hidden = true;
  $('server-row').hidden = !!server || !!invite || joining;
  $('open-app').hidden = !!NATIVE || !invite || !/android|iphone|ipad/i.test(navigator.userAgent); if (invite) $('open-app').href = `peoplehunt://j/${invite}?s=${encodeURIComponent(location.origin)}`;
}
function enter(m) {
  if (!server && !useServer($('server').value.trim().replace(/\/+$/, ''))) { note('Enter the party server\u2019s address. It starts with https://', 'error'); $('server').focus(); return; }
  look.name = $('name').value.trim(); store.set('look', look);
  if (session) { session = null; keepSession(null); }
  startGps(); connect({ ...m, ...look });
}
$('go-host').onclick = () => enter({ t: 'host' });
$('go-join').onclick = () => { look.name = $('name').value.trim(); showHome(true); $('link').focus(); };
$('join-back').onclick = () => showHome();
$('accept').onclick = () => enter({ t: 'join', token: invite });
$('decline').onclick = () => { invite = null; if (!NATIVE) history.replaceState(null, '', '/'); showHome(); };
$('join-form').onsubmit = (e) => {
  e.preventDefault();
  const text = $('link').value.trim(), m = text.match(/(?:\/j\/|^)([\w-]{16})\/?(?:[?#].*)?$/);
  let ok = !!m;
  if (m && NATIVE) { try { ok = useServer(new URL(text).origin); } catch { ok = !!server; } }
  $('link-error').hidden = ok; $('link-error').textContent = 'That isn\u2019t an access link. Copy the whole link the host sent you.';
  if (ok) enter({ t: 'join', token: m[1] });
};
document.addEventListener('click', (e) => {
  if (!e.target.closest('[data-leave]')) return;
  ask('Leave this party?', S?.phase === 'lobby' ? 'You can come back with the access link.' : 'You can\u2019t rejoin until this game ends.', 'Leave party', () => { send({ t: 'leave' }); reset(); });
});
$('dlg-close').onclick = () => $('dlg').close();
function dialog(title, html) { $('dlg-title').textContent = title; $('dlg-body').innerHTML = html; if (!$('dlg').open) $('dlg').showModal(); }
function ask(title, text, label, yes) { dialog(title, `<p>${esc(text)}</p><button class="btn primary" id="ask-yes">${esc(label)}</button>`); $('ask-yes').onclick = () => { $('dlg').close(); yes(); }; }

// Only touch the page when a part really changed, and never under someone's finger.
const cache = {};
function paint(id, key, html) {
  const k = JSON.stringify(key), el = $(id);
  if (cache[id] === k || (el.contains(document.activeElement) && document.activeElement.matches('select, input'))) return;
  const f = el.contains(document.activeElement) ? document.activeElement.dataset.k : null;
  cache[id] = k; el.innerHTML = html();
  if (f) el.querySelector(`[data-k="${CSS.escape(f)}"]`)?.focus();
}
function render(was) {
  const host = isHost();
  for (const el of document.querySelectorAll('[data-host]')) el.hidden = !host;
  if (S.phase !== was) { if ($('dlg').open) $('dlg').close(); lastFit = ''; if (was) scrollTo(0, 0); }
  if (S.phase === 'lobby') { show('lobby'); renderLobby(host); mount('lobby-map'); }
  else if (S.phase === 'done') { show('done'); renderDone(host); }
  else { show('game'); renderGame(host); mount('game-map'); }
  keepAwake(); if (S.phase !== 'done') draw(); tickClock();
}
const inviteUrl = () => `${server}/j/${S.token}`;
function renderLobby(host) {
  offerCenter();
  const n = S.players.length, hostName = S.players.find((p) => p.pid === S.hostPid)?.name;
  $('lobby-title').textContent = host ? 'Your party' : `${hostName}\u2019s party`;
  $('link-out').textContent = inviteUrl().replace(/^https?:\/\//, '');
  $('players-title').textContent = `Players (${n})`;
  paint('players', [S.players, S.hostPid], () => S.players.map((p) => {
    const me = p.pid === S.me.pid, bits = [me && 'You', p.pid === S.hostPid && 'Host', p.bot ? 'Practice bot' : !p.online ? 'Offline' : p.located ? '' : 'No location yet', p.battery !== null && `Battery ${p.battery}%`].filter(Boolean);
    const role = (host || me) && !p.bot
      ? `<select data-want="${p.pid}" data-k="w${p.pid}" aria-label="Role for ${esc(p.name)}">${[['either', 'Either'], ['runner', 'Runner'], ['hunter', 'Hunter']].map(([v, l]) => `<option value="${v}"${p.want === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`
      : `<b>${{ either: 'Either', runner: 'Runner', hunter: 'Hunter' }[p.want]}</b>`;
    return `<li>${chip(p)}<div class="who"><b>${esc(p.name)}</b><span>${bits.join(', ')}</span></div>${role}${host && !me ? `<button class="x" data-kick="${p.pid}" data-k="k${p.pid}" aria-label="Remove ${esc(p.name)}">Remove</button>` : ''}</li>`;
  }).join(''));
  $('blur-row').hidden = S.settings.blur !== 'choice';
  if (document.activeElement !== $('blur')) $('blur').checked = S.me.blur;
  renderTools(host); renderSettings(host);
  $('waiting').hidden = host;
}
$('players').onchange = (e) => { if (e.target.dataset.want) { send({ t: 'want', pid: e.target.dataset.want, want: e.target.value }); e.target.blur(); } };
$('players').onclick = (e) => { const pid = e.target.dataset.kick; if (pid) send({ t: 'kick', pid }); };
$('blur').onchange = (e) => { send({ t: 'look', blur: e.target.checked }); e.target.blur(); };
$('add-bot').onclick = () => send({ t: 'bot' });
$('start').onclick = () => send({ t: 'start' });
$('copy').onclick = async () => { try { await navigator.clipboard.writeText(inviteUrl()); note('Access link copied.'); } catch { note('Press and hold the link above to copy it.'); } };
$('share').onclick = async () => {
  if (NATIVE) { NATIVE.share(inviteUrl()).catch(() => {}); return; }
  if (!navigator.share) return $('copy').click();
  try { await navigator.share({ title: 'Peoplehunt', text: 'Join my Peoplehunt party', url: inviteUrl() }); } catch { /* closed */ }
};
$('qr-btn').onclick = () => {
  const open = $('qr').hidden; $('qr').hidden = !open; $('qr-btn').setAttribute('aria-expanded', open);
  if (open) { const q = qrcode(0, 'M'); q.addData(inviteUrl()); q.make(); $('qr').innerHTML = q.createSvgTag({ scalable: true, margin: 0 }); }
};

function renderSettings(host) {
  const s = S.settings;
  paint('settings', [s, host], () => SETTINGS.map(([title, rows]) => `<div class="group"><h3>${title}</h3>${rows.map(([k, label, help, opts]) => {
    const text = `<span>${label}${k === 'mode' ? `<small>${MODES[s.mode][1]}</small>` : help ? `<small>${help}</small>` : ''}</span>`;
    if (!host) return `<div class="setting">${text}<output>${opts ? esc((opts.find((o) => o[0] === s[k]) || [0, s[k]])[1]) : s[k] ? 'On' : 'Off'}</output></div>`;
    if (!opts) return `<label class="check"><input type="checkbox" data-set="${k}" data-k="${k}"${s[k] ? ' checked' : ''}>${text}</label>`;
    return `<label class="setting">${text}<select data-set="${k}" data-k="${k}">${opts.map(([v, l]) => `<option value="${v}"${s[k] === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
  }).join('')}</div>`).join(''));
}
$('settings').onchange = (e) => {
  const k = e.target.dataset.set; if (!k) return;
  const v = e.target.type === 'checkbox' ? e.target.checked : k === 'mode' || k === 'blur' ? e.target.value : Number(e.target.value);
  e.target.blur(); send({ t: 'set', settings: { [k]: v } });
};

// ---- setting up the map ----
const TOOLS = {
  center: ['Play area', 'Tap the map to set the middle of the play area.'], moveTo: ['Drift to', 'Optional. The play area slides here over the game.'],
  safe: ['Safe zone', 'Runners can\u2019t be caught here for up to 90 seconds.'], off: ['Off-limits', 'Mark roads, water and private land. Entering counts as out of bounds.'],
  pen: ['Jail', 'Caught runners wait here in Jailbreak.'], exit: ['Exit', 'Runners escape here in Breakout.'],
};
function place(pt) {
  if (tool === 'safe' || tool === 'off') send({ t: 'zone', zone: { kind: tool, lat: pt.lat, lng: pt.lng, r: toolR, color: toolColor } });
  else send({ t: 'point', which: tool, at: { lat: pt.lat, lng: pt.lng } });
}
let offered = false;
function offerCenter() { if (S?.phase === 'lobby' && isHost() && !S.center && here && !offered) { offered = true; send({ t: 'point', which: 'center', at: { lat: here.lat, lng: here.lng } }); } }
function renderTools(host) {
  const tools = Object.keys(TOOLS).filter((k) => (k !== 'pen' || S.settings.mode === 'pen') && (k !== 'exit' || S.settings.mode === 'breakout'));
  if (!tools.includes(tool)) tool = 'center';
  $('map-help').textContent = host ? TOOLS[tool][1] : S.center ? 'The host sets the play area.' : 'The host hasn\u2019t set the play area yet.';
  paint('tools', [tools, tool], () => tools.map((k) => `<button class="tool" data-tool="${k}" data-k="${k}" aria-pressed="${k === tool}">${TOOLS[k][0]}</button>`).join(''));
  const zone = tool === 'safe' || tool === 'off', r = zone ? toolR : S.settings.radius;
  paint('tool-options', [tool, r, toolColor, !!S[tool]], () => `
    ${zone || tool === 'center' ? `<label class="field"><span>Radius: <output id="r-out">${r} m</output></span><input type="range" id="r" data-k="r" min="${zone ? 10 : 50}" max="${zone ? 300 : 3000}" step="${zone ? 5 : 25}" value="${r}"></label>` : ''}
    ${zone ? `<div class="picks" role="group" aria-label="Zone color">${Object.entries(COLORS).map(([n, c]) => `<button class="pick" data-zcolor="${c}" data-k="${c}" aria-label="${n}" aria-pressed="${toolColor === c}"><span class="swatch" style="background:${c}"></span></button>`).join('')}</div>` : ''}
    <div class="row"><button class="btn" data-here data-k="here">Put it where I am</button>${!zone && tool !== 'center' && S[tool] ? '<button class="btn quiet" data-clear data-k="clear">Remove it</button>' : ''}</div>`);
  paint('zones', [S.zones, host], () => S.zones.map((z) => `<li><span class="swatch" style="background:${safeColor(z.color)}"></span><div class="who"><b>${esc(z.name)}</b><span>${z.kind === 'safe' ? 'Safe' : 'Off-limits'}, ${z.r} m</span></div>${host ? `<button class="x" data-unzone="${z.id}" aria-label="Remove ${esc(z.name)}">Remove</button>` : ''}</li>`).join(''));
}
$('tools').onclick = (e) => { const t = e.target.dataset.tool; if (!t) return; tool = t; if (t === 'safe') toolColor = '#0b6e4f'; if (t === 'off') toolColor = '#c2185b'; renderTools(true); };
$('zones').onclick = (e) => { if (e.target.dataset.unzone) send({ t: 'unzone', id: e.target.dataset.unzone }); };
$('tool-options').oninput = (e) => { if (e.target.id === 'r') $('r-out').textContent = `${e.target.value} m`; };
$('tool-options').onchange = (e) => {
  if (e.target.id !== 'r') return;
  const v = Number(e.target.value); e.target.blur();
  if (tool === 'center') { lastFit = ''; send({ t: 'set', settings: { radius: v } }); } else toolR = v;
};
$('tool-options').onclick = (e) => {
  const c = e.target.closest('[data-zcolor]');
  if (c) { toolColor = c.dataset.zcolor; renderTools(true); }
  if (e.target.closest('[data-here]')) { if (here) { place(here); lastFit = ''; } else note('Your location isn\u2019t ready yet.', 'error'); }
  if (e.target.closest('[data-clear]')) send({ t: 'point', which: tool, at: null });
};

// ---- the map ----
let map, tiles, layer, meLayer, lastFit = '', lastDraw = '';
const LAYERS = {
  streets: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }],
  contours: ['https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 19, maxNativeZoom: 17, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, <a href="https://opentopomap.org">OpenTopoMap</a>' }],
};
let mapStyle = store.get('map') === 'contours' ? 'contours' : 'streets';
function setTiles() { tiles?.remove(); tiles = L.tileLayer(...LAYERS[mapStyle]).addTo(map); }
function mount(slot) {
  if (!map) {
    map = L.map('map', { zoomControl: false, zoomSnap: 0.25 }).setView([20, 0], 2); map.attributionControl.setPrefix(''); setTiles();
    layer = L.layerGroup().addTo(map); meLayer = L.layerGroup().addTo(map);
    const Btns = L.Control.extend({ onAdd() {
      const d = L.DomUtil.create('div', 'map-btns');
      d.innerHTML = '<button type="button" id="m-fit">Whole area</button><button type="button" id="m-me">Find me</button><button type="button" id="m-style"></button>';
      L.DomEvent.disableClickPropagation(d);
      d.querySelector('#m-fit').onclick = () => { lastFit = ''; fit(); };
      d.querySelector('#m-me').onclick = () => { here ? map.setView([here.lat, here.lng], 17) : note('Your location isn\u2019t ready yet.', 'error'); };
      const st = d.querySelector('#m-style'), label = () => { st.textContent = mapStyle === 'streets' ? 'Hill map' : 'Street map'; }; label();
      st.onclick = () => { mapStyle = mapStyle === 'streets' ? 'contours' : 'streets'; store.set('map', mapStyle); setTiles(); label(); };
      return d;
    } });
    map.addControl(new Btns({ position: 'bottomleft' }));
    map.on('click', (e) => { if (S?.phase === 'lobby' && isHost()) place(e.latlng); });
    new ResizeObserver(() => map.invalidateSize({ pan: false })).observe($('map'));
  }
  if ($('map').parentElement !== $(slot)) { $(slot).append($('map')); map.invalidateSize({ pan: false }); lastFit = ''; }
}
function fit() {
  const a = S?.area, key = a ? `${S.phase}:${S.center.lat},${S.center.lng}` : here ? 'me' : '';
  if (!key || key === lastFit) return;
  lastFit = key;
  if (!a) return map.setView([here.lat, here.lng], 16, { animate: false });
  map.fitBounds(L.latLng(a.lat, a.lng).toBounds(a.r * 2), { padding: [10, 10], animate: false });
}
const mark = (p, html) => L.marker([p.lat, p.lng], { interactive: false, keyboard: false, icon: L.divIcon({ className: '', iconSize: [0, 0], html }) }).addTo(layer);
const arrow = (m) => (m && m.dir !== null ? `<span class="arrow" style="transform:rotate(${Number(m.dir)}deg)"></span>` : '');
const ago = (ms) => (ms < 45e3 ? 'just now' : `${Math.round(ms / 60e3) || 1} min ago`);
function draw() {
  if (!map) return;
  fit();
  const t = now(), key = JSON.stringify([S.area, S.zones, S.moveTo, S.exit, S.pen, S.drops, S.exitOpen, S.phase, S.settings.mode, S.marks.map((m) => [m, m.kind === 'ping' && ago(t - m.at)]), S.me.lastPing]);
  if (key === lastDraw) return;
  lastDraw = key; layer.clearLayers();
  const circle = (p, r, o) => L.circle([p.lat, p.lng], { radius: r, interactive: false, ...o }).addTo(layer);
  if (S.area) circle(S.area, S.area.r, { color: '#7a1fa2', weight: 4, fillOpacity: 0.05 });
  if (S.moveTo && S.center) {
    L.polyline([[S.area.lat, S.area.lng], [S.moveTo.lat, S.moveTo.lng]], { color: '#7a1fa2', weight: 3, dashArray: '6 8', interactive: false }).addTo(layer);
    circle(S.moveTo, S.settings.radius * S.settings.shrinkTo / 100, { color: '#7a1fa2', weight: 2, dashArray: '6 8', fill: false });
  }
  for (const z of S.zones) { circle(z, z.r, { color: safeColor(z.color), weight: 3, fillOpacity: z.kind === 'safe' ? 0.18 : 0.35, dashArray: z.kind === 'off' ? '4 6' : null }); mark(z, `<span class="pt" style="background:${safeColor(z.color)}">${esc(z.name)}</span>`); }
  if (S.pen && S.settings.mode === 'pen') mark(S.pen, '<span class="pt">Jail</span>');
  if (S.exit && S.settings.mode === 'breakout') mark(S.exit, `<span class="pt">Exit${S.phase === 'lobby' ? '' : S.exitOpen ? ': open' : ': closed'}</span>`);
  for (const d of S.drops) mark(d, `<span class="pt drop">+${Number(d.points)} points</span>`);
  if (S.me.lastPing) { circle(S.me.lastPing, S.me.lastPing.r || 12, { color: '#26202e', weight: 2, dashArray: '3 5', fill: false }); mark(S.me.lastPing, '<span class="pt last">Last shown</span>'); }
  for (const m of S.marks) {
    if (m.trail?.length > 1) L.polyline(m.trail, { color: safeColor(m.color), weight: 3, opacity: 0.7, dashArray: m.kind === 'ping' ? '2 8' : null, interactive: false }).addTo(layer);
    if (m.r) circle(m, m.r, { color: safeColor(m.color), weight: 2, fillOpacity: 0.12 });
    const bits = [m.lost ? 'signal lost' : '', m.kind === 'ping' ? ago(t - m.at) : m.kind === 'live' && !m.lost ? 'live' : '', m.motion ? (m.motion.speed ? `${m.motion.speed} km/h` : 'still') : ''].filter(Boolean).join(', ');
    mark(m, `<div class="mk ${m.team === 'hunter' ? 'hunter' : 'runner'} ${m.kind === 'ping' ? 'ping' : ''}">${arrow(m.motion)}${chip(m)}<span class="tag">${esc(m.name)}${bits ? '<br>' + bits : ''}</span></div>`);
  }
  drawMe();
}
function drawMe() {
  if (!meLayer) return;
  meLayer.clearLayers();
  if (!here || !S) return;
  const p = S.players.find((q) => q.pid === S.me.pid); if (!p) return;
  if (here.acc > 15) L.circle([here.lat, here.lng], { radius: Math.min(here.acc, 300), color: safeColor(p.color), weight: 1, fillOpacity: 0.08, interactive: false }).addTo(meLayer);
  L.marker([here.lat, here.lng], { interactive: false, keyboard: false, zIndexOffset: 500, icon: L.divIcon({ className: '', iconSize: [0, 0], html: `<div class="mk me ${S.me.team === 'hunter' ? 'hunter' : ''}">${chip(p)}<span class="tag">You</span></div>` }) }).addTo(meLayer);
}

// ---- playing ----
function headline() {
  const m = S.me, left = (t) => Math.ceil((t - now()) / 1000);
  if (!m.team) return ['You\u2019re watching', 'You can play in the next round.'];
  if (m.status === 'out') return ['You\u2019re out', 'You\u2019ll see reveals until the game ends.'];
  if (m.status === 'escaped') return ['You got out', 'Wait here for the others.'];
  if (m.status === 'jailed') return ['You\u2019re in jail', 'Go to the jail and wait for a teammate.'];
  const run = m.team === 'runner', name = run ? 'You\u2019re a runner' : 'You\u2019re a hunter';
  if (S.phase === 'hiding') return [name, run ? 'Get away and hide. Watch for traffic.' : 'Stay put until the head start ends.'];
  if (left(m.stunnedUntil) > 0) return ['Shaken off', `Stand still. You can hunt again in ${left(m.stunnedUntil)} seconds.`];
  if (m.outSince) return ['Out of bounds', run ? 'Get back in. Hunters can see you live.' : 'Head back into the play area.'];
  if (left(S.floodUntil) > 0) return [name, `Floodlight: all runners are live for ${left(S.floodUntil)} more seconds.`];
  if (left(m.shelteredUntil) > 0) return [name, `Safe zone: you can\u2019t be caught for ${left(m.shelteredUntil)} more seconds.`];
  if (S.exitOpen && run) return [name, 'The exit is open. Get there!'];
  if (m.near === 2) return [name, run ? 'A hunter is very close!' : 'A runner is very close!'];
  if (m.near === 1) return [name, run ? 'A hunter is nearby.' : 'A runner is nearby.'];
  if (m.lieLow) return [name, 'Lying low: the next reveal skips you.'];
  if (m.decoy) return [name, 'False trail set for the next reveal.'];
  if (left(m.lookoutUntil) > 0) return [name, `Hunters are visible for ${left(m.lookoutUntil)} more seconds.`];
  if (left(m.shadowUntil) > 0) return [name, `Following a runner for ${left(m.shadowUntil)} more seconds.`];
  return [name, run ? 'Stay hidden, or keep moving.' : 'Find runners and tag them.'];
}
function renderGame(host) {
  const m = S.me, playing = m.status === 'in' && m.team;
  $('left').textContent = S.runnersLeft + (S.jailed ? ` (${S.jailed} jailed)` : '');
  $('claim').hidden = !m.claim;
  paint('main-actions', [m.team, m.status, S.phase, m.canFree], () => {
    if (!playing || S.phase !== 'seeking') return '';
    if (m.team === 'hunter') return '<button class="btn primary" data-act="catch" data-k="catch">I tagged someone</button>';
    return `${m.canFree ? '<button class="btn primary" data-act="free" data-k="free">Free everyone in jail</button>' : ''}<button class="btn" data-act="caught" data-k="caught">I\u2019ve been caught</button>`;
  });
  const usable = playing && S.settings.abilities ? Object.entries(ABILITIES).filter(([k, a]) => a[0] === m.team && (k !== 'shakeoff' || S.settings.fightBack)) : [];
  paint('abilities', [usable.map((a) => a[0]), m.points, S.phase], () => usable.map(([k, a]) => {
    const ok = m.points >= a[1] && S.phase === 'seeking';
    return `<button class="ability${ok ? ' ready' : ''}" data-use="${k}" data-k="${k}"><b>${a[2]}</b><i>${a[1]} points</i></button>`;
  }).join(''));
  $('open-host').hidden = !host; $('mute').textContent = muted ? 'Sound on' : 'Sound off';
}
function tickClock() {
  if (!S || (S.phase !== 'hiding' && S.phase !== 'seeking')) return;
  const t = now(), hiding = S.phase === 'hiding';
  $('clock-label').textContent = hiding ? 'Head start' : 'Time left'; $('clock').textContent = clock((hiding ? S.seekAt : S.endsAt) - t);
  $('reveal').textContent = clock(S.nextReveal - t);
  const [title, line] = headline(), html = `<div><b>${title}</b><p class="status">${line}</p></div>${S.me.team && S.settings.abilities ? `<span>${S.me.points} point${S.me.points === 1 ? '' : 's'}</span>` : ''}`;
  if (cache.role !== html) { cache.role = html; $('role').innerHTML = html; $('role').className = S.me.team || ''; }
  if (S.me.claim) $('claim-text').textContent = `${S.me.claim.by} says they tagged you. Is that right? No answer in ${Math.max(0, Math.ceil((S.me.claim.until - t) / 1000))} seconds counts as yes.`;
}
setInterval(() => { tickClock(); sendPos(); checkSocket(); }, 500);
$('claim-yes').onclick = () => send({ t: 'answer', yes: true });
$('claim-no').onclick = () => send({ t: 'answer', yes: false });
$('mute').onclick = () => { muted = !muted; store.set('muted', muted); $('mute').textContent = muted ? 'Sound on' : 'Sound off'; };
$('main-actions').onclick = (e) => {
  const act = e.target.dataset.act;
  if (act === 'free') send({ t: 'free' });
  if (act === 'caught') ask('Have you been caught?', 'This can\u2019t be undone.', 'Yes, I\u2019m caught', () => send({ t: 'caught' }));
  if (act === 'catch') {
    dialog('Who did you tag?', S.players.filter((p) => p.team === 'runner' && p.status === 'in').map((p) => `<button class="btn" data-claim="${p.pid}">${esc(p.name)}</button>`).join(''));
    for (const b of $('dlg-body').querySelectorAll('[data-claim]')) b.onclick = () => { send({ t: 'claim', pid: b.dataset.claim }); $('dlg').close(); };
  }
};
$('abilities').onclick = (e) => {
  const k = e.target.closest('[data-use]')?.dataset.use; if (!k) return;
  const [, cost, name, help] = ABILITIES[k], short = cost - S.me.points;
  if (S.phase !== 'seeking' || short > 0) {
    dialog(name, `<p>${help}.</p><p>${short > 0 ? `You need ${short} more point${short === 1 ? '' : 's'}. You get one at each reveal, and three from a supply drop.` : 'You can use this once the head start ends.'}</p>`);
  } else ask(name, `${help}.`, `Use for ${cost} points`, () => send({ t: 'use', name: k }));
};
$('open-players').onclick = () => {
  const st = { in: 'In play', out: 'Out', jailed: 'In jail', escaped: 'Got out' };
  dialog('Players', `<ul>${S.players.filter((p) => p.team).map((p) => `<li>${chip(p)}<div class="who"><b>${esc(p.name)}</b><span>${[p.team === 'hunter' ? 'Hunter' : 'Runner', st[p.status], S.prize === p.pid && 'Prize', !p.online && 'Offline', p.battery !== null && `Battery ${p.battery}%`].filter(Boolean).join(', ')}</span></div>${isHost() && p.pid !== S.me.pid ? `<button class="x" data-out="${p.pid}">Remove</button>` : ''}</li>`).join('')}</ul>`);
  for (const b of $('dlg-body').querySelectorAll('[data-out]')) b.onclick = () => { send({ t: 'kick', pid: b.dataset.out }); $('dlg').close(); };
};
$('open-host').onclick = () => {
  const ev = [['reveal', 'Reveal runners now', 'One extra reveal, right away'], ['floodlight', 'Floodlight', 'Runners live for 60 seconds, safe zones off'], ['prize', 'Pick a prize runner', 'Random. Catching them earns 5 extra points'], ['drop', 'Send a supply drop', 'Worth 3 points to whoever gets there first'], ['addtime', 'Add 5 minutes', ''], ['end', 'End the game', 'Nobody wins']];
  dialog('Host controls', ev.map(([k, a, b]) => `<button class="btn" data-ev="${k}">${a}${b ? `<small>${b}</small>` : ''}</button>`).join(''));
  for (const b of $('dlg-body').querySelectorAll('[data-ev]')) b.onclick = () => { $('dlg').close(); b.dataset.ev === 'end' ? ask('End the game?', 'The round stops for everyone.', 'End the game', () => send({ t: 'event', name: 'end' })) : send({ t: 'event', name: b.dataset.ev }); };
};

function renderDone(host) {
  const r = S.result, why = { time: 'Time ran out.', norunners: 'No runners are left in play.', nohunters: 'All the hunters left.', ended: 'The host ended the game.' };
  $('done-title').textContent = r.winner === 'hunter' ? 'Hunters win' : r.winner === 'runner' ? 'Runners win' : 'Game over';
  $('done-line').textContent = why[r.why];
  paint('table', r.table, () => r.table.map((p) => `<li>${chip(p)}<div class="who"><b>${esc(p.name)}</b><span>${[
    p.startedAs === 'hunter' ? 'Hunter' : 'Runner', p.catches && `${p.catches} caught`, p.status === 'escaped' && 'got out', p.lasted !== null && `lasted ${clock(p.lasted)}`,
    p.startedAs === 'runner' && p.status === 'in' && 'never caught'].filter(Boolean).join(', ')}</span></div><strong>${p.points} pts</strong></li>`).join(''));
  $('again-wait').hidden = host;
}
$('again').onclick = () => send({ t: 'lobby' });

// ---- go ----
function begin() {
  if (session && (!invite || invite === session.token)) connect(); else showHome();
  if (session && !invite) showHome();
}
// "Open in the app" links look like peoplehunt://j/<token>?s=<server>
const openLink = (url) => {
  const m = url.match(/^peoplehunt:\/\/j\/([\w-]{16})(?:\?s=([^&#]+))?/); if (!m || session?.token === m[1]) return;
  if (session) return note('Leave your current party before you join another.', 'error');
  let from = server; try { if (m[2]) from = decodeURIComponent(m[2]); } catch { return; }
  if (!useServer(from)) return note('That invite is for a different party server.', 'error');
  invite = m[1]; showHome();
};
if (NATIVE) Promise.race([NATIVE.loadSession(), new Promise((ok) => setTimeout(ok, 2000))]).then((s) => { session = s || session; }).finally(() => { begin(); NATIVE.onLink(openLink); }); else begin();
if (!NATIVE && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
