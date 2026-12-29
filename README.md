# Peoplehunt

A free GPS game of hide and chase for friends on separate phones. No accounts, ads or payments.

## How a game works
1. One person taps **Host a party** and shares the access link (or QR code).
2. Friends open the link, or tap **Join a party** and paste it.
3. The host sets the play area and rules, then starts. Runners hide, hunters chase, and the map reveals runners every few minutes.

Any phone can host, and up to 500 separate parties can run at once. If a host drops out for a minute, someone else in that party becomes host.

## Put it online
Phones only share their location with sites on `https://`, so friends can't join a copy running on your own computer.
Put this folder in a GitHub repository, then on render.com choose **New > Blueprint** and pick that repository; `render.yaml` does the rest.
Any host that runs Node 20 or newer and supports WebSockets also works: `npm ci`, then `npm start`. Run a single instance.
Free plans may sleep when nobody is playing, so the first visit can be slow. A restart ends any running games.

## Try it on a computer
    npm ci
    npm start
Open http://localhost:3000, host a party, add a practice bot and start.

## Phone apps
`mobile/` holds the Android and iPhone apps. They keep sharing your location with your party while the phone is locked, and send alerts for reveals and nearby hunters.

1. Put the server online first (above). Its `https://` address goes into the apps.
2. In the GitHub repository, open **Settings > Secrets and variables > Actions**. Put the address in `mobile/server.txt` (or the variable `PEOPLEHUNT_SERVER`), and add two secrets: `ANDROID_KEYSTORE_BASE64` (the keystore file as base64) and `ANDROID_KEYSTORE_PROPERTIES` (the contents of `keystore.properties`).
3. Push a tag such as `v1.0.0`. GitHub builds `Peoplehunt.apk` and `Peoplehunt.ipa` and attaches them to a release.

If no address is built in, the app asks for one, and also learns it from an access link.
Keep the signing key private and backed up. Without it, nobody can update an installed app.

### iPhone choices
Apple limits apps signed with a free Apple ID to 7 days. That can't be switched off in the app, but there are ways to live with it:
- **Web version:** open the access link in Safari. Nothing to install or renew, but the screen has to stay on.
- **AltStore or SideStore with `Peoplehunt.ipa`:** these can renew the app in the background before the 7 days run out.
- **TestFlight:** needs the $99 a year Apple Developer Program. Friends install from a link, with no computer, and each build lasts 90 days. `phone-apps.yml` doesn't upload to TestFlight yet.


To build Android yourself (Node 24, Java 21 and the Android SDK): `cd mobile && npm ci && npm run android`.

## Good to know
- In the web version, keep the screen on. Phones pause location for web pages in the background. Closing the app does not lose your place: it reconnects when you come back. The phone apps don't have this limit.
- iPhones don't tell websites their battery level, so on the web it only shows for Android players using Chrome.
- Locations are held in memory, sent only to the party, and wiped when a game ends. Nothing is saved to disk. The map companies see which map area each phone loads.
- Mark roads, water and private land as off-limits before you play.

## Files
`game.js` rules, `server.js` web server, `public/` the app, `mobile/` the phone apps, `test/` rules tests (`npm test`), whole games played by bots (`npm run bots`) and many bots on a running server (`npm run load`), `HANDOFF.md` where the project stands.

Map data © OpenStreetMap contributors. Uses Capacitor, Leaflet, qrcode-generator (MIT) and the National Park typeface (OFL).
