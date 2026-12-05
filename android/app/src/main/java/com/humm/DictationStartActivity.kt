package com.humm

import android.Manifest
import android.app.Activity
import android.os.Bundle
import android.os.SystemClock
import android.content.pm.PackageManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

class DictationStartActivity : Activity() {
  private val usageId get() = intent.getStringExtra(DictationForegroundService.EXTRA_SESSION)
  private lateinit var message: TextView

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    val id = usageId
    if (!BuildConfig.ANDROID_DICTATION_ENABLED || id == null || !DictationController.acceptsCapture(id)) {
      finish()
      return
    }
    message = TextView(this).apply { text = "Allow microphone access to use Humm dictation." }
    setContentView(LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      val margin = (24 * resources.displayMetrics.density).toInt()
      setPadding(margin, margin, margin, margin)
      addView(message)
      addView(Button(this@DictationStartActivity).apply {
        text = "Start dictation"
        setOnClickListener {
          if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) start()
          else requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 1)
        }
      })
      addView(Button(this@DictationStartActivity).apply {
        text = "Cancel"
        setOnClickListener {
          DictationController.cancelFromNotification(id)
          finish()
        }
      })
    })
  }

  override fun onRequestPermissionsResult(code: Int, permissions: Array<out String>, grants: IntArray) {
    super.onRequestPermissionsResult(code, permissions, grants)
    if (code != 1) return
    if (grants.firstOrNull() == PackageManager.PERMISSION_GRANTED) start()
    else message.text = "Microphone access is off. You can allow it in Android Settings."
  }

  private fun start() {
    val id = usageId ?: return
    if (DictationController.startFromActivity(this, id)) {
      awaitCapture(id, SystemClock.elapsedRealtime() + 5_000)
    } else {
      message.text = "Select a text field and try starting dictation again."
    }
  }

  @Deprecated("Android dispatches Back here on API levels without predictive Back")
  override fun onBackPressed() {
    DictationController.cancelFromNotification(usageId)
    finish()
  }

  private fun awaitCapture(id: String, deadline: Long) {
    if (isFinishing || isDestroyed) return
    when {
      DictationController.isRecording(id) -> finish()
      !DictationController.acceptsCapture(id) -> finish()
      SystemClock.elapsedRealtime() >= deadline ->
        message.text = "The microphone didn’t start. Check permissions and try again."
      else -> window.decorView.postDelayed({ awaitCapture(id, deadline) }, 100)
    }
  }
}
