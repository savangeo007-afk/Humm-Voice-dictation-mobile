package com.humm

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.content.ClipData
import android.content.ClipboardManager
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PersistableBundle
import android.provider.Settings
import android.text.InputType
import android.text.SpannableStringBuilder
import android.util.Log
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo

class HummAccessibilityService : AccessibilityService() {
  companion object {
    private const val TAG = "HummAccessibility"
    private const val FOCUS_RECHECK_MS = 180L
    var instance: HummAccessibilityService? = null
      private set
  }

  enum class InsertionResult(val inserted: Boolean) {
    SET_TEXT(true),
    PASTE(true),
    NO_TEXT(false),
    NO_FOCUSED_EDITOR(false),
    TARGET_CHANGED(false),
    EDITOR_UNAVAILABLE(false),
    SET_TEXT_UNCERTAIN(false),
    PASTE_REJECTED(false),
    CLIPBOARD_UNAVAILABLE(false),
    FAILED(false),
  }

  private val main = Handler(Looper.getMainLooper())
  private val editorRecheck = Runnable { refreshEditor() }
  private val keyguard by lazy { getSystemService(KeyguardManager::class.java) }

  class Editor internal constructor(internal val node: AccessibilityNodeInfo) {
    val app: String = node.packageName?.toString().orEmpty()

    internal fun matches(other: AccessibilityNodeInfo): Boolean {
      if (app != other.packageName?.toString() || node.windowId != other.windowId) return false
      if (Build.VERSION.SDK_INT >= 33 && node.uniqueId != null && other.uniqueId != null) {
        return node.uniqueId == other.uniqueId
      }
      return node == other
    }

    @Suppress("DEPRECATION")
    fun release() = node.recycle()
  }

  override fun onServiceConnected() {
    super.onServiceConnected()
    instance = this
    if (BuildConfig.ANDROID_DICTATION_ENABLED) DictationController.planServiceConnected(this)
    FloatingPillNotifier.evaluate(this)
    refreshEditor()
    scheduleEditorRecheck()
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    if (!BuildConfig.ANDROID_DICTATION_ENABLED || event == null) return
    if (event.packageName?.toString() == packageName) return
    FloatingPillNotifier.evaluateThrottled(this)
    refreshEditor()
    when (event.eventType) {
      AccessibilityEvent.TYPE_VIEW_FOCUSED, AccessibilityEvent.TYPE_VIEW_CLICKED,
      AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED, AccessibilityEvent.TYPE_WINDOWS_CHANGED ->
        scheduleEditorRecheck()
    }
  }

  override fun onInterrupt() {
    DictationController.editorChanged(this, null)
    scheduleEditorRecheck()
  }

  override fun onDestroy() {
    main.removeCallbacks(editorRecheck)
    instance = null
    if (BuildConfig.ANDROID_DICTATION_ENABLED) DictationPlanMonitor.setAccessibilityActive(false)
    HummOverlayService.setKeyboardBounds(null)
    DictationController.accessibilityLost(this)
    FloatingPillNotifier.evaluate(this)
    super.onDestroy()
  }

  private fun scheduleEditorRecheck() {
    if (instance !== this || !BuildConfig.ANDROID_DICTATION_ENABLED) return
    main.removeCallbacks(editorRecheck)
    main.postDelayed(editorRecheck, FOCUS_RECHECK_MS)
  }

  private fun refreshEditor() {
    if (instance !== this || !BuildConfig.ANDROID_DICTATION_ENABLED) return
    val node = focusedEditor(updateKeyboardBounds = true)
    DictationController.editorChanged(this, node?.let(::Editor))
  }

  @Suppress("DEPRECATION")
  private fun focusedEditor(updateKeyboardBounds: Boolean = false): AccessibilityNodeInfo? {
    if (keyguard?.isKeyguardLocked == true || !Settings.canDrawOverlays(this)) {
      if (updateKeyboardBounds) HummOverlayService.setKeyboardBounds(null)
      return null
    }
    val visibleWindows = windows
    try {
      if (updateKeyboardBounds) {
        val keyboard = visibleWindows.firstOrNull { it.type == AccessibilityWindowInfo.TYPE_INPUT_METHOD }
        HummOverlayService.setKeyboardBounds(keyboard?.let { Rect().also(it::getBoundsInScreen) })
      }
      val focusedWindow = visibleWindows.firstOrNull { it.isFocused }
      if (focusedWindow?.type == AccessibilityWindowInfo.TYPE_SYSTEM) return null

      val globalFocus = findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
      if (globalFocus != null) {
        val window = visibleWindows.firstOrNull { it.id == globalFocus.windowId }
        if (window?.type == AccessibilityWindowInfo.TYPE_APPLICATION && (window.isFocused || window.isActive)) {
          return eligibleEditor(globalFocus)
        }
        globalFocus.recycle()
      }

      val inputWindow = focusedWindow?.takeIf { it.type == AccessibilityWindowInfo.TYPE_APPLICATION }
        ?: visibleWindows.firstOrNull { it.type == AccessibilityWindowInfo.TYPE_APPLICATION && it.isActive }
      val root = if (visibleWindows.isEmpty()) rootInActiveWindow else inputWindow?.root
      return editorFromRoot(root ?: return null)
    } finally {
      visibleWindows.forEach { it.recycle() }
    }
  }

  @Suppress("DEPRECATION")
  private fun editorFromRoot(root: AccessibilityNodeInfo): AccessibilityNodeInfo? {
    if (root.isFocused && root.isEditable) return eligibleEditor(root)
    return try {
      root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)?.let(::eligibleEditor)
    } finally {
      root.recycle()
    }
  }

  @Suppress("DEPRECATION")
  private fun eligibleEditor(node: AccessibilityNodeInfo): AccessibilityNodeInfo? {
    if (isEligible(node)) return node
    node.recycle()
    return null
  }

  private fun isEligible(node: AccessibilityNodeInfo): Boolean {
    val variation = node.inputType and (InputType.TYPE_MASK_CLASS or InputType.TYPE_MASK_VARIATION)
    val password = variation == (InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD) ||
      variation == (InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD) ||
      variation == (InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD) ||
      variation == (InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD)
    return node.packageName?.toString()?.let { it != packageName && it != "com.android.systemui" } == true &&
      node.isEditable && node.isFocused && node.isVisibleToUser && node.isEnabled && !node.isPassword && !password
  }

  @Suppress("DEPRECATION")
  fun currentEditor(): Editor? = focusedEditor()?.let(::Editor)

  @Suppress("DEPRECATION")
  fun insert(target: Editor, text: String): InsertionResult {
    val result = try {
      insertIntoFocusedEditor(target, text)
    } catch (_: RuntimeException) {
      InsertionResult.FAILED
    }
    if (result.inserted) Log.i(TAG, "text_insert=${result.name.lowercase()}")
    else Log.w(TAG, "text_insert=${result.name.lowercase()}")
    return result
  }

  private fun insertIntoFocusedEditor(target: Editor, text: String): InsertionResult {
    if (text.isBlank()) return InsertionResult.NO_TEXT
    val node = focusedEditor() ?: return InsertionResult.NO_FOCUSED_EDITOR
    try {
      if (!target.matches(node)) return InsertionResult.TARGET_CHANGED
      if (!node.refresh() || !isEligible(node)) return InsertionResult.EDITOR_UNAVAILABLE
      val current = if (node.isShowingHintTextCompat()) "" else node.text?.toString()
      val selectionStart = node.textSelectionStart
      val selectionEnd = node.textSelectionEnd
      if (current != null && selectionStart in 0..current.length && selectionEnd in 0..current.length) {
        val start = minOf(selectionStart, selectionEnd)
        val end = maxOf(selectionStart, selectionEnd)
        val merged = SpannableStringBuilder(current).replace(start, end, text)
        val arguments = Bundle().apply {
          putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, merged)
        }
        if (node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, arguments)) {
          node.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, Bundle().apply {
            putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, start + text.length)
            putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, start + text.length)
          })
          return InsertionResult.SET_TEXT
        }
        if (!node.refresh()) return InsertionResult.SET_TEXT_UNCERTAIN
        val updated = if (node.isShowingHintTextCompat()) "" else node.text?.toString()
        if (updated == merged.toString()) return InsertionResult.SET_TEXT
        if (updated != current) return InsertionResult.SET_TEXT_UNCERTAIN
      }
    } finally {
      node.recycle()
    }
    return pasteIntoFocusedEditor(target, text)
  }

  private fun pasteIntoFocusedEditor(target: Editor, text: String): InsertionResult {
    val node = focusedEditor() ?: return InsertionResult.NO_FOCUSED_EDITOR
    return try {
      if (!target.matches(node)) return InsertionResult.TARGET_CHANGED
      if (!node.refresh() || !isEligible(node)) return InsertionResult.EDITOR_UNAVAILABLE
      val clipboard = getSystemService(ClipboardManager::class.java)
        ?: return InsertionResult.CLIPBOARD_UNAVAILABLE
      val clip = ClipData.newPlainText("Humm", text).apply {
        description.extras = PersistableBundle().apply {
          putBoolean("android.content.extra.IS_SENSITIVE", true)
        }
      }
      clipboard.setPrimaryClip(clip)
      if (node.performAction(AccessibilityNodeInfo.ACTION_PASTE)) InsertionResult.PASTE
      else InsertionResult.PASTE_REJECTED
    } finally {
      node.recycle()
    }
  }

  private fun AccessibilityNodeInfo.isShowingHintTextCompat(): Boolean =
    Build.VERSION.SDK_INT >= 26 && isShowingHintText
}
