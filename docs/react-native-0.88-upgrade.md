# React Native 0.88 Android migration

Migration date: December 3, 2026. This record covers the foundation for Android subscriptions. The approved deliverable is a development APK. The [Android billing plan](https://app.notion.com/p/429ea77abcb18168b713eb06fbf99e60) remains the specification for future purchase flows and backend work.

## Versions and build identities

| Area | Version or identifier |
| --- | --- |
| React Native and React | 0.88.1 and 19.3.0 |
| JavaScript tools | Node 24 LTS, React Native CLI 20.2.0, TypeScript 6.0.3, Jest 29 |
| Android tools | JDK 17, Gradle 9.4.1, AGP 9.2.1, Kotlin 2.2.10, NDK 27.1.12297006, CMake 3.22.1 |
| Android API levels | Minimum 24, compile 37, target 36 |
| Native runtime | Hermes and the React Native New Architecture |
| Android application IDs | Development com.humm.dev, production com.hum.voice |
| Device storage | MMKV 4.3.2 with Nitro Modules 0.35.10 |
| Animations | Reanimated 4.8.0 with Worklets 0.14.1 |
| Android billing | react-native-iap 14.7.20 and OpenIAP Google 1.3.28 |
| iOS build configuration | CocoaPods and iOS 15.1 minimum |

Lucide was updated to 0.511.0, the first release with a declared React 19 peer range. The Android-only IAP dependency declares Billing 8.3.0 through OpenIAP Google. Gradle resolved Billing and Billing KTX 8.3.0 in the development build. The generated development manifest targets API 36 and contains the billing permission and version metadata. Notifee 9.1.8 resolves its core 202108261754 from the Maven repository bundled with the npm package.

## Upgrade invariants

- Keep the existing working tree on main. The pre-upgrade local checkpoint contains the tracked patch, untracked source backup, and a same-package development APK for the update test.
- The Kotlin accessibility service, microphone foreground service, overlay, and dictation workers own the Android recording and insertion path. Register the existing native modules and the appearance view on the New Architecture host. Start the React runtime without opening an activity when dictation needs a headless session.
- MMKV opens the same mmkv.default and per-account stores. Preserve the keys, legacy ownership guard, and auth adapter. Preserve native preferences, the encrypted outbox location, and worker identities.
- The app still uses the existing backend APIs. The native IAP dependency is preparation for the subscription implementation and has no purchase entry point in this phase.

## Verification baseline

The pre-upgrade checkout passed the TypeScript check, 50 Jest tests, and 13 Android unit tests. Repository-wide ESLint already reported formatting and style violations. On the upgraded stack, the clean npm lockfile reinstall, TypeScript check, all 50 Jest tests across 11 suites, and Android Metro bundling passed. The standalone lockfile reinstall ran offline with scripts disabled. The remaining ESLint rule counts match the overlapping baseline rules.

Run the Android development checks from this checkout. See [Android setup](../ANDROID_SETUP.md) for the toolchain. A short subst path can help CMake on Windows.

    npm ci
    npx tsc --noEmit
    npm test -- --runInBand --watch=false
    cd android
    .\gradlew.bat :app:testDevelopmentDebugUnitTest :app:assembleDevelopmentDebug

To validate the shared iOS bootstrap on macOS, use Xcode 16.1 or later and run the CocoaPods install and simulator build from this checkout.

    npm ci
    bundle install
    (cd ios && bundle exec pod install)
    xcodebuild -workspace ios/Humm.xcworkspace -scheme Humm -configuration Debug -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build

## Device acceptance

The connected POCO F6 is on Android 16 with 4 KB pages. The installed development app has target SDK 34 and the same signing certificate as the saved baseline APK. Its MMKV directory contained four files before the upgrade. Metro returned HTTP 200 for the Android development bundle.

Use an isolated emulator or the owner's device testing session. Install over the matching-signature 0.73 APK with test data seeded in the old build. Confirm stored account state, local history, preferences, pending writes, and encrypted dictation items open after the upgrade. Test Home and onboarding, clipboard, photo picker, and haptics. Exercise the pill with third-party keyboards, editor switches, microphone denial, notification actions, and an offline retry after process restart. Verify Android 16 system bars, cutouts, predictive back, and keyboard insets. Use a dedicated test account for checks that need live backend data.

## Development APK and verification

- Gradle 9.4.1 assembled the development APK and passed all 13 Android unit tests with the ARM64 architecture selected.
- APK path: `android/app/build/outputs/apk/development/debug/app-development-debug.apk`.
- Package `com.humm.dev`, ABI `arm64-v8a`, minimum API 24, target API 36, and Play Billing Library 8.3.0 verified from the APK.
- The APK signing certificate matches the development app previously installed on the POCO. The build passed the 16 KB ZIP alignment check, and all 22 packaged ARM64 libraries have ELF load segments aligned to at least 16 KB.
- APK SHA-256: `65b6aec2f4e335a1a91978d25eef910c98984000e0710859ea096034fc5bae85`.
- Installation, in-place data migration, and hands-on app checks are reserved for the owner. macOS build and iOS simulator checks also remain pending.
