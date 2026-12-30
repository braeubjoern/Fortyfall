#!/bin/bash
# Builds the iOS app for iPhone and iPad without a signature and packs it as Fortyfall-<version>-ios.ipa.
# AltStore signs it on the player's side, with their own Apple ID. Needs a Mac with Xcode, and the web part and
# `npx cap sync ios` first (see mobile/README.md).
#   bash mobile/scripts/ios-ipa.sh [out dir, default mobile/ios/App/build]
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
app="$root/mobile/ios/App"
mkdir -p "${1:-$app/build}"
out=$(cd "${1:-$app/build}" && pwd)
version=$(node -p 'require(process.argv[1]).version' "$root/package.json")
test -f "$app/App/public/index.html" || { echo "The web files are missing: run npx cap sync ios first." >&2; exit 1; }

work=$(mktemp -d)
trap 'rm -rf "${work:?}"' EXIT
(cd "$app" && xcodebuild -project App.xcodeproj -scheme App -configuration Release -sdk iphoneos \
  -destination 'generic/platform=iOS' -derivedDataPath "$work/derived" CODE_SIGNING_ALLOWED=NO build) > "$work/log.txt" 2>&1 \
  || { grep -E 'error:' "$work/log.txt" | sort -u >&2; tail -5 "$work/log.txt" >&2; exit 1; }

mkdir "$work/Payload"
ditto "$work/derived/Build/Products/Release-iphoneos/App.app" "$work/Payload/App.app"
plist="$work/Payload/App.app/Info.plist"
built=$(plutil -extract CFBundleShortVersionString raw "$plist")
test "$built" = "$version" || { echo "The app is $built, package.json is $version: run node mobile/scripts/ios-version.mjs" >&2; exit 1; }
ipa="$out/Fortyfall-$version-ios.ipa"
rm -f "$ipa"
(cd "$work" && zip -qry "$ipa" Payload)
echo "$ipa: $(plutil -extract CFBundleIdentifier raw "$plist") $built ($(plutil -extract CFBundleVersion raw "$plist"))"
