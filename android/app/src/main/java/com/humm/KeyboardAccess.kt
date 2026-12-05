package com.humm

import android.app.Activity
import android.app.StatusBarManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.os.Build
import android.provider.Settings
import android.view.inputmethod.InputMethodManager

internal object KeyboardAccess {
  enum class State(val value: String) {
    UNAVAILABLE("unavailable"), DISABLED("disabled"), ENABLED("enabled"), SELECTED("selected"),
  }

  fun state(context: Context): State {
    if (!BuildConfig.ANDROID_DICTATION_ENABLED ||
      !context.packageManager.hasSystemFeature(PackageManager.FEATURE_INPUT_METHODS)) {
      return State.UNAVAILABLE
    }
    val manager = context.getSystemService(InputMethodManager::class.java) ?: return State.UNAVAILABLE
    val component = ComponentName(context, HummInputMethodService::class.java)
    if (manager.enabledInputMethodList.none { it.component == component }) return State.DISABLED
    val selected = if (Build.VERSION.SDK_INT >= 34) {
      manager.currentInputMethodInfo?.component
    } else {
      Settings.Secure.getString(context.contentResolver, Settings.Secure.DEFAULT_INPUT_METHOD)
        ?.let(ComponentName::unflattenFromString)
    }
    return if (selected == component) State.SELECTED else State.ENABLED
  }

  fun openSettings(activity: Activity): Boolean {
    for (action in listOf(Settings.ACTION_INPUT_METHOD_SETTINGS, Settings.ACTION_SETTINGS)) {
      if (runCatching { activity.startActivity(Intent(action)) }.isSuccess) return true
    }
    return false
  }

  fun addTile(activity: Activity, onResult: (String) -> Unit) {
    if (Build.VERSION.SDK_INT < 33 || !BuildConfig.ANDROID_DICTATION_ENABLED) {
      onResult("unavailable")
      return
    }
    val statusBar = activity.getSystemService(StatusBarManager::class.java)
    if (statusBar == null) {
      onResult("unavailable")
      return
    }
    val request = runCatching {
      statusBar.requestAddTileService(
        ComponentName(activity, HummKeyboardTileService::class.java),
        activity.getText(R.string.humm_keyboard_name),
        Icon.createWithResource(activity, R.drawable.ic_humm_keyboard_tile),
        activity.mainExecutor,
      ) { result ->
        onResult(when (result) {
          StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED ->
            "added"
          StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED ->
            "already_added"
          StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_NOT_ADDED ->
            "declined"
          else ->
            "unavailable"
        })
      }
    }
    if (request.isFailure) onResult("unavailable")
  }
}
