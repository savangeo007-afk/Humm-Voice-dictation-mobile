package com.humm

import android.content.Context
import android.content.res.Configuration

internal object HummKeyboardSizing {
  private fun key(config: Configuration) = "height_${config.orientation}_${config.smallestScreenWidthDp}"

  fun height(context: Context, config: Configuration): Int {
    val fallback = if (config.orientation == Configuration.ORIENTATION_LANDSCAPE) {
      (config.screenHeightDp * .5f).toInt().coerceIn(200, 260)
    } else (config.screenHeightDp * .36f).toInt().coerceIn(280, 360)
    return context.getSharedPreferences("humm_keyboard_layout", Context.MODE_PRIVATE)
      .getInt(key(config), fallback)
  }

  fun remember(context: Context, heightPixels: Int) {
    val config = context.resources.configuration
    val height = (heightPixels / context.resources.displayMetrics.density + .5f).toInt()
    if (height !in 160..(config.screenHeightDp * .7f).toInt()) return
    context.getSharedPreferences("humm_keyboard_layout", Context.MODE_PRIVATE)
      .edit().putInt(key(config), height).apply()
  }
}
