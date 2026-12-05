package com.humm

import android.graphics.SurfaceTexture
import android.media.MediaPlayer
import android.view.Surface
import android.view.TextureView
import com.facebook.react.bridge.Arguments
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.uimanager.events.Event
import java.io.IOException

private const val FIRST_FRAME = "topFirstFrame"
private const val PLAYBACK_END = "topPlaybackEnd"
private const val PLAYBACK_ERROR = "topPlaybackError"

internal class TutorialVideoManager : SimpleViewManager<TutorialVideoView>() {
  override fun getName() = "HummTutorialVideo"

  override fun createViewInstance(context: ThemedReactContext) = TutorialVideoView(context)

  @ReactProp(name = "assetName")
  fun setAssetName(view: TutorialVideoView, assetName: String?) {
    view.assetName = assetName
  }

  @ReactProp(name = "playbackId")
  fun setPlaybackId(view: TutorialVideoView, playbackId: Int) {
    view.playbackId = playbackId
  }

  @ReactProp(name = "playing")
  fun setPlaying(view: TutorialVideoView, playing: Boolean) {
    view.playing = playing
  }

  override fun onAfterUpdateTransaction(view: TutorialVideoView) {
    super.onAfterUpdateTransaction(view)
    view.updatePlayback()
  }

  override fun onDropViewInstance(view: TutorialVideoView) {
    view.dispose()
    super.onDropViewInstance(view)
  }

  override fun getExportedCustomDirectEventTypeConstants(): Map<String, Any> = mapOf(
    FIRST_FRAME to mapOf("registrationName" to "onFirstFrame"),
    PLAYBACK_END to mapOf("registrationName" to "onPlaybackEnd"),
    PLAYBACK_ERROR to mapOf("registrationName" to "onPlaybackError"),
  )
}

internal class TutorialVideoView(private val reactContext: ThemedReactContext) :
  TextureView(reactContext), TextureView.SurfaceTextureListener {
  private enum class State { IDLE, PREPARING, READY, PLAYING, ENDED, FAILED }

  var assetName: String? = null
  var playbackId = 0
  var playing = false

  private var currentAsset: String? = null
  private var currentPlaybackId = 0
  private var player: MediaPlayer? = null
  private var surface: Surface? = null
  private var state = State.IDLE
  private var resumePosition = 0
  private var firstFrame = false

  init {
    surfaceTextureListener = this
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
  }

  fun updatePlayback() {
    if (currentPlaybackId != playbackId || currentAsset != assetName) {
      releasePlayer()
      currentPlaybackId = playbackId
      currentAsset = assetName
      resumePosition = 0
      state = State.IDLE
    }

    val shouldPlay = playing && isAttachedToWindow && windowVisibility == VISIBLE
    if (state == State.IDLE && shouldPlay && currentPlaybackId != 0) {
      val texture = surfaceTexture ?: return
      val asset = currentAsset ?: return
      preparePlayer(texture, asset)
      return
    }

    val activePlayer = player ?: return
    try {
      if (state == State.READY && shouldPlay) {
        activePlayer.start()
        state = State.PLAYING
      } else if (state == State.PLAYING && !shouldPlay) {
        activePlayer.pause()
        state = State.READY
      }
    } catch (_: IllegalStateException) {
      failPlayback()
    }
  }

  private fun preparePlayer(texture: SurfaceTexture, asset: String) {
    val nextPlayer = MediaPlayer()
    player = nextPlayer
    state = State.PREPARING
    firstFrame = false
    surface = Surface(texture)

    nextPlayer.setOnPreparedListener { preparedPlayer ->
      if (player === preparedPlayer) {
        if (resumePosition > 0) {
          val position = resumePosition
          resumePosition = 0
          preparedPlayer.setOnSeekCompleteListener { seekedPlayer ->
            if (player === seekedPlayer) {
              state = State.READY
              updatePlayback()
            }
          }
          try {
            @Suppress("DEPRECATION")
            preparedPlayer.seekTo(position)
          } catch (_: IllegalStateException) {
            failPlayback()
          }
        } else {
          state = State.READY
          updatePlayback()
        }
      }
    }
    nextPlayer.setOnInfoListener { renderingPlayer, info, _ ->
      if (player === renderingPlayer && info == MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START) {
        if (!firstFrame) {
          firstFrame = true
          emit(FIRST_FRAME)
        }
        true
      } else {
        false
      }
    }
    nextPlayer.setOnCompletionListener { completedPlayer ->
      if (player === completedPlayer) {
        state = State.ENDED
        emit(PLAYBACK_END)
      }
    }
    nextPlayer.setOnErrorListener { failedPlayer, _, _ ->
      if (player === failedPlayer) failPlayback()
      true
    }

    try {
      reactContext.assets.openFd(asset).use { descriptor ->
        nextPlayer.setDataSource(
          descriptor.fileDescriptor,
          descriptor.startOffset,
          descriptor.length,
        )
      }
      nextPlayer.setSurface(surface)
      nextPlayer.setVolume(0f, 0f)
      nextPlayer.prepareAsync()
    } catch (_: IOException) {
      failPlayback()
    } catch (_: IllegalArgumentException) {
      failPlayback()
    } catch (_: IllegalStateException) {
      failPlayback()
    }
  }

  private fun failPlayback() {
    releasePlayer()
    state = State.FAILED
    emit(PLAYBACK_ERROR)
  }

  private fun emit(name: String) {
    UIManagerHelper.getEventDispatcher(reactContext)?.dispatchEvent(
      TutorialVideoEvent(UIManagerHelper.getSurfaceId(this), id, name, currentPlaybackId),
    )
  }

  private fun releasePlayer(rememberPosition: Boolean = false) {
    val activePlayer = player
    if (rememberPosition && activePlayer != null &&
      (state == State.READY || state == State.PLAYING)
    ) {
      resumePosition = try {
        activePlayer.currentPosition
      } catch (_: IllegalStateException) {
        0
      }
    }

    player = null
    activePlayer?.release()
    surface?.release()
    surface = null
    if (state != State.ENDED && state != State.FAILED) state = State.IDLE
  }

  fun dispose() {
    playing = false
    surfaceTextureListener = null
    releasePlayer()
  }

  override fun onWindowVisibilityChanged(visibility: Int) {
    super.onWindowVisibilityChanged(visibility)
    updatePlayback()
  }

  override fun onDetachedFromWindow() {
    releasePlayer(rememberPosition = true)
    super.onDetachedFromWindow()
  }

  override fun onSurfaceTextureAvailable(texture: SurfaceTexture, width: Int, height: Int) {
    updatePlayback()
  }

  override fun onSurfaceTextureSizeChanged(texture: SurfaceTexture, width: Int, height: Int) = Unit

  override fun onSurfaceTextureDestroyed(texture: SurfaceTexture): Boolean {
    releasePlayer(rememberPosition = true)
    return true
  }

  override fun onSurfaceTextureUpdated(texture: SurfaceTexture) = Unit
}

private class TutorialVideoEvent(
  surfaceId: Int,
  viewId: Int,
  private val name: String,
  private val playbackId: Int,
) : Event<TutorialVideoEvent>(surfaceId, viewId) {
  override fun getEventName() = name

  override fun canCoalesce() = false

  override fun getEventData() = Arguments.createMap().apply {
    putInt("playbackId", playbackId)
  }
}
