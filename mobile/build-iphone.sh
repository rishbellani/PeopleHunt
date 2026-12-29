#!/bin/bash
# Builds Peoplehunt.ipa. Needs a Mac with Xcode and Node 24 or newer.
# The file has no signature: the sideloading tool adds one with the player's own Apple ID.
set -euo pipefail
cd "$(dirname "$0")"
[ "$(uname)" = Darwin ] || { echo 'iPhone apps can only be built on a Mac.'; exit 1; }
xcodebuild -version >/dev/null 2>&1 || { echo 'Install Xcode from the App Store, open it once, then run this again.'; exit 1; }
[ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -ge 24 ] || { echo 'Install Node 24 or newer from nodejs.org, then run this again.'; exit 1; }
npm ci && npm run web && npx cap sync ios
cd ios/App
rm -rf build Payload ../../../Peoplehunt.ipa
xcodebuild -project App.xcodeproj -scheme App -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath build CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" build
mkdir Payload && cp -R build/Build/Products/Release-iphoneos/App.app Payload/
zip -qry ../../../Peoplehunt.ipa Payload && rm -rf Payload
cd ../../.. && python3 mobile/check-ipa.py Peoplehunt.ipa mobile/server.txt
echo "Done: $PWD/Peoplehunt.ipa"
