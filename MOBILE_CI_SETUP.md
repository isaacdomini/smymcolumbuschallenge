# Mobile CI setup (Fastlane + GitHub Actions)

Android builds run on GitHub-hosted `ubuntu-latest` runners.
iOS builds run on GitHub-hosted `macos-latest` runners.

Store publishing only happens from `main`. Both workflows run automatically when a `v*`
tag is pushed (for example `v2.1.0`), and can also be started manually from the Actions tab
(**Android release** / **iOS release** -> *Run workflow*).
Pushes to `main` itself don't publish anything.

To release, merge to `main` first, then tag the release commit and push the tag:
```bash
git checkout main
git pull
git tag v2.1.0
git push origin v2.1.0
```
Bump the version in the app before tagging the next release, since the stores reject a
build whose version was already released.

Before uploading, each workflow checks whether the run may publish and sets `can_publish`:
- A pushed `v*` tag publishes only if the tagged commit is on `origin/main`. A `v*` tag on a
  commit that isn't on `main` only builds the app.
- A manual run publishes only when it is run on `main`, or on a `v*` tag that is on `main`.
- Any other run only builds the app (AAB / IPA) and uploads it as a workflow artifact; it
  never uploads to Google Play, TestFlight or App Store Connect.
Runs of each workflow share one concurrency group (`android-release` / `ios-release`), so
two releases never publish to the same store at the same time, and a running build is
never cancelled by a newer push.

A release uploads the build together with the store listing:
- Android: the signed AAB goes to the Google Play `internal` track, along with the listing text, icon and feature graphic from `android/fastlane/metadata/android/`.
- iOS: the signed IPA goes to App Store Connect, along with the metadata from `ios/fastlane/metadata/`. Nothing is submitted for Apple review (`submit_for_review: false`).

Screenshots are only uploaded when they exist (`android/fastlane/metadata/android/en-US/images/phoneScreenshots/` or `ios/fastlane/screenshots/en-US/`). None are checked in yet, so screenshots are skipped and the listings keep whatever screenshots are already in the stores.

| Platform | App ID |
| --- | --- |
| Android (`applicationId`) | `com.tesarsoft.smym.christiangames` |
| iOS (bundle ID) | `com.tesarsoft.smym.biblegames` |

## Android

### Runner
- GitHub-hosted `ubuntu-latest`
- Node.js comes from `.tool-versions`, Java is Temurin 21, and Ruby 3.3 installs the gems from `android/Gemfile` / `android/Gemfile.lock`
- The workflow checks for `platforms;android-35`, `platforms;android-36` (the app's `compileSdkVersion`) and `build-tools;35.0.0`, and installs any that are missing with `sdkmanager`

### Manual run options
| Input | Values | Default |
| --- | --- | --- |
| `track` | `internal`, `alpha`, `beta`, `production` | `internal` |
| `release_status` | `completed`, `draft` | `completed` |
| `skip_upload` | build the AAB only | `false` |
| `skip_assets` | upload the build without the store listing text and graphics | `false` |

### GitHub secrets
| Secret | Purpose |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | `base64 -w0 upload-keystore.jks` |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | Key alias |
| `ANDROID_KEY_PASSWORD` | Key password |
| `PLAY_STORE_JSON_KEY` | Contents of the service account JSON |

If `ANDROID_KEYSTORE_BASE64` or `PLAY_STORE_JSON_KEY` isn't set, the workflow falls back to `/secrets/upload-keystore.jks` or `/secrets/play-store-key.json` when those files exist (they were mounted on the old self-hosted runner). Before uploading, the workflow checks these secrets and fails with an error naming any that are missing.

The Gradle build reads `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`.
Optional: `ANDROID_VERSION_CODE` / `ANDROID_VERSION_NAME` (or `-PandroidVersionCode=` / `-PandroidVersionName=`).
If `ANDROID_VERSION_CODE` isn't set, Fastlane uses one more than the highest version code on any Play track.

### Store listing files
```
android/fastlane/metadata/android/en-US/
  title.txt                  (max 30 characters)
  short_description.txt      (max 80 characters)
  full_description.txt       (max 4000 characters)
  changelogs/default.txt     (max 500 characters, used for every version code)
  images/icon.png            (512x512)
  images/featureGraphic.png  (1024x500, no alpha)
  images/phoneScreenshots/   (optional)
```

### One-time Google Play setup
1. Upload the first AAB for the app manually in Play Console (the API can't create the first release).
2. Turn on Play App Signing.
3. Create a Google Cloud service account, enable the Google Play Android Developer API, and download its JSON key.
4. In Play Console -> Users and permissions, invite the service account with release permissions for this app, including permission to manage store presence.
5. Save the key as the `PLAY_STORE_JSON_KEY` secret.

### Lanes (run from `android/`)
```bash
bundle exec fastlane android build_release            # signed AAB if ANDROID_KEYSTORE_PATH is set
bundle exec fastlane android build_release apk:true   # also build the APK
bundle exec fastlane android deploy                   # build + upload to internal, with the store listing
bundle exec fastlane android deploy track:beta release_status:draft
bundle exec fastlane android deploy skip_assets:true  # build + upload, leave the store listing alone
bundle exec fastlane android upload_assets            # store listing text and graphics only, no new build
bundle exec fastlane android bump_version_code
```
`SKIP_STORE_ASSETS=true` does the same as `skip_assets:true`.

## iOS

### Runner
- GitHub-hosted `macos-latest`
- Ruby 3.3 installs the gems from `ios/Gemfile` / `ios/Gemfile.lock`

### Manual run options
| Input | Values | Default |
| --- | --- | --- |
| `destination` | `appstore`, `testflight` | `appstore` |
| `skip_upload` | build the IPA only | `false` |
| `skip_assets` | upload the build without App Store metadata and screenshots | `false` |

Tag pushes have no `destination` input, so they upload to App Store Connect with the store listing and don't submit for review.

### GitHub secrets
| Secret | Purpose |
| --- | --- |
| `APP_STORE_CONNECT_API_KEY_KEY_ID` | API key ID |
| `APP_STORE_CONNECT_API_KEY_ISSUER_ID` | Issuer ID |
| `APP_STORE_CONNECT_API_KEY_KEY` | Base64 of the `.p8` file: `base64 -i AuthKey_XXXX.p8` |
| `IOS_DIST_CERTIFICATE_BASE64` | Base64 of the Apple Distribution certificate exported as `.p12` |
| `IOS_DIST_CERTIFICATE_PASSWORD` | Password for that `.p12` |
| `IOS_PROVISIONING_PROFILE_BASE64` | Base64 of the App Store profile for `com.tesarsoft.smym.biblegames` |

Before running Fastlane, the workflow checks the API key, certificate and profile secrets and fails with an error naming any that are missing.

Optional: `IOS_BUILD_NUMBER` (defaults to latest TestFlight build + 1), `IOS_VERSION_NAME`, `APPLE_TEAM_ID` (defaults to `9U7QNFPALD`).

### Store listing files
```
ios/fastlane/metadata/
  copyright.txt              (2026 TesarSoft)
  primary_category.txt       (GAMES)
  en-US/
    name.txt                 (max 30 characters)
    subtitle.txt             (max 30 characters)
    description.txt          (max 4000 characters)
    keywords.txt             (max 100 characters, commas without spaces)
    promotional_text.txt     (max 170 characters)
    release_notes.txt
    support_url.txt
    marketing_url.txt
    privacy_url.txt
ios/fastlane/screenshots/en-US/   (optional)
```

### One-time App Store Connect setup
1. Make sure the app record exists for `com.tesarsoft.smym.biblegames` (team `9U7QNFPALD`).
2. Users and Access -> Integrations -> App Store Connect API: create a key with the App Manager role and download the `.p8` (it can only be downloaded once).
3. Create an Apple Distribution certificate, export it as `.p12`.
4. Create an App Store provisioning profile for the bundle ID that includes the Push Notifications and Associated Domains capabilities, and download it.

### Lanes (run from `ios/`)
```bash
bundle exec fastlane ios build_release   # signed IPA only
bundle exec fastlane ios beta            # build + upload to TestFlight
bundle exec fastlane ios release         # build + upload to App Store Connect with the store listing, no review submission
bundle exec fastlane ios release skip_assets:true   # build + upload, leave the store listing alone
bundle exec fastlane ios upload_assets   # metadata and screenshots only, no new build
```
`SKIP_STORE_ASSETS=true` does the same as `skip_assets:true`.
