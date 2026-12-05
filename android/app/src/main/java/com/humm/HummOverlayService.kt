package com.humm

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.PixelFormat
import android.graphics.Rect
import android.os.Binder
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import android.util.DisplayMetrics
import android.util.Log
import android.view.Gravity
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.WindowInsets
import android.view.WindowManager
import kotlin.math.abs
import kotlin.math.roundToInt

class HummOverlayService : Service() {
  companion object {
    private const val TAG = "HummOverlay"
    private val main = Handler(Looper.getMainLooper())
    private var instance: HummOverlayService? = null
    private var pending: Presentation? = null
    private var hapticsEnabled = true
    private var keyboardBounds: Rect? = null

    fun render(state: PillState, message: String? = null, draft: String? = null) = onMain {
      val requested = Presentation(state, message, draft)
      pending = requested
      instance?.presentFromController(requested)
    }

    fun waveform(levels: FloatArray) {
      if (Looper.myLooper() == Looper.getMainLooper()) {
        instance?.pill?.waveform(levels)
      } else {
        val copied = levels.copyOf()
        main.post { instance?.pill?.waveform(copied) }
      }
    }

    fun pulse(count: Int) = onMain { instance?.vibrate(count) }

    fun setHapticsEnabled(enabled: Boolean) = onMain { hapticsEnabled = enabled }

    fun setKeyboardBounds(bounds: Rect?) = onMain {
      if (keyboardBounds != bounds) {
        keyboardBounds = bounds
        instance?.reposition()
      }
    }

    fun isAttached(): Boolean = instance?.windowAdded == true

    private fun onMain(action: () -> Unit) {
      if (Looper.myLooper() == Looper.getMainLooper()) action() else main.post { action() }
    }
  }

  private data class Presentation(val state: PillState, val message: String? = null, val draft: String? = null)

  private val windowManager by lazy { getSystemService(WINDOW_SERVICE) as WindowManager }
  private val positions by lazy { getSharedPreferences("humm_floating_pill", Context.MODE_PRIVATE) }
  private var pill: FloatingPillView? = null
  private var layout: WindowManager.LayoutParams? = null
  private var windowAdded = false
  private var bound = false
  private val binder = Binder()
  private var presentation = Presentation(PillState.HIDDEN)
  private var chooserReturn = Presentation(PillState.READY)
  private var xFraction = 0.92f
  private var yFraction = 0.38f
  private var dragX = 0f
  private var dragY = 0f
  private var dragFromX = 0f
  private var dragFromY = 0f
  private var dragged = false
  private var nextPulse = 0L

  override fun onCreate() {
    super.onCreate()
    instance = this
    xFraction = positions.getFloat("x_fraction", xFraction)
    yFraction = positions.getFloat("y_fraction", yFraction)
  }

  override fun onBind(intent: Intent?): IBinder {
    bound = true
    val requested = pending
    if (requested != null && requested.state != PillState.HIDDEN) attach(requested)
    else notifyHidden()
    return binder
  }

  override fun onUnbind(intent: Intent?): Boolean {
    bound = false
    detach()
    return false
  }

  override fun onDestroy() {
    val wasBound = bound
    val expected = DictationController.expectsPill()
    bound = false
    if (instance === this) instance = null
    detach()
    if (wasBound && expected) FloatingPillNotifier.report(this, PillHealthIssue.SERVICE_STOPPED)
    super.onDestroy()
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    reposition()
  }

  private fun attach(requested: Presentation) {
    if (!Settings.canDrawOverlays(this)) {
      FloatingPillNotifier.report(this, PillHealthIssue.OVERLAY_OFF)
      notifyHidden(attachmentFailed = true)
      return
    }
    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    } else {
      @Suppress("DEPRECATION")
      WindowManager.LayoutParams.TYPE_PHONE
    }
    val params = WindowManager.LayoutParams(
      WindowManager.LayoutParams.WRAP_CONTENT,
      WindowManager.LayoutParams.WRAP_CONTENT,
      type,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
        WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
      PixelFormat.TRANSLUCENT,
    )
    val view = FloatingPillView(this, object : FloatingPillView.Actions {
      override fun openChooser() {
        chooserReturn = presentation
        pulse(1)
        present(Presentation(PillState.CHOOSER))
      }

      override fun closeChooser() = present(chooserReturn)

      override fun choose(mode: DictationMode) {
        if (presentation.state != PillState.CHOOSER) return
        pulse(1)
        DictationController.choose(mode)
      }

      override fun cancel() = DictationController.cancel()
      override fun finish() = DictationController.finish()
      override fun retry() = DictationController.retry()
      override fun copy() = DictationController.copy()
      override fun openResolution() = DictationController.openResolution()

      override fun drag(action: Int, x: Float, y: Float): Boolean = dragPill(action, x, y)
    })
    layout = params
    pill = view
    updatePosition(view, params)
    present(requested)
    view.setOnApplyWindowInsetsListener { _, insets ->
      view.post { reposition() }
      insets
    }
    view.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> reposition() }
    try {
      windowManager.addView(view, params)
      windowAdded = true
      DictationController.resetOverlayRecovery()
      FloatingPillNotifier.evaluate(this, expectedPill = true)
    } catch (error: RuntimeException) {
      Log.w(TAG, "Could not show the overlay", error)
      FloatingPillNotifier.report(this, PillHealthIssue.ATTACH_FAILED)
      detach()
      notifyHidden(attachmentFailed = true)
    }
  }

  private fun presentFromController(requested: Presentation) {
    // Focus events can repeat while the same editor remains active.
    if (presentation.state == PillState.CHOOSER && requested == chooserReturn) return
    present(requested)
  }

  private fun present(requested: Presentation) {
    val view = pill
    if (view == null) {
      if (bound && requested.state != PillState.HIDDEN) attach(requested)
      else if (bound) notifyHidden()
      return
    }
    presentation = requested
    view.render(requested.state, requested.message) {
      if (presentation.state == PillState.HIDDEN) {
        detach()
        notifyHidden()
      }
    }
    view.showDraft(requested.draft)
  }

  private fun detach() {
    if (windowAdded) pill?.let { view ->
      try {
        windowManager.removeViewImmediate(view)
      } catch (error: IllegalArgumentException) {
        Log.d(TAG, "Floating button window already removed", error)
      }
    }
    windowAdded = false
    pill = null
    layout = null
  }

  private fun notifyHidden(attachmentFailed: Boolean = false) {
    main.post {
      if (bound && pill == null) DictationController.overlayHidden(attachmentFailed)
    }
  }

  private fun dragPill(action: Int, x: Float, y: Float): Boolean {
    if (presentation.state != PillState.READY) return false
    val usable = usableBounds()
    when (action) {
      MotionEvent.ACTION_DOWN -> {
        dragX = x
        dragY = y
        dragFromX = xFraction
        dragFromY = yFraction
        dragged = false
      }
      MotionEvent.ACTION_MOVE -> {
        val dx = x - dragX
        val dy = y - dragY
        val slop = ViewConfiguration.get(this).scaledTouchSlop
        if (dragged || abs(dx) > slop || abs(dy) > slop) {
          dragged = true
          xFraction = (dragFromX + dx / usable.width().coerceAtLeast(1)).coerceIn(0f, 1f)
          yFraction = (dragFromY + dy / usable.height().coerceAtLeast(1)).coerceIn(0f, 1f)
          reposition()
        }
      }
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
        if (dragged) positions.edit().putFloat("x_fraction", xFraction).putFloat("y_fraction", yFraction).apply()
      }
    }
    return dragged
  }

  private fun reposition() {
    val view = pill ?: return
    val params = layout ?: return
    if (updatePosition(view, params) && view.isAttachedToWindow) {
      try {
        windowManager.updateViewLayout(view, params)
      } catch (error: IllegalArgumentException) {
        Log.d(TAG, "Floating button window already removed", error)
        detach()
        notifyHidden(attachmentFailed = true)
      }
    }
  }

  private fun updatePosition(view: FloatingPillView, params: WindowManager.LayoutParams): Boolean {
    val usable = usableBounds()
    val screenWidth = fullBounds().right
    val size = view.buttonSize
    val margin = dp(8)
    val fromRight = xFraction >= 0.5f
    val centerX = usable.left + (usable.width() * xFraction).roundToInt()
    val centerY = usable.top + (usable.height() * yFraction).roundToInt()
    val anchorWidth = maxOf(size, view.measuredWidth)
    val anchorHeight = maxOf(size, view.measuredHeight)
    val positionX = if (fromRight) {
      val right = (centerX + size / 2).coerceIn(
        minOf(usable.right - margin, usable.left + anchorWidth + margin), usable.right - margin,
      )
      screenWidth - right
    } else {
      (centerX - size / 2).coerceIn(
        usable.left + margin, maxOf(usable.left + margin, usable.right - anchorWidth - margin),
      )
    }
    val positionY = (centerY - size / 2 - view.draftInsetTop).coerceIn(
      usable.top + margin, maxOf(usable.top + margin, usable.bottom - anchorHeight - margin),
    )
    val gravity = Gravity.TOP or if (fromRight) Gravity.RIGHT else Gravity.LEFT
    view.anchorOnRight(fromRight)
    if (params.gravity == gravity && params.x == positionX && params.y == positionY) return false
    params.gravity = gravity
    params.x = positionX
    params.y = positionY
    return true
  }

  private fun usableBounds(): Rect {
    val bounds = fullBounds()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val mask = WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout()
      val stable = windowManager.currentWindowMetrics.windowInsets.getInsetsIgnoringVisibility(mask)
      val ime = pill?.rootWindowInsets?.getInsets(WindowInsets.Type.ime())?.bottom ?: 0
      val keyboard = keyboardBounds
      val dockedKeyboardInset = if (keyboard != null && keyboard.top > bounds.top &&
        keyboard.bottom >= bounds.bottom - stable.bottom && keyboard.width() >= bounds.width() * 0.75f) {
        bounds.bottom - keyboard.top
      } else 0
      bounds.set(bounds.left + stable.left, bounds.top + stable.top,
        bounds.right - stable.right, bounds.bottom - maxOf(stable.bottom, ime, dockedKeyboardInset))
    } else {
      @Suppress("DEPRECATION")
      pill?.rootWindowInsets?.let { insets ->
        bounds.set(bounds.left + insets.systemWindowInsetLeft, bounds.top + insets.systemWindowInsetTop,
          bounds.right - insets.systemWindowInsetRight, bounds.bottom - insets.systemWindowInsetBottom)
      }
    }
    return bounds
  }

  @Suppress("DEPRECATION")
  private fun fullBounds(): Rect {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) return Rect(windowManager.currentWindowMetrics.bounds)
    val metrics = DisplayMetrics()
    windowManager.defaultDisplay.getRealMetrics(metrics)
    return Rect(0, 0, metrics.widthPixels, metrics.heightPixels)
  }

  @Suppress("DEPRECATION")
  private fun vibrate(count: Int) {
    if (!hapticsEnabled || count !in 1..3 ||
      Settings.System.getInt(contentResolver, Settings.System.HAPTIC_FEEDBACK_ENABLED, 1) == 0
    ) return
    val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      getSystemService(VibratorManager::class.java).defaultVibrator
    } else getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
    if (!vibrator.hasVibrator()) return

    val now = SystemClock.uptimeMillis()
    val delay = (nextPulse - now).coerceAtLeast(0L)
    nextPulse = now + delay + 112L * count
    main.postDelayed({
      if (hapticsEnabled &&
        Settings.System.getInt(contentResolver, Settings.System.HAPTIC_FEEDBACK_ENABLED, 1) != 0
      ) {
        val pattern = LongArray(count * 2) { index ->
          if (index == 0) 0L else if (index % 2 == 0) 64L else 17L
        }
        try {
          when {
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ->
              vibrator.vibrate(
                VibrationEffect.createWaveform(pattern, -1),
                VibrationAttributes.createForUsage(VibrationAttributes.USAGE_TOUCH),
              )
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ->
              vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1))
            else -> vibrator.vibrate(pattern, -1)
          }
        } catch (error: SecurityException) {
          Log.w(TAG, "Haptic feedback permission unavailable", error)
        }
      }
    }, delay)
  }

  private fun dp(value: Int) = (value * resources.displayMetrics.density).roundToInt()
}
