package com.humm

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.database.ContentObserver
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.InputType
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class KeyboardPickerActivity : Activity() {
  private val handler = Handler(Looper.getMainLooper())
  private val manager by lazy { getSystemService(InputMethodManager::class.java) }
  private val fromTile by lazy { intent.getBooleanExtra(EXTRA_FROM_TILE, false) }
  private lateinit var editor: EditText
  private lateinit var description: TextView
  private lateinit var action: TextView
  private lateinit var settings: TextView
  private lateinit var exit: TextView
  private var state = KeyboardAccess.State.UNAVAILABLE
  private var autoPickerPending = true
  private var settingsUnavailable = false
  private var checksRemaining = 0
  private val tryPicker = Runnable { requestPickerWhenFocused() }
  private val selectionObserver = object : ContentObserver(handler) {
    override fun onChange(selfChange: Boolean) = refresh()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    WindowCompat.setDecorFitsSystemWindows(window, false)
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = false
      isAppearanceLightNavigationBars = false
    }
    autoPickerPending = savedInstanceState?.getBoolean(STATE_PICKER_PENDING) ?: true
    createContent()
  }

  override fun onStart() {
    super.onStart()
    contentResolver.registerContentObserver(
      Settings.Secure.getUriFor(Settings.Secure.DEFAULT_INPUT_METHOD), false, selectionObserver,
    )
    refresh()
  }

  override fun onStop() {
    contentResolver.unregisterContentObserver(selectionObserver)
    handler.removeCallbacks(tryPicker)
    super.onStop()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus && ::editor.isInitialized) refresh()
  }

  override fun onSaveInstanceState(outState: Bundle) {
    outState.putBoolean(STATE_PICKER_PENDING, autoPickerPending)
    super.onSaveInstanceState(outState)
  }

  private fun refresh() {
    if (isFinishing || isDestroyed) return
    state = runCatching { KeyboardAccess.state(this) }.getOrDefault(KeyboardAccess.State.UNAVAILABLE)
    if (fromTile && state == KeyboardAccess.State.SELECTED && hasWindowFocus()) {
      closeScreen()
      return
    }
    description.text = when (state) {
      KeyboardAccess.State.DISABLED -> "Turn on Humm Keyboard in Android Settings, then return here. Search for “On-screen keyboard” if needed."
      KeyboardAccess.State.ENABLED -> "Choose Humm Keyboard. If the picker doesn’t open, search Settings for “Current keyboard” or “Default keyboard.”"
      KeyboardAccess.State.SELECTED -> "Humm Keyboard is selected. Tap the practice field to try it."
      KeyboardAccess.State.UNAVAILABLE -> "Android keyboard selection is unavailable here."
    } + if (settingsUnavailable) " Open Android Settings from your home screen." else ""
    editor.visibility = if (state == KeyboardAccess.State.ENABLED || state == KeyboardAccess.State.SELECTED)
      View.VISIBLE else View.GONE
    action.text = if (state == KeyboardAccess.State.DISABLED) "Enable Humm" else "Try again"
    action.visibility = if (state == KeyboardAccess.State.DISABLED || state == KeyboardAccess.State.ENABLED)
      View.VISIBLE else View.GONE
    settings.visibility = if (state == KeyboardAccess.State.ENABLED || state == KeyboardAccess.State.UNAVAILABLE)
      View.VISIBLE else View.GONE
    exit.text = if (state == KeyboardAccess.State.SELECTED) "Done" else "Back"

    if (autoPickerPending && state == KeyboardAccess.State.ENABLED && hasWindowFocus()) {
      autoPickerPending = false
      queuePicker()
    }
  }

  private fun queuePicker() {
    editor.requestFocus()
    ViewCompat.getWindowInsetsController(editor)?.show(WindowInsetsCompat.Type.ime())
    checksRemaining = 20
    handler.removeCallbacks(tryPicker)
    handler.post(tryPicker)
  }

  private fun requestPickerWhenFocused() {
    if (isFinishing || isDestroyed || state != KeyboardAccess.State.ENABLED || !hasWindowFocus()) return
    val inputMethods = manager ?: return
    if (editor.hasFocus() && inputMethods.isActive(editor)) {
      runCatching { inputMethods.showInputMethodPicker() }
    } else if (--checksRemaining > 0) {
      handler.postDelayed(tryPicker, 50)
    }
  }

  private fun openSettings() {
    settingsUnavailable = !KeyboardAccess.openSettings(this)
    if (settingsUnavailable) refresh()
  }

  private fun closeScreen() {
    if (fromTile && isTaskRoot) finishAndRemoveTask() else finish()
  }

  private fun createContent() {
    val content = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(24), dp(24), dp(24), dp(24))
      isFocusableInTouchMode = true
    }
    val scroll = ScrollView(this).apply {
      setBackgroundColor(Color.rgb(18, 18, 18))
      isFillViewport = false
      addView(content, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT))
    }
    ViewCompat.setOnApplyWindowInsetsListener(scroll) { view, insets ->
      if (insets.isVisible(WindowInsetsCompat.Type.ime()) &&
        KeyboardAccess.state(this) != KeyboardAccess.State.SELECTED) {
        val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
        val navigation = insets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom
        HummKeyboardSizing.remember(this, keyboard - navigation)
      }
      val safe = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime(),
      )
      view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
      insets
    }
    val title = label(getString(R.string.humm_keyboard_name), 23, Color.WHITE).apply {
      typeface = Typeface.createFromAsset(assets, "fonts/Inter-SemiBold.ttf")
      ViewCompat.setAccessibilityHeading(this, true)
    }
    description = label("", 14, Color.rgb(192, 192, 192)).apply {
      accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
    }
    editor = EditText(this).apply {
      hint = "Practice here"
      contentDescription = "Keyboard practice field"
      inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS or
        InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
      imeOptions = EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING
      gravity = Gravity.TOP or Gravity.START
      isVerticalScrollBarEnabled = true
      overScrollMode = View.OVER_SCROLL_IF_CONTENT_SCROLLS
      setOnTouchListener { view, event ->
        when (event.actionMasked) {
          MotionEvent.ACTION_DOWN -> view.parent?.requestDisallowInterceptTouchEvent(true)
          MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> view.parent?.requestDisallowInterceptTouchEvent(false)
        }
        false
      }
      isSaveEnabled = false
      if (Build.VERSION.SDK_INT >= 26) importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
      setTextColor(Color.WHITE)
      setHintTextColor(Color.rgb(175, 175, 175))
      background = fill(Color.rgb(42, 42, 42))
      setPadding(dp(14), dp(16), dp(14), dp(16))
      minHeight = dp(144)
      maxHeight = dp(144)
    }
    action = button("", primary = true) {
      if (state == KeyboardAccess.State.DISABLED) openSettings() else queuePicker()
    }
    settings = button("Open keyboard settings", action = ::openSettings)
    exit = button("Back", action = ::closeScreen)
    listOf(title, description, editor, action, settings, exit).forEachIndexed { index, view ->
      content.addView(view, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
        if (index != 0) topMargin = dp(10)
      })
    }
    setContentView(scroll)
    content.requestFocus()
  }

  private fun label(value: String, size: Int, color: Int) = TextView(this).apply {
    text = value
    textSize = size.toFloat()
    setTextColor(color)
    typeface = Typeface.createFromAsset(assets, "fonts/Inter-Regular.ttf")
  }

  private fun button(value: String, primary: Boolean = false, action: () -> Unit) =
    android.widget.Button(this).apply {
      text = value
      textSize = 14f
      setTextColor(if (primary) Color.BLACK else Color.WHITE)
      typeface = Typeface.createFromAsset(assets, "fonts/Inter-SemiBold.ttf")
      gravity = Gravity.CENTER
      isAllCaps = false
      minimumHeight = dp(48)
      val resting = if (primary) Color.rgb(255, 149, 0) else Color.rgb(30, 30, 30)
      val pressed = if (primary) Color.rgb(255, 178, 74) else Color.rgb(51, 51, 51)
      background = StateListDrawable().apply {
        addState(intArrayOf(android.R.attr.state_pressed), fill(pressed))
        addState(intArrayOf(android.R.attr.state_focused), fill(pressed))
        addState(intArrayOf(), fill(resting))
      }
      setOnClickListener { action() }
    }

  private fun fill(color: Int) = GradientDrawable().apply {
    setColor(color)
    cornerRadius = dp(12).toFloat()
  }

  private fun dp(value: Int) = (resources.displayMetrics.density * value + .5f).toInt()

  companion object {
    private const val EXTRA_FROM_TILE = "fromTile"
    private const val STATE_PICKER_PENDING = "pickerPending"

    internal fun intent(context: Context, fromTile: Boolean = false) =
      Intent(context, KeyboardPickerActivity::class.java).apply {
        if (fromTile) {
          putExtra(EXTRA_FROM_TILE, true)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
      }
  }
}
