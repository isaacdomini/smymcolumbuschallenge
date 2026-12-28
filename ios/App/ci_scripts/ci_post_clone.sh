#!/bin/bash
set -euo pipefail

# Xcode Cloud post-clone: install JS deps, build the web assets, and install
# CocoaPods so the iOS archive has node_modules, dist, and Pods available.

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

# capacitor.config.ts uses webDir "dist", so build the web app before syncing.
npm run build

npx cap sync ios

# cap sync already runs pod install; run it again explicitly like ios-release.yml.
cd ios/App
pod install
