package com.humm

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer

object AudioTranscoder {
  fun transcodeToWav(inputPath: String, outputPath: String): String {
    val extractor = MediaExtractor()
    extractor.setDataSource(inputPath)

    val trackIndex = (0 until extractor.trackCount).firstOrNull { index ->
      extractor.getTrackFormat(index)
        .getString(MediaFormat.KEY_MIME)
        ?.startsWith("audio/") == true
    } ?: throw IllegalStateException("No audio track found in recording")

    extractor.selectTrack(trackIndex)
    val inputFormat = extractor.getTrackFormat(trackIndex)
    val mimeType = inputFormat.getString(MediaFormat.KEY_MIME)
      ?: throw IllegalStateException("Audio mime type missing")

    val sampleRate = inputFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE)
    val channelCount = inputFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
    val bitsPerSample = 16

    File(outputPath).parentFile?.mkdirs()

    val codec = MediaCodec.createDecoderByType(mimeType)
    val bufferInfo = MediaCodec.BufferInfo()
    var totalAudioLen = 0L
    var inputEnded = false
    var outputEnded = false

    FileOutputStream(outputPath).use { output ->
      writeWavHeader(
        output,
        totalAudioLen = 0,
        sampleRate = sampleRate,
        channelCount = channelCount,
        bitsPerSample = bitsPerSample,
      )

      codec.configure(inputFormat, null, null, 0)
      codec.start()

      try {
        while (!outputEnded) {
          if (!inputEnded) {
            val inputBufferIndex = codec.dequeueInputBuffer(10_000)
            if (inputBufferIndex >= 0) {
              val inputBuffer = codec.getInputBuffer(inputBufferIndex)
              val sampleSize = extractor.readSampleData(inputBuffer ?: ByteBuffer.allocate(0), 0)

              if (sampleSize < 0) {
                codec.queueInputBuffer(
                  inputBufferIndex,
                  0,
                  0,
                  0,
                  MediaCodec.BUFFER_FLAG_END_OF_STREAM,
                )
                inputEnded = true
              } else {
                codec.queueInputBuffer(
                  inputBufferIndex,
                  0,
                  sampleSize,
                  extractor.sampleTime,
                  0,
                )
                extractor.advance()
              }
            }
          }

          val outputBufferIndex = codec.dequeueOutputBuffer(bufferInfo, 10_000)
          when {
            outputBufferIndex >= 0 -> {
              val outputBuffer = codec.getOutputBuffer(outputBufferIndex)
              if (outputBuffer != null && bufferInfo.size > 0) {
                outputBuffer.position(bufferInfo.offset)
                outputBuffer.limit(bufferInfo.offset + bufferInfo.size)
                val chunk = ByteArray(bufferInfo.size)
                outputBuffer.get(chunk)
                output.write(chunk)
                totalAudioLen += bufferInfo.size.toLong()
              }

              codec.releaseOutputBuffer(outputBufferIndex, false)
              if ((bufferInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) {
                outputEnded = true
              }
            }
            outputBufferIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED ||
              outputBufferIndex == MediaCodec.INFO_TRY_AGAIN_LATER -> Unit
          }
        }
      } finally {
        codec.stop()
        codec.release()
        extractor.release()
      }
    }

    updateWavHeader(
      outputPath = outputPath,
      totalAudioLen = totalAudioLen,
      sampleRate = sampleRate,
      channelCount = channelCount,
      bitsPerSample = bitsPerSample,
    )

    return outputPath
  }

  private fun writeWavHeader(
    output: FileOutputStream,
    totalAudioLen: Long,
    sampleRate: Int,
    channelCount: Int,
    bitsPerSample: Int,
  ) {
    output.write(
      buildWavHeader(
        totalAudioLen = totalAudioLen,
        sampleRate = sampleRate,
        channelCount = channelCount,
        bitsPerSample = bitsPerSample,
      ),
    )
  }

  private fun updateWavHeader(
    outputPath: String,
    totalAudioLen: Long,
    sampleRate: Int,
    channelCount: Int,
    bitsPerSample: Int,
  ) {
    RandomAccessFile(outputPath, "rw").use { file ->
      file.seek(0)
      file.write(
        buildWavHeader(
          totalAudioLen = totalAudioLen,
          sampleRate = sampleRate,
          channelCount = channelCount,
          bitsPerSample = bitsPerSample,
        ),
      )
    }
  }

  private fun buildWavHeader(
    totalAudioLen: Long,
    sampleRate: Int,
    channelCount: Int,
    bitsPerSample: Int,
  ): ByteArray {
    val totalDataLen = totalAudioLen + 36
    val byteRate = sampleRate * channelCount * bitsPerSample / 8
    val header = ByteArray(44)

    header[0] = 'R'.code.toByte()
    header[1] = 'I'.code.toByte()
    header[2] = 'F'.code.toByte()
    header[3] = 'F'.code.toByte()
    header[4] = (totalDataLen and 0xff).toByte()
    header[5] = ((totalDataLen shr 8) and 0xff).toByte()
    header[6] = ((totalDataLen shr 16) and 0xff).toByte()
    header[7] = ((totalDataLen shr 24) and 0xff).toByte()
    header[8] = 'W'.code.toByte()
    header[9] = 'A'.code.toByte()
    header[10] = 'V'.code.toByte()
    header[11] = 'E'.code.toByte()
    header[12] = 'f'.code.toByte()
    header[13] = 'm'.code.toByte()
    header[14] = 't'.code.toByte()
    header[15] = ' '.code.toByte()
    header[16] = 16
    header[20] = 1
    header[22] = channelCount.toByte()
    header[24] = (sampleRate and 0xff).toByte()
    header[25] = ((sampleRate shr 8) and 0xff).toByte()
    header[26] = ((sampleRate shr 16) and 0xff).toByte()
    header[27] = ((sampleRate shr 24) and 0xff).toByte()
    header[28] = (byteRate and 0xff).toByte()
    header[29] = ((byteRate shr 8) and 0xff).toByte()
    header[30] = ((byteRate shr 16) and 0xff).toByte()
    header[31] = ((byteRate shr 24) and 0xff).toByte()
    header[32] = (channelCount * bitsPerSample / 8).toByte()
    header[34] = bitsPerSample.toByte()
    header[36] = 'd'.code.toByte()
    header[37] = 'a'.code.toByte()
    header[38] = 't'.code.toByte()
    header[39] = 'a'.code.toByte()
    header[40] = (totalAudioLen and 0xff).toByte()
    header[41] = ((totalAudioLen shr 8) and 0xff).toByte()
    header[42] = ((totalAudioLen shr 16) and 0xff).toByte()
    header[43] = ((totalAudioLen shr 24) and 0xff).toByte()

    return header
  }
}
