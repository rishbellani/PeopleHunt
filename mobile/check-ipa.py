"""Checks that a built iPhone app has everything it needs. Usage: python3 check-ipa.py Peoplehunt.ipa"""
import plistlib, struct, sys, zipfile

z = zipfile.ZipFile(sys.argv[1])
names, root, bad = z.namelist(), 'Payload/App.app/', []

def check(label, ok, detail=''):
    print(('ok   ' if ok else 'FAIL ') + label, detail)
    if not ok:
        bad.append(label)

info = plistlib.loads(z.read(root + 'Info.plist'))
check('file is intact', z.testzip() is None)
check('app id', info['CFBundleIdentifier'] == 'app.peoplehunt.game', info['CFBundleIdentifier'])
check('version', bool(info.get('CFBundleShortVersionString')), f"{info.get('CFBundleShortVersionString')}, iOS {info.get('MinimumOSVersion')} or newer")
check('location when locked', 'location' in info.get('UIBackgroundModes', []))
check('location messages', all(info.get(k) for k in ('NSLocationWhenInUseUsageDescription', 'NSLocationAlwaysAndWhenInUseUsageDescription')))
check('invite links', any('peoplehunt' in t['CFBundleURLSchemes'] for t in info.get('CFBundleURLTypes', [])))
for f in ('public/index.html', 'public/app.js', 'public/style.css', 'public/vendor/leaflet.js', 'Assets.car', 'capacitor.config.json'):
    check(f, root + f in names)
check('bug report shortcut', any(i.get('UIApplicationShortcutItemType') == 'report-a-bug' for i in info.get('UIApplicationShortcutItems', [])))
check('camera message', bool(info.get('NSCameraUsageDescription')))
server = open(sys.argv[2]).read().strip() if len(sys.argv) > 2 else ''
if server:
    check('server address', server.encode() in z.read(root + 'public/native.js'), server)
binary = z.read(root + info['CFBundleExecutable'])
check('built for iPhone chips', struct.unpack('<I', binary[4:8])[0] == 0x0100000C, f'{len(binary):,} bytes')
code = binary + b''.join(z.read(n) for n in names if '.framework/' in n and '.' not in n.rsplit('/', 1)[1] and not n.endswith('/'))
for plugin in (b'BackgroundGeolocation', b'LocalNotifications', b'CapacitorHttp', b'SharePlugin', b'DevicePlugin', b'SecureStorage'):
    check('includes ' + plugin.decode(), plugin in code)
check('no signing keys inside', not any('keystore' in n for n in names))
sys.exit(1 if bad else 0)
