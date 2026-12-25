#!/bin/sh
# Usage: scripts/ios-shell/build.sh OUT_DIR [book.epub ...]   Builds OUT_DIR/FlowReaderShell.app from dist/.
set -e
here=$(cd "$(dirname "$0")" && pwd); root="$here/../.."; app="$1/FlowReaderShell.app"; shift
rm -rf "$app"; mkdir -p "$app/web/test"
cp -R "$root/dist/." "$app/web/"
for b in "$@"; do cp "$b" "$app/web/test/"; done
cp "$here/test.js" "$app/test.js"
cat > "$app/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.flowreader.shell</string><key>CFBundleName</key><string>FlowReader</string><key>CFBundleExecutable</key><string>shell</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleShortVersionString</key><string>1</string><key>CFBundleVersion</key><string>1</string>
<key>LSRequiresIPhoneOS</key><true/><key>MinimumOSVersion</key><string>17.4</string><key>UILaunchScreen</key><dict/><key>UIDeviceFamily</key><array><integer>1</integer></array>
<key>UISupportedInterfaceOrientations</key><array><string>UIInterfaceOrientationPortrait</string><string>UIInterfaceOrientationLandscapeLeft</string><string>UIInterfaceOrientationLandscapeRight</string></array></dict></plist>
P
xcrun -sdk iphonesimulator swiftc -O -target "$(uname -m)-apple-ios17.4-simulator" "$here/main.swift" -o "$app/shell"
echo "$app"
