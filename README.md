# Peoplehunt

![Peoplehunt: hide and chase your friends across a real place](https://raw.githubusercontent.com/rishbellani/PeopleHunt/main/listing/thumbnail.png)

A free GPS game of hide and chase for friends on separate phones. No ads or payments.

Made by [@rishbellani](https://github.com/rishbellani).

Peoplehunt is a free alternative to Manhunt. It is a separate game with its own code and art, and is not connected to Manhunt.

## Download

### [PeopleHunt for iPhone](https://github.com/rishbellani/PeopleHunt/releases/latest/download/Peoplehunt.ipa)
1. On a Mac or Windows computer, press the link above to get `Peoplehunt.ipa`. Don't double-click the file.
2. Install [Sideloadly](https://sideloadly.io), plug in your iPhone, drag the file in and press **Start**.
3. On the iPhone, trust your Apple ID in **Settings > General > VPN & Device Management**, and turn on **Developer Mode** in **Settings > Privacy & Security**.

With a free Apple ID the app stops opening after 7 days. Repeat step 2 to renew it.

### [PeopleHunt for Android](https://github.com/rishbellani/PeopleHunt/releases/latest/download/Peoplehunt.apk)
1. On your Android phone, press the link above to get `Peoplehunt.apk`.
2. Open the file. If the phone asks, allow installs from your browser, then press **Install**.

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
2. Put the address in `mobile/server.txt`.
3. Build the signed Android app on the computer that has the signing key (below), and make a draft release with it.
4. Run **Actions > Phone apps** for the iPhone build. Then run **iPhone file for a release** with that run's number and the release's tag.
5. Publish the draft. A change to only the game files can reuse the last iPhone build: skip straight to the second half of step 4.

If no address is built in, the app asks for one, and also learns it from an access link.
Keep the signing key private and backed up. Without it, nobody can update an installed app.

### iPhone choices
Apple limits apps signed with a free Apple ID to 7 days. That can't be switched off in the app, but there are ways to live with it:
- **Web version:** open the access link in Safari. Nothing to install or renew, but the screen has to stay on.
- **AltStore or SideStore with `Peoplehunt.ipa`:** these can renew the app in the background before the 7 days run out.
- **TestFlight:** needs the $99 a year Apple Developer Program. Friends install from a link, with no computer, and each build lasts 90 days. 

To use TestFlight, after joining the program:
1. In App Store Connect, create an app with the bundle ID `app.peoplehunt.game`.
2. Under **Users and Access > Integrations**, create a team API key with the Admin role and download it once.
3. In the GitHub repository's **Settings > Secrets and variables > Actions**, add the variable `APPLE_TEAM_ID` and the secrets `APPLE_KEY_ID`, `APPLE_ISSUER_ID` and `APPLE_API_KEY` (the contents of the `.p8` file). Never put these in the code.
4. Run **Actions > Send to TestFlight**.


To build Android yourself (Node 24, Java 21 and the Android SDK): `cd mobile && npm ci && npm run android`.

To build the iPhone app yourself, on a Mac with Xcode and Node 24: `./mobile/build-iphone.sh`. It makes `Peoplehunt.ipa`.

On Publik, the installed app opens with **Sign in with publik** and has a **Report a Bug** button. The sign-in is switched on by `mobile/publik-app-token.txt`, which Publik gives out after the app is listed. The website has neither.

## Good to know
- In the web version, keep the screen on. Phones pause location for web pages in the background. Closing the app does not lose your place: it reconnects when you come back. The phone apps don't have this limit.
- iPhones don't tell websites their battery level, so on the web it only shows for Android players using Chrome.
- Locations are held in memory, sent only to the party, and wiped when a game ends. Nothing is saved to disk. The map companies see which map area each phone loads.
- Mark roads, water and private land as off-limits before you play.

## Files
`game.js` rules, `server.js` web server, `public/` the app, `mobile/` the phone apps, `test/` rules tests (`npm test`), whole games played by bots (`npm run bots`) and many bots on a running server (`npm run load`), `HANDOFF.md` where the project stands.

Map data © OpenStreetMap contributors. Uses Capacitor, Leaflet, qrcode-generator (MIT) and the National Park typeface (OFL).
