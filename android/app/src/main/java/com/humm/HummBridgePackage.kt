package com.humm

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

/**
 * Package that registers [HummBridgeModule] with the React Native bridge.
 */
class HummBridgePackage : ReactPackage {

  override fun createNativeModules(
    reactContext: ReactApplicationContext
  ): List<NativeModule> = listOf(
    HummBridgeModule(reactContext),
    ProfilePhotoModule(reactContext),
  )

  override fun createViewManagers(
    reactContext: ReactApplicationContext
  ): List<ViewManager<*, *>> = listOf(
    FloatingPillAppearanceManager(),
    TutorialVideoManager(),
  )
}
