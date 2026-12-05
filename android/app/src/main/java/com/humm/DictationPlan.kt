package com.humm

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Handler
import android.os.Looper
import java.io.IOException
import java.util.concurrent.TimeUnit
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.json.JSONObject

internal sealed interface DictationBatchPlan {
  data object Checking : DictationBatchPlan
  data object Eligible : DictationBatchPlan
  data class Unavailable(val code: String) : DictationBatchPlan

  fun afterLiveAdmission(admitted: Boolean): DictationBatchPlan =
    if (admitted) Eligible else this
}

internal data class DictationPlan(val plan: String, val eligible: Boolean, val reason: String?) {
  val blockCode: String?
    get() = if (eligible) null else reason

  companion object {
    fun parse(data: JSONObject): DictationPlan? {
      val plan = data.opt("plan") as? String ?: return null
      val eligible = data.opt("eligible") as? Boolean ?: return null
      val reason = data.opt("reason") as? String
      if (plan !in setOf("free", "payg", "plus_monthly", "plus_annual")) return null
      if (eligible && (plan == "free" || !data.isNull("reason"))) return null
      if (!eligible && reason !in setOf("upgrade_required", "credit_required",
          "adding_credit", "subscription_payment_pending", "subscription_not_active")) return null
      return DictationPlan(plan, eligible, reason)
    }
  }
}

// The activity, accessibility service and dictation controller use this from the main thread.
internal object DictationPlanMonitor {
  private const val POLL_MS = 5_000L
  private const val CACHE_KEY = "latest"
  private data class Session(val accountId: String, val url: String, val key: String)
  private val main = Handler(Looper.getMainLooper())
  private val client = OkHttpClient.Builder()
    .callTimeout(5, TimeUnit.SECONDS)
    .followRedirects(false)
    .followSslRedirects(false)
    .retryOnConnectionFailure(false)
    .build()
  private var context: Context? = null
  private var session: Session? = null
  private var request: Call? = null
  private var refreshAfterRequest = false
  private val listeners = mutableListOf<(DictationPlan?) -> Unit>()
  private var foreground = false
  private var accessibilityActive = false
  private var networkCallbackRegistered = false
  private var wasOnline = false
  var cached: DictationPlan? = null
    private set

  private val tick = object : Runnable {
    override fun run() {
      if (session == null || (!foreground && !accessibilityActive)) return
      refresh()
      main.postDelayed(this, POLL_MS)
    }
  }

  private val networkCallback = object : ConnectivityManager.NetworkCallback() {
    override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) =
      networkChanged()

    override fun onLost(network: Network) = networkChanged()
  }

  fun isOnline(context: Context): Boolean {
    val network = context.getSystemService(ConnectivityManager::class.java) ?: return false
    return network.getNetworkCapabilities(network.activeNetwork)
      ?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
  }

  fun setForeground(active: Boolean) {
    foreground = active
    updatePolling()
  }

  fun setAccessibilityActive(active: Boolean) {
    accessibilityActive = active
    updatePolling()
  }

  fun configure(context: Context, accountId: String?, url: String, key: String) {
    this.context = context.applicationContext
    val next = accountId?.let { Session(it, url, key) }
    val previous = session
    if (previous == next) return
    request?.cancel()
    request = null
    refreshAfterRequest = false
    listeners.clear()
    if (previous != null && (next == null || previous.accountId != next.accountId || previous.url != next.url)) {
      preferences(context).edit().remove(CACHE_KEY).apply()
    }
    session = next
    cached = next?.let { readCache(context, it) }
    updatePolling()
  }

  fun refreshAfterBillingChange() {
    if (request == null) refresh() else refreshAfterRequest = true
  }

  fun refresh(onComplete: ((DictationPlan?) -> Unit)? = null) {
    val current = session
    val app = context
    if (current == null || app == null || !isOnline(app)) {
      onComplete?.invoke(null)
      return
    }
    if (request != null) {
      onComplete?.let(listeners::add)
      return
    }
    val token = DictationController.activeToken(current.accountId)
    val url = current.url.toHttpUrlOrNull()?.takeIf { it.isHttps }
      ?.newBuilder()?.addPathSegments("functions/v1/dictation-plan")?.build()
    if (token == null || url == null) {
      if (token == null) DictationController.requestAuthorization(app)
      onComplete?.invoke(null)
      return
    }
    onComplete?.let(listeners::add)
    val call = client.newCall(Request.Builder().url(url)
      .header("Authorization", "Bearer $token").header("apikey", current.key).build())
    request = call
    call.enqueue(object : Callback {
      override fun onFailure(call: Call, e: IOException) = finish(call, null, unauthorized = false)

      override fun onResponse(call: Call, response: Response) {
        response.use {
          val plan = if (it.isSuccessful) runCatching {
            DictationPlan.parse(JSONObject(it.body?.string().orEmpty()))
          }.getOrNull() else null
          finish(call, plan, unauthorized = it.code == 401)
        }
      }

      private fun finish(call: Call, plan: DictationPlan?, unauthorized: Boolean) {
        main.post {
          if (request !== call) return@post
          request = null
          val refreshAgain = refreshAfterRequest
          refreshAfterRequest = false
          if (plan != null) {
            cached = plan
            preferences(app).edit().putString(CACHE_KEY, JSONObject()
              .put("accountId", current.accountId).put("backend", current.url)
              .put("plan", plan.plan).put("eligible", plan.eligible)
              .put("reason", plan.reason ?: JSONObject.NULL)
              .put("checkedAt", System.currentTimeMillis()).toString()).apply()
          }
          if (unauthorized) DictationController.requestAuthorization(app)
          val callbacks = listeners.toList()
          listeners.clear()
          callbacks.forEach { it(plan) }
          if (refreshAgain) refresh()
        }
      }
    })
  }

  private fun networkChanged() {
    main.post {
      if (!networkCallbackRegistered) return@post
      val app = context ?: return@post
      val online = isOnline(app)
      val reconnected = online && !wasOnline
      wasOnline = online
      if (reconnected) refreshAfterBillingChange()
    }
  }

  private fun updatePolling() {
    main.removeCallbacks(tick)
    val app = context ?: return
    val network = app.getSystemService(ConnectivityManager::class.java)
    val active = session != null && (foreground || accessibilityActive)
    if (active && !networkCallbackRegistered && network != null) {
      wasOnline = isOnline(app)
      networkCallbackRegistered = runCatching {
        network.registerDefaultNetworkCallback(networkCallback)
      }.isSuccess
    } else if (!active && networkCallbackRegistered) {
      networkCallbackRegistered = false
      runCatching { network?.unregisterNetworkCallback(networkCallback) }
    }
    if (active) tick.run()
  }

  private fun preferences(context: Context) =
    context.getSharedPreferences("humm_dictation_plan", Context.MODE_PRIVATE)

  private fun readCache(context: Context, session: Session): DictationPlan? = runCatching {
    val data = JSONObject(preferences(context).getString(CACHE_KEY, null) ?: return null)
    if (data.optString("accountId") != session.accountId ||
      data.optString("backend") != session.url || data.optLong("checkedAt") <= 0) return null
    DictationPlan.parse(data)
  }.getOrNull()
}
