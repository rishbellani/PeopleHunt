"""Puts the current web files and version into an iPhone app that is already built, so a change to the game needs no Mac.
Only for changes in public/ and mobile/src. A new plugin or a change in mobile/ios needs a real build.
Usage: npm run web, then python3 refresh-ipa.py old.ipa new.ipa"""
import json, pathlib, plistlib, re, sys, zipfile

here = pathlib.Path(__file__).parent
root, www = 'Payload/App.app/', here / 'www'
fresh = {root + 'public/' + f.relative_to(www).as_posix(): f.read_bytes() for f in www.rglob('*') if f.is_file()}
assert root + 'public/index.html' in fresh, 'run "npm run web" first'
build = re.search(r'CURRENT_PROJECT_VERSION = (\d+);', (here / 'ios/App/App.xcodeproj/project.pbxproj').read_text())[1]
with zipfile.ZipFile(sys.argv[1]) as old, zipfile.ZipFile(sys.argv[2], 'w', zipfile.ZIP_DEFLATED) as new:
    for item in old.infolist():  # keeps each file's permissions, which the program file needs to start
        data = fresh.pop(item.filename, None) or old.read(item)
        if item.filename == root + 'Info.plist':
            info = plistlib.loads(data)
            info['CFBundleShortVersionString'] = json.loads((here / 'package.json').read_text())['version']
            info['CFBundleVersion'] = build
            ours = plistlib.loads((here / 'ios/App/App/Info.plist').read_bytes())
            info.update({k: v for k, v in ours.items() if k.endswith('UsageDescription')})  # iOS closes an app that lacks one
            data = plistlib.dumps(info, fmt=plistlib.FMT_BINARY)
        new.writestr(item, data)
    for name, data in fresh.items():
        item = zipfile.ZipInfo(name)
        item.compress_type, item.external_attr = zipfile.ZIP_DEFLATED, 0o100644 << 16
        new.writestr(item, data)
