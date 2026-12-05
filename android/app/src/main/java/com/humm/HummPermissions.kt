package com.humm

import android.accessibilityservice.AccessibilityServiceInfo
import android.content.Context
import android.view.accessibility.AccessibilityManager

object HummPermissions {
  fun isAccessibilityEnabled(context: Context): Boolean {
    val manager = context.getSystemService(Context.ACCESSIBILITY_SERVICE) as? AccessibilityManager
      ?: return false
    val enabledServices = manager.getEnabledAccessibilityServiceList(
      AccessibilityServiceInfo.FEEDBACK_ALL_MASK,
    )
    val serviceClassName = HummAccessibilityService::class.java.name
    return enabledServices.any { info ->
      val service = info.resolveInfo?.serviceInfo ?: return@any false
      service.packageName == context.packageName && service.name == serviceClassName
    }
  }
}
