#!/bin/bash
# Opens the real app and checks that it starts with Sign in with publik, and that the sign-in page stays inside the app.
# It stops there: nobody signs in. Each run counts as one new install on publik. Usage: test/phone/signin.sh ios|android
set -uo pipefail
P=$1 HERE=$(cd "$(dirname "$0")" && pwd) OUT=$PWD/phone-signin APP=app.peoplehunt.game RC=0
export MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_DISABLE_UPDATE_CHECK=true MAESTRO_DRIVER_STARTUP_TIMEOUT=240000
rm -rf "$OUT" ~/.maestro/tests; mkdir -p "$OUT"; cd "$OUT"
if [ "$P" = ios ]; then
  # The test tool can't see inside the iPhone app, so a script in the test copy presses the button. Look at the screenshots.
  echo "addEventListener('load', () => setTimeout(() => document.getElementById('gate-go').click(), 25000));" > "$IOS_APP/public/autoplay.js"
  sed -i '' 's#</body>#<script src="/autoplay.js"></script></body>#' "$IOS_APP/public/index.html"
  xcrun simctl install booted "$IOS_APP"; xcrun simctl launch booted $APP
  sleep 18; xcrun simctl io booted screenshot signin-1.png; sleep 40; xcrun simctl io booted screenshot signin-2.png
else
  adb shell settings put global hide_error_dialogs 1; sleep 20; adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null
  maestro test --no-ansi "$HERE/signin.yaml" || RC=1
fi
. "$HERE/shots.sh"; rm -rf ~/.maestro/tests
[ $RC = 0 ] && echo 'ok   sign-in steps' || echo 'FAIL sign-in steps'
exit $RC
