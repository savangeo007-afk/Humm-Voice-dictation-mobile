package com.humm

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.SystemClock
import androidx.core.content.ContextCompat
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.log10
import kotlin.math.sin
import kotlin.math.sqrt

internal class DictationCapture(private val context: Context, private val id: String) {
  @Volatile private var stopped = false

  fun start() {
    captureWorker.execute {
      if (stopped) return@execute
      var source: AudioRecord? = null
      try {
        val microphone = openMicrophone()
        source = microphone
        if (stopped) return@execute
        microphone.startRecording()
        check(microphone.recordingState == AudioRecord.RECORDSTATE_RECORDING)
        if (stopped) return@execute
        DictationController.captureStarted(id)
        read(microphone)
      } catch (_: RuntimeException) {
        if (!stopped) DictationController.captureUnavailable(id)
      } finally {
        source?.let { microphone ->
          runCatching { microphone.stop() }
          runCatching { microphone.release() }
        }
        DictationController.captureStopped(id)
      }
    }
  }

  @SuppressLint("MissingPermission")
  private fun openMicrophone(): AudioRecord {
    check(ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO)
      == PackageManager.PERMISSION_GRANTED)
    val minimum = AudioRecord.getMinBufferSize(DICTATION_SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    check(minimum > 0)
    val source = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, DICTATION_SAMPLE_RATE,
      AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(minimum, 3200))
    if (source.state == AudioRecord.STATE_INITIALIZED) return source
    source.release()
    error("Microphone could not be initialized")
  }

  private fun read(source: AudioRecord) {
    val samples = ShortArray(640)
    val meter = DictationWaveform()
    var total = 0
    val started = SystemClock.elapsedRealtime()
    try {
      while (!stopped && total < MAX_SAMPLES) {
        val count = source.read(samples, 0, minOf(samples.size, MAX_SAMPLES - total))
        if (count <= 0 && stopped) break
        check(count >= 0)
        if (!stopped && Build.VERSION.SDK_INT >= 29 && SystemClock.elapsedRealtime() - started > 500 &&
          source.activeRecordingConfiguration?.isClientSilenced == true) {
          DictationController.captureUnavailable(id)
          break
        }
        if (count == 0) continue
        val frame = ByteArray(count * 2)
        for (index in 0 until count) {
          val sample = samples[index].toInt()
          frame[index * 2] = sample.toByte()
          frame[index * 2 + 1] = (sample ushr 8).toByte()
        }
        total += count
        DictationController.audio(id, frame, meter.levels(samples, count))
      }
      if (total == MAX_SAMPLES) DictationController.maximumLength(id)
    } finally {
      samples.fill(0)
    }
  }

  fun stop() {
    stopped = true
  }

  private companion object {
    const val MAX_SAMPLES = MAX_DICTATION_PCM_BYTES / 2
    val captureWorker = java.util.concurrent.Executors.newSingleThreadExecutor { work ->
      Thread(work, "HummAudio")
    }
  }
}

internal class DictationWaveform {
  private val window = DoubleArray(128) { 0.5 - 0.5 * cos(2 * PI * it / 127) }
  private val sine = Array(9) { band -> DoubleArray(128) { sin(2 * PI * (band + 1) * it / 128) } }
  private val cosine = Array(9) { band -> DoubleArray(128) { cos(2 * PI * (band + 1) * it / 128) } }

  fun levels(samples: ShortArray, count: Int): FloatArray {
    val values = DoubleArray(128) { index ->
      val position = count - 128 + index
      if (position >= 0) samples[position] / 32768.0 * window[index] else 0.0
    }
    var energy = 0.0
    for (i in 0 until count) {
      val sample = samples[i] / 32768.0
      energy += sample * sample
    }
    val overall = normalized(sqrt(energy / count))
    return FloatArray(9) { band ->
      var real = 0.0
      var imaginary = 0.0
      for (i in values.indices) {
        real += values[i] * cosine[band][i]
        imaginary += values[i] * sine[band][i]
      }
      (0.45 * normalized(sqrt(real * real + imaginary * imaginary) / 32) + 0.55 * overall).toFloat()
    }
  }

  private fun normalized(amplitude: Double): Double =
    ((20 * log10(amplitude.coerceAtLeast(0.00001)) + 60) / 40).coerceIn(0.0, 1.0)
}
