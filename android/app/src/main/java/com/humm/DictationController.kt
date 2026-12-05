package com.humm

import android.Manifest
import android.app.KeyguardManager
import android.app.PendingIntent
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PersistableBundle
import android.provider.Settings
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.facebook.react.ReactApplication
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import org.json.JSONObject
import java.util.UUID

object DictationController {
  private const val MAX_OVERLAY_RETRIES = 2
  private const val OVERLAY_RETRY_MS = 400L
  private val main = Handler(Looper.getMainLooper())
  private data class Authorization(
    val accountId: String,
    val url: String,
    val key: String,
    val token: String,
    val expiresAt: Long,
    val settings: JSONObject,
  )
  private data class Take(
    val id: String,
    val mode: DictationMode,
    val authorization: Authorization,
    val target: DictationTarget,
    val keyboard: HummInputMethodService?,
    val settings: JSONObject,
    var batchPlan: DictationBatchPlan,
    var transport: NativeDictationTransport? = null,
    var phase: PillState = PillState.STARTING,
    var requestedFallback: Boolean = false,
    var bytes: Long = 0,
    var awaitingAudioDrain: Boolean = false,
    var draft: String? = null,
  )
  private data class CopyResult(val text: String)
  private data class Failure(
    val mode: DictationMode,
    val message: String,
    val retryable: Boolean,
    val code: String? = null,
  )

  @Volatile private var auth: Authorization? = null
  private var app: Context? = null
  private var react: ReactApplicationContext? = null
  private var editor: HummAccessibilityService.Editor? = null
  private var take: Take? = null
  private var keyboard: HummInputMethodService? = null
  private var keyboardCapture: DictationCapture? = null
  private var keyboardAuth = "restoring"
  private var historyRequestId = 0
  private var copyResult: CopyResult? = null
  private var failure: Failure? = null
  private var overlayOwner: Context? = null
  private var overlayRetries = 0
  private val overlayRetry = Runnable { if (overlayOwner == null) updateOverlay() }
  private val overlayConnection: ServiceConnection = object : ServiceConnection {
    override fun onServiceConnected(name: ComponentName, service: IBinder) = Unit
    override fun onServiceDisconnected(name: ComponentName) = overlayHidden(attachmentFailed = true)
    override fun onBindingDied(name: ComponentName) = overlayHidden(attachmentFailed = true)
    override fun onNullBinding(name: ComponentName) = overlayHidden(attachmentFailed = true)
  }
  private var refreshRequested = false

  private fun onMain(block: () -> Unit) {
    if (Looper.myLooper() == Looper.getMainLooper()) block() else main.post { block() }
  }

  fun configure(context: ReactApplicationContext, accountId: String?, url: String, key: String,
                token: String, expiresAt: Long, settings: String) = onMain {
    if (!BuildConfig.ANDROID_DICTATION_ENABLED) return@onMain
    app = context.applicationContext
    react = context
    refreshRequested = false
    val previous = auth
    val scopeChanged = previous?.accountId != accountId || (previous != null && previous.url != url)
    if (previous != null && scopeChanged) {
      discard(announce = false)
      copyResult = null
      failure = null
      if (previous.accountId != accountId) NativeDictationTransport.discardPending(context, previous.accountId)
    }
    val snapshot = runCatching { JSONObject(settings) }.getOrElse { JSONObject() }
    auth = if (accountId == null) null else Authorization(accountId, url, key, token, expiresAt, snapshot)
    DictationPlanMonitor.configure(context, accountId, url, key)
    FloatingPillNotifier.setConfigured(context.applicationContext, accountId != null)
    FloatingPillNotifier.evaluate(context.applicationContext)
    HummOverlayService.setHapticsEnabled(snapshot.optBoolean("haptics", true))
    if (accountId != null && (previous?.accountId != accountId || previous?.token != token)) {
      NativeDictationTransport.resumePending(context, accountId)
    }
    if (scopeChanged) {
      keyboard?.accountChanged()
      updateOverlay()
    }
  }

  internal fun keyboardShown(service: HummInputMethodService) = onMain {
    app = service.applicationContext
    keyboard = service
    if (take?.keyboard == null) cancel()
    resetOverlayRecovery()
    updateOverlay()
    service.authorizationChanged(currentKeyboardAuth())
    if (currentKeyboardAuth() != "ready") requestAuthorization(service)
    DictationPlanMonitor.refresh {
      if (keyboard === service && it != null) service.planChanged(it.blockCode)
    }
  }

  internal fun keyboardHidden(service: HummInputMethodService) = onMain {
    if (keyboard !== service) return@onMain
    keyboard = null
    if (take?.keyboard === service) cancel()
    resetOverlayRecovery()
    updateOverlay()
  }

  internal fun keyboardAccountId(): String? = auth?.accountId?.takeIf { activeToken(it) != null }

  internal fun keyboardHaptics() = auth?.settings?.optBoolean("haptics", true) == true

  internal fun currentKeyboardAuth(): String =
    if (keyboardAccountId() != null) "ready"
    else if (keyboardAuth == "ready") "restoring" else keyboardAuth

  internal fun publishKeyboardAuth(status: String) = onMain {
    keyboardAuth = status
    if (status == "signed_out" && auth == null) keyboard?.accountChanged()
    keyboard?.authorizationChanged(currentKeyboardAuth())
  }

  internal fun requestKeyboardHistory(accountId: String, limit: Int, deleteId: String?): Int {
    val request = ++historyRequestId
    emit("HummKeyboardHistoryRequest", Arguments.createMap().apply {
      putInt("requestId", request)
      putString("accountId", accountId)
      putInt("limit", limit)
      if (deleteId != null) putString("deleteId", deleteId)
    })
    return request
  }

  internal fun publishKeyboardHistory(requestId: Int, accountId: String, payload: String) = onMain {
    if (keyboardAccountId() == accountId) keyboard?.historyReceived(requestId, payload)
  }

  internal fun invalidateKeyboardHistory(accountId: String) = onMain {
    if (keyboardAccountId() == accountId) keyboard?.historyChanged()
  }

  internal fun keyboardHasAudio(service: HummInputMethodService): Boolean =
    take?.let { it.keyboard === service && it.bytes > 0 } == true

  fun refreshPlan(accountId: String) = onMain {
    if (auth?.accountId == accountId) DictationPlanMonitor.refreshAfterBillingChange()
  }

  fun planServiceConnected(context: Context) = onMain {
    if (auth == null) requestAuthorization(context)
    DictationPlanMonitor.setAccessibilityActive(true)
  }

  fun activeToken(accountId: String): String? = auth?.takeIf {
    it.accountId == accountId && it.expiresAt > System.currentTimeMillis() / 1000L + 15
  }?.token?.takeIf { it.isNotBlank() }

  fun hasActiveAccount(accountId: String): Boolean = auth?.accountId == accountId

  fun requestAuthorization(context: Context) = onMain {
    if (!BuildConfig.ANDROID_DICTATION_ENABLED) return@onMain
    app = context.applicationContext
    val current = react
    if (current?.hasActiveReactInstance() == true) {
      if (!refreshRequested) {
        refreshRequested = true
        emit("HummDictationAuthorize", null)
        main.postDelayed({ refreshRequested = false }, 8_000)
      }
      return@onMain
    }
    val application = context.applicationContext as? ReactApplication ?: return@onMain
    application.reactHost?.start()
  }

  fun editorChanged(context: Context, next: HummAccessibilityService.Editor?) = onMain {
    if (!BuildConfig.ANDROID_DICTATION_ENABLED) {
      next?.release()
      return@onMain
    }
    app = context.applicationContext
    val previous = editor
    if (next != null && previous?.matches(next.node) == true) {
      next.release()
      if (overlayOwner == null && overlayRetries == 0) updateOverlay()
      return@onMain
    }
    if (previous == null && next == null) return@onMain
    previous?.release()
    editor = next
    resetOverlayRecovery()
    if (next != null && auth == null) requestAuthorization(context)
    updateOverlay()
  }

  fun accessibilityLost(context: Context) = onMain {
    app = context.applicationContext
    editor?.release()
    editor = null
    resetOverlayRecovery()
    overlayHidden(attachmentFailed = true)
    if (take?.keyboard == null && take?.phase in setOf(PillState.RECORDING, PillState.STARTING)) discard(announce = false)
    updateOverlay()
  }

  fun choose(mode: DictationMode) = onMain {
    if (keyboard != null) return@onMain
    val pending = take
    if (pending != null) {
      if (pending.phase != PillState.STARTING || !pending.requestedFallback) return@onMain
      discard(announce = false)
    }
    val target = HummAccessibilityService.instance?.currentEditor() ?: return@onMain
    start(mode, object : DictationTarget {
      override val appName = target.app
      override fun insert(text: String) =
        HummAccessibilityService.instance?.insert(target, text)?.inserted == true
      override fun release() = target.release()
    }, null)
  }

  internal fun chooseKeyboard(mode: DictationMode, service: HummInputMethodService, target: DictationTarget) = onMain {
    if (keyboard !== service || take != null) return@onMain
    if (keyboardAccountId() == null) {
      service.authorizationChanged(currentKeyboardAuth())
      requestAuthorization(service)
      return@onMain
    }
    start(mode, target, service)
  }

  private fun start(mode: DictationMode, target: DictationTarget, inputMethod: HummInputMethodService?) {
    val context = app ?: run { target.release(); return }
    if (inputMethod == null) FloatingPillNotifier.clearDictation(context)
    val session = auth
    if (session == null) {
      target.release()
      requestAuthorization(context)
      showFailure(mode, "Sign in to Humm to start dictation.", false, "sign_in_required", inputMethod)
      return
    }
    if (activeToken(session.accountId) == null) requestAuthorization(context)
    val online = DictationPlanMonitor.isOnline(context)
    val cached = DictationPlanMonitor.cached
    if (!online && cached?.eligible != true) {
      target.release()
      val code = cached?.blockCode ?: "plan_offline"
      showFailure(mode, displayError(code, false), false, code, inputMethod)
      return
    }
    val options = JSONObject(session.settings.toString()).apply {
      put("action", if (mode == DictationMode.TRANSLATION) "translate" else "transcribe")
      put("languageHint", if (mode == DictationMode.TRANSLATION) optString("translationSource", "auto") else "auto")
      put("targetLanguage", if (mode == DictationMode.TRANSLATION) optString("translationTarget", "en") else "")
      put("appName", target.appName)
      if (inputMethod != null) put("source", "keyboard_toolbar")
      put("windowTitle", "")
      put("fieldText", "")
      put("timestamp", System.currentTimeMillis())
      remove("haptics")
    }
    val current = Take(UUID.randomUUID().toString(), mode, session, target, inputMethod, options,
      batchPlan = if (online) DictationBatchPlan.Checking else DictationBatchPlan.Eligible)
    take = current
    failure = null
    updateOverlay()
    when {
      inputMethod != null -> {
        inputMethod.phaseChanged(PillState.STARTING, mode)
        if (!hasMicrophone(context)) {
          discard(announce = false)
          showFailure(mode, "Allow microphone access to record.", false, "microphone_permission", inputMethod)
          return
        }
        keyboardCapture = DictationCapture(context, current.id).also { it.start() }
      }
      !hasMicrophone(context) -> showStartFallback(context, current, "Allow microphone access to start.")
      else -> launchCapture(context, current)
    }
    if (online) DictationPlanMonitor.refresh { checked ->
      if (take !== current) return@refresh
      val plan = checked ?: DictationPlanMonitor.cached
      val denial = checked?.blockCode ?: plan?.blockCode?.takeIf { current.settings.optBoolean("privacyMode", true) }
      if (denial != null) {
        discard(announce = false)
        showFailure(mode, displayError(denial, false), false, denial, inputMethod)
      } else {
        current.batchPlan = if (plan?.eligible == true) DictationBatchPlan.Eligible
          else DictationBatchPlan.Unavailable(plan?.blockCode ?: "plan_check_unavailable")
        current.transport?.updateBatchPlan(current.batchPlan)
      }
    }
  }

  private fun hasMicrophone(context: Context): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

  private fun launchCapture(context: Context, current: Take) {
    try {
      ContextCompat.startForegroundService(context, DictationForegroundService.recordIntent(context, current.id))
    } catch (_: RuntimeException) {
      if (current.requestedFallback) showStartFallback(context, current, "Open Humm to start the microphone.")
      else showStartFallback(context, current, "Tap Start to allow Humm to record.")
    }
  }

  private fun showStartFallback(context: Context, current: Take, message: String) {
    current.requestedFallback = true
    val manager = DictationForegroundService.channel(context)
    val canNotify = manager.areNotificationsEnabled() &&
      (android.os.Build.VERSION.SDK_INT < 26 ||
        manager.getNotificationChannel(DictationForegroundService.CHANNEL)?.importance != 0)
    if (canNotify && hasMicrophone(context)) {
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      val intent = DictationForegroundService.recordIntent(context, current.id)
      val start = if (android.os.Build.VERSION.SDK_INT >= 26)
        PendingIntent.getForegroundService(context, 1103, intent, flags)
      else PendingIntent.getService(context, 1103, intent, flags)
      manager.notify(DictationForegroundService.START_NOTIFICATION,
        NotificationCompat.Builder(context, DictationForegroundService.CHANNEL)
          .setSmallIcon(R.mipmap.ic_launcher).setContentTitle("Start Humm dictation")
          .setContentText("Tap Start to turn on the microphone.")
          .setContentIntent(start).addAction(0, "Start", start).setAutoCancel(true).build())
    }
    HummOverlayService.render(PillState.ERROR, message)
    FloatingPillNotifier.notifyDictationFailure(context, "microphone_unavailable", message)
  }

  fun openResolution() = onMain {
    val context = app ?: return@onMain
    val current = take?.takeIf { it.phase == PillState.STARTING }
    val intent = if (current != null) {
      Intent(context, DictationStartActivity::class.java)
        .putExtra(DictationForegroundService.EXTRA_SESSION, current.id)
    } else Intent(context, MainActivity::class.java)
    runCatching { context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
  }

  fun isRecording(id: String): Boolean = take?.let { it.id == id && it.phase == PillState.RECORDING } == true

  fun acceptsCapture(id: String): Boolean =
    take?.let { it.id == id && it.phase == PillState.STARTING } == true &&
      app?.getSystemService(KeyguardManager::class.java)?.isKeyguardLocked != true

  fun startFromActivity(context: Context, id: String): Boolean {
    if (!acceptsCapture(id) || !hasMicrophone(context)) return false
    val current = take ?: return false
    launchCapture(context, current)
    return true
  }

  fun captureStarted(id: String) = onMain {
    val context = app ?: return@onMain
    val current = take?.takeIf { it.id == id && it.phase == PillState.STARTING } ?: return@onMain
    val session = current.authorization
    current.phase = PillState.RECORDING
    current.transport = NativeDictationTransport(context,
      NativeDictationTransport.Settings(id, session.accountId, session.url, session.key, current.settings),
      { activeToken(session.accountId) ?: run { requestAuthorization(context); null } },
      object : NativeDictationTransport.Listener {
        override fun onDraft(draft: String?) = onMain {
          if (take !== current) return@onMain
          current.draft = draft
          if (current.keyboard == null) HummOverlayService.render(current.phase, draft = draft)
        }

        override fun onResult(result: JSONObject, delayed: Boolean) {
          onMain { complete(current, result, delayed) }
        }
        override fun onQueued() = onMain {
          if (take !== current) return@onMain
          releaseTake(current)
          if (current.keyboard != null) {
            current.keyboard.networkFailure("Recording queued. Humm will retry.")
          } else if (editor != null) {
            HummOverlayService.render(PillState.QUEUED, "Recording queued. Humm will retry.")
            main.postDelayed({ if (take == null) updateOverlay() }, 2200)
          } else updateOverlay()
        }
        override fun onError(code: String, message: String, retryable: Boolean) = onMain {
          if (take !== current) return@onMain
          releaseTake(current)
          stopCapture(current)
          showFailure(current.mode, displayError(code, retryable), retryable, code, current.keyboard)
        }
      },
      current.batchPlan,
    ).also { it.start() }
    if (current.keyboard == null) HummOverlayService.pulse(1)
    else current.keyboard.phaseChanged(PillState.RECORDING, current.mode)
    updateOverlay()
  }

  fun audio(id: String, frame: ByteArray, levels: FloatArray) = onMain {
    val current = take?.takeIf { it.id == id && (it.phase == PillState.RECORDING || it.awaitingAudioDrain) }
    if (current == null) {
      frame.fill(0)
    } else {
      current.bytes += frame.size
      try { current.transport?.push(frame) } finally { frame.fill(0) }
      if (current.phase == PillState.RECORDING) {
        if (current.keyboard == null) HummOverlayService.waveform(levels)
        else current.keyboard.waveform(levels)
      }
    }
  }

  fun maximumLength(id: String) = onMain { if (take?.id == id) finish() }

  fun captureUnavailable(id: String) = onMain {
    val current = take?.takeIf { it.id == id } ?: return@onMain
    val context = app ?: return@onMain
    if (current.keyboard != null && current.phase in setOf(PillState.STARTING, PillState.RECORDING)) {
      discard(announce = false)
      showFailure(current.mode, "Microphone unavailable. Try again.", true, "microphone_unavailable", current.keyboard)
    } else if (current.phase == PillState.STARTING) {
      stopCapture(current)
      showStartFallback(context, current, "Open Humm to start the microphone.")
    } else if (current.phase == PillState.RECORDING) {
      current.transport?.cancel()
      releaseTake(current)
      stopCapture(current)
      showFailure(current.mode, "Microphone unavailable. Try again.", true, "microphone_unavailable")
    }
  }

  fun captureStopped(id: String) = onMain {
    val current = take?.takeIf { it.id == id } ?: return@onMain
    if (current.awaitingAudioDrain) {
      current.awaitingAudioDrain = false
      current.transport?.finish()
    } else if (current.phase == PillState.RECORDING) captureUnavailable(id)
  }

  fun finish() = onMain {
    val current = take?.takeIf { it.phase == PillState.RECORDING } ?: return@onMain
    current.phase = PillState.PROCESSING
    current.awaitingAudioDrain = true
    current.keyboard?.phaseChanged(PillState.PROCESSING, current.mode)
    updateOverlay()
    stopCapture(current)
  }

  fun cancelFromNotification(id: String?) = onMain {
    if (id != null && take?.id == id) cancel()
  }

  fun cancel() = onMain {
    if (take?.phase in setOf(PillState.STARTING, PillState.RECORDING)) discard(announce = true)
  }

  private fun discard(announce: Boolean) {
    val current = take ?: return
    current.transport?.cancel()
    releaseTake(current)
    stopCapture(current)
    app?.let { DictationForegroundService.channel(it).cancel(DictationForegroundService.START_NOTIFICATION) }
    if (current.keyboard != null) current.keyboard.phaseChanged(PillState.READY, current.mode)
    else if (announce) HummOverlayService.pulse(3)
    updateOverlay()
  }

  private fun releaseTake(current: Take) {
    take = null
    current.target.release()
  }

  private fun stopCapture(current: Take) {
    if (current.keyboard != null) {
      val capture = keyboardCapture
      keyboardCapture = null
      capture?.stop()
    } else {
      val context = app ?: return
      context.stopService(Intent(context, DictationForegroundService::class.java))
    }
  }

  fun retry() = onMain {
    val mode = failure?.takeIf { it.retryable }?.mode ?: return@onMain
    choose(mode)
  }

  fun copy() = onMain {
    val context = app ?: return@onMain
    val result = copyResult ?: return@onMain
    val clip = ClipData.newPlainText("Humm", result.text).apply {
      description.extras = PersistableBundle().apply {
        putBoolean("android.content.extra.IS_SENSITIVE", true)
      }
    }
    try {
      context.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
      copyResult = null
      if (android.os.Build.VERSION.SDK_INT < 33) Toast.makeText(context, "Copied", Toast.LENGTH_SHORT).show()
      updateOverlay()
    } catch (_: RuntimeException) {
      HummOverlayService.pulse(3)
      HummOverlayService.render(PillState.COPY, "Couldn’t copy. Try again in Humm history.")
    }
  }

  private fun complete(current: Take, result: JSONObject, delayed: Boolean) {
    if (take !== current || current.phase != PillState.PROCESSING || auth?.accountId != current.authorization.accountId) return
    val context = app ?: return
    val text = result.optString("finalText", result.optString("text"))
    val validTarget = !delayed && text.isNotBlank() &&
      context.getSystemService(KeyguardManager::class.java)?.isKeyguardLocked != true
    val claimed = validTarget && claimDelivery(context, current.id)
    val inserted = claimed && current.target.insert(text)
    if (claimed && !inserted) releaseDeliveryClaim(context, current.id)
    if (current.keyboard == null && text.isNotBlank() && !inserted && !delayed) {
      copyResult = CopyResult(text)
    }
    result.put("insertionStatus", if (inserted) "inserted" else "failed")
    result.put("durationSeconds", current.bytes / 32_000.0)
    result.put("timestamp", current.settings.optLong("timestamp", System.currentTimeMillis()))
    NativeDictationTransport.updateDeliveryResult(context, current.authorization.accountId, current.id, result)
    releaseTake(current)
    if (text.isBlank()) {
      showFailure(current.mode, "No speech detected. Try again.", true, "no_speech", current.keyboard)
    } else if (current.keyboard != null) {
      current.keyboard.dictationCompleted(text, current.target.takeUnless { inserted || delayed })
    } else {
      FloatingPillNotifier.clearDictation(context)
      HummOverlayService.pulse(2)
      FloatingPillNotifier.evaluate(context)
      updateOverlay()
    }
    publishResult(current.authorization.accountId, current.id, result, current.settings)
  }

  private fun claimDelivery(context: Context, id: String): Boolean {
    val storage = context.getSharedPreferences("dictation_delivery", Context.MODE_PRIVATE)
    if (storage.contains(id)) return false
    val now = System.currentTimeMillis()
    val update = storage.edit().putLong(id, now)
    storage.all.forEach { (key, timestamp) ->
      if (timestamp is Long && now - timestamp > 24 * 60 * 60 * 1000L) update.remove(key)
    }
    return update.commit()
  }

  private fun releaseDeliveryClaim(context: Context, id: String) {
    context.getSharedPreferences("dictation_delivery", Context.MODE_PRIVATE).edit().remove(id).commit()
  }

  fun receiveQueuedResult(accountId: String, usageId: String, result: JSONObject, settings: JSONObject) = onMain {
    if (auth?.accountId != accountId) return@onMain
    if (!result.has("insertionStatus")) result.put("insertionStatus", "failed")
    publishResult(accountId, usageId, result, settings)
  }

  fun receiveQueuedFailure(accountId: String, code: String, retryable: Boolean, settings: JSONObject) = onMain {
    if (auth?.accountId != accountId) return@onMain
    if (take != null || editor == null || settings.optString("source") == "keyboard_toolbar") return@onMain
    val mode = if (settings.optString("action") == "translate") DictationMode.TRANSLATION
      else DictationMode.TRANSCRIPTION
    showFailure(mode, displayError(code, retryable), retryable, code)
  }

  private fun publishResult(accountId: String, usageId: String, result: JSONObject, settings: JSONObject) {
    emit("HummDictationResult", Arguments.createMap().apply {
      putString("accountId", accountId)
      putString("usageId", usageId)
      putString("result", result.toString())
      putString("settings", settings.toString())
    })
  }

  private fun emit(name: String, payload: Any?) {
    val context = react?.takeIf { it.hasActiveReactInstance() } ?: return
    context.emitDeviceEvent(name, payload)
  }

  private fun showFailure(
    mode: DictationMode,
    message: String,
    retryable: Boolean,
    code: String? = null,
    inputMethod: HummInputMethodService? = null,
  ) {
    if (inputMethod != null) {
      if (keyboard === inputMethod) inputMethod.dictationFailed(mode, code, message)
      return
    }
    failure = Failure(mode, message, retryable, code)
    app?.let { FloatingPillNotifier.notifyDictationFailure(it, code, message) }
    HummOverlayService.pulse(3)
    updateOverlay()
  }

  private fun displayError(code: String, retryable: Boolean): String = when (code) {
    "no_speech", "empty_transcript" -> "No speech detected. Try again."
    "not_authenticated", "invalid_auth", "unauthorized", "sign_in_required", "auth_required" -> "Sign in to Humm to continue."
    "upgrade_required" -> "You are on the Free plan. Upgrade to Plus to continue."
    "insufficient_credit", "insufficient_credits", "wallet_depleted", "payment_required", "credit_required" ->
      "Your wallet balance is too low. Add credit to continue."
    "plan_offline" -> "Connect to the internet to check your plan."
    "plan_check_unavailable" -> "Humm couldn’t check your plan. Check your connection and try again."
    "subscription_not_active" -> "Your subscription is inactive. Open Humm to check your plan."
    "adding_credit" -> "Humm is adding credit. Try again shortly."
    "subscription_payment_pending" -> "Your subscription payment is being confirmed. Try again shortly."
    "microphone_unavailable", "audio_required" -> "Microphone unavailable. Try again."
    "language_mismatch" -> "The speech didn’t match your selected language."
    "polish_failed", "final_text_missing" -> "Humm couldn’t finish cleaning up the text. Try again."
    "translation_failed" -> "Humm couldn’t translate the recording. Try again."
    else -> if (retryable) "Dictation didn’t complete. Try again." else "Open Humm to resolve this issue."
  }

  fun resetOverlayRecovery() {
    main.removeCallbacks(overlayRetry)
    overlayRetries = 0
  }

  fun overlayHidden(attachmentFailed: Boolean = false): Unit = onMain {
    if (!attachmentFailed && HummAccessibilityService.instance != null && (editor != null || take != null)) return@onMain
    overlayOwner?.let { owner ->
      overlayOwner = null
      runCatching { owner.unbindService(overlayConnection) }
    }
    if (attachmentFailed) retryOverlay()
  }

  fun expectsPill(): Boolean = keyboard == null && (editor != null || take != null)

  private fun retryOverlay() {
    val accessibility = HummAccessibilityService.instance ?: return
    if (!expectsPill()) return
    if (overlayRetries < MAX_OVERLAY_RETRIES && Settings.canDrawOverlays(accessibility)) {
      overlayRetries++
      main.removeCallbacks(overlayRetry)
      main.postDelayed(overlayRetry, OVERLAY_RETRY_MS * overlayRetries)
    } else {
      FloatingPillNotifier.evaluate(accessibility, expectedPill = true)
    }
  }

  private fun updateOverlay() {
    val accessibility = HummAccessibilityService.instance
    val current = take
    if (keyboard != null || accessibility == null || (editor == null && current == null)) {
      HummOverlayService.render(PillState.HIDDEN)
      return
    }
    val issue = failure
    when {
      current?.phase == PillState.STARTING && current.requestedFallback ->
        HummOverlayService.render(PillState.ERROR, "Open Humm to start the microphone.")
      current != null -> HummOverlayService.render(current.phase, draft = current.draft)
      issue != null -> HummOverlayService.render(if (issue.retryable) PillState.RETRY else PillState.ERROR, issue.message)
      copyResult != null -> HummOverlayService.render(PillState.COPY)
      else -> HummOverlayService.render(PillState.READY)
    }
    if (overlayOwner == null) {
      val intent = Intent(accessibility, HummOverlayService::class.java)
      val bound = runCatching {
        accessibility.bindService(intent, overlayConnection, Context.BIND_AUTO_CREATE)
      }.getOrDefault(false)
      if (bound) {
        overlayOwner = accessibility
      } else {
        retryOverlay()
      }
    }
  }
}

internal interface DictationTarget {
  val appName: String
  fun insert(text: String): Boolean
  fun release() = Unit
}
