package com.humm

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class FloatingPillHealthTest {
  @Test
  fun overlayAndAccessibilityCopyFollowsTheCause() {
    assertEquals(
      R.string.pill_health_overlay,
      FloatingPillHealth.bodyRes(setOf(PillHealthIssue.OVERLAY_OFF)),
    )
    assertEquals(
      R.string.pill_health_accessibility,
      FloatingPillHealth.bodyRes(setOf(PillHealthIssue.ACCESSIBILITY_OFF)),
    )
    assertEquals(
      R.string.pill_health_both,
      FloatingPillHealth.bodyRes(
        setOf(PillHealthIssue.OVERLAY_OFF, PillHealthIssue.ACCESSIBILITY_OFF),
      ),
    )
  }

  @Test
  fun permissionProblemsTakePriorityOverServiceProblems() {
    assertEquals(
      R.string.pill_health_overlay,
      FloatingPillHealth.bodyRes(
        setOf(PillHealthIssue.OVERLAY_OFF, PillHealthIssue.SERVICE_STOPPED),
      ),
    )
    assertEquals(
      R.string.pill_health_attach_failed,
      FloatingPillHealth.bodyRes(
        setOf(PillHealthIssue.ATTACH_FAILED, PillHealthIssue.SERVICE_STOPPED),
      ),
    )
  }

  @Test
  fun serviceAndMicrophoneHaveTheirOwnCopy() {
    assertEquals(
      R.string.pill_health_service_stopped,
      FloatingPillHealth.bodyRes(setOf(PillHealthIssue.SERVICE_STOPPED)),
    )
    assertEquals(
      R.string.pill_health_microphone,
      FloatingPillHealth.bodyRes(setOf(PillHealthIssue.MICROPHONE_UNAVAILABLE)),
    )
  }

  @Test
  fun microphoneFailuresRepairWhileOtherDictationFailuresOpenHome() {
    assertEquals(
      PillDestination.REPAIR,
      FloatingPillHealth.destinationForError("microphone_unavailable"),
    )
    assertEquals(
      PillDestination.REPAIR,
      FloatingPillHealth.destinationForError("record_audio_denied"),
    )
    assertEquals(
      PillDestination.HOME,
      FloatingPillHealth.destinationForError("sign_in_required"),
    )
    assertEquals(
      PillDestination.HOME,
      FloatingPillHealth.destinationForError("credit_required"),
    )
    assertEquals(
      PillDestination.HOME,
      FloatingPillHealth.destinationForError("no_speech"),
    )
    assertEquals(
      PillDestination.HOME,
      FloatingPillHealth.destinationForError(null),
    )
  }

  @Test
  fun episodeKeysAreStableAndChangeWithTheIssue() {
    val key = FloatingPillHealth.healthKey(
      setOf(PillHealthIssue.OVERLAY_OFF, PillHealthIssue.ACCESSIBILITY_OFF),
    )
    assertEquals(
      key,
      FloatingPillHealth.healthKey(
        setOf(PillHealthIssue.ACCESSIBILITY_OFF, PillHealthIssue.OVERLAY_OFF),
      ),
    )
    assertNotEquals(key, FloatingPillHealth.healthKey(setOf(PillHealthIssue.OVERLAY_OFF)))
    assertNotEquals(
      FloatingPillHealth.dictationKey("no_speech", "Try again."),
      FloatingPillHealth.dictationKey("credit_required", "Check credits."),
    )
  }
}
