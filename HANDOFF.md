# Peoplehunt: handoff

For whoever picks this up next. `README.md` covers how to run and publish it.

## What it is
An original, free GPS hide-and-chase game. Hunters chase runners, parties are private and joined by access link.
The owner asked for a free game with the kinds of features Manhunt sells as Pro. It is its own game: own name, art, wording and code.
Keep it that way. Do not copy Manhunt's look or text, and do not try to unlock Manhunt's app.

## Decisions so far
- Name: Peoplehunt. Repository: `peoplehunt` under the GitHub account `rishbellani`.
- Everything is free. No ads, accounts or payments.
- Any phone can host. If the host is offline for 60 seconds, another player becomes host.
- It ships as an Android and iPhone app to sideload through Publik (publikhq.com). The web version still works.

## How it fits together
- `game.js`: all rules, no networking. `viewFor(player)` decides what each phone may see. Never send a hidden position to an opponent.
- `server.js`: one Node process, parties in memory. WebSocket for play, `POST /api/pos` for locked phones, which also returns missed alerts.
- `public/`: the app, plain JavaScript. `window.PHNative` exists only in the phone app.
- `mobile/`: Capacitor project. `build-web.js` copies `public/` into `mobile/www` and adds `src/native.js`.
- `.github/workflows/phone-apps.yml` builds the iPhone app and a test Android app. `iphone-release.yml` updates, checks and releases a finished iPhone build.

## Status
As of 2026-12-29:
- Rules tests, a three-phone browser run, host handover and simulated locked-phone tests all pass.
- The Android app builds and is signed. It has not been run on a device or emulator yet.
- First real test, 2026-12-29: two people in Safari on iPhone. Joining and tagging worked. Closing the app lost the connection; fixed by opening a fresh socket on return and whenever the server goes quiet for 6 seconds. Reveals still need a test outdoors.
- The iPhone app compiles on GitHub (first success: run 52458450787, 2026-12-29). It is unsigned and has not been run on an iPhone yet. `mobile/check-ipa.py` checks each build.
- The party server is live on Render's free plan at https://peoplehunt.onrender.com, set in `mobile/server.txt`. A two-phone simulated game passed on it.
- GitHub is often short of Macs: a job then waits 15 minutes and is cancelled with "not acquired by Runner". `macos-26-intel` got a Mac at once on 2026-12-29, so it is the default.
- The iPhone app was last built on a Mac in run 52472440839. Use that run number for `iphone-release.yml`, which puts in the current game files. No real iPhone has opened it yet.
- `phone-test.yml` first opens the real app and checks the publik sign-in page loads inside it (`signin.sh`), then plays a copy built with `PUBLIK_OFF=1` against bots on a simulated iPhone and Android phone (`test/phone/`). On 2026-12-30 it found two bugs, both fixed in 1.1.1: the app could forget the party if the phone closed it, and iPhone location waited for the notification question. With both fixes: iPhone passed 2 of 2, Android 3 of 3.
- `[skip render]` in a commit message pushes without restarting the live server, which ends running games.
- Use Node 24 or newer in `mobile/`. On older Node, npm silently installs Capacitor CLI 8, which generates projects that do not match the Capacitor 9 plugins.
- 1.1.0 adds what Publik requires: sign-in (`mobile/src/publik.js`), bug button (`mobile/src/publik-report.js`, Publik's own file, only `APP_SLUG` changed) and a long-press shortcut on the icon. Tested in a browser with a stand-in for Publik's server, never against the real one or on a real phone. Never send test bug reports to Publik's real server.
- Listed on Publik 2026-12-30: https://publikhq.com/peoplehunt. The app token is in `mobile/publik-app-token.txt`, so builds from 1.1.2 on open with the sign-in. Publik picks up a new GitHub release within a day.
- Android sends outside pages to the browser, even in a frame; `MainActivity.java` keeps publik's sign-in inside the app. `useLegacyBridge` means a framed page could reach the app's bridge, so never frame any other site.
- Releases: see "Phone apps" in the README. `mobile/refresh-ipa.py` updates the web files inside a finished .ipa, so adding the Publik token needs no new Mac build. The signing key is not on GitHub and does not need to be.
- Claude's cloud sessions may not create GitHub releases (GitHub answers 403). The owner creates them in the browser; don't work around it.

## Still to do
1. Release v1.1.2 is out and both files were checked. Publik shows it as live and scanned clean. No real phone has been tested.
2. Test on real phones outdoors, especially with the screen locked. So far only simulated phones have been used.
3. Get the iPhone app onto phones. Most players use iPhones, and the owner wants the 7-day Apple renewal solved: see "iPhone choices" in the README. TestFlight is the full fix if they pay for a developer account. `testflight.yml` is written for it but has never been run.
4. Publik's team has to set "Alternative to" (Manhunt): https://publikhq.com/report, choosing "The publik website itself". The owner's dashboard only edits the web address, setup notes and About text. The listing picture comes from the first image in the README (`listing/thumbnail.png`), so changing that file changes the picture. "Mac + iPhone" on the install box is Publik's own label for "installed from a Mac onto an iPhone".
5. Check the optional hill map (OpenTopoMap); it has not been seen loading.

## Never commit
`mobile/android/keystore.properties` and `*.keystore`. They sign Android updates; if they are lost, existing installs can't be updated.
- Publik's install box went empty on 2026-12-30, after launch, and Publik fixed it the same day when the owner wrote to them. It is now a `download` listing with the .apk and .ipa of v1.1.2. Check the box again after each new release. "Alternative to" is still not set.
- The Publik page shows no maker name, though Publik has the same owner saved as for the owner's other app, which does show "by @rishbellani". Not caused by who made the commits. Only Publik, or a public profile name on Publik, can change it.
