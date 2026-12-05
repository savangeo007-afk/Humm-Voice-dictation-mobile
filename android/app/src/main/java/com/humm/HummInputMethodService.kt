package com.humm

import android.Manifest
import android.app.Activity
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.IntentFilter
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.res.Configuration
import android.content.pm.PackageManager
import android.inputmethodservice.InputMethodService
import android.net.Uri
import android.os.Bundle
import android.os.PersistableBundle
import android.provider.Settings
import android.text.InputType
import android.view.KeyEvent
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.Toast
import org.json.JSONObject

class HummInputMethodService : InputMethodService() {
  private var panel: HummKeyboardPanel? = null
  private var visible = false
  private var fieldGeneration = 0L
  private var phase = PillState.READY
  private var mode = DictationMode.TRANSCRIPTION
  private var authorization = "restoring"
  private var boundAccount: String? = null
  private var error: String? = null
  private var errorCode: String? = null
  private var billing: String? = null
  private var modal: String? = null
  private var history = false
  private var historyPayload: JSONObject? = null
  private var historyLimit = HISTORY_PAGE_SIZE
  private var historyRequest = 0
  private var historyLoading = false
  private var recovery: Recovery? = null
  private var lastNetworkToast = 0L
  private val screenReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      if (intent.action == Intent.ACTION_SCREEN_OFF) leaveKeyboard()
    }
  }
  private val historyTimeout = Runnable {
    if (history && historyLoading) {
      historyLoading = false
      historyPayload = (historyPayload ?: JSONObject()).put("unavailable", true)
      render()
    }
  }
  private val authTimeout = Runnable {
    if (visible && authorization == "restoring") authorizationChanged("unavailable")
  }
  private val checkAuth = object : Runnable {
    override fun run() {
      if (!visible) return
      if (authorization == "ready" && DictationController.keyboardAccountId() == null) retryAuthorization()
      panel?.postDelayed(this, 5_000)
    }
  }

  private data class Recovery(val text: String, val target: DictationTarget, var attempted: Boolean = false)

  override fun onCreate() {
    super.onCreate()
    androidx.core.content.ContextCompat.registerReceiver(this, screenReceiver,
      IntentFilter(Intent.ACTION_SCREEN_OFF), androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED)
  }

  override fun onCreateInputView(): View = HummKeyboardPanel(this).also {
    panel = it
    render()
  }

  override fun onEvaluateFullscreenMode() = false

  override fun onStartInput(info: EditorInfo?, restarting: Boolean) {
    super.onStartInput(info, restarting)
    fieldGeneration++
    if (visible) {
      if (phase == PillState.STARTING || phase == PillState.RECORDING) DictationController.cancel()
      if (!canDictate()) closeHistory()
      render()
    }
  }

  override fun onStartInputView(info: EditorInfo?, restarting: Boolean) {
    super.onStartInputView(info, restarting)
    window?.window?.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
    visible = true
    DictationController.keyboardShown(this)
    panel?.removeCallbacks(checkAuth)
    checkAuth.run()
    render()
  }

  override fun onFinishInputView(finishingInput: Boolean) {
    leaveKeyboard()
    super.onFinishInputView(finishingInput)
  }

  override fun onWindowHidden() {
    leaveKeyboard()
    super.onWindowHidden()
  }

  override fun onDestroy() {
    leaveKeyboard()
    unregisterReceiver(screenReceiver)
    recovery = null
    panel = null
    super.onDestroy()
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    panel?.resize(newConfig)
  }

  override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
    if (keyCode == KeyEvent.KEYCODE_BACK && event.repeatCount == 0 && panelBackAvailable()) {
      event.startTracking()
      return true
    }
    return super.onKeyDown(keyCode, event)
  }

  override fun onKeyUp(keyCode: Int, event: KeyEvent): Boolean {
    if (keyCode == KeyEvent.KEYCODE_BACK && event.isTracking && !event.isCanceled && panelBackAvailable()) {
      back()
      return true
    }
    return super.onKeyUp(keyCode, event)
  }

  private fun panelBackAvailable() = visible && (modal != null || history || error != null || phase != PillState.READY)

  private fun leaveKeyboard() {
    if (!visible) return
    visible = false
    fieldGeneration++
    panel?.removeCallbacks(checkAuth)
    panel?.removeCallbacks(authTimeout)
    DictationController.keyboardHidden(this)
    closeHistory()
    modal = null
    error = null
    errorCode = null
  }

  internal fun accountChanged() {
    recovery = null
    closeHistory()
    modal = null
    billing = null
    error = null
    errorCode = null
    phase = PillState.READY
    render()
  }

  internal fun authorizationChanged(state: String) {
    val account = DictationController.keyboardAccountId()
    val previous = authorization
    if (boundAccount != account) {
      boundAccount = account
      accountChanged()
    } else if (state == previous && state == "ready") {
      return
    }
    authorization = state
    panel?.removeCallbacks(authTimeout)
    if (state == "restoring") panel?.postDelayed(authTimeout, 12_000)
    if (state != "ready") {
      DictationController.cancel()
      closeHistory()
      modal = null
      recovery = null
    }
    if (state == "network_error" && previous != state) networkToast("Can’t connect to Humm. Try again.")
    render()
  }

  internal fun planChanged(code: String?) {
    val message = billingMessage(code)
    if (billing == message) return
    billing = message
    render()
  }

  internal fun phaseChanged(state: PillState, activeMode: DictationMode) {
    phase = state
    if (state == PillState.PROCESSING) modal = null
    mode = activeMode
    error = null
    errorCode = null
    render()
  }

  internal fun dictationCompleted(text: String, target: DictationTarget?) {
    phase = PillState.READY
    if (target != null) recovery = Recovery(text, target)
    render()
  }

  internal fun dictationFailed(activeMode: DictationMode, code: String?, message: String) {
    mode = activeMode
    phase = PillState.READY
    modal = null
    billingMessage(code)?.let { billing = it }
    if (billing != null) {
      render()
      return
    }
    if (code in setOf("plan_offline", "network_error", "network_unavailable", "offline", "connection_failed")
      || (code == "plan_check_unavailable" && !DictationPlanMonitor.isOnline(this))) {
      networkFailure("Can’t connect to Humm. Try again.")
      return
    }
    error = message
    errorCode = code
    if (code in setOf("not_authenticated", "invalid_auth", "unauthorized", "sign_in_required", "auth_required")) {
      retryAuthorization()
    } else render()
  }

  private fun billingMessage(code: String?): String? = when (code) {
    "upgrade_required", "free_plan" -> "You are on the free plan. Upgrade now to use Humm."
    "insufficient_credit", "insufficient_credits", "wallet_depleted", "payment_required", "credit_required" ->
      "Your balance is low. Upgrade now to use Humm."
    else -> null
  }

  internal fun waveform(levels: FloatArray) = panel?.waveform(levels)

  internal fun networkFailure(message: String) {
    phase = PillState.READY
    modal = null
    networkToast(message)
    render()
  }

  private fun networkToast(message: String) {
    if (!visible) return
    val now = android.os.SystemClock.elapsedRealtime()
    if (lastNetworkToast > 0L && now - lastNetworkToast < 2_000) return
    lastNetworkToast = now
    toast(message)
  }

  private fun toast(message: String) = Toast.makeText(this, message, Toast.LENGTH_SHORT).show()

  private fun render() {
    panel?.show(
      authorization, canDictate(), phase, mode, error, errorCode, billing, modal, recovery != null,
      history, historyPayload, historyLoading,
    )
  }

  private fun canDictate(): Boolean {
    if (getSystemService(KeyguardManager::class.java)?.isKeyguardLocked == true) return false
    val type = currentInputEditorInfo?.inputType ?: return false
    return when (type and InputType.TYPE_MASK_CLASS) {
      InputType.TYPE_CLASS_TEXT -> (type and InputType.TYPE_MASK_VARIATION) !in setOf(
        InputType.TYPE_TEXT_VARIATION_PASSWORD, InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD,
        InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD,
      )
      InputType.TYPE_CLASS_NUMBER -> (type and InputType.TYPE_MASK_VARIATION) != InputType.TYPE_NUMBER_VARIATION_PASSWORD
      InputType.TYPE_CLASS_PHONE, InputType.TYPE_CLASS_DATETIME -> true
      else -> false
    }
  }

  internal fun start(mode: DictationMode) {
    if (!visible || !canDictate() || phase != PillState.READY) return
    val info = currentInputEditorInfo ?: return
    val connection = currentInputConnection ?: return
    val generation = fieldGeneration
    DictationController.chooseKeyboard(mode, this, object : DictationTarget {
      override val appName = info.packageName.orEmpty()
      override fun insert(text: String): Boolean =
        visible && generation == fieldGeneration && currentInputConnection === connection && canDictate() &&
          runCatching { connection.commitText(text, 1) }.getOrDefault(false)
    })
  }

  internal fun finishRecording() = DictationController.finish()

  internal fun cancelRecording() {
    modal = null
    DictationController.cancel()
    render()
  }

  internal fun back() {
    when {
      modal != null -> dismissModal()
      history -> { closeHistory(); render() }
      error != null -> { error = null; errorCode = null; render() }
      phase == PillState.PROCESSING -> Unit
      DictationController.keyboardHasAudio(this) -> { modal = "discard"; render() }
      else -> cancelRecording()
    }
  }

  internal fun showMenu() {
    modal = if (modal == "menu") null else "menu"
    render()
  }

  internal fun dismissModal() {
    modal = null
    render()
  }

  internal fun pickHistory() {
    if (phase == PillState.PROCESSING) return
    if (phase == PillState.RECORDING) {
      modal = "discard_for_history"
      render()
    } else {
      cancelRecording()
      openHistory()
    }
  }

  internal fun confirmDiscard() {
    val openHistory = modal == "discard_for_history"
    cancelRecording()
    if (openHistory) openHistory()
  }

  private fun openHistory() {
    if (!visible || !canDictate() || authorization != "ready") return
    modal = null
    history = true
    historyLimit = HISTORY_PAGE_SIZE
    requestHistory()
  }

  private fun closeHistory() {
    history = false
    historyPayload = null
    historyLoading = false
    panel?.removeCallbacks(historyTimeout)
    panel?.clearHistorySelection()
  }

  internal fun requestHistory(more: Boolean = false, deleteId: String? = null) {
    val account = DictationController.keyboardAccountId() ?: return
    if (!history || !canDictate()) return
    if (more) historyLimit += HISTORY_PAGE_SIZE
    historyLoading = true
    historyRequest = DictationController.requestKeyboardHistory(account, historyLimit, deleteId)
    panel?.removeCallbacks(historyTimeout)
    panel?.postDelayed(historyTimeout, 12_000)
    render()
  }

  internal fun historyReceived(request: Int, payload: String) {
    if (!history || historyRequest != request || !canDictate()) return
    val data = runCatching { JSONObject(payload) }.getOrNull() ?: return
    historyPayload = data
    historyLoading = data.optBoolean("pending")
    if (!historyLoading) panel?.removeCallbacks(historyTimeout)
    if (data.optBoolean("deleteFailed")) toast("Couldn’t delete this transcription.")
    render()
  }

  internal fun historyChanged() {
    if (history) requestHistory()
  }

  internal fun recoverText() {
    val result = recovery ?: return
    if (!canDictate()) return
    if (!result.attempted) {
      result.attempted = true
      if (result.target.insert(result.text)) {
        recovery = null
        render()
        return
      }
    }
    if (copyText(result.text, "Copied. Paste it where you need it.")) {
      recovery = null
      render()
    }
  }

  internal fun copyText(text: String, successMessage: String): Boolean {
    if (!visible || authorization != "ready" || !canDictate() || text.isBlank()) return false
    val clip = ClipData.newPlainText("Humm", text).apply {
      description.extras = PersistableBundle().apply { putBoolean("android.content.extra.IS_SENSITIVE", true) }
    }
    val copied = runCatching {
      getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
    }.isSuccess
    toast(if (copied) successMessage else "Couldn’t copy. Try again.")
    return copied
  }

  internal fun retryAuthorization() {
    authorizationChanged("restoring")
    DictationController.requestAuthorization(this)
  }

  internal fun switchKeyboard() {
    getSystemService(InputMethodManager::class.java).showInputMethodPicker()
  }

  internal fun openHumm(route: String) {
    launch(Intent(Intent.ACTION_VIEW, Uri.parse("humm://" + route), this, MainActivity::class.java))
  }

  internal fun openMicrophoneSettings() = launch(Intent(this, KeyboardMicrophoneActivity::class.java))

  private fun launch(intent: Intent) {
    if (runCatching { startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isFailure) {
      toast("Couldn’t open Humm.")
    }
  }

  companion object {
    private const val HISTORY_PAGE_SIZE = 50
  }
}

class KeyboardMicrophoneActivity : Activity() {
  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    if (state != null) return
    when {
      checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED -> finish()
      getPreferences(MODE_PRIVATE).getBoolean("asked", false) &&
        !shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO) -> {
        startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + packageName)))
        finish()
      }
      else -> {
        getPreferences(MODE_PRIVATE).edit().putBoolean("asked", true).apply()
        requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 1)
      }
    }
  }

  override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, results: IntArray) {
    super.onRequestPermissionsResult(requestCode, permissions, results)
    if (requestCode == 1) finish()
  }
}
