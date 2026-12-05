package com.humm

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequest
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.security.KeyStore
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import okhttp3.Call
import org.json.JSONObject

internal object DictationOutbox {
  private const val KEY_ALIAS = "humm-dictation-outbox-v1"
  private const val TRANSFORMATION = "AES/GCM/NoPadding"
  private const val IV_BYTES = 12
  private const val MAX_AGE_MS = 24 * 60 * 60 * 1000L
  private val inProcess = ConcurrentHashMap.newKeySet<String>()

  enum class Kind { AUDIO, RESULT, CANCEL }

  data class Entry(
    val settings: NativeDictationTransport.Settings,
    val kind: Kind,
    val createdAt: Long = System.currentTimeMillis(),
    val generation: Int = 0,
    val audio: ByteArray = ByteArray(0),
    val result: JSONObject? = null,
    val receipt: String? = null,
  ) {
    val expired: Boolean get() = System.currentTimeMillis() - createdAt >= MAX_AGE_MS
    val durationSeconds: Double get() = audio.size / (DICTATION_SAMPLE_RATE * 2.0)
    fun resultSettings(): JSONObject = JSONObject(settings.payload.toString())
      .put("durationSeconds", durationSeconds)
    fun asResult(value: JSONObject): Entry {
      val body = JSONObject(value.toString())
      val settlementReceipt = body.opt("settlementReceipt") as? String
      body.remove("settlementReceipt")
      return copy(
        settings = settings.copy(payload = resultSettings()),
        kind = Kind.RESULT,
        audio = ByteArray(0),
        result = body.put("durationSeconds", durationSeconds),
        receipt = settlementReceipt?.takeIf { it.isNotBlank() },
      )
    }

    fun withBilling(billing: JSONObject): Entry = copy(
      receipt = null,
      result = JSONObject(checkNotNull(result).toString()).put("billing", billing),
    )
  }

  fun claim(usageId: String): Boolean = inProcess.add(usageId)
  fun release(usageId: String) {
    inProcess.remove(usageId)
  }

  @Synchronized
  fun write(context: Context, entry: Entry) {
    val source = entry.settings
    check(DictationController.hasActiveAccount(source.accountId))
    val file = file(context, source.accountId, source.usageId)
    val metadata = JSONObject()
      .put("kind", entry.kind.name)
      .put("createdAt", entry.createdAt)
      .put("generation", entry.generation)
      .put("url", source.supabaseUrl)
      .put("key", source.publishableKey)
      .put("payload", source.payload)
      .put("result", entry.result)
      .put("receipt", entry.receipt)
      .toString().toByteArray(Charsets.UTF_8)
    val plaintext = ByteBuffer.allocate(4 + metadata.size + entry.audio.size)
      .putInt(metadata.size).put(metadata).put(entry.audio).array()
    val cipher = Cipher.getInstance(TRANSFORMATION)
    cipher.init(Cipher.ENCRYPT_MODE, key())
    cipher.updateAAD(aad(source.accountId, source.usageId))
    val encrypted = try { cipher.doFinal(plaintext) } finally { plaintext.fill(0) }
    val stream = file.startWrite()
    try {
      stream.write(cipher.iv)
      stream.write(encrypted)
      file.finishWrite(stream)
    } catch (failure: Exception) {
      file.failWrite(stream)
      throw failure
    }
  }

  @Synchronized
  fun read(context: Context, accountId: String, usageId: String): Entry? {
    val file = file(context, accountId, usageId)
    val bytes = try { file.readFully() } catch (_: java.io.FileNotFoundException) { return null }
    require(bytes.size in (IV_BYTES + 16)..(MAX_DICTATION_PCM_BYTES + 1_048_576))
    val cipher = Cipher.getInstance(TRANSFORMATION)
    cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes.copyOfRange(0, IV_BYTES)))
    cipher.updateAAD(aad(accountId, usageId))
    val plaintext = cipher.doFinal(bytes, IV_BYTES, bytes.size - IV_BYTES)
    try {
      val content = ByteBuffer.wrap(plaintext)
      val metadataSize = content.int
      require(metadataSize in 2..content.remaining())
      val metadataBytes = ByteArray(metadataSize).also { content.get(it) }
      val metadata = JSONObject(metadataBytes.toString(Charsets.UTF_8))
      metadataBytes.fill(0)
      return Entry(
        settings = NativeDictationTransport.Settings(
          usageId, accountId, metadata.getString("url"), metadata.getString("key"),
          metadata.getJSONObject("payload"),
        ),
        kind = Kind.valueOf(metadata.getString("kind")),
        createdAt = metadata.getLong("createdAt"),
        generation = metadata.getInt("generation"),
        audio = ByteArray(content.remaining()).also { content.get(it) },
        result = metadata.optJSONObject("result"),
        receipt = metadata.opt("receipt") as? String,
      )
    } finally {
      plaintext.fill(0)
    }
  }

  @Synchronized
  fun delete(context: Context, accountId: String, usageId: String) {
    file(context, accountId, usageId).delete()
  }

  @Synchronized
  fun acknowledge(context: Context, accountId: String, usageId: String) {
    if (!DictationController.hasActiveAccount(accountId)) return
    val entry = runCatching { read(context, accountId, usageId) }.getOrNull() ?: return
    try {
      if (entry.kind == Kind.RESULT && entry.receipt == null) delete(context, accountId, usageId)
    } finally {
      entry.audio.fill(0)
    }
  }

  @Synchronized
  fun replaceIfPresent(context: Context, entry: Entry): Boolean {
    if (!file(context, entry.settings.accountId, entry.settings.usageId).baseFile.exists()) return false
    write(context, entry)
    return true
  }

  @Synchronized
  fun updateDeliveryResult(context: Context, accountId: String, usageId: String, result: JSONObject): Boolean =
    runCatching {
      val current = read(context, accountId, usageId)?.takeIf { it.kind == Kind.RESULT && it.receipt == null }
        ?: return false
      write(context, current.copy(result = JSONObject(result.toString())))
      true
    }.getOrDefault(false)

  fun resume(context: Context, accountId: String) {
    accountFiles(context, accountId).forEach { usageId ->
      schedule(context, accountId, usageId, needsNetwork = false)
    }
  }

  fun discard(context: Context, accountId: String) {
    accountFiles(context, accountId).forEach { usageId ->
      val manager = WorkManager.getInstance(context)
      manager.cancelUniqueWork(workName(accountId, usageId, needsNetwork = true))
      manager.cancelUniqueWork(workName(accountId, usageId, needsNetwork = false))
      delete(context, accountId, usageId)
    }
  }

  fun schedule(context: Context, accountId: String, usageId: String, needsNetwork: Boolean = true) {
    val input = Data.Builder().putString("accountId", accountId).putString("usageId", usageId)
      .putBoolean("needsNetwork", needsNetwork).build()
    val work = OneTimeWorkRequest.Builder(DictationOutboxWorker::class.java).apply {
      if (needsNetwork) setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
    }
      .setInputData(input)
      .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
      .build()
    WorkManager.getInstance(context).enqueueUniqueWork(
      workName(accountId, usageId, needsNetwork), ExistingWorkPolicy.KEEP, work,
    )
    val expires = OneTimeWorkRequest.Builder(DictationExpiryWorker::class.java)
      .setInitialDelay(MAX_AGE_MS, TimeUnit.MILLISECONDS)
      .setInputData(input)
      .build()
    WorkManager.getInstance(context).enqueueUniqueWork(
      "dictation-expiry-$accountId-$usageId", ExistingWorkPolicy.KEEP, expires,
    )
  }

  private fun workName(accountId: String, usageId: String, needsNetwork: Boolean): String =
    if (needsNetwork) "dictation-outbox-$accountId-$usageId" else "dictation-history-$accountId-$usageId"

  private fun accountFiles(context: Context, accountId: String): List<String> =
    directory(context, accountId).listFiles().orEmpty()
      .map { it.name.substringBefore('.') }
      .distinct()
      .filter(::isId)

  private fun file(context: Context, accountId: String, usageId: String): AtomicFile {
    require(isId(usageId))
    return AtomicFile(File(directory(context, accountId), usageId))
  }

  private fun directory(context: Context, accountId: String): File {
    require(isId(accountId))
    return File(context.noBackupFilesDir, "dictation-v1/$accountId").apply { mkdirs() }
  }

  private fun isId(value: String): Boolean =
    runCatching { UUID.fromString(value).toString() == value }.getOrDefault(false)

  private fun key(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
      init(KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build())
      generateKey()
    }
  }

  private fun aad(accountId: String, usageId: String): ByteArray =
    "$accountId:$usageId".toByteArray(Charsets.UTF_8)
}

class DictationOutboxWorker(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
  private val request = AtomicReference<Call?>()

  override fun doWork(): Result {
    val accountId = inputData.getString("accountId") ?: return Result.failure()
    val usageId = inputData.getString("usageId") ?: return Result.failure()
    val needsNetwork = inputData.getBoolean("needsNetwork", true)
    if (!DictationOutbox.claim(usageId)) return Result.retry()
    var current: DictationOutbox.Entry? = null
    var rawAudio: ByteArray? = null
    try {
      val entry = try {
        DictationOutbox.read(applicationContext, accountId, usageId)
      } catch (_: Exception) {
        return Result.retry()
      } ?: return Result.success()
      current = entry
      rawAudio = entry.audio
      if (entry.expired) {
        DictationOutbox.delete(applicationContext, accountId, usageId)
        return Result.success()
      }
      val readyForHistory = entry.kind == DictationOutbox.Kind.RESULT && entry.receipt == null
      if (readyForHistory == needsNetwork) {
        DictationOutbox.schedule(applicationContext, accountId, usageId, needsNetwork = !readyForHistory)
        return Result.success()
      }
      if (readyForHistory) {
        if (DictationController.hasActiveAccount(accountId)) deliver(entry)
        else DictationController.requestAuthorization(applicationContext)
        // JS removes the entry only after writing account history.
        return Result.retry()
      }
      if (!waitForAuthorization(accountId)) return Result.retry()
      val wire = DictationWire(entry.settings, { DictationController.activeToken(accountId) }) { call ->
        request.set(call)
        if (isStopped) call?.cancel()
      }
      if (entry.kind == DictationOutbox.Kind.CANCEL) {
        wire.cancel()
        DictationOutbox.delete(applicationContext, accountId, usageId)
        return Result.success()
      }
      var completed = entry
      if (entry.kind == DictationOutbox.Kind.AUDIO) {
        var audioEntry = entry
        val recovered = if (entry.settings.privateMode) null else wire.recover()
        val result = recovered ?: run {
          if (isStopped) return Result.retry()
          audioEntry = entry.copy(generation = entry.generation + 1)
          if (!DictationOutbox.replaceIfPresent(applicationContext, audioEntry)) return Result.success()
          wire.batch(audioEntry.generation, audioEntry.audio)
        }
        if (isStopped || !DictationController.hasActiveAccount(accountId)) return Result.retry()
        completed = audioEntry.asResult(result)
        if (result.opt("finalText") !is String ||
          ((completed.receipt != null) != entry.settings.privateMode)) {
          throw IOException("Invalid dictation result.")
        }
        if (!DictationOutbox.replaceIfPresent(applicationContext, completed)) return Result.success()
        current = completed
      }
      completed.receipt?.let { receipt ->
        if (isStopped) return Result.retry()
        val settled = completed.withBilling(wire.settle(receipt))
        if (isStopped || !DictationController.hasActiveAccount(accountId)) return Result.retry()
        if (!DictationOutbox.replaceIfPresent(applicationContext, settled)) return Result.success()
      }
      DictationOutbox.schedule(applicationContext, accountId, usageId, needsNetwork = false)
      return Result.success()
    } catch (failure: DictationApiError) {
      if (isStopped) return Result.success()
      if (failure.status == 401 || (failure.status == 403 && current?.kind == DictationOutbox.Kind.CANCEL)) {
        DictationController.requestAuthorization(applicationContext)
        return Result.retry()
      }
      if (current?.kind == DictationOutbox.Kind.CANCEL && failure.code != "cancelled") return Result.retry()
      if (failure.isDefinitivelyFailed) {
        DictationOutbox.delete(applicationContext, accountId, usageId)
        current?.takeUnless { it.kind == DictationOutbox.Kind.CANCEL }?.let {
          DictationController.receiveQueuedFailure(
            accountId, failure.code, !failure.requiresUserAction, it.settings.payload,
          )
        }
        return Result.failure()
      }
      return Result.retry()
    } catch (_: IOException) {
      return Result.retry()
    } catch (_: Exception) {
      return Result.retry()
    } finally {
      rawAudio?.fill(0)
      DictationOutbox.release(usageId)
    }
  }

  private fun waitForAuthorization(accountId: String): Boolean {
    if (DictationController.activeToken(accountId) != null) return true
    DictationController.requestAuthorization(applicationContext)
    repeat(20) {
      if (isStopped) return false
      if (DictationController.activeToken(accountId) != null) return true
      Thread.sleep(250)
    }
    return false
  }

  private fun deliver(entry: DictationOutbox.Entry) {
    val result = entry.result ?: return
    DictationController.receiveQueuedResult(
      entry.settings.accountId, entry.settings.usageId, result, entry.settings.payload,
    )
  }

  override fun onStopped() {
    request.getAndSet(null)?.cancel()
  }
}

class DictationExpiryWorker(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
  override fun doWork(): Result {
    val accountId = inputData.getString("accountId") ?: return Result.failure()
    val usageId = inputData.getString("usageId") ?: return Result.failure()
    DictationOutbox.delete(applicationContext, accountId, usageId)
    return Result.success()
  }
}
