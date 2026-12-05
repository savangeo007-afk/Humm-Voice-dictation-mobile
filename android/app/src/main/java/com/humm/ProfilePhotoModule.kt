package com.humm

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ContentResolver
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.ByteArrayOutputStream

class ProfilePhotoModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {
  companion object {
    private const val PICK_PHOTO_REQUEST = 14811
    private const val MAX_PHOTO_BYTES = 2 * 1024 * 1024
    private val allowedTypes = setOf("image/jpeg", "image/png", "image/webp")
  }

  private var pendingPicker: Promise? = null
  private val activityListener = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
      if (requestCode != PICK_PHOTO_REQUEST) return
      val promise = pendingPicker ?: return
      pendingPicker = null
      if (resultCode == Activity.RESULT_CANCELED) {
        promise.resolve(null)
        return
      }

      val uri = data?.data
      if (resultCode != Activity.RESULT_OK || uri == null ||
        uri.scheme != ContentResolver.SCHEME_CONTENT
      ) {
        promise.reject("PHOTO_READ_FAILED", "Could not open the selected photo.")
        return
      }
      reactContext.runOnNativeModulesQueueThread { readPhoto(uri, promise) }
    }
  }

  init {
    reactContext.addActivityEventListener(activityListener)
  }

  override fun getName(): String = "HummProfilePhoto"

  override fun invalidate() {
    reactContext.removeActivityEventListener(activityListener)
    reactContext.runOnUiQueueThread {
      pendingPicker?.resolve(null)
      pendingPicker = null
    }
    super.invalidate()
  }

  @ReactMethod
  fun pick(promise: Promise) {
    reactContext.runOnUiQueueThread {
      val activity = reactContext.currentActivity
      if (activity == null || activity.isFinishing || pendingPicker != null) {
        promise.reject("PHOTO_PICKER_UNAVAILABLE", "Could not open the photo picker. Try again.")
        return@runOnUiQueueThread
      }
      pendingPicker = promise
      try {
        launchPicker(activity)
      } catch (error: RuntimeException) {
        pendingPicker = null
        promise.reject("PHOTO_PICKER_UNAVAILABLE", "Could not open the photo picker. Try again.", error)
      }
    }
  }

  private fun launchPicker(activity: Activity) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      try {
        val photoPicker = Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*")
        activity.startActivityForResult(photoPicker, PICK_PHOTO_REQUEST)
        return
      } catch (_: ActivityNotFoundException) {
      }
    }
    val documentPicker = Intent(Intent.ACTION_OPEN_DOCUMENT)
      .addCategory(Intent.CATEGORY_OPENABLE)
      .setType("image/*")
    activity.startActivityForResult(documentPicker, PICK_PHOTO_REQUEST)
  }

  private fun readPhoto(uri: Uri, promise: Promise) {
    try {
      val bytes = reactContext.contentResolver.openInputStream(uri)?.use { input ->
        val output = ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        while (true) {
          val count = input.read(buffer)
          if (count < 0) break
          if (output.size() + count > MAX_PHOTO_BYTES) {
            promise.reject("PHOTO_TOO_LARGE", "Choose a photo that is 2 MB or smaller.")
            return
          }
          output.write(buffer, 0, count)
        }
        output.toByteArray()
      } ?: throw IllegalStateException("Image stream is unavailable")

      val image = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, image)
      val contentType = image.outMimeType
      if (contentType == null || contentType !in allowedTypes || image.outWidth <= 0 || image.outHeight <= 0) {
        promise.reject("PHOTO_UNSUPPORTED", "Choose a JPEG, PNG, or WebP photo.")
        return
      }

      promise.resolve(Arguments.createMap().apply {
        putString("base64", Base64.encodeToString(bytes, Base64.NO_WRAP))
        putString("contentType", contentType)
      })
    } catch (error: Exception) {
      promise.reject("PHOTO_READ_FAILED", "Could not open the selected photo. Try again.", error)
    }
  }
}
