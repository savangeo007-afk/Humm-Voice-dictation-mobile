package com.humm

enum class PillHealthIssue {
  OVERLAY_OFF,
  ACCESSIBILITY_OFF,
  ATTACH_FAILED,
  SERVICE_STOPPED,
  MICROPHONE_UNAVAILABLE,
}

enum class PillDestination { REPAIR, HOME }

object FloatingPillHealth {
  private val microphoneCodes = setOf(
    "microphone_unavailable",
    "microphone_denied",
    "microphone_permission",
    "record_audio_denied",
    "audio_required",
    "no_microphone",
  )

  fun bodyRes(issues: Set<PillHealthIssue>): Int {
    val overlayOff = PillHealthIssue.OVERLAY_OFF in issues
    val accessibilityOff = PillHealthIssue.ACCESSIBILITY_OFF in issues
    return when {
      overlayOff && accessibilityOff -> R.string.pill_health_both
      overlayOff -> R.string.pill_health_overlay
      accessibilityOff -> R.string.pill_health_accessibility
      PillHealthIssue.ATTACH_FAILED in issues -> R.string.pill_health_attach_failed
      PillHealthIssue.SERVICE_STOPPED in issues -> R.string.pill_health_service_stopped
      PillHealthIssue.MICROPHONE_UNAVAILABLE in issues -> R.string.pill_health_microphone
      else -> R.string.pill_health_generic
    }
  }

  fun destinationForError(code: String?): PillDestination =
    if (code in microphoneCodes) PillDestination.REPAIR else PillDestination.HOME

  fun healthKey(issues: Set<PillHealthIssue>): String =
    issues.map { it.name }.sorted().joinToString(",")

  fun dictationKey(code: String?, message: String): String =
    "${code.orEmpty()}:$message"
}
