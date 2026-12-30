// Everything the phone app can do that a web page can't. app.js talks only to window.PHNative.
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Share } from '@capacitor/share';
import { Device } from '@capacitor/device';
import { LocalNotifications } from '@capacitor/local-notifications';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import './publik-report.js';
import { gate, closeSignIn } from './publik.js';
const Geo = registerPlugin('BackgroundGeolocation');

let watcher = null, starting = false, wanted = false, noteId = 1, canNotify = false;
const android = Capacitor.getPlatform() === 'android';
async function askToNotify() {
  const p = await LocalNotifications.requestPermissions().catch(() => null);
  canNotify = p?.display === 'granted';
  if (canNotify && android) await LocalNotifications.createChannel({ id: 'game', name: 'Game alerts', importance: 4, vibration: true });
}
if (Capacitor.isNativePlatform()) {
  window.PHNative = {
    server: __SERVER__,
    async startGps(onFix, onBlocked) {
      wanted = true;
      if (watcher || starting) return;
      starting = true;
      try {
        // Android shows one question at a time and drops a second one, so there notifications go first.
        // iPhones queue them, so location never has to wait for the answer about notifications.
        if (android) await askToNotify();
        const id = await Geo.addWatcher({
          backgroundTitle: 'Peoplehunt is sharing your location',
          backgroundMessage: 'Only with your party. Leave the party to stop.',
          requestPermissions: true, stale: false, distanceFilter: 0,
        }, (loc, err) => {
          if (err) { if (err.code === 'NOT_AUTHORIZED') onBlocked(); return; }
          if (loc) onFix(loc.latitude, loc.longitude, loc.accuracy);
        });
        if (wanted) watcher = id; else await Geo.removeWatcher({ id });
        if (!android) askToNotify();
      } catch { onBlocked(); } finally { starting = false; }
    },
    saveSession: (v) => (v ? SecureStorage.set('session', v) : SecureStorage.remove('session')).catch(() => {}),
    loadSession: () => SecureStorage.get('session').catch(() => null),
    stopGps() { wanted = false; if (watcher) { Geo.removeWatcher({ id: watcher }); watcher = null; } },
    openSettings: () => Geo.openSettings(),
    async post(url, data) {
      const r = await CapacitorHttp.post({ url, data, headers: { 'Content-Type': 'application/json' }, connectTimeout: 8000, readTimeout: 8000 });
      return r.status === 200 ? (typeof r.data === 'string' ? JSON.parse(r.data) : r.data) : null;
    },
    notify(text) {
      if (canNotify) LocalNotifications.schedule({ notifications: [{ id: noteId++ % 50 + 1, title: 'Peoplehunt', body: text, channelId: 'game' }] }).catch(() => {});
    },
    share: (url) => Share.share({ title: 'Peoplehunt', text: 'Join my Peoplehunt party', url }),
    async battery() { const b = await Device.getBatteryInfo(); return b.batteryLevel >= 0 ? Math.round(b.batteryLevel * 100) : null; },
    onLink(cb) {
      App.addListener('appUrlOpen', (e) => cb(e.url));
      App.getLaunchUrl().then((r) => { if (r?.url) cb(r.url); });
    },
  };
  // Android's back button should close a dialog or step into the background, never kill a game.
  App.addListener('backButton', () => {
    if (PublikReport.closeReport() || closeSignIn()) return;
    const d = document.getElementById('dlg'); if (d?.open) d.close(); else App.minimizeApp();
  });
  // Long-press on the app icon, then Report a Bug. Only the app itself can open this address.
  App.addListener('appUrlOpen', (e) => { if (e.url === 'publik-report://open') PublikReport.openReport(); });
  addEventListener('DOMContentLoaded', async () => {
    const info = await Device.getInfo().catch(() => null);
    // errors: false, because an error text could mention where someone is.
    PublikReport.mount({ target: null, app: 'Peoplehunt', version: __VERSION__, errors: false, ...(info && { os: `${info.platform === 'ios' ? 'iOS' : 'Android'} ${info.osVersion}, ${info.model}` }) });
    for (const el of document.querySelectorAll('.bug-slot')) PublikReport.mount({ target: el });
    gate();
  });
}
