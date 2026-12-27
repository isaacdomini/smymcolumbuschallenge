# Mobile CI setup (Fastlane + GitHub Actions)

Android builds run on a self-hosted runner on cdlxs01 (inside the `fastlane` container).
iOS builds run on GitHub-hosted `macos-latest` runners.

Releases are triggered by pushing a tag like `v2.0.1`, or manually from the Actions tab
(**Android release** / **iOS release** -> *Run workflow*). Branch pushes don't publish anything.
On a tag push the version name is taken from the tag (`v2.0.1` -> `2.0.1`).

| Platform | App ID |
| --- | --- |
| Android (`applicationId`) | `com.tesarsoft.smym.christiangames` |
| iOS (bundle ID) | `com.tesarsoft.smym.biblegames` |

## Android

### Runner on cdlxs01
- Labels: `self-hosted`, `linux`, `cdlxs01`
- Runs inside the `fastlane` container so `/secrets` and the Gradle cache are available
- Needs Node.js, JDK 21, Fastlane, and the Android SDK with `platform-tools`, `platforms;android-35`, `build-tools;35.0.0`

### Files in `/home/isaac/servers/fastlane/secrets` (mounted at `/secrets`)
| File | Purpose |
| --- | --- |
| `/secrets/upload-keystore.jks` | Upload keystore used to sign the release AAB |
| `/secrets/play-store-key.json` | Google Play service account key |

Used only when the matching GitHub secret isn't set.

### GitHub secrets
| Secret | Purpose |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | `base64 -w0 upload-keystore.jks` |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | Key alias |
| `ANDROID_KEY_PASSWORD` | Key password |
| `PLAY_STORE_JSON_KEY` | Contents of the service account JSON |

The Gradle build reads `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`.
Optional: `ANDROID_VERSION_CODE` / `ANDROID_VERSION_NAME` (or `-PandroidVersionCode=` / `-PandroidVersionName=`).
If `ANDROID_VERSION_CODE` isn't set, Fastlane uses one more than the highest version code on any Play track.

### One-time Google Play setup
1. Upload the first AAB for the app manually in Play Console (the API can't create the first release).
2. Turn on Play App Signing.
3. Create a Google Cloud service account, enable the Google Play Android Developer API, and download its JSON key.
4. In Play Console -> Users and permissions, invite the service account with release permissions for this app.
5. Put the key at `/secrets/play-store-key.json` or save it as the `PLAY_STORE_JSON_KEY` secret.

### Lanes (run from `android/`)
```bash
fastlane android build_release            # signed AAB if ANDROID_KEYSTORE_PATH is set
fastlane android build_release apk:true   # also build the APK
fastlane android deploy                   # build + upload to internal
fastlane android deploy track:beta release_status:draft
fastlane android bump_version_code
```

## iOS

### GitHub secrets
| Secret | Purpose |
| --- | --- |
| `APP_STORE_CONNECT_API_KEY_KEY_ID` | API key ID |
| `APP_STORE_CONNECT_API_KEY_ISSUER_ID` | Issuer ID |
| `APP_STORE_CONNECT_API_KEY_KEY` | Base64 of the `.p8` file: `base64 -i AuthKey_XXXX.p8` |
| `IOS_DIST_CERTIFICATE_BASE64` | Base64 of the Apple Distribution certificate exported as `.p12` |
| `IOS_DIST_CERTIFICATE_PASSWORD` | Password for that `.p12` |
| `IOS_PROVISIONING_PROFILE_BASE64` | Base64 of the App Store profile for `com.tesarsoft.smym.biblegames` |

Optional: `IOS_BUILD_NUMBER` (defaults to latest TestFlight build + 1), `IOS_VERSION_NAME`, `APPLE_TEAM_ID` (defaults to `9U7QNFPALD`).

### One-time App Store Connect setup
1. Make sure the app record exists for `com.tesarsoft.smym.biblegames` (team `9U7QNFPALD`).
2. Users and Access -> Integrations -> App Store Connect API: create a key with the App Manager role and download the `.p8` (it can only be downloaded once).
3. Create an Apple Distribution certificate, export it as `.p12`.
4. Create an App Store provisioning profile for the bundle ID that includes the Push Notifications and Associated Domains capabilities, and download it.

### Lanes (run from `ios/`)
```bash
fastlane ios build_release   # signed IPA only
fastlane ios beta            # build + upload to TestFlight
fastlane ios release         # build + upload to App Store Connect, no review submission
```
