#!/bin/bash
set -euo pipefail

# Xcode Cloud post-clone: install JS deps and CocoaPods so the iOS archive
# has node_modules, the Capacitor placeholder web assets, and Pods available.

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export HOMEBREW_NO_AUTO_UPDATE=1

if ! command -v node >/dev/null 2>&1; then
  brew install node
fi

if ! command -v pod >/dev/null 2>&1; then
  brew install cocoapods
fi

cd "${CI_PRIMARY_REPOSITORY_PATH:-$(cd "$(dirname "$0")/../../.." && pwd)}"

export PUPPETEER_SKIP_DOWNLOAD=true

npm ci

# capacitor.config.ts uses webDir "capacitor-shell" and loads the live site
# through server.url, so the Vite web build is not needed for the native archive.
npx cap sync ios

# cap sync already runs pod install; run it again explicitly like ios-release.yml.
cd ios/App
pod install
