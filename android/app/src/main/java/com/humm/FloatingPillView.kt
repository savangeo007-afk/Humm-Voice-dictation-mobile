package com.humm

import android.animation.ValueAnimator
import android.content.Context
import android.content.SharedPreferences
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.animation.PathInterpolator
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.core.view.doOnPreDraw
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.roundToInt

enum class DictationMode { TRANSCRIPTION, TRANSLATION }

enum class PillState { HIDDEN, READY, CHOOSER, STARTING, RECORDING, PROCESSING, QUEUED, RETRY, COPY, ERROR }

internal class FloatingPillView(context: Context, private val actions: Actions) : FrameLayout(context) {
  interface Actions {
    fun openChooser()
    fun choose(mode: DictationMode)
    fun cancel()
    fun finish()
    fun retry()
    fun copy()
    fun openResolution()
    fun drag(action: Int, x: Float, y: Float): Boolean = false
    fun closeChooser() {}
  }

  private val openEase = PathInterpolator(0.2f, 0f, 0f, 1f)
  private val closeEase = PathInterpolator(0.4f, 0f, 1f, 1f)
  private var content: LinearLayout? = null
  private var meter: WaveformView? = null
  private var draftView: TextView? = null
  private var currentDraft: String? = null
  private var state = PillState.HIDDEN
  private var currentMessage: String? = null
  private var latestTransition = 0
  private var anchorRight = false
  private val appearancePreferences = FloatingPillAppearance.preferences(context)
  private var appearance = FloatingPillAppearance.read(appearancePreferences)
  private val appearanceListener = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
    if (FloatingPillAppearance.uses(key)) refreshAppearance()
    if (key == FloatingPillAppearance.LIVE_PREVIEW_KEY) showDraft(currentDraft)
  }

  val buttonSize: Int get() = controlPixels(48)
  val draftInsetTop: Int get() = draftView?.takeIf { it.visibility == VISIBLE }
    ?.let { it.measuredHeight + dp(6) } ?: 0

  init {
    clipChildren = false
    clipToPadding = false
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    appearancePreferences.registerOnSharedPreferenceChangeListener(appearanceListener)
    refreshAppearance()
  }

  override fun onDetachedFromWindow() {
    appearancePreferences.unregisterOnSharedPreferenceChangeListener(appearanceListener)
    super.onDetachedFromWindow()
  }

  private fun refreshAppearance() {
    val next = FloatingPillAppearance.read(appearancePreferences)
    if (appearance == next) return
    val sizeChanged = appearance.sizeDp != next.sizeDp
    appearance = next
    if (state == PillState.HIDDEN) return
    if (sizeChanged) render(state, currentMessage, immediate = true)
    else {
      content?.findViewWithTag<View>(VOICE_ROW)?.alpha = next.opacity
      draftView?.alpha = next.opacity
    }
  }

  fun anchorOnRight(onRight: Boolean) {
    if (anchorRight == onRight) return
    anchorRight = onRight
    for (index in 0 until childCount) align(getChildAt(index) as LinearLayout)
  }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (event.actionMasked == MotionEvent.ACTION_OUTSIDE) {
      if (state == PillState.CHOOSER) actions.closeChooser()
      return false
    }
    return super.dispatchTouchEvent(event)
  }

  fun render(next: PillState, message: String? = null, immediate: Boolean = false, onHidden: () -> Unit = {}) {
    if (!immediate && state == next && currentMessage == message) {
      if (next == PillState.HIDDEN && childCount == 0) onHidden()
      return
    }
    val previous = state
    state = next
    currentMessage = message
    val transition = ++latestTransition
    val old = content
    if (old != null) {
      old.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
      old.descendantFocusability = FOCUS_BLOCK_DESCENDANTS
      old.findViewWithTag<LinearLayout>(VOICE_ROW)?.let { row ->
        repeat(row.childCount) { row.getChildAt(it).isEnabled = false }
      }
    }
    for (index in childCount - 1 downTo 0) {
      val stale = getChildAt(index)
      stale.animate().cancel()
      if (stale !== old) removeViewAt(index)
    }

    content = null
    meter = null
    draftView = null
    if (next != PillState.RECORDING && next != PillState.PROCESSING) currentDraft = null
    val animate = !immediate && animationsEnabled(context)
    val goingIn = if (anchorRight) -dp(7).toFloat() else dp(7).toFloat()
    val incoming = if (next == PillState.HIDDEN) null else buildState(next, message)
    val recordingToProcessing = previous == PillState.RECORDING && next == PillState.PROCESSING
    if (incoming != null) {
      content = incoming
      addView(incoming, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))
      align(incoming)
      showDraft(currentDraft)
      if (animate) {
        incoming.alpha = 0f
        incoming.translationX = if (recordingToProcessing) 0f else -goingIn
        incoming.animate().alpha(1f).translationX(0f).setDuration(200L)
          .setInterpolator(openEase).start()
      }
    }
    if (animate && old != null) {
      old.animate().alpha(0f).translationX(if (recordingToProcessing) 0f else -goingIn)
        .setDuration(160L).setInterpolator(closeEase).withEndAction {
          removeView(old)
          if (next == PillState.HIDDEN && latestTransition == transition) onHidden()
        }.start()
    } else {
      if (old != null) removeView(old)
      if (next == PillState.HIDDEN) onHidden()
    }
  }

  fun waveform(levels: FloatArray) {
    meter?.update(levels)
  }

  fun showDraft(draft: String?) {
    currentDraft = draft
    val view = draftView ?: return
    val visible = appearancePreferences.getBoolean(FloatingPillAppearance.LIVE_PREVIEW_KEY, true) &&
      !draft.isNullOrBlank()
    val wasVisible = view.visibility == VISIBLE
    view.visibility = if (visible) VISIBLE else GONE
    if (view.text == draft.orEmpty() && (wasVisible || !visible)) return
    view.text = draft.orEmpty()
    if (visible) view.doOnPreDraw {
      if (view !== draftView || currentDraft != draft) return@doOnPreDraw
      val contentHeight = view.height - view.totalPaddingTop - view.totalPaddingBottom
      view.scrollTo(0, ((view.layout?.height ?: 0) - contentHeight).coerceAtLeast(0))
    }
  }

  private fun align(view: LinearLayout) {
    val edge = if (anchorRight) Gravity.RIGHT else Gravity.LEFT
    view.gravity = edge
    view.layoutParams = (view.layoutParams as LayoutParams).apply { gravity = Gravity.TOP or edge }
  }

  private fun buildState(next: PillState, message: String?): LinearLayout {
    val group = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
    val row = LinearLayout(context).apply {
      tag = VOICE_ROW
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      alpha = appearance.opacity
      layoutDirection = View.LAYOUT_DIRECTION_LTR
    }
    if (next == PillState.RECORDING || next == PillState.PROCESSING) {
      val preview = TextView(context).apply {
        setTextColor(Color.WHITE)
        textSize = 13f
        maxWidth = dp(224)
        maxHeight = dp(112)
        alpha = appearance.opacity
        background = surface(10)
        setPadding(dp(10), dp(6), dp(10), dp(6))
        visibility = GONE
      }
      draftView = preview
      group.addView(preview, LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT).apply {
        bottomMargin = dp(6)
      })
    }
    group.addView(row, LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))
    when (next) {
      PillState.READY -> row.addControl(logo())
      PillState.CHOOSER -> {
        row.addControl(button(R.drawable.ic_humm_mic, R.string.pill_transcribe) {
          actions.choose(DictationMode.TRANSCRIPTION)
        })
        row.addControl(button(R.drawable.ic_humm_translate, R.string.pill_translate) {
          actions.choose(DictationMode.TRANSLATION)
        })
      }
      PillState.STARTING, PillState.RECORDING, PillState.PROCESSING -> {
        val recording = next == PillState.RECORDING
        val processing = next == PillState.PROCESSING
        row.addControl(button(R.drawable.ic_humm_close, R.string.pill_cancel, round = true) {
          actions.cancel()
        }.apply {
          isEnabled = !processing
          if (processing) alpha = 0.38f
        })
        row.addControl(recordingCapsule(recording, processing), 76)
        row.addControl(button(R.drawable.ic_humm_check, R.string.pill_finish, round = true) {
          actions.finish()
        }.apply {
          isEnabled = recording
          if (!recording) alpha = 0.38f
        })
      }
      PillState.RETRY, PillState.COPY, PillState.ERROR, PillState.QUEUED -> {
        val action = when (next) {
          PillState.RETRY -> button(R.drawable.ic_humm_retry, R.string.pill_retry, action = actions::retry)
          PillState.COPY -> button(R.drawable.ic_humm_clipboard, R.string.pill_copy, action = actions::copy)
          PillState.ERROR -> button(R.drawable.ic_humm_warning, R.string.pill_resolve, action = actions::openResolution)
          else -> null
        }
        if (anchorRight && action != null) row.addControl(action)
        row.addControl(logo(draggable = false))
        if (!anchorRight && action != null) row.addControl(action)
      }
      PillState.HIDDEN -> Unit
    }

    val status = message ?: when (next) {
      PillState.QUEUED -> context.getString(R.string.pill_queued)
      else -> null
    }
    if (!status.isNullOrBlank()) {
      group.addView(TextView(context).apply {
        text = status
        setTextColor(Color.WHITE)
        textSize = 13f
        maxWidth = dp(224)
        background = surface(10)
        setPadding(dp(10), dp(6), dp(10), dp(6))
        accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
      }, LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT).apply {
        topMargin = dp(6)
      })
    }
    return group
  }

  private fun logo(draggable: Boolean = true): ImageButton =
    button(R.drawable.ic_humm_logo, R.string.pill_open, iconSize = 28, action = actions::openChooser).apply {
      if (draggable) {
        setOnTouchListener { view, event ->
          val dragging = actions.drag(event.actionMasked, event.rawX, event.rawY)
          if (dragging) view.isPressed = false
          dragging
        }
      }
    }

  private fun button(
    icon: Int,
    label: Int,
    round: Boolean = false,
    iconSize: Int = 24,
    action: () -> Unit,
  ): ImageButton = ImageButton(context).apply {
    setImageResource(icon)
    imageTintList = ColorStateList.valueOf(Color.WHITE)
    scaleType = android.widget.ImageView.ScaleType.FIT_CENTER
    background = RippleDrawable(ColorStateList.valueOf(0x26FFFFFF), surface(if (round) 24 else 14), null)
    val inset = controlPixels((48 - iconSize) / 2)
    setPadding(inset, inset, inset, inset)
    contentDescription = context.getString(label)
    isFocusable = true
    minimumWidth = buttonSize
    minimumHeight = buttonSize
    setOnClickListener { action() }
  }

  private fun recordingCapsule(recording: Boolean, processing: Boolean): FrameLayout =
    FrameLayout(context).apply {
      background = surface(24)
      contentDescription = context.getString(when {
        recording -> R.string.pill_recording
        processing -> R.string.pill_processing
        else -> R.string.pill_starting
      })
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
      accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
      if (recording) {
        val wave = WaveformView(context)
        meter = wave
        addView(wave, LayoutParams(controlPixels(60), controlPixels(26), Gravity.CENTER))
      } else {
        if (animationsEnabled(context)) {
          addView(ProgressBar(context).apply {
            indeterminateTintList = ColorStateList.valueOf(Color.WHITE)
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
          }, LayoutParams(controlPixels(20), controlPixels(20), Gravity.CENTER))
        } else {
          addView(View(context).apply {
            background = GradientDrawable().apply {
              shape = GradientDrawable.OVAL
              setColor(Color.WHITE)
            }
          }, LayoutParams(dp(6), dp(6), Gravity.CENTER))
        }
      }
    }

  private fun surface(radius: Int) = appearance.surface(context, radius)

  private fun controlPixels(referenceDp: Int) = appearance.pixels(context, referenceDp)

  private fun LinearLayout.addControl(child: View, width: Int = 48) {
    addView(child, LinearLayout.LayoutParams(controlPixels(width), buttonSize).apply {
      if (childCount > 0) leftMargin = dp(8)
    })
  }

  private fun dp(value: Int) = (resources.displayMetrics.density * value).roundToInt()

  companion object {
    private const val VOICE_ROW = "voice-row"

    fun animationsEnabled(context: Context): Boolean =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ValueAnimator.areAnimatorsEnabled()
      else Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f
  }
}

private class WaveformView(context: Context) : View(context) {
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
  private val amplitudes = FloatArray(9)
  private val desired = FloatArray(9)
  private val density = resources.displayMetrics.density
  private val motionEnabled = FloatingPillView.animationsEnabled(context)
  private var lastFrame = 0L
  private var lastUpdate = 0L

  fun update(levels: FloatArray) {
    for (index in desired.indices) {
      val source = if (levels.isEmpty()) 0f else levels[(index * levels.lastIndex) / desired.lastIndex]
      desired[index] = if (source.isFinite()) source.coerceIn(0f, 1f) else 0f
    }
    val now = SystemClock.uptimeMillis()
    if (now - lastFrame > 64L) lastFrame = now - 16L
    lastUpdate = now
    invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    val now = SystemClock.uptimeMillis()
    val elapsed = if (lastFrame == 0L) 16L else (now - lastFrame).coerceIn(1L, 64L)
    lastFrame = now
    val stroke = 2f * density
    val spacing = 3f * density
    val trackWidth = amplitudes.size * (stroke + spacing) - spacing
    val firstX = (width - trackWidth) / 2
    val maxBar = if (motionEnabled) height - 4f * density else 7f * density
    var running = false
    for (index in amplitudes.indices) {
      val goal = if (now - lastUpdate > 160) 0f else desired[index]
      val response = if (goal > amplitudes[index]) 55f else 95f
      amplitudes[index] += (goal - amplitudes[index]) * (1f - exp(-elapsed / response))
      if (abs(goal - amplitudes[index]) < 0.005f) amplitudes[index] = goal else running = true
      val barHeight = stroke + (maxBar - stroke) * amplitudes[index]
      val left = firstX + index * (stroke + spacing)
      val top = (height - barHeight) / 2f
      canvas.drawRoundRect(left, top, left + stroke, top + barHeight, stroke / 2f, stroke / 2f, paint)
    }
    if (running || (now - lastUpdate <= 160 && desired.any { it > 0f })) postInvalidateOnAnimation()
  }
}
