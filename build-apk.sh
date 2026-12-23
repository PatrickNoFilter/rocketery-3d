#!/bin/bash
# Rocketery 3D APK builder — manual aapt2 pipeline (no Gradle, daemon broken here).
# Usage: ./build-apk.sh [version]   (default 0.5.2)
# Output: dist/Rocketery3D-v<version>.apk  (old versions kept)
set -euo pipefail

APP="$HOME/workspace/rocketery-3d"
SRC="$APP/android"
SDK="$HOME/workspace/android-sdk"
export PATH="$HOME/workspace/jdk/jdk-17.0.20.1+1/bin:$PATH"
BT="$SDK/build-tools/34.0.0"
PLATFORM="$SDK/platforms/android-34/android.jar"
KS="$APP/keystore/rocketery.keystore"
# keystore password: env KSPASS or keystore/.pass (gitignored, never commit)
KSPASS="${KSPASS:-$(cat "$APP/keystore/.pass" 2>/dev/null || true)}"
if [ -z "$KSPASS" ]; then KSPASS="$(head -c 24 /dev/urandom | base64 | tr -d '/+=')"; printf '%s\n' "$KSPASS" > "$APP/keystore/.pass"; chmod 600 "$APP/keystore/.pass"; fi
ALIAS="rocketery"
VER_NAME="${1:-0.5.2}"
if [[ ! "$VER_NAME" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "error: version must be MAJOR.MINOR.PATCH, got '$VER_NAME'" >&2
  exit 1
fi
IFS=. read -r VM vm vp <<< "$VER_NAME"
VER_CODE=$((10#$VM*10000 + 10#$vm*100 + 10#$vp))
APK_NAME="Rocketery3D-v$VER_NAME.apk"
OUT="$APP/dist"
WORK="$APP/android/build-work"
echo "\$ version $VER_NAME (code $VER_CODE)"

echo "\$ keystore check"
mkdir -p "$APP/keystore" "$OUT" "$WORK"
if [ ! -f "$KS" ]; then
  keytool -genkeypair -keystore "$KS" -alias "$ALIAS" -keyalg RSA -keysize 2048 \
    -validity 10950 -storepass "$KSPASS" -keypass "$KSPASS" \
    -dname "CN=PatrickNoFilter, OU=Rocketery3D" 2>/dev/null
  echo "  generated new keystore (keep it — same cert needed for updates)"
else
  echo "  reusing existing keystore"
fi

echo "\$ sync web assets"
rm -rf "$SRC/assets/www"
mkdir -p "$SRC/assets/www/lib"
cp "$APP/www/index.html" "$APP/www/assets.js" "$APP/www/game.js" \
   "$APP/www/program.js" "$APP/www/launch.js" "$APP/www/moon.js" "$APP/www/bgm.js" "$APP/www/version.json" \
   "$SRC/assets/www/"
cp "$APP/www/lib/three.min.js" "$SRC/assets/www/lib/"
du -sh "$SRC/assets/www"

echo "\$ aapt2 compile"
rm -rf "$WORK/compiled.zip" "$WORK/gen" "$WORK/classes" "$WORK/dex"
mkdir -p "$WORK/gen" "$WORK/classes" "$WORK/dex"
"$BT/aapt2" compile --dir "$SRC/res" -o "$WORK/compiled.zip"

echo "\$ aapt2 link"
"$BT/aapt2" link -o "$WORK/app-unsigned.apk" \
  --manifest "$SRC/AndroidManifest.xml" \
  -I "$PLATFORM" -A "$SRC/assets" --java "$WORK/gen" \
  --min-sdk-version 26 --target-sdk-version 34 \
  --version-code "$VER_CODE" --version-name "$VER_NAME" \
  "$WORK/compiled.zip"

echo "\$ javac"
javac -encoding UTF-8 --release 8 -cp "$PLATFORM" -d "$WORK/classes" \
  $(find "$WORK/gen" "$SRC/src" -name "*.java")

echo "\$ d8"
"$BT/d8" --lib "$PLATFORM" --min-api 26 --output "$WORK/dex" \
  $(find "$WORK/classes" -name "*.class")

echo "\$ add classes.dex"
python3 - "$WORK/app-unsigned.apk" "$WORK/dex/classes.dex" <<'EOF'
import sys, zipfile
apk, dex = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk, 'a', zipfile.ZIP_DEFLATED) as z:
    z.write(dex, 'classes.dex')
print("  classes.dex added")
EOF

echo "\$ zipalign"
"$BT/zipalign" -p -f 4 "$WORK/app-unsigned.apk" "$OUT/$APK_NAME"

echo "\$ apksigner sign"
KSPASS="$KSPASS" "$BT/apksigner" sign --ks "$KS" --ks-key-alias "$ALIAS" \
  --ks-pass env:KSPASS --key-pass env:KSPASS \
  "$OUT/$APK_NAME"

echo "\$ verify"
"$BT/apksigner" verify --print-certs "$OUT/$APK_NAME" | sed -n "1,4p"
"$BT/aapt2" dump badging "$OUT/$APK_NAME" | sed -n "1,8p"
echo "\$ md5 + size"
md5sum "$OUT/$APK_NAME"
ls -la "$OUT/$APK_NAME"
echo "DONE"
