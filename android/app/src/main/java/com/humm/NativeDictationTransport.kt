package com.humm

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Base64
import java.io.IOException
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import okhttp3.Call
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject

class NativeDictationTransport internal constructor(
  context: Context,
  settings: Settings,
  private val tokenProvider: () -> String?,
  private val listener: Listener,
  initialBatchPlan: DictationBatchPlan,
) {
  data class Settings(
    val usageId: String,
    val accountId: String,
    val supabaseUrl: String,
    val publishableKey: String,
    val payload: JSONObject,
  ) {
    val privateMode: Boolean get() = payload.optBoolean("privacyMode", true)
  }

  interface Listener {
    fun onDraft(draft: String?)
    fun onResult(result: JSONObject, delayed: Boolean)
    fun onQueued()
    fun onError(code: String, message: String, retryable: Boolean)
  }

  private data class Frame(val offset: Int, val bytes: ByteArray)

  private val app = context.applicationContext
  private val settings = settings.copy(payload = JSONObject(settings.payload.toString()))
  private val network = app.getSystemService(ConnectivityManager::class.java)
  private val main = Handler(Looper.getMainLooper())
  private val stopped = AtomicBoolean()
  private val request = AtomicReference<Call?>()
  private val executor = ScheduledThreadPoolExecutor(1).apply {
    removeOnCancelPolicy = true
    setExecuteExistingDelayedTasksAfterShutdownPolicy(false)
  }
  private val wire = DictationWire(this.settings, tokenProvider) { call ->
    request.set(call)
    if (stopped.get()) call?.cancel()
  }
  private val frames = mutableListOf<Frame>()
  private var byteCount = 0
  private var generation = 0
  private val draftVersion = DictationDraftVersion()
  private var nextFrame = 0
  private var reconnects = 0
  private var nextStreamAttempt = 0L
  private var socket: WebSocket? = null
  private var retiringSocket: WebSocket? = null
  private var streaming = false
  private var ended = false
  private var endSent = false
  private var liveAdmitted = false
  private var batchPlan = initialBatchPlan
  private var terminal = false
  private var ownsUsage = false
  private var saved: DictationOutbox.Entry? = null
  private var handoff: ScheduledFuture<*>? = null
  private var pumps: ScheduledFuture<*>? = null

  fun start() = execute {
    if (ownsUsage || terminal || stopped.get()) return@execute
    ownsUsage = DictationOutbox.claim(settings.usageId)
    if (!ownsUsage) {
      fail("session_conflict", "This recording is already active.", false)
      return@execute
    }
    if (!settings.privateMode && connected() && tokenProvider() != null) connect()
    applyCachedBlock()
  }

  fun push(pcm: ByteArray) {
    if (pcm.isEmpty() || pcm.size % 2 != 0 || stopped.get()) return
    val bytes = pcm.copyOf()
    if (!execute {
        if (terminal || ended || stopped.get() || byteCount + bytes.size > MAX_DICTATION_PCM_BYTES) {
          bytes.fill(0)
          return@execute
        }
        var offset = 0
        while (offset < bytes.size) {
          val length = minOf(bytes.size - offset, STREAM_CHUNK_BYTES)
          frames.add(Frame(byteCount / 2, bytes.copyOfRange(offset, offset + length)))
          byteCount += length
          offset += length
        }
        bytes.fill(0)
        if (socket == null) maybeConnect() else pump()
      }) bytes.fill(0)
  }

  fun finish() = execute {
    if (terminal || ended || stopped.get()) return@execute
    ended = true
    handoff?.cancel(false)
    if (byteCount == 0) {
      if (generation > 0) saveCancellation()
      fail("microphone_unavailable", "Humm couldn't capture any audio. Try again.", true)
      return@execute
    }
    if (socket != null) {
      if (!saveAudio()) return@execute
      schedule(FINAL_TIMEOUT_SECONDS, TimeUnit.SECONDS) {
        if (!terminal && !stopped.get()) finishWithBatch()
      }
      pump()
    } else {
      finishWithBatch()
    }
  }

  internal fun updateBatchPlan(plan: DictationBatchPlan) = execute {
    if (terminal || stopped.get()) return@execute
    val wasPending = batchPlan == DictationBatchPlan.Checking
    batchPlan = plan
    if (applyCachedBlock()) return@execute
    if (wasPending && ended && socket == null) finishWithBatch()
  }

  private fun applyCachedBlock(): Boolean {
    val failure = batchPlan.afterLiveAdmission(liveAdmitted) as? DictationBatchPlan.Unavailable ?: return false
    val code = failure.code
    if (code == "plan_check_unavailable") return false
    fail(code, "Check your billing plan to continue.", false)
    return true
  }

  fun cancel() {
    if (!stopped.compareAndSet(false, true)) return
    request.getAndSet(null)?.cancel()
    execute {
      closeSocket()
      wipeAudio()
      if (!terminal && ownsUsage) {
        if (generation > 0) saveCancellation()
        else DictationOutbox.delete(app, settings.accountId, settings.usageId)
      }
      stop()
    }
  }

  private fun connect() {
    if (terminal || stopped.get() || settings.privateMode) return
    nextStreamAttempt = SystemClock.elapsedRealtime() + 1_000
    generation++
    publishDraft(null)
    nextFrame = 0
    streaming = false
    endSent = false
    try {
      val admission = wire.admit(generation)
      if (stopped.get()) return
      val existing = admission.optJSONObject("result")
      if (existing != null && ended) {
        liveAdmitted = true
        if (saved != null || saveAudio()) complete(existing)
        return
      }
      val ticket = admission.optString("ticket")
      if (ticket.isBlank()) throw IOException("No microphone stream ticket.")
      liveAdmitted = true
      val claimedGeneration = generation
      val live = wire.open(ticket, LiveListener(claimedGeneration))
      socket = live
      handoff = schedule(START_TIMEOUT_SECONDS, TimeUnit.SECONDS) {
        if (socket === live && !streaming) socketLost(live)
      }
    } catch (failure: DictationApiError) {
      closeSocket()
      if (stopped.get()) return
      if (failure.status == 401) {
        DictationController.requestAuthorization(app)
        if (ended) queue() else reconnects++
      } else if (failure.isDefinitivelyFailed) {
        fail(failure.code, failure.message, !failure.requiresUserAction)
      } else if (ended) finishWithBatch()
      else reconnects++
    } catch (_: IOException) {
      closeSocket()
      if (!stopped.get()) {
        if (ended) finishWithBatch() else reconnects++
      }
    }
  }

  private fun pump() {
    val live = socket ?: return
    if (!streaming || terminal || stopped.get()) return
    while (nextFrame < frames.size && live.queueSize() < STREAM_HIGH_WATER) {
      val frame = frames[nextFrame]
      val audio = message("audio").put("offset", frame.offset)
        .put("pcmBase64", Base64.encodeToString(frame.bytes, Base64.NO_WRAP))
      if (!live.send(audio.toString())) {
        socketLost(live)
        return
      }
      nextFrame++
    }
    if (nextFrame < frames.size) {
      if (pumps?.isDone != false) {
        pumps = schedule(25, TimeUnit.MILLISECONDS) {
          pumps = null
          pump()
        }
      }
    } else if (ended && !endSent) {
      endSent = live.send(message("end").toString())
      if (!endSent) socketLost(live)
    }
  }

  private fun maybeConnect() {
    if (!settings.privateMode && !ended && reconnects <= MAX_RECONNECTS &&
      SystemClock.elapsedRealtime() >= nextStreamAttempt) {
      nextStreamAttempt = SystemClock.elapsedRealtime() + 1_000
      if (connected() && tokenProvider() != null) connect()
    }
  }

  private fun socketLost(live: WebSocket) {
    if (socket !== live || terminal || stopped.get()) return
    closeSocket()
    publishDraft(null)
    if (ended) finishWithBatch() else reconnects++
  }

  private fun closeSocket() {
    val previous = socket
    socket = null
    streaming = false
    handoff?.cancel(false)
    previous?.cancel()
    retiringSocket?.cancel()
    retiringSocket = null
  }

  private fun receive(live: WebSocket, generationAtOpen: Int, text: String) {
    if (socket !== live || terminal || stopped.get()) return
    val result = runCatching { JSONObject(text) }.getOrNull() ?: return
    if (result.optString("usageId") != settings.usageId ||
      result.optInt("generation") != generationAtOpen || generationAtOpen != generation) return
    val attempt = result.optInt("attempt", -1)
    when (result.optString("type")) {
      "started" -> {
        if (draftVersion.advance(generationAtOpen, attempt)) publishDraft(null)
        else if (!draftVersion.accepts(generationAtOpen, attempt)) return
        streaming = true
        handoff?.cancel(false)
        if (!ended) {
          handoff = schedule(105, TimeUnit.SECONDS) {
            if (!ended && socket === live) {
              retiringSocket = live
              socket = null
              connect()
            }
          }
        }
        pump()
      }
      "preview" -> {
        if (!draftVersion.accepts(generationAtOpen, attempt)) return
        val draft = result.optString("confirmed") + result.optString("draft")
        publishDraft(draft.trim().takeLast(2_000).takeIf { it.isNotEmpty() })
      }
      "result" -> if (ended) complete(result)
      "error" -> {
        val code = result.optString("code", "stream_failed")
        val error = DictationApiError(0, code, result.optString("message"))
        if (error.isDefinitivelyFailed) fail(code, error.message, !error.requiresUserAction)
        else socketLost(live)
      }
    }
  }

  private inner class LiveListener(private val generation: Int) : WebSocketListener() {
    override fun onOpen(webSocket: WebSocket, response: Response) {
      execute {
        if (socket === webSocket && !terminal && !stopped.get()) {
          retiringSocket?.cancel()
          retiringSocket = null
          if (!webSocket.send(wire.payload(generation).put("type", "start").toString())) {
            socketLost(webSocket)
          }
        } else webSocket.cancel()
      }
    }

    override fun onMessage(webSocket: WebSocket, text: String) {
      execute { receive(webSocket, generation, text) }
    }

    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
      execute { socketLost(webSocket) }
    }

    override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
      execute { socketLost(webSocket) }
    }

    override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
      execute { socketLost(webSocket) }
    }
  }

  private fun finishWithBatch() {
    if (terminal || stopped.get()) return
    when (val plan = batchPlan.afterLiveAdmission(liveAdmitted)) {
      DictationBatchPlan.Checking -> return
      is DictationBatchPlan.Unavailable -> {
        fail(plan.code, "Humm couldn’t check your plan.", plan.code == "plan_check_unavailable")
        return
      }
      DictationBatchPlan.Eligible -> Unit
    }
    closeSocket()
    if (saved == null && !saveAudio()) return
    val previous = checkNotNull(saved)
    if (!connected() || tokenProvider() == null) {
      queue()
      return
    }
    try {
      val recoveryChecks = when {
        settings.privateMode -> 0
        endSent -> 4
        generation > 0 -> 1
        else -> 0
      }
      repeat(recoveryChecks) { index ->
        if (stopped.get()) return
        wire.recover()?.let {
          complete(it)
          return
        }
        if (index + 1 < recoveryChecks) Thread.sleep(500)
      }
      if (stopped.get()) return
      val updated = previous.copy(generation = generation + 1)
      DictationOutbox.write(app, updated)
      saved = updated
      complete(wire.batch(updated.generation, updated.audio))
    } catch (failure: Exception) {
      retryOrFail(failure)
    }
  }

  private fun saveAudio(): Boolean {
    val pcm = ByteArray(byteCount)
    frames.forEach { it.bytes.copyInto(pcm, it.offset * 2) }
    val entry = DictationOutbox.Entry(
      settings = settings, kind = DictationOutbox.Kind.AUDIO, generation = generation, audio = pcm,
    )
    return try {
      DictationOutbox.write(app, entry)
      saved = entry
      DictationOutbox.schedule(app, settings.accountId, settings.usageId)
      true
    } catch (_: Exception) {
      pcm.fill(0)
      fail("storage_unavailable", "Humm couldn't save this recording. Try again.", true)
      false
    }
  }

  private fun saveCancellation() {
    DictationOutbox.delete(app, settings.accountId, settings.usageId)
    val cancellation = DictationOutbox.Entry(
      settings = settings.copy(payload = JSONObject()), kind = DictationOutbox.Kind.CANCEL,
    )
    try {
      DictationOutbox.write(app, cancellation)
      DictationOutbox.schedule(app, settings.accountId, settings.usageId)
      if (connected() && tokenProvider() != null) {
        runCatching {
          DictationWire(cancellation.settings, tokenProvider) {}.cancel()
          DictationOutbox.delete(app, settings.accountId, settings.usageId)
        }
      }
    } catch (_: Exception) {
      runCatching { DictationWire(cancellation.settings, tokenProvider) {}.cancel() }
    }
  }

  private fun complete(result: JSONObject) {
    if (terminal || stopped.get()) return
    if (result.opt("finalText") !is String) {
      fail("final_text_missing", "Final cleanup did not finish. Try again.", true)
      return
    }
    val pending = saved ?: return
    var delivery = pending.asResult(result)
    if ((delivery.receipt != null) != settings.privateMode) {
      fail("invalid_result", "Humm received an incomplete result. Try again.", true)
      return
    }
    try {
      DictationOutbox.write(app, delivery)
      delivery.receipt?.let { receipt ->
        delivery = delivery.withBilling(wire.settle(receipt))
        if (stopped.get()) return
        if (!DictationOutbox.replaceIfPresent(app, delivery)) return
      }
      DictationOutbox.schedule(app, settings.accountId, settings.usageId, needsNetwork = false)
    } catch (failure: Exception) {
      retryOrFail(failure)
      return
    }
    val finalResult = checkNotNull(delivery.result)
    stop(releaseUsage = false)
    main.post {
      try {
        if (!stopped.get()) listener.onResult(finalResult, false)
      } finally {
        DictationOutbox.release(settings.usageId)
      }
    }
  }

  private fun retryOrFail(failure: Exception) {
    if (stopped.get()) return
    if (failure is DictationApiError) {
      if (failure.status == 401) DictationController.requestAuthorization(app)
      else if (failure.isDefinitivelyFailed) {
        fail(failure.code, failure.message, !failure.requiresUserAction)
        return
      }
    }
    queue()
  }

  private fun publishDraft(draft: String?) = notifyListener { onDraft(draft) }

  private fun queue() {
    stop()
    notifyListener { onQueued() }
  }

  private fun fail(code: String, message: String, retryable: Boolean) {
    if (terminal || stopped.get()) return
    if (ownsUsage && saved != null) DictationOutbox.delete(app, settings.accountId, settings.usageId)
    stop()
    notifyListener { onError(code, message.ifEmpty { "Couldn't finish dictation." }, retryable) }
  }

  private fun stop(releaseUsage: Boolean = true) {
    terminal = true
    closeSocket()
    wipeAudio()
    if (ownsUsage && releaseUsage) DictationOutbox.release(settings.usageId)
    ownsUsage = false
    executor.shutdown()
  }

  private fun wipeAudio() {
    frames.forEach { it.bytes.fill(0) }
    frames.clear()
    saved?.audio?.fill(0)
    saved = null
  }

  private fun connected(): Boolean = network?.getNetworkCapabilities(network.activeNetwork)
    ?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true

  private fun message(type: String) = JSONObject().put("type", type)
    .put("usageId", settings.usageId).put("generation", generation)

  private fun notifyListener(action: Listener.() -> Unit) {
    main.post { if (!stopped.get()) listener.action() }
  }

  private fun execute(work: () -> Unit): Boolean = try {
    executor.execute(work)
    true
  } catch (_: RejectedExecutionException) {
    false
  }

  private fun schedule(delay: Long, unit: TimeUnit, work: () -> Unit): ScheduledFuture<*> =
    executor.schedule({ if (!terminal && !stopped.get()) work() }, delay, unit)

  companion object {
    private const val STREAM_CHUNK_BYTES = 3200
    private const val STREAM_HIGH_WATER = 256_000L
    private const val MAX_RECONNECTS = 2
    private const val START_TIMEOUT_SECONDS = 20L
    private const val FINAL_TIMEOUT_SECONDS = 55L

    fun resumePending(context: Context, accountId: String) =
      DictationOutbox.resume(context.applicationContext, accountId)

    fun discardPending(context: Context, accountId: String) =
      DictationOutbox.discard(context.applicationContext, accountId)

    fun acknowledgeResult(context: Context, accountId: String, usageId: String) =
      DictationOutbox.acknowledge(context.applicationContext, accountId, usageId)

    fun updateDeliveryResult(context: Context, accountId: String, usageId: String, result: JSONObject) {
      DictationOutbox.updateDeliveryResult(context.applicationContext, accountId, usageId, result)
    }
  }
}

internal class DictationDraftVersion {
  private var generation = 0
  private var attempt = -1

  fun advance(nextGeneration: Int, nextAttempt: Int): Boolean {
    if (nextAttempt < 0 || nextGeneration < generation ||
      (nextGeneration == generation && nextAttempt <= attempt)) return false
    generation = nextGeneration
    attempt = nextAttempt
    return true
  }

  fun accepts(currentGeneration: Int, currentAttempt: Int): Boolean =
    currentGeneration == generation && currentAttempt == attempt && generation > 0
}
