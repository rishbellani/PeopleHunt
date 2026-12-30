'use strict';
// A party of bots for a real or simulated phone to join. The phone test (run.sh) tells it when the app is in the background.
// Usage: node test/phone/party.js [address] [folder for messages]
const fs = require('node:fs'), path = require('node:path'), WebSocket = require('ws'), { move } = require('../../game');
const [URL_ = 'http://localhost:3000', DIR = '.'] = process.argv.slice(2), C = { lat: 40.78, lng: -73.96 };
const flag = (n) => fs.existsSync(path.join(DIR, n)), t0 = Date.now(), say = (...a) => console.log(`[bots ${Math.round((Date.now() - t0) / 1000)}s]`, ...a);
const see = { joined: 0, started: 0, end: 0, moves: [], away: 0, back: 0 };
function bot(name, first) {
  return new Promise((done, bad) => {
    const b = { at: move(C, Math.random() * 360, 60 + Math.random() * 60) };
    const open = (hello) => {
      const w = (b.ws = new WebSocket(URL_.replace(/^http/, 'ws')));
      w.on('open', () => w.send(JSON.stringify(hello))); w.on('error', (e) => { if (!b.id) bad(e); });
      w.on('close', () => { if (b.id && !flag('end')) setTimeout(() => open({ t: 'resume', ...b.id }), 1000); });
      w.on('message', (d) => {
        const m = JSON.parse(d);
        if (m.t === 'welcome') b.id = { token: m.token, pid: m.pid, secret: m.secret };
        if (m.t === 'state') { b.s = m; done(b); }
        if (m.t === 'error') say(name, 'was refused:', m.text);
      });
    };
    open({ name, ...first });
    b.send = (m) => { if (b.ws.readyState === 1) b.ws.send(JSON.stringify(m)); };
  });
}
(async () => {
  const host = await bot('Hosty', { t: 'host' }), all = [host];
  for (const n of ['Ash', 'Birch', 'Cedar', 'Elm', 'Fir', 'Hazel']) all.push(await bot(n, { t: 'join', token: host.id.token }));
  const mine = new Set(all.map((b) => b.id.pid));
  host.send({ t: 'point', which: 'center', at: C }); host.send({ t: 'set', settings: { headStart: 0, length: 30, reveal: 30, hunters: 2 } });
  for (const [i, b] of all.entries()) host.send({ t: 'want', pid: b.id.pid, want: i === 1 || i === 2 ? 'hunter' : 'runner' });
  fs.writeFileSync(path.join(DIR, 'link'), `${URL_}/j/${host.id.token}`); say('party is open with', all.length, 'bots');
  let last = '';
  const timer = setInterval(() => {
    for (const b of all) { b.at = move(b.at, Math.random() * 360, 3); b.send({ t: 'pos', ...b.at, acc: 5, battery: 80 }); }
    const now = Date.now(), phone = host.s.players.find((p) => !mine.has(p.pid));
    if (!phone) return;
    if (!see.joined) { see.joined = now; host.send({ t: 'want', pid: phone.pid, want: 'runner' }); say('the phone joined as', phone.name); }
    const m = host.s.marks.find((x) => x.pid === phone.pid), where = m ? `${m.lat.toFixed(6)},${m.lng.toFixed(6)}` : '';
    if (where && where !== last) { if (!last) say('first location from the phone'); last = where; see.moves.push(now); }
    if (!see.started && (see.moves.length > 2 || now - see.joined > 60e3)) { see.started = now; host.send({ t: 'start' }); fs.writeFileSync(path.join(DIR, 'started'), ''); say('game started'); }
    if (!see.away && flag('away')) { see.away = now; say('app went to the background'); }
    if (!see.back && flag('back')) { see.back = now; say('app came back'); }
    if (!see.again && flag('reopened')) { see.again = now; say('app was closed and reopened'); }
    if (flag('end')) {
      clearInterval(timer);
      const gone = see.moves.filter((t) => see.away && t > see.away + 3000 && t < see.back), bad = [];
      const check = (label, ok, extra = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + label, extra); if (!ok) bad.push(label); };
      check('phone joined by link', see.joined); check('phone shared its location', see.moves.length > 2, `${see.moves.length} updates`);
      check('game started with the bots', host.s.phase === 'seeking', host.s.phase);
      check('location kept coming in the background', gone.length > 5 && gone.at(-1) > see.back - 12e3, `${gone.length} updates in ${Math.round((see.back - see.away) / 1000)}s`);
      check('phone is connected at the end', phone.online);
      check('phone moved after it came back', see.moves.some((t) => t > see.back + 1000));
      check('phone moved after the app was closed and reopened', see.moves.some((t) => t > see.again + 1000));
      process.exit(bad.length ? 1 : 0);
    }
  }, 1000);
  setTimeout(() => { say('gave up waiting'); process.exit(1); }, 15 * 60e3);
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });
