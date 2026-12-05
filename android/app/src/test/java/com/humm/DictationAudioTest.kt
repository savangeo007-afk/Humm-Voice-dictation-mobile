package com.humm

import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.sin
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class DictationAudioTest {
  @Test
  fun batchHoldsWhileCheckingAndAnAdmittedLiveTakeCanRecoverWithoutTheLookup() {
    val checking = DictationBatchPlan.Checking
    assertEquals(checking, checking.afterLiveAdmission(false))
    assertEquals(DictationBatchPlan.Eligible, checking.afterLiveAdmission(true))

    val cachedFree = DictationBatchPlan.Unavailable("upgrade_required")
    assertEquals(cachedFree, cachedFree.afterLiveAdmission(false))
    assertEquals(DictationBatchPlan.Eligible, cachedFree.afterLiveAdmission(true))
    val unknown = DictationBatchPlan.Unavailable("plan_check_unavailable")
    assertEquals(unknown, unknown.afterLiveAdmission(false))
  }

  @Test
  fun silenceProducesNineFlatBars() {
    val meter = DictationWaveform()
    val pcm = ShortArray(640) { Short.MAX_VALUE }
    pcm.fill(0, 0, 20)
    assertArrayEquals(FloatArray(9), meter.levels(pcm, 20), 0f)
    assertArrayEquals(FloatArray(9), meter.levels(ShortArray(640), 640), 0f)
  }

  @Test
  fun voiceFrequencyMovesTheMatchingBarAndSilenceClearsIt() {
    val meter = DictationWaveform()
    val pcm = ShortArray(640) { (5000 * sin(2 * PI * 500 * it / 16_000)).toInt().toShort() }
    val levels = meter.levels(pcm, pcm.size)
    assertEquals(9, levels.size)
    assertEquals(3, levels.indices.maxBy { levels[it] })
    assertTrue(levels[3] > 0.6f)
    assertTrue(levels.all { it in 0f..1f })
    assertArrayEquals(FloatArray(9), meter.levels(ShortArray(640), 640), 0f)
  }

  @Test
  fun batchAudioIsLittleEndian16BitMonoWavWithUnchangedSamples() {
    val pcm = byteArrayOf(0x34, 0x12, 0xfe.toByte(), 0xff.toByte())
    val wav = DictationWire.asWav(pcm)
    val header = ByteBuffer.wrap(wav).order(ByteOrder.LITTLE_ENDIAN)
    fun fourBytes(): String = ByteArray(4).also { header.get(it) }.toString(Charsets.US_ASCII)
    assertEquals("RIFF", fourBytes())
    assertEquals(wav.size - 8, header.int)
    assertEquals("WAVE", fourBytes())
    assertEquals("fmt ", fourBytes())
    assertEquals(16, header.int)
    assertEquals(1, header.short.toInt())
    assertEquals(1, header.short.toInt())
    assertEquals(16000, header.int)
    assertEquals(32000, header.int)
    assertEquals(2, header.short.toInt())
    assertEquals(16, header.short.toInt())
    assertEquals("data", fourBytes())
    assertEquals(pcm.size, header.int)
    assertArrayEquals(pcm, wav.copyOfRange(44, wav.size))
  }

  @Test
  fun batchRejectsNoAudioPartialSamplesAndOverTwoMinutes() {
    assertThrows(IllegalArgumentException::class.java) { DictationWire.asWav(ByteArray(0)) }
    assertThrows(IllegalArgumentException::class.java) { DictationWire.asWav(ByteArray(3)) }
    assertThrows(IllegalArgumentException::class.java) {
      DictationWire.asWav(ByteArray(16_000 * 2 * 120 + 2))
    }
  }

  @Test
  fun recoveryKeepsTheSameTakeForTemporaryOrUncertainServerErrors() {
    for ((status, code) in listOf(503 to "unavailable", 429 to "rate_limit", 409 to "generation_conflict")) {
      val error = DictationApiError(status, code, "")
      assertFalse(error.requiresUserAction)
      assertFalse(error.isDefinitivelyFailed)
    }
  }

  @Test
  fun retryStartsFreshAfterProviderFailureAndWaitsForUserOnCreditDenial() {
    val providerFailure = DictationApiError(502, "translation_failed", "")
    assertTrue(providerFailure.isDefinitivelyFailed)
    assertFalse(providerFailure.requiresUserAction)
    val noCredit = DictationApiError(402, "credit_required", "")
    assertTrue(noCredit.isDefinitivelyFailed)
    assertTrue(noCredit.requiresUserAction)
  }

  @Test
  fun draftTracksOnlyTheActiveSocketGenerationAndProviderAttempt() {
    val version = DictationDraftVersion()
    assertFalse(version.accepts(1, 1))
    assertTrue(version.advance(1, 1))
    assertTrue(version.accepts(1, 1))
    assertTrue(version.advance(1, 2))
    assertFalse(version.accepts(1, 1))
    assertFalse(version.advance(1, 1))
    assertTrue(version.advance(2, 1))
    assertFalse(version.accepts(1, 2))
    assertTrue(version.accepts(2, 1))
    assertFalse(version.advance(2, 1))
  }

  @Test
  fun permanentSettlementConflictsAreNotRetried() {
    for (code in listOf("invalid_settlement_receipt", "stale_settlement_receipt", "private_result_settled")) {
      assertTrue(DictationApiError(409, code, "").isDefinitivelyFailed)
    }
  }
}
