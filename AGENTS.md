# For coding agents
Read `HANDOFF.md` first.

## publik API
- The app is listed at https://publikhq.com/peoplehunt (slug `peoplehunt`). It uses no AI models (`USES_AI = false`)
- Base URL: https://publikhq.com/api/v1
- Sign in with publik: `mobile/src/publik.js` runs at start-up in the phone apps, before the first screen; it also sends usage telemetry. The sign-in runs inside the app (embed_url), never in a browser. The website has no sign-in
- Key: per-install `pk_` from POST /installs, kept in the phone's Keychain or Keystore
- App token: `mobile/publik-app-token.txt` (public by design, committed)
- Bug button: `mobile/src/publik-report.js`. Never send test reports to the real server
- Never print or log a key
- Docs: https://publikhq.com/llms.txt, https://publikhq.com/developers, https://publikhq.com/skills/api.md
