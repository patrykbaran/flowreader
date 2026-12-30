#!/bin/sh
# Builds build/flowreader-tv.apk, without Gradle. The address of the reader's Firebase database comes from
# tv/android/database.txt, which stays out of the repository. Without it the app is the trial with a built-in text.
# Signed with this computer's standard Android debug key: fine for installing by hand, not for a store.
set -eu
cd "$(dirname "$0")/../.."
SDK="${ANDROID_HOME:-/usr/local/share/android-commandlinetools}"; T="$SDK/build-tools/35.0.1"; JAR="$SDK/platforms/android-34/android.jar"; A=tv/android; O=build/tv
DB="$(cat "$A/database.txt" 2>/dev/null | tr -d '[:space:]' || true)"
rm -rf "$O"; mkdir -p "$O/assets/web" "$O/classes" "$O/dex"
FLOW_DB="${DB%/}" FLOW_OUT="../$O/assets/web" npx vite build -c tv/vite.config.ts --logLevel warn
"$T/aapt2" compile --dir "$A/res" -o "$O/res.zip"
"$T/aapt2" link -I "$JAR" --manifest "$A/AndroidManifest.xml" -A "$O/assets" -o "$O/base.apk" "$O/res.zip"
javac -Xlint:-options -source 8 -target 8 -classpath "$JAR" -d "$O/classes" $(find "$A/src" -name '*.java')
"$T/d8" --release --min-api 24 --lib "$JAR" --output "$O/dex" $(find "$O/classes" -name '*.class')
(cd "$O/dex" && zip -q ../base.apk classes.dex)
"$T/zipalign" -f 4 "$O/base.apk" "$O/aligned.apk"
"$T/apksigner" sign --ks "$HOME/.android/debug.keystore" --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey --out build/flowreader-tv.apk "$O/aligned.apk"
"$T/apksigner" verify build/flowreader-tv.apk
rm -rf "$O"; ls -l build/flowreader-tv.apk
