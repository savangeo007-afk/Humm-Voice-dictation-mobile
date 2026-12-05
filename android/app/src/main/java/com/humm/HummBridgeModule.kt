package com.humm

import android.content.ActivityNotFoundException
import android.content.Intent
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.os.StatFs
import android.util.Log
import android.provider.Settings
import android.view.HapticFeedbackConstants
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.uimanager.IllegalViewOperationException
import com.facebook.react.uimanager.UIManagerHelper
import java.io.File

/**
 * React Native bridge giving JS access to the overlay / accessibility
 * pipeline.  Exposed as `NativeModules.HummBridge`.
 */
class HummBridgeModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {
  companion object {
    private const val TAG = "HummBridge"
    private const val TEMP_DIR_NAME = "transcription-temp"
    private const val TEMP_FILE_PREFIX = "transcription-"
    private const val TEMP_FILE_SUFFIX = ".wav"
    private const val TEMP_FILE_RETENTION_MS = 24 * 60 * 60 * 1000L
    private const val TRANSCRIPTION_HEADROOM_BYTES = 8L * 1024L * 1024L
    private const val DEFAULT_SAMPLE_RATE = 16_000
    private const val DEFAULT_CHANNEL_COUNT = 1
    private const val BYTES_PER_SAMPLE = 2
  }

  override fun getName(): String = "HummBridge"

  override fun getConstants(): Map<String, Any> = mapOf(
    "androidDictationEnabled" to BuildConfig.ANDROID_DICTATION_ENABLED,
    "developmentWebsiteUrl" to BuildConfig.DEVELOPMENT_WEBSITE_URL,
      "productionWebsiteUrl" to BuildConfig.PRODUCTION_WEBSITE_URL,
    "developmentSupabaseUrl" to BuildConfig.DEVELOPMENT_SUPABASE_URL,
    "developmentSupabasePublishableKey" to BuildConfig.DEVELOPMENT_SUPABASE_KEY,
  )

  @ReactMethod
  fun getLiveTranscriptionPreview(promise: Promise) {
    promise.resolve(FloatingPillAppearance.preferences(reactContext)
      .getBoolean(FloatingPillAppearance.LIVE_PREVIEW_KEY, true))
  }

  @ReactMethod
  fun setLiveTranscriptionPreview(enabled: Boolean) {
    FloatingPillAppearance.preferences(reactContext).edit()
      .putBoolean(FloatingPillAppearance.LIVE_PREVIEW_KEY, enabled).apply()
  }

  @ReactMethod
  fun performPickerHaptic(viewTag: Int) {
    UiThreadUtil.runOnUiThread {
      val view = try {
        UIManagerHelper.getUIManagerForReactTag(reactContext, viewTag)?.resolveView(viewTag)
      } catch (_: IllegalViewOperationException) {
        null
      }
      val feedback = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        HapticFeedbackConstants.SEGMENT_TICK
      } else {
        HapticFeedbackConstants.CLOCK_TICK
      }
      view?.performHapticFeedback(feedback)
    }
  }

  /**
   * Required by RN 0.73+ NativeEventEmitter – without these stubs
   * the emitter will throw a yellow-box warning.
   */
  @ReactMethod
  fun addListener(@Suppress("UNUSED_PARAMETER") eventName: String) {
    // No-op: events are emitted from HummOverlayService, not here
  }

  @ReactMethod
  fun removeListeners(@Suppress("UNUSED_PARAMETER") count: Int) {
    // No-op
  }

  /* ------------------------------------------------------------------ */
  /*  Permission checks                                                 */
  /* ------------------------------------------------------------------ */

  @ReactMethod
  fun checkOverlayPermission(promise: Promise) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      promise.resolve(Settings.canDrawOverlays(reactContext))
    } else {
      promise.resolve(true) // pre-M doesn't need runtime check
    }
  }

  @ReactMethod
  fun checkAccessibilityPermission(promise: Promise) {
    promise.resolve(HummPermissions.isAccessibilityEnabled(reactContext))
  }

  @ReactMethod
  fun syncFloatingPillHealth(promise: Promise) {
    try {
      val overlay = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        Settings.canDrawOverlays(reactContext)
      } else {
        true
      }
      val accessibility = HummPermissions.isAccessibilityEnabled(reactContext)
      FloatingPillNotifier.evaluate(reactContext)
      promise.resolve(com.facebook.react.bridge.Arguments.createMap().apply {
        putBoolean("overlay", overlay)
        putBoolean("accessibility", accessibility)
        putBoolean("healthy", overlay && accessibility)
      })
    } catch (error: Exception) {
      promise.reject("FLOATING_PILL_HEALTH_UNAVAILABLE", error)
    }
  }

  @ReactMethod
  fun checkBatteryOptimizationDisabled(promise: Promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
      promise.resolve(true)
      return
    }

    try {
      val powerManager = reactContext.getSystemService(PowerManager::class.java)
        ?: error("PowerManager is unavailable")
      promise.resolve(powerManager.isIgnoringBatteryOptimizations(reactContext.packageName))
    } catch (error: Exception) {
      promise.reject("BATTERY_STATUS_UNAVAILABLE", error)
    }
  }

  @ReactMethod
  fun checkAllPermissions(promise: Promise) {
    val overlay = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M)
      Settings.canDrawOverlays(reactContext) else true
    val accessibility = HummPermissions.isAccessibilityEnabled(reactContext)
    val map = com.facebook.react.bridge.Arguments.createMap().apply {
      putBoolean("overlay", overlay)
      putBoolean("accessibility", accessibility)
      putBoolean("allGranted", overlay && accessibility)
    }
    promise.resolve(map)
  }

  /* ------------------------------------------------------------------ */
  /*  Open system settings                                              */
  /* ------------------------------------------------------------------ */

  @ReactMethod
  fun openOverlaySettings() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      val intent = Intent(
        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
        Uri.parse("package:${reactContext.packageName}")
      ).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      openSettingsWithFallback(intent)
    }
  }

  @ReactMethod
  fun openAccessibilitySettings() {
    val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    openSettingsWithFallback(intent)
  }

  @ReactMethod
  fun openNotificationSettings() {
    val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
      .putExtra(Settings.EXTRA_APP_PACKAGE, reactContext.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    openSettingsWithFallback(intent)
  }

  /* ------------------------------------------------------------------ */
  /*  Text injection                                                    */
  /* ------------------------------------------------------------------ */

  @ReactMethod
  fun getKeyboardAccessState(promise: Promise) {
    promise.resolve(runCatching { KeyboardAccess.state(reactContext).value }.getOrDefault("unavailable"))
  }

  @ReactMethod
  fun openHummKeyboardSettings(promise: Promise) {
    UiThreadUtil.runOnUiThread {
      promise.resolve(reactContext.currentActivity?.let(KeyboardAccess::openSettings) == true)
    }
  }

  @ReactMethod
  fun openHummKeyboardPicker(promise: Promise) {
    UiThreadUtil.runOnUiThread {
      val activity = reactContext.currentActivity
      promise.resolve(activity != null && runCatching {
        activity.startActivity(KeyboardPickerActivity.intent(activity))
      }.isSuccess)
    }
  }

  @ReactMethod
  fun addHummKeyboardTile(promise: Promise) {
    UiThreadUtil.runOnUiThread {
      val activity = reactContext.currentActivity
      if (activity == null) promise.resolve("unavailable")
      else KeyboardAccess.addTile(activity) { promise.resolve(it) }
    }
  }

  @ReactMethod
  fun publishKeyboardAuth(status: String) {
    DictationController.publishKeyboardAuth(status)
  }

  @ReactMethod
  fun publishKeyboardHistory(requestId: Int, accountId: String, payload: String) {
    DictationController.publishKeyboardHistory(requestId, accountId, payload)
  }

  @ReactMethod
  fun keyboardHistoryChanged(accountId: String) {
    DictationController.invalidateKeyboardHistory(accountId)
  }

  @ReactMethod
  fun configureDictation(accountId: String?, backendUrl: String, publishableKey: String,
                         accessToken: String, expiresAt: Double, settings: String) {
    DictationController.configure(reactContext, accountId, backendUrl, publishableKey,
      accessToken, expiresAt.toLong(), settings)
  }

  @ReactMethod
  fun acknowledgeDictationResult(accountId: String, usageId: String) {
    NativeDictationTransport.acknowledgeResult(reactContext, accountId, usageId)
  }

  @ReactMethod
  fun refreshDictationPlan(accountId: String) {
    DictationController.refreshPlan(accountId)
  }

  @ReactMethod
  fun prepareAudioForTranscription(path: String, promise: Promise) {
    try {
      val normalizedPath = path.removePrefix("file://")
      Log.d(TAG, "Preparing audio for transcription path=$normalizedPath")
      if (normalizedPath.endsWith(".wav", ignoreCase = true)) {
        Log.d(TAG, "Audio already WAV; using path=$normalizedPath")
        promise.resolve(normalizedPath)
        return
      }

      val inputFile = File(normalizedPath)
      if (!inputFile.exists()) {
        throw IllegalStateException("AUDIO_PREP_FAILED: input file missing")
      }

      cleanupOldPreparedAudioFiles()
      val outputDir = ensureTranscriptionTempDir()
      val estimatedBytes = estimateWavOutputSizeBytes(normalizedPath)
      ensureEnoughDiskSpace(outputDir, estimatedBytes)
      val outputFile = File(
        outputDir,
        "$TEMP_FILE_PREFIX${inputFile.nameWithoutExtension}-${System.currentTimeMillis()}$TEMP_FILE_SUFFIX",
      )

      val outputPath = AudioTranscoder.transcodeToWav(normalizedPath, outputFile.absolutePath)
      Log.d(TAG, "Prepared WAV for transcription path=$outputPath")
      promise.resolve(outputPath)
    } catch (error: Exception) {
      Log.e(TAG, "Failed to prepare audio for transcription", error)
      promise.reject("AUDIO_PREP_FAILED", error.message, error)
    }
  }

  @ReactMethod
  fun cleanupPreparedAudio(path: String, promise: Promise) {
    try {
      val normalizedPath = path.removePrefix("file://")
      val target = File(normalizedPath)
      if (!target.exists()) {
        promise.resolve(null)
        return
      }

      val tempDir = ensureTranscriptionTempDir()
      if (target.parentFile?.absolutePath == tempDir.absolutePath &&
        target.name.startsWith(TEMP_FILE_PREFIX) &&
        target.name.endsWith(TEMP_FILE_SUFFIX)
      ) {
        if (!target.delete()) {
          Log.w(TAG, "Unable to delete prepared audio path=${target.absolutePath}")
        }
      }

      promise.resolve(null)
    } catch (error: Exception) {
      Log.w(TAG, "Failed to cleanup prepared audio", error)
      promise.resolve(null)
    }
  }

  @ReactMethod
  fun assetExists(path: String, promise: Promise) {
    try {
      reactContext.assets.open(path).use {
        promise.resolve(true)
      }
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Helpers                                                           */
  /* ------------------------------------------------------------------ */

  private fun openSettingsWithFallback(intent: Intent) {
    try {
      reactContext.startActivity(intent)
    } catch (_: ActivityNotFoundException) {
      val appSettings = Intent(
        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
        Uri.parse("package:${reactContext.packageName}")
      ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      reactContext.startActivity(appSettings)
    }
  }

  private fun ensureTranscriptionTempDir(): File {
    val preferred = File(reactContext.cacheDir, TEMP_DIR_NAME)
    if (preferred.exists() || preferred.mkdirs()) {
      return preferred
    }

    val fallback = File(reactContext.filesDir, TEMP_DIR_NAME)
    if (fallback.exists() || fallback.mkdirs()) {
      return fallback
    }

    throw IllegalStateException("AUDIO_PREP_FAILED: unable to create temp directory")
  }

  private fun cleanupOldPreparedAudioFiles() {
    val now = System.currentTimeMillis()
    val candidates = listOf(
      File(reactContext.cacheDir, TEMP_DIR_NAME),
      File(reactContext.filesDir, TEMP_DIR_NAME),
    )

    candidates.forEach { dir ->
      dir.listFiles()?.forEach { file ->
        if (!file.isFile) {
          return@forEach
        }
        val isManagedTempFile =
          file.name.startsWith(TEMP_FILE_PREFIX) && file.name.endsWith(TEMP_FILE_SUFFIX)
        if (isManagedTempFile && now - file.lastModified() > TEMP_FILE_RETENTION_MS) {
          file.delete()
        }
      }
    }
  }

  private fun ensureEnoughDiskSpace(directory: File, estimatedBytes: Long) {
    val statFs = StatFs(directory.absolutePath)
    val availableBytes = statFs.availableBytes
    val requiredBytes = estimatedBytes + TRANSCRIPTION_HEADROOM_BYTES
    if (availableBytes < requiredBytes) {
      throw IllegalStateException(
        "LOW_STORAGE_FOR_TRANSCRIPTION: need=$requiredBytes available=$availableBytes"
      )
    }
  }

  private fun estimateWavOutputSizeBytes(inputPath: String): Long {
    val extractor = MediaExtractor()
    return try {
      extractor.setDataSource(inputPath)
      val trackIndex = (0 until extractor.trackCount).firstOrNull { index ->
        extractor.getTrackFormat(index)
          .getString(MediaFormat.KEY_MIME)
          ?.startsWith("audio/") == true
      } ?: return 32L * 1024L * 1024L

      val format = extractor.getTrackFormat(trackIndex)
      val durationUs = format.getLongSafe(MediaFormat.KEY_DURATION) ?: 0L
      val sampleRate = format.getIntegerSafe(MediaFormat.KEY_SAMPLE_RATE) ?: DEFAULT_SAMPLE_RATE
      val channelCount =
        format.getIntegerSafe(MediaFormat.KEY_CHANNEL_COUNT) ?: DEFAULT_CHANNEL_COUNT
      val durationSeconds = if (durationUs > 0L) {
        kotlin.math.ceil(durationUs / 1_000_000.0).toLong()
      } else {
        60L
      }
      val pcmBytesPerSecond = sampleRate.toLong() * channelCount.toLong() * BYTES_PER_SAMPLE
      (durationSeconds * pcmBytesPerSecond) + 44L
    } finally {
      extractor.release()
    }
  }

  private fun MediaFormat.getIntegerSafe(key: String): Int? {
    return if (containsKey(key)) getInteger(key) else null
  }

  private fun MediaFormat.getLongSafe(key: String): Long? {
    return if (containsKey(key)) getLong(key) else null
  }
}
