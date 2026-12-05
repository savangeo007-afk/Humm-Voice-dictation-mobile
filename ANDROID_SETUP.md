# Android Setup for Humm

## Open in Android Studio

1. Open Android Studio.
2. Click **Open** or **File -> Open**.
3. Select the `android` folder inside this project:
   ```text
   D:\Humm Voice Dictation Mobile\android
   ```
4. Wait for Gradle sync to finish.
5. Run the `app` configuration on a connected Android device or emulator.

Select the `android` folder, not the repository root.

## Local SDK Setup

Android Studio normally creates `android/local.properties` for you. If Gradle cannot find the SDK, create that file locally with your SDK path:

```properties
sdk.dir=C\:\\Users\\User\\AppData\\Local\\Android\\Sdk
```

`android/local.properties` is intentionally ignored by git because it is machine-specific.

## Required SDK Tools

- Android SDK Platform 37.0 (the app targets API 36)
- Android SDK Build-Tools 37.0.0
- Android NDK 27.1.12297006
- CMake 3.22.1
- JDK 17
- Node 24 LTS, version 24.3.0 or later

## Build from Command Line

Run `npm ci` from the project root before the first build. If Windows CMake or Ninja reports path or quoting errors, map a free drive letter to the same checkout with `subst` and run the install and build from that short path.

```powershell
cd "D:\Humm Voice Dictation Mobile\android"
.\gradlew.bat :app:assembleDevelopmentDebug
```

The debug APK is generated at:

```text
android\app\build\outputs\apk\development\debug\app-development-debug.apk
```

Use `npm run android` from the project root to install and launch the local debug app (`com.humm.dev`). Use `:app:bundleProductionRelease` for the Google Play app (`com.hum.voice`).

## Floating pill accessibility on Android 13 and newer

Android can restrict Accessibility for a development APK installed outside
Google Play. When Android reports that Humm is restricted:

1. Select Humm in Android Accessibility to bring up the restriction notice.
2. In Humm’s Floating Pill setup or repair screen, tap **Open Humm app info**.
   You can also open Humm’s app info from Android Settings.
3. In App info, select **Allow restricted settings**. On Xiaomi, Redmi, and POCO
   with HyperOS, check the bottom of the App info page. On other Android builds,
   check the three-dot menu. Complete any Android confirmation prompts.
4. Return to Humm, open Accessibility settings again, and turn on Humm. The
   setup screen checks the grant when you return.

Public distribution should use a Google Play installation of `com.hum.voice`.
Start with a Play test track to verify the store-installed permission flow. The
release needs a signed Android App Bundle, the current Play target API level,
an approved AccessibilityService declaration, and a Play listing that documents
how Humm uses the API. Users grant Accessibility in Android Settings.

[Android restricted settings](https://support.google.com/android/answer/12623953) · [Google Play AccessibilityService policy](https://support.google.com/googleplay/android-developer/answer/10964491) · [Google Play target API requirements](https://support.google.com/googleplay/android-developer/answer/11926878)

## Release Signing

The upload key signs the `.aab` before it goes to Play Console. Google verifies
the bundle with that key's public certificate and signs downloads with the app
signing key. Use the same upload key for later releases unless it is reset in
Play Console. Keep the keystore and password outside this repository.

Provide these settings through the Gradle user-home `gradle.properties` file
or the corresponding `ORG_GRADLE_PROJECT_` environment variables:

```properties
HUMM_UPLOAD_STORE_FILE=path/to/upload-keystore.jks
HUMM_UPLOAD_STORE_PASSWORD=your-store-password
HUMM_UPLOAD_KEY_ALIAS=your-key-alias
HUMM_UPLOAD_KEY_PASSWORD=your-key-password
```

From the checkout's full path on Windows, create the Play upload and the
optional locally installable APK:

```powershell
cd android
.\gradlew.bat :app:bundleProductionRelease :app:assembleProductionRelease
```

If Ninja reports a path longer than 260 characters on this machine, add
`--init-script D:\HummUpgradeToolchain\humm-short-cmake.init.gradle` to the
command. The local Gradle script puts the app's CMake build directory at
`D:\hcxx-humm` and keeps the full checkout path for Metro.

The AAB is under `app/build/outputs/bundle/productionRelease/`. Use it for
the Play internal test track, then install the test release from Google Play
with a license tester account for purchase testing.

### Floating pill appearance and dictation

Open Floating Pill Setup or Settings > Floating Pill to preview the same size
and opacity settings used by Android's floating controls.

Android dictation is enabled by default in both development and production.
Run `npm run android` for local testing. Use
`-PhummEnableAndroidDictation=false` only when deliberately testing a build
with dictation disabled.
The development build uses the shared Humm project unless a development Supabase
URL and publishable key are configured. The backend needs both Android
dictation migrations and the `dictation-plan`, `stream-session`,
`stream-transcribe`, `transcribe`, and `translate` functions from this repo.
Check the plan endpoint on the configured backend before distributing an
Android build that uses it.

Set translation languages in Settings > Advanced Settings. Use the microphone
button to transcribe or the translation button to translate. Tap the checkmark
to finish recording.

When online, capture starts while the plan check runs. An admitted live stream
can send its buffered audio before that check returns. Privacy Mode sends the
finished recording through the batch endpoint, which also checks admission.
If the account is eligible and the device goes offline, finished recordings are
held in the encrypted queue until the backend can process them. A Free plan or
insufficient wallet credit shows a message in the floating pill. If the device
is offline and has no verified plan, connect once to check eligibility.

See the [Android v4.1 pipeline diagram](docs/humm-core-transcription-pipeline-v4.1.svg)
and its [Mermaid source](docs/humm-core-transcription-pipeline-v4.1.mermaid).
