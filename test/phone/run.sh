#!/bin/bash
# Plays the installed phone app against bots. Usage: test/phone/run.sh ios|android [server address]
# Needs one running simulator or emulator with the app installed, and Maestro.
set -uo pipefail
P=$1 SERVER=${2:-https://peoplehunt.onrender.com} HERE=$(cd "$(dirname "$0")" && pwd) OUT=$PWD/phone-test
APP=app.peoplehunt.game; export MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_DISABLE_UPDATE_CHECK=true MAESTRO_DRIVER_STARTUP_TIMEOUT=240000
rm -rf "$OUT"; mkdir -p "$OUT"; cd "$OUT"
curl -s --retry 5 --retry-all-errors --max-time 90 "$SERVER/health" >/dev/null
node "$HERE/party.js" "$SERVER" "$OUT" & BOTS=$!
if [ "$P" = ios ]; then
  xcrun simctl privacy booted grant location-always $APP
  xcrun simctl location booted start --speed=2 --interval=1 40.7800,-73.9600 40.7812,-73.9600 40.7800,-73.9600 40.7812,-73.9600 40.7800,-73.9600 40.7812,-73.9600 40.7800,-73.9600 40.7812,-73.9600 40.7800,-73.9600
else
  adb shell settings put global hide_error_dialogs 1 # the emulator's own home screen sometimes freezes and covers the app
  for G in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION POST_NOTIFICATIONS; do adb shell pm grant $APP android.permission.$G; done
  (i=0; while [ ! -e "$OUT/end" ]; do i=$((i+1)); adb emu geo fix -73.9600 "$(awk "BEGIN{printf \"%.6f\", 40.78+($i%60)*0.00002}")" >/dev/null 2>&1; sleep 1; done) &
fi
for _ in $(seq 60); do [ -e link ] && break; sleep 1; done
RC=0
flow() { maestro test --no-ansi "${@:2}" "$HERE/$1.yaml" || { echo "FAIL  the $1 steps"; RC=1; }; }
flow join -e LINK="$(cat link)"
if [ $RC = 0 ]; then
if [ "$P" = ios ]; then xcrun simctl launch booted com.apple.Preferences >/dev/null; else adb shell input keyevent HOME; sleep 1; adb shell input keyevent SLEEP; fi
touch away; sleep 45; touch back
[ "$P" = android ] && { adb shell input keyevent WAKEUP; adb shell wm dismiss-keyguard; }
flow back; flow reopen; sleep 8
touch end; wait $BOTS || RC=1
else touch end; kill $BOTS; fi
if [ "$P" = ios ]; then ls ~/Library/Logs/DiagnosticReports 2>/dev/null | grep -i '^App' && { echo 'FAIL  the app crashed'; RC=1; }
else adb logcat -d -b crash | grep -A25 $APP && { echo 'FAIL  the app crashed'; RC=1; }
  adb logcat -d | grep "ANR in $APP" && { echo 'FAIL  the app froze'; RC=1; }; fi
# Small copies of the screenshots go in the log, so they can be read without downloading anything.
find "$OUT" ~/.maestro/tests -name '*.png' 2>/dev/null | sort | while read -r F; do
  if [ "$P" = ios ]; then sips -s format jpeg -s formatOptions 45 -Z 760 "$F" --out s.jpg >/dev/null; else python3 -c "import sys;from PIL import Image;i=Image.open(sys.argv[1]).convert('RGB');i.thumbnail((760,760));i.save('s.jpg',quality=45)" "$F"; fi
  echo "SHOT-START $(basename "$F")"; base64 < s.jpg | tr -d '\n' | fold -w 900; echo; echo SHOT-END
done
[ $RC = 0 ] && echo 'PHONE TEST PASS' || echo 'PHONE TEST FAIL'
exit $RC
