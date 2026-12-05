package com.humm

import android.util.Base64
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.TimeUnit
import okhttp3.Call
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject

internal const val DICTATION_SAMPLE_RATE = 16000
internal const val MAX_DICTATION_PCM_BYTES = DICTATION_SAMPLE_RATE * 2 * 120

internal class DictationApiError(
  val status: Int,
  val code: String,
  override val message: String,
) : IOException(message) {
  val requiresUserAction: Boolean
    get() = status == 401 || status == 402 || status == 403 || code in setOf(
      "auth_required", "credit_required", "upgrade_required", "plan_required", "payment_required",
      "cancelled", "session_cancelled", "invalid_settings", "target_language_required",
      "subscription_payment_pending", "subscription_not_active", "private_result_settled", "adding_credit",
    )

  val isDefinitivelyFailed: Boolean
    get() = requiresUserAction || code in setOf(
      "all_providers_failed", "polish_failed", "translation_failed", "language_mismatch",
      "audio_required", "invalid_json", "invalid_audio", "invalid_request",
      "invalid_settlement_receipt", "stale_settlement_receipt",
    ) || (status in 400..499 && status !in setOf(408, 409, 429))
}

internal class DictationWire(
  private val settings: NativeDictationTransport.Settings,
  private val tokenProvider: () -> String?,
  private val onCall: (Call?) -> Unit,
) {
  private val baseUrl = settings.supabaseUrl.toHttpUrl().also {
    require(it.isHttps)
  }

  fun payload(generation: Int): JSONObject =
    JSONObject().apply {
      streamFields.forEach { field -> settings.payload.opt(field)?.let { put(field, it) } }
    }
      .put("usageId", settings.usageId)
      .put("generation", generation)
      .put("sampleRate", DICTATION_SAMPLE_RATE)
      .put("platform", "android")
      .put("privacyMode", settings.privateMode)

  fun admit(generation: Int): JSONObject =
    request("stream-session", "POST", payload(generation), 10)

  fun recover(): JSONObject? = try {
    request("stream-session", "GET", null, 5).optJSONObject("result")
      ?.takeIf { it.opt("finalText") is String }
  } catch (failure: DictationApiError) {
    if (failure.status == 404 && failure.code == "result_not_found") null else throw failure
  }

  fun settle(receipt: String): JSONObject =
    request("stream-session", "PATCH",
      JSONObject().put("usageId", settings.usageId).put("receipt", receipt), 10)
      .optJSONObject("billing") ?: throw IOException("Missing settlement acknowledgement.")

  fun cancel() {
    try {
      request("stream-session", "DELETE", null, 10)
    } catch (failure: DictationApiError) {
      if (failure.code !in setOf("already_completed", "already_cancelled")) throw failure
    }
  }

  fun batch(generation: Int, pcm: ByteArray): JSONObject {
    val payload = payload(generation)
      .put("mimeType", "audio/wav")
      .put("audioBase64", Base64.encodeToString(asWav(pcm), Base64.NO_WRAP))
    val endpoint = if (payload.optString("action") == "translate") "translate" else "transcribe"
    return request(endpoint, "POST", payload, 75)
  }

  fun open(ticket: String, listener: WebSocketListener): WebSocket {
    val url = baseUrl.newBuilder()
      .addPathSegments("functions/v1/stream-transcribe")
      .addQueryParameter("ticket", ticket)
      .build()
    return client.newWebSocket(Request.Builder().url(url).build(), listener)
  }

  private fun request(
    function: String,
    method: String,
    body: JSONObject?,
    timeoutSeconds: Long,
  ): JSONObject {
    val token = tokenProvider()
      ?: throw DictationApiError(401, "auth_required", "Sign in to continue.")
    val url = baseUrl.newBuilder().addPathSegments("functions/v1/$function").apply {
      if (method == "GET" || method == "DELETE") addQueryParameter("usageId", settings.usageId)
      if (method == "GET") addQueryParameter("platform", "android")
    }.build()
    val request = Request.Builder().url(url)
      .header("Authorization", "Bearer $token")
      .header("apikey", settings.publishableKey)
      .method(method, body?.toString()?.toRequestBody(JSON))
      .build()
    val call = client.newCall(request)
    call.timeout().timeout(timeoutSeconds, TimeUnit.SECONDS)
    onCall(call)
    try {
      return call.execute().use { response ->
        val responseText = response.body?.string().orEmpty()
        val data = runCatching { JSONObject(responseText) }.getOrNull()
        if (!response.isSuccessful) {
          val code = data?.optString("error")?.takeIf { it.isNotBlank() } ?: "http_${response.code}"
          throw DictationApiError(
            response.code,
            if (code == "credit_required" && data?.optString("plan") == "free") "upgrade_required" else code,
            data?.optString("message")?.takeIf { it.isNotBlank() }
              ?: "The transcription service could not finish. Please try again.",
          )
        }
        data ?: throw IOException("Invalid dictation response.")
      }
    } finally {
      onCall(null)
    }
  }

  companion object {
    private val streamFields = listOf(
      "action", "languageHint", "targetLanguage", "dictionary", "contexts", "tone",
      "toneInstruction", "appName", "windowTitle", "fieldText",
    )
    private val JSON = "application/json; charset=utf-8".toMediaType()
    private val client = OkHttpClient.Builder()
      .connectTimeout(8, TimeUnit.SECONDS)
      .readTimeout(0, TimeUnit.SECONDS)
      .writeTimeout(15, TimeUnit.SECONDS)
      .pingInterval(15, TimeUnit.SECONDS)
      .followRedirects(false)
      .followSslRedirects(false)
      .retryOnConnectionFailure(false)
      .build()

    internal fun asWav(pcm: ByteArray): ByteArray {
      require(pcm.size in 2..MAX_DICTATION_PCM_BYTES && pcm.size % 2 == 0)
      return ByteBuffer.allocate(44 + pcm.size).order(ByteOrder.LITTLE_ENDIAN)
        .put("RIFF".toByteArray(Charsets.US_ASCII)).putInt(36 + pcm.size)
        .put("WAVEfmt ".toByteArray(Charsets.US_ASCII)).putInt(16)
        .putShort(1).putShort(1).putInt(DICTATION_SAMPLE_RATE)
        .putInt(DICTATION_SAMPLE_RATE * 2).putShort(2).putShort(16)
        .put("data".toByteArray(Charsets.US_ASCII)).putInt(pcm.size).put(pcm).array()
    }
  }
}
