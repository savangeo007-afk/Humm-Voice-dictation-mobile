package com.humm

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

object FloatingPillNotifier {
  private const val TAG = "HummPillHealth"
  private const val CHANNEL = "humm_floating_pill"
  private const val HEALTH_NOTIFICATION = 1104
  private const val DICTATION_NOTIFICATION = 1105
  private const val PREFS = "humm_pill_health"
  private const val KEY_CONFIGURED = "configured"
  private const val KEY_HEALTH_EPISODE = "health_episode"
  private const val KEY_DICTATION_EPISODE = "dictation_episode"
  private const val THROTTLE_MS = 60_000L
  private const val DEEP_LINK_REPAIR = "humm://floating-pill-repair"
  private const val DEEP_LINK_HOME = "humm://home"

  private var lastCheckAt = 0L

  private fun prefs(context: Context) =
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun isConfigured(context: Context): Boolean =
    prefs(context).getBoolean(KEY_CONFIGURED, false)

  fun setConfigured(context: Context, configured: Boolean) {
    val app = context.applicationContext
    prefs(app).edit().putBoolean(KEY_CONFIGURED, configured).apply()
    if (configured) {
      FloatingPillHealthScheduler.ensureScheduled(app)
    } else {
      FloatingPillHealthScheduler.cancel(app)
      clearAll(app)
    }
  }

  fun evaluate(context: Context, expectedPill: Boolean = false) {
    val app = context.applicationContext
    if (!eligible(app)) return
    val issues = currentIssues(app).toMutableSet()
    if (expectedPill && issues.isEmpty() && !HummOverlayService.isAttached()) {
      issues += PillHealthIssue.SERVICE_STOPPED
    }
    if (issues.isEmpty()) {
      clearHealth(app)
      return
    }
    postHealth(app, issues)
  }

  fun evaluateThrottled(context: Context) {
    val now = SystemClock.elapsedRealtime()
    if (now - lastCheckAt < THROTTLE_MS) return
    lastCheckAt = now
    evaluate(context)
  }

  fun report(context: Context, issue: PillHealthIssue) {
    val app = context.applicationContext
    if (!eligible(app)) return
    val issues = currentIssues(app).toMutableSet()
    issues += issue
    postHealth(app, issues)
  }

  fun notifyDictationFailure(context: Context, code: String?, message: String) {
    val app = context.applicationContext
    if (!eligible(app)) return
    val health = currentIssues(app)
    if (health.isNotEmpty()) {
      postHealth(app, health)
      return
    }
    val key = FloatingPillHealth.dictationKey(code, message)
    if (prefs(app).getString(KEY_DICTATION_EPISODE, null) == key) return
    if (hasActiveNotification(app, DICTATION_NOTIFICATION)) return
    val destination = FloatingPillHealth.destinationForError(code)
    val deepLink = if (destination == PillDestination.REPAIR) DEEP_LINK_REPAIR else DEEP_LINK_HOME
    if (post(app, DICTATION_NOTIFICATION, message, deepLink)) {
      prefs(app).edit().putString(KEY_DICTATION_EPISODE, key).apply()
    }
  }

  fun clearDictation(context: Context) {
    val app = context.applicationContext
    NotificationManagerCompat.from(app).cancel(DICTATION_NOTIFICATION)
    prefs(app).edit().remove(KEY_DICTATION_EPISODE).apply()
  }

  fun clearHealth(context: Context) {
    val app = context.applicationContext
    NotificationManagerCompat.from(app).cancel(HEALTH_NOTIFICATION)
    prefs(app).edit().remove(KEY_HEALTH_EPISODE).apply()
  }

  fun clearAll(context: Context) {
    clearHealth(context)
    clearDictation(context)
  }

  private fun eligible(context: Context): Boolean =
    BuildConfig.ANDROID_DICTATION_ENABLED && isConfigured(context)

  private fun currentIssues(context: Context): Set<PillHealthIssue> {
    val issues = mutableSetOf<PillHealthIssue>()
    if (!Settings.canDrawOverlays(context)) issues += PillHealthIssue.OVERLAY_OFF
    if (!HummPermissions.isAccessibilityEnabled(context)) {
      issues += PillHealthIssue.ACCESSIBILITY_OFF
    }
    return issues
  }

  private fun postHealth(context: Context, issues: Set<PillHealthIssue>) {
    val key = FloatingPillHealth.healthKey(issues)
    if (prefs(context).getString(KEY_HEALTH_EPISODE, null) == key) return
    if (hasActiveNotification(context, HEALTH_NOTIFICATION)) return
    val body = context.getString(FloatingPillHealth.bodyRes(issues))
    if (post(context, HEALTH_NOTIFICATION, body, DEEP_LINK_REPAIR)) {
      prefs(context).edit().putString(KEY_HEALTH_EPISODE, key).apply()
    }
  }

  private fun hasActiveNotification(context: Context, id: Int): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return false
    return NotificationManagerCompat.from(context).activeNotifications.any { it.id == id }
  }

  private fun post(context: Context, id: Int, body: String, deepLink: String): Boolean {
    val manager = NotificationManagerCompat.from(context)
    if (!manager.areNotificationsEnabled()) return false
    ensureChannel(context)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
      manager.getNotificationChannel(CHANNEL)?.importance == NotificationManager.IMPORTANCE_NONE
    ) {
      return false
    }

    val intent = Intent(context, MainActivity::class.java).apply {
      action = Intent.ACTION_VIEW
      data = Uri.parse(deepLink)
      addFlags(
        Intent.FLAG_ACTIVITY_NEW_TASK or
          Intent.FLAG_ACTIVITY_CLEAR_TOP or
          Intent.FLAG_ACTIVITY_SINGLE_TOP,
      )
    }
    val pending = PendingIntent.getActivity(
      context,
      id,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    val notification = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentTitle(context.getString(R.string.pill_health_title))
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_ERROR)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setAutoCancel(true)
      .setOnlyAlertOnce(true)
      .setContentIntent(pending)
      .addAction(0, context.getString(R.string.pill_health_action), pending)
      .build()

    return try {
      manager.notify(id, notification)
      true
    } catch (error: SecurityException) {
      Log.w(TAG, "Notification permission unavailable", error)
      false
    }
  }

  private fun ensureChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(NotificationManager::class.java) ?: return
    if (manager.getNotificationChannel(CHANNEL) != null) return
    manager.createNotificationChannel(
      NotificationChannel(
        CHANNEL,
        context.getString(R.string.pill_health_channel),
        NotificationManager.IMPORTANCE_HIGH,
      ).apply {
        description = context.getString(R.string.pill_health_channel_description)
        enableVibration(true)
        setShowBadge(true)
      },
    )
  }
}
