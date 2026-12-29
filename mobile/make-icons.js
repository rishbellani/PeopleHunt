'use strict';
// Draws every Android and iPhone icon and splash from public/icon.svg. Needs Playwright with Chromium.
const fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const res = path.join(__dirname, 'android/app/src/main/res'), ios = path.join(__dirname, 'ios/App/App/Assets.xcassets');
const svg = fs.readFileSync(path.join(__dirname, '../public/icon.svg'), 'utf8');
const mark = svg.slice(svg.indexOf('<g fill="none" stroke="#7a1fa2"'), svg.lastIndexOf('</svg>'));
const view = (inner, box = '0 0 512 512') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${inner}</svg>`;
(async () => {
  const b = await chromium.launch(), p = await b.newPage();
  const draw = async (file, w, h, html, clear) => {
    await p.setViewportSize({ width: w, height: h });
    await p.setContent(`<style>*{margin:0}body{width:${w}px;height:${h}px;display:grid;place-items:center;overflow:hidden;background:${clear ? 'transparent' : '#f6c350'}}svg{display:block}</style>${html}`);
    await p.screenshot({ path: file, omitBackground: !!clear });
  };
  const sized = (s, w) => s.replace('<svg ', `<svg width="${w}" height="${w}" `);
  for (const [d, k] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
    const dir = path.join(res, 'mipmap-' + d), s = 48 * k, f = 108 * k;
    await draw(path.join(dir, 'ic_launcher.png'), s, s, `<div style="border-radius:22%;overflow:hidden">${sized(svg, s)}</div>`, true);
    await draw(path.join(dir, 'ic_launcher_round.png'), s, s, `<div style="border-radius:50%;overflow:hidden">${sized(svg, s)}</div>`, true);
    await draw(path.join(dir, 'ic_launcher_foreground.png'), f, f, sized(view(mark), f * 0.62), true);
  }
  for (const dir of fs.readdirSync(res).filter((d) => d.startsWith('drawable'))) {
    const file = path.join(res, dir, 'splash.png'); if (!fs.existsSync(file)) continue;
    const buf = fs.readFileSync(file), w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
    await draw(file, w, h, sized(view(mark), Math.min(w, h) * 0.45));
  }
  await draw(path.join(ios, 'AppIcon.appiconset/AppIcon-512@2x.png'), 1024, 1024, sized(svg, 1024));
  for (const n of ['', '-1', '-2']) await draw(path.join(ios, `Splash.imageset/splash-2732x2732${n}.png`), 2732, 2732, sized(view(mark), 760));
  await b.close();
})();
