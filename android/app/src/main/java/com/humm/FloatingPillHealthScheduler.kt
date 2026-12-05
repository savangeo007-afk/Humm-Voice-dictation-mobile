package com.humm

import android.content.Context
import android.util.Log
import androidx.work.BackoffPolicy
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

object FloatingPillHealthScheduler {
  private const val TAG = "HummPillHealth"
  private const val WORK_NAME = "humm_floating_pill_health"
  private const val INTERVAL_HOURS = 12L
  private const val FLEX_HOURS = 1L

  fun ensureScheduled(context: Context) {
    val app = context.applicationContext
    if (!BuildConfig.ANDROID_DICTATION_ENABLED || !FloatingPillNotifier.isConfigured(app)) {
      cancel(app)
      return
    }
    val request = PeriodicWorkRequestBuilder<FloatingPillHealthWorker>(
      INTERVAL_HOURS,
      TimeUnit.HOURS,
      FLEX_HOURS,
      TimeUnit.HOURS,
    )
      .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.MINUTES)
      .build()
    try {
      WorkManager.getInstance(app).enqueueUniquePeriodicWork(
        WORK_NAME,
        ExistingPeriodicWorkPolicy.UPDATE,
        request,
      )
    } catch (error: IllegalStateException) {
      Log.w(TAG, "Could not schedule the floating pill health check", error)
    }
  }

  fun cancel(context: Context) {
    runCatching {
      WorkManager.getInstance(context.applicationContext).cancelUniqueWork(WORK_NAME)
    }
  }
}

class FloatingPillHealthWorker(
  context: Context,
  parameters: WorkerParameters,
) : Worker(context, parameters) {
  override fun doWork(): Result {
    val context = applicationContext
    if (!BuildConfig.ANDROID_DICTATION_ENABLED || !FloatingPillNotifier.isConfigured(context)) {
      FloatingPillHealthScheduler.cancel(context)
      return Result.success()
    }
    FloatingPillNotifier.evaluate(context)
    return Result.success()
  }
}
