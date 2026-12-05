package com.humm

import android.content.Context
import android.content.SharedPreferences
import android.graphics.drawable.GradientDrawable
import kotlin.math.roundToInt

internal data class FloatingPillAppearance(
  val sizeDp: Int = DEFAULT_SIZE,
  val opacityPercent: Int = 100,
) {
  val opacity: Float get() = opacityPercent / 100f

  fun pixels(context: Context, referenceDp: Int): Int =
    (context.resources.displayMetrics.density * referenceDp * sizeDp / MIN_SIZE).roundToInt()

  fun surface(context: Context, radius: Int) = GradientDrawable().apply {
    setColor(0xFF2A2A2A.toInt())
    setStroke(context.resources.displayMetrics.density.roundToInt(), 0xFF454545.toInt())
    cornerRadius = pixels(context, radius).toFloat()
  }

  companion object {
    const val MIN_SIZE = 48
    const val DEFAULT_SIZE = 56
    const val MAX_SIZE = 72
    const val MIN_OPACITY = 20
    const val MAX_OPACITY = 100
    private const val SIZE_KEY = "appearance_size_dp"
    private const val OPACITY_KEY = "appearance_opacity_percent"
    const val LIVE_PREVIEW_KEY = "live_transcription_preview"

    fun preferences(context: Context): SharedPreferences =
      context.getSharedPreferences("humm_floating_pill", Context.MODE_PRIVATE)

    fun read(preferences: SharedPreferences) = FloatingPillAppearance(
      preferences.getInt(SIZE_KEY, DEFAULT_SIZE).coerceIn(MIN_SIZE, MAX_SIZE),
      preferences.getInt(OPACITY_KEY, MAX_OPACITY).coerceIn(MIN_OPACITY, MAX_OPACITY),
    )

    fun save(preferences: SharedPreferences, appearance: FloatingPillAppearance) {
      preferences.edit()
        .putInt(SIZE_KEY, appearance.sizeDp.coerceIn(MIN_SIZE, MAX_SIZE))
        .putInt(OPACITY_KEY, appearance.opacityPercent.coerceIn(MIN_OPACITY, MAX_OPACITY))
        .apply()
    }

    fun uses(key: String?) = key == SIZE_KEY || key == OPACITY_KEY
  }
}
