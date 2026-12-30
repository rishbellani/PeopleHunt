// Sign in with publik, for the installed app only. Publik requires it for apps on its store; the website has no sign-in.
// Publik learns that this phone uses the app (version, system and a random id). It never gets a location or a party.
import { CapacitorHttp, Capacitor } from '@capacitor/core';
import { Device } from '@capacitor/device';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';

const APP_SLUG = "peoplehunt", USES_AI = false; // no AI, so nothing here ever asks anyone to pay
const HOME = 'https://publikhq.com', TOKEN = __PUBLIK_TOKEN__, VERSION = __VERSION__, USE_MS = 30 * 60e3;
const OFFLINE = 'publik is not reachable. Check your connection.';
const os = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';

const read = async () => { try { const v = await SecureStorage.get('publik'); return v && String(v.key).startsWith('pk_') ? v : null; } catch { return null; } };
const write = (v) => SecureStorage.set('publik', v);

async function call(method, path, { key, data } = {}) {
  const headers = { 'Content-Type': 'application/json', ...(key && { Authorization: `Bearer ${key}` }) };
  const r = await CapacitorHttp.request({ method, url: HOME + path, headers, data, connectTimeout: 15000, readTimeout: 15000 });
  let body = r.data; if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  // A hotel or school login page can answer in publik's place, so only its own JSON counts as an answer.
  if (!body || typeof body !== 'object' || r.status === 408 || r.status >= 500) throw new Error('offline');
  return { status: r.status, body };
}

async function register(old) {
  const info = await Device.getInfo();
  for (let id = old?.id || crypto.randomUUID(), i = 0; i < 2; i++, id = crypto.randomUUID()) {
    const { status, body } = await call('POST', '/api/v1/installs', { data: {
      app_token: TOKEN, app_slug: APP_SLUG, app_version: VERSION, os, os_version: String(info.osVersion).slice(0, 32),
      device_name: os === 'ios' ? 'iPhone' : 'Android phone', install_id: id, disclosure_version: 1, dialects: ['chat_completions'] } });
    if (status === 201 && String(body.key).startsWith('pk_')) {
      const me = { key: body.key, id: body.install_id || id, signedIn: body.claim_state === 'claimed', embed: body.embed_url || null };
      await write(me); return me;
    }
    if (status === 429) throw new Error('Too many phones on this network signed in recently. Try again later.');
    if (status !== 200 && body.error?.type !== 'install_revoked') throw new Error('Publik couldn\u2019t set up this phone. Please update the app.');
  }
  throw new Error('offline');
}

// Publik's own sign-in page, in a frame over the app. No browser opens.
function signInPage(url) {
  return new Promise((done) => {
    const box = document.createElement('div'), frame = document.createElement('iframe'), close = document.createElement('button');
    box.className = 'publik-page'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Sign in with publik');
    close.className = 'btn quiet'; close.textContent = 'Close'; frame.title = 'Sign in with publik'; frame.src = url;
    const end = () => { removeEventListener('message', hear); box.remove(); closePage = null; done(); };
    const hear = (e) => { if (e.origin === HOME && e.source === frame.contentWindow && e.data?.source === 'publik' && ['done', 'close'].includes(e.data.type)) end(); };
    addEventListener('message', hear); close.onclick = end; closePage = end;
    box.append(close, frame); document.body.append(box); close.focus();
  });
}
let closePage = null;
export const closeSignIn = () => { if (!closePage) return false; closePage(); return true; };

function count(key) {
  const tell = (event) => read().then((me) => call('POST', '/api/v1/telemetry', { key, data: { v: 1, app: APP_SLUG, install_id: me?.id, event, app_version: VERSION, os } })).catch(() => {});
  tell('app_opened'); setInterval(() => { if (!document.hidden) tell('active_session'); }, USE_MS);
}

export async function gate() {
  if (!TOKEN) return; // Builds made outside Publik (for testing, or TestFlight) have no token and no sign-in.
  let me = await read();
  // Someone who signed in before goes straight in, so a missing signal can never lock them out of a running game.
  if (me?.signedIn) {
    count(me.key);
    call('GET', '/api/v1/wallet', { key: me.key }).then(({ status, body }) => { if ((status === 401 || status === 403) && body.error) SecureStorage.remove('publik'); }).catch(() => {});
    return;
  }
  const page = document.createElement('main');
  page.id = 'gate';
  page.innerHTML = '<span class="bug-slot corner"></span><div class="home-top"><h1>Peoplehunt</h1><p>Sign in with publik to play. It\u2019s free.</p></div><div class="sheet"><p id="gate-text" role="status"></p><button class="btn primary" id="gate-go"></button><p class="small">Publik counts how many people use the app. It never sees your location or your parties.</p></div>';
  document.body.append(page);
  const unmount = PublikReport.mount({ target: page.querySelector('.bug-slot') });
  const text = page.querySelector('#gate-text'), go = page.querySelector('#gate-go');
  const ask = (words, label) => new Promise((ok) => { text.textContent = words; text.hidden = !words; go.textContent = label; go.disabled = false; go.onclick = () => { go.disabled = true; ok(); }; });
  let words = '';
  for (;;) {
    await ask(words, words === OFFLINE ? 'Retry' : 'Sign in with publik'); words = '';
    try {
      me = (await read()) || (await register());
      let w = await call('GET', '/api/v1/wallet', { key: me.key });
      if (w.status === 401 || w.status === 403) { me = await register(me); w = await call('GET', '/api/v1/wallet', { key: me.key }); }
      if (w.body.claim_state !== 'claimed') {
        const url = String(w.body.embed_url || me.embed || '');
        if (!url.startsWith(HOME + '/embed/claim/')) throw new Error('Publik didn\u2019t send a sign-in page. Try again.');
        await signInPage(url);
        w = await call('GET', '/api/v1/wallet', { key: me.key });
      }
      if (w.body.claim_state === 'claimed') { await write({ ...me, signedIn: true, embed: null }); break; }
      words = 'You\u2019re not signed in yet.';
    } catch (e) { words = /^(Too many|Publik )/.test(e.message) ? e.message : OFFLINE; }
  }
  unmount?.(); page.remove(); count(me.key);
}
