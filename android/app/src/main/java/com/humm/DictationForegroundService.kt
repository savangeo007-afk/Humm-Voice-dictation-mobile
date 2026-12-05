package com.humm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

class DictationForegroundService : Service() {
  companion object {
    const val EXTRA_SESSION = "usage_id"
    const val ACTION_RECORD = "com.humm.dictation.RECORD"
    const val ACTION_CANCEL = "com.humm.dictation.CANCEL"
    const val CHANNEL = "humm_dictation"
    const val START_NOTIFICATION = 1103
    private const val RECORDING_NOTIFICATION = 1101

    fun channel(context: Context): NotificationManager {
      val manager = context.getSystemService(NotificationManager::class.java)
      if (Build.VERSION.SDK_INT >= 26) {
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Humm dictation", NotificationManager.IMPORTANCE_LOW))
      }
      return manager
    }

    fun recordIntent(context: Context, usageId: String) =
      Intent(context, DictationForegroundService::class.java).setAction(ACTION_RECORD)
        .putExtra(EXTRA_SESSION, usageId)
  }

  private var usageId: String? = null
  private var capture: DictationCapture? = null
  private var screenReceiverRegistered = false
  private val screenReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      if (intent.action == Intent.ACTION_SCREEN_OFF) DictationController.cancel()
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val id = intent?.getStringExtra(EXTRA_SESSION)
    if (intent?.action == ACTION_CANCEL) {
      DictationController.cancelFromNotification(id)
      if (usageId == null) stopSelf(startId)
      return START_NOT_STICKY
    }
    if (id == null || intent.action != ACTION_RECORD || !DictationController.acceptsCapture(id)) {
      if (usageId == null) stopSelf(startId)
      return START_NOT_STICKY
    }
    if (usageId != null) return START_NOT_STICKY

    try {
      channel(this).cancel(START_NOTIFICATION)
      val type = if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0
      ServiceCompat.startForeground(this, RECORDING_NOTIFICATION, notification(id), type)
      usageId = id
      ContextCompat.registerReceiver(this, screenReceiver, IntentFilter(Intent.ACTION_SCREEN_OFF),
        ContextCompat.RECEIVER_NOT_EXPORTED)
      screenReceiverRegistered = true
      capture = DictationCapture(this, id)
      capture?.start()
    } catch (_: RuntimeException) {
      DictationController.captureUnavailable(id)
      stopSelf(startId)
    }
    return START_NOT_STICKY
  }

  private fun notification(id: String): Notification {
    val cancel = Intent(this, DictationForegroundService::class.java)
      .setAction(ACTION_CANCEL).putExtra(EXTRA_SESSION, id)
    return NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentTitle("Humm is listening")
      .setContentText("Use the floating controls to finish or cancel.")
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setOngoing(true)
      .addAction(0, "Cancel", PendingIntent.getService(this, 1101, cancel,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
      .build()
  }

  override fun onDestroy() {
    if (screenReceiverRegistered) unregisterReceiver(screenReceiver)
    capture?.stop()
    super.onDestroy()
  }
}
