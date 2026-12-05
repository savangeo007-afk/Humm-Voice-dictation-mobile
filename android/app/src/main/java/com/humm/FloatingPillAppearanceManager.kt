package com.humm

import android.content.Context
import android.content.SharedPreferences
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import kotlin.math.roundToInt

internal class FloatingPillAppearanceManager : SimpleViewManager<FloatingPillAppearancePanel>() {
  override fun getName() = "HummPillAppearance"
  override fun createViewInstance(context: ThemedReactContext) = FloatingPillAppearancePanel(context)
}

internal class FloatingPillAppearancePanel(context: Context) : LinearLayout(context) {
  private val preferences = FloatingPillAppearance.preferences(context)
  private var appearance = FloatingPillAppearance.read(preferences)
  private val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
    if (FloatingPillAppearance.uses(key)) refresh()
  }

  private val maximumPreview = FloatingPillAppearance(sizeDp = FloatingPillAppearance.MAX_SIZE)
  private val preview = ImageView(context).apply {
    val inset = maximumPreview.pixels(context, 10)
    setPadding(inset, inset, inset, inset)
    background = maximumPreview.surface(context, 14)
    setImageResource(R.drawable.ic_humm_logo)
    imageTintList = ColorStateList.valueOf(Color.WHITE)
    scaleType = ImageView.ScaleType.FIT_CENTER
    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
  }

  private val size = Adjustment(
    R.string.pill_appearance_size,
    FloatingPillAppearance.MIN_SIZE, FloatingPillAppearance.MAX_SIZE, 2,
    { context.getString(R.string.pill_appearance_size_value, it) },
  ) { update(appearance.copy(sizeDp = it)) }

  private val opacity = Adjustment(
    R.string.pill_appearance_opacity,
    FloatingPillAppearance.MIN_OPACITY, FloatingPillAppearance.MAX_OPACITY, 5,
    { context.getString(R.string.pill_appearance_opacity_value, it) },
  ) { update(appearance.copy(opacityPercent = it)) }

  init {
    orientation = VERTICAL
    val stage = FrameLayout(context).apply {
      background = GradientDrawable().apply {
        setColor(0xFF2D3240.toInt())
        cornerRadius = dp(12).toFloat()
      }
      clipToOutline = true
      addView(ImageView(context).apply {
        setImageResource(R.drawable.pill_preview_wallpaper)
        scaleType = ImageView.ScaleType.CENTER_CROP
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
      }, FrameLayout.LayoutParams(-1, -1))
      val previewSize = maximumPreview.pixels(context, 48)
      addView(preview, FrameLayout.LayoutParams(previewSize, previewSize, Gravity.CENTER))
      foreground = GradientDrawable().apply {
        setColor(Color.TRANSPARENT)
        setStroke(dp(1), 0xFF535B6D.toInt())
        cornerRadius = dp(12).toFloat()
      }
    }
    addView(stage, LayoutParams(-1, dp(96)).apply { bottomMargin = dp(12) })
    addView(size.label, LayoutParams(-1, -2))
    addView(size.slider, LayoutParams(-1, dp(48)))
    addView(opacity.label, LayoutParams(-1, -2).apply { topMargin = dp(4) })
    addView(opacity.slider, LayoutParams(-1, dp(48)))
    showAppearance()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    preferences.registerOnSharedPreferenceChangeListener(listener)
    refresh()
  }

  override fun onDetachedFromWindow() {
    preferences.unregisterOnSharedPreferenceChangeListener(listener)
    super.onDetachedFromWindow()
  }

  private fun refresh() {
    val latest = FloatingPillAppearance.read(preferences)
    if (latest == appearance) return
    appearance = latest
    showAppearance()
  }

  private fun update(value: FloatingPillAppearance) {
    if (appearance == value) return
    appearance = value
    showAppearance()
    FloatingPillAppearance.save(preferences, value)
  }

  private fun showAppearance() {
    val scale = appearance.sizeDp.toFloat() / FloatingPillAppearance.MAX_SIZE
    preview.scaleX = scale
    preview.scaleY = scale
    preview.alpha = appearance.opacity
    size.show(appearance.sizeDp)
    opacity.show(appearance.opacityPercent)
  }

  private fun dp(value: Int) = (resources.displayMetrics.density * value).roundToInt()

  private inner class Adjustment(
    title: Int,
    private val minimum: Int,
    maximum: Int,
    private val step: Int,
    private val display: (Int) -> String,
    onChange: (Int) -> Unit,
  ) {
    private val valueText = TextView(context).apply {
      setTextColor(0xFFD0D0D0.toInt())
      textSize = 14f
      includeFontPadding = false
    }

    val label = LinearLayout(context).apply {
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
      addView(TextView(context).apply {
        setText(title)
        setTextColor(Color.WHITE)
        textSize = 14f
        includeFontPadding = false
      }, LayoutParams(0, -2, 1f))
      addView(valueText)
    }

    val slider = SeekBar(context).apply {
      max = (maximum - minimum) / step
      contentDescription = context.getString(title)
      progressTintList = ColorStateList.valueOf(0xFFE5E5E5.toInt())
      progressBackgroundTintList = ColorStateList.valueOf(0xFF525252.toInt())
      thumbTintList = ColorStateList.valueOf(Color.WHITE)
      setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
        override fun onProgressChanged(bar: SeekBar, progress: Int, fromUser: Boolean) {
          if (fromUser) onChange(minimum + progress * step)
        }
        override fun onStartTrackingTouch(bar: SeekBar) = Unit
        override fun onStopTrackingTouch(bar: SeekBar) = Unit
      })
    }

    fun show(current: Int) {
      val text = display(current)
      valueText.text = text
      if (Build.VERSION.SDK_INT >= 30) slider.stateDescription = text
      slider.progress = (current - minimum) / step
    }
  }
}
