package com.humm

import android.content.res.Configuration
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.os.SystemClock
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.BaseAdapter
import android.widget.ListView
import android.widget.TextView
import android.text.format.DateUtils
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import kotlin.math.exp

private val keyboardBackground = Color.rgb(18, 18, 18)
private val surface = Color.rgb(30, 30, 30)
private val surfacePressed = Color.rgb(46, 46, 46)
private val border = Color.rgb(51, 51, 51)
private val secondary = Color.rgb(171, 171, 171)
private val orange = Color.rgb(255, 149, 0)
private val danger = Color.rgb(255, 109, 99)

internal class HummKeyboardPanel(private val ime: HummInputMethodService) : LinearLayout(ime) {
  private val regular = Typeface.createFromAsset(context.assets, "fonts/Inter-Regular.ttf")
  private val medium = Typeface.createFromAsset(context.assets, "fonts/Inter-SemiBold.ttf")
  private val toolbar = row().apply { gravity = Gravity.CENTER_VERTICAL }
  private val body = FrameLayout(context)
  private val footer = row().apply { gravity = Gravity.CENTER_VERTICAL }
  private val back = iconButton("back", "Back", action = ime::back)
  private val menu = iconButton("more", "Menu", action = ime::showMenu)
  private val title = text("", 13, secondary, true).apply { gravity = Gravity.CENTER }
  private val expanded = mutableSetOf<String>()
  private var historyList: ListView? = null
  private var meter: KeyboardWaveform? = null
  private var panelHeight = 0
  private var navigationBottom = 0

  init {
    orientation = VERTICAL
    setBackgroundColor(keyboardBackground)
    setPadding(0, 0, 0, dp(4))
    addView(View(context).apply { setBackgroundColor(Color.rgb(78, 78, 78)) },
      LayoutParams(LayoutParams.MATCH_PARENT, dp(1)))
    toolbar.setPadding(dp(12), 0, dp(12), 0)
    body.setPadding(dp(12), dp(8), dp(12), dp(8))
    footer.setPadding(dp(12), 0, dp(12), 0)
    addView(toolbar, LayoutParams(LayoutParams.MATCH_PARENT, dp(48)))
    addView(body, LayoutParams(LayoutParams.MATCH_PARENT, 0, 1f))
    addView(footer, LayoutParams(LayoutParams.MATCH_PARENT, dp(48)))
    toolbar.addView(back, LayoutParams(dp(48), dp(48)))
    toolbar.addView(title, LayoutParams(0, LayoutParams.MATCH_PARENT, 1f))
    toolbar.addView(menu, LayoutParams(dp(48), dp(48)))
    ViewCompat.setOnApplyWindowInsetsListener(this) { _, insets ->
      val navigation = insets.getInsets(WindowInsetsCompat.Type.navigationBars())
      val gestures = insets.getInsets(WindowInsetsCompat.Type.mandatorySystemGestures())
      navigationBottom = navigation.bottom
      setPadding(navigation.left, 0, navigation.right, dp(4) + maxOf(navigationBottom, gestures.bottom))
      insets
    }
    resize(resources.configuration)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    ViewCompat.requestApplyInsets(this)
  }

  fun resize(config: Configuration) {
    panelHeight = dp(HummKeyboardSizing.height(context, config))
    requestLayout()
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val desired = panelHeight + navigationBottom
    val available = if (MeasureSpec.getMode(heightMeasureSpec) == MeasureSpec.UNSPECIFIED) desired
      else MeasureSpec.getSize(heightMeasureSpec)
    super.onMeasure(widthMeasureSpec, MeasureSpec.makeMeasureSpec(minOf(desired, available), MeasureSpec.EXACTLY))
  }

  fun show(
    auth: String, canDictate: Boolean, phase: PillState, mode: DictationMode, error: String?,
    errorCode: String?, billing: String?, modal: String?, recovery: Boolean,
    history: Boolean, historyData: JSONObject?, loadingHistory: Boolean,
  ) {
    resize(resources.configuration)
    val historyPosition = historyList?.firstVisiblePosition ?: 0
    val historyOffset = historyList?.getChildAt(0)?.top ?: 0
    historyList = null
    meter = null
    body.removeAllViews()
    val modeTitle = if (mode == DictationMode.TRANSLATION) "Translate" else "Transcribe"
    val active = phase in setOf(PillState.STARTING, PillState.RECORDING, PillState.PROCESSING)
    back.visibility = if ((history || active || error != null) && phase != PillState.PROCESSING) VISIBLE else INVISIBLE
    menu.visibility = if (auth == "ready" && canDictate && !history && phase != PillState.PROCESSING &&
      (modal == null || modal == "menu"))
      VISIBLE else INVISIBLE
    title.text = when {
      history -> "Transcriptions"
      active -> modeTitle
      else -> ""
    }
    val column = column()
    body.addView(column, FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    footer.removeAllViews()
    if (billing != null && auth == "ready" && !history && canDictate) {
      footer.addView(View(context), LayoutParams(0, 1, 1f))
      footer.addView(action("Upgrade", primary = true) { ime.openHumm("subscription") },
        LayoutParams(LayoutParams.WRAP_CONTENT, dp(48)))
      footer.addView(View(context), LayoutParams(0, 1, 1f))
      footer.addView(View(context), LayoutParams(dp(48), 1))
    }
    when {
      !canDictate -> column.addView(centerText("Choose a supported text field to use Humm."))
      auth == "signed_out" -> column.addView(action("Sign up", primary = true) { ime.openHumm("signup") })
      auth == "restoring" -> column.addView(centerText("Connecting to Humm…"))
      auth == "network_error" -> column.addView(action("Retry") { ime.retryAuthorization() })
      auth != "ready" -> {
        column.addView(centerText("Humm couldn’t restore your session."))
        column.addView(action("Retry") { ime.retryAuthorization() })
      }
      history -> showHistory(column, historyData, loadingHistory, historyPosition, historyOffset)
      billing != null -> column.addView(centerText(billing, 15, Color.WHITE, true))
      modal != null && modal != "menu" -> showModal(column, modal)
      phase == PillState.PROCESSING -> showProcessing(column, mode)
      phase == PillState.STARTING || phase == PillState.RECORDING -> showRecording(column, phase)
      error != null -> showError(column, error, errorCode, mode)
      else -> showChooser(column, recovery)
    }
    if (modal == "menu" && menu.visibility == VISIBLE) showMenuDropdown()
  }

  private fun showError(column: LinearLayout, error: String, code: String?, mode: DictationMode) {
    column.addView(centerText(error, 13, danger).apply {
      accessibilityLiveRegion = ACCESSIBILITY_LIVE_REGION_POLITE
    })
    column.addView(KeyboardWaveform().apply {
      importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }, LayoutParams(dp(176), dp(26)))
    when (code) {
      "microphone_permission" -> column.addView(action("Allow microphone", primary = true, action = ime::openMicrophoneSettings))
      "subscription_not_active" -> column.addView(action("Open subscription") { ime.openHumm("subscription") })
      else -> column.addView(action("Try again") { ime.start(mode) })
    }
  }

  private fun showChooser(column: LinearLayout, recovery: Boolean) {
    val choices = row().apply { gravity = Gravity.CENTER; setBaselineAligned(false) }
    val isCompact = resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE || recovery
    val size = if (isCompact) 56 else 84
    listOf(
      Triple("mic", "Transcribe", DictationMode.TRANSCRIPTION),
      Triple("translate", "Translate", DictationMode.TRANSLATION),
    ).forEach { (symbol, label, mode) ->
      val button = column().apply {
        background = stateFill(surface, surfacePressed, 23, border)
        addView(KeyboardIcon(symbol, Color.WHITE), LayoutParams(dp(24), dp(24)))
        addView(text(label, 12, Color.WHITE, true).apply { gravity = Gravity.CENTER })
        activate(label) { ime.start(mode) }
      }
      choices.addView(button, LayoutParams(dp(100), dp(size)).apply { marginStart = dp(5); marginEnd = dp(5) })
    }
    column.addView(choices)
    if (recovery) column.addView(action("Paste or copy") { ime.recoverText() })
  }

  private fun showRecording(column: LinearLayout, phase: PillState) {
    if (phase == PillState.STARTING) {
      column.addView(centerText("Starting microphone…"), LayoutParams(LayoutParams.MATCH_PARENT, 0, 1f))
    } else {
      meter = KeyboardWaveform().also { wave ->
        wave.importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        column.addView(wave, LayoutParams(dp(176), 0, 1f).apply {
          topMargin = dp(8)
          bottomMargin = dp(12)
        })
      }
    }
    val controls = row().apply { gravity = Gravity.CENTER }
    controls.addView(iconButton("cancel", "Cancel", action = ime::cancelRecording).apply {
      background = stateFill(surface, surfacePressed, 16, border)
    }, LayoutParams(dp(52), dp(52)))
    controls.addView(View(context), LayoutParams(dp(20), 1))
    controls.addView(iconButton("done", "Done", true, ime::finishRecording).apply {
      isEnabled = phase == PillState.RECORDING
      alpha = if (isEnabled) 1f else .45f
    }, LayoutParams(dp(52), dp(52)))
    column.addView(controls, LayoutParams(LayoutParams.WRAP_CONTENT, dp(52)).apply {
      bottomMargin = dp(4)
    })
  }

  fun waveform(levels: FloatArray) = meter?.update(levels)

  private fun showProcessing(column: LinearLayout, mode: DictationMode) {
    column.addView(KeyboardWaveform().apply {
      importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }, LayoutParams(dp(176), dp(56)))
    val status = row().apply { gravity = Gravity.CENTER_VERTICAL }
    status.addView(ProgressBar(context).apply {
      indeterminateTintList = ColorStateList.valueOf(secondary)
      importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }, LayoutParams(dp(16), dp(16)).apply { marginEnd = dp(8) })
    status.addView(text(if (mode == DictationMode.TRANSLATION) "Translating…" else "Transcribing…", 13, secondary).apply {
      accessibilityLiveRegion = ACCESSIBILITY_LIVE_REGION_POLITE
    })
    column.addView(status, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT).apply {
      topMargin = dp(12)
    })
  }

  private fun showMenuDropdown() {
    val overlay = FrameLayout(context).apply {
      setOnClickListener { ime.dismissModal() }
    }
    val card = column().apply {
      background = fill(surface, 16, border)
      elevation = dp(6).toFloat()
      setPadding(dp(4), dp(4), dp(4), dp(4))
      addView(action("Show all transcriptions", action = ime::pickHistory),
        LayoutParams(LayoutParams.MATCH_PARENT, dp(48)))
    }
    overlay.addView(card, FrameLayout.LayoutParams(dp(232), LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.END))
    body.addView(overlay, FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
  }

  private fun showModal(column: LinearLayout, modal: String) {
    val card = column().apply {
      setPadding(dp(12), dp(4), dp(12), dp(4))
      background = fill(surface, 16, border)
    }
    card.addView(centerText("Discard this recording?", 13, Color.WHITE, true))
    val buttons = row().apply { gravity = Gravity.CENTER }
    buttons.addView(action("Keep recording", action = ime::dismissModal))
    buttons.addView(action(
      if (modal == "discard_for_history") "Discard and open history" else "Discard",
      primary = true, action = ime::confirmDiscard,
    ))
    card.addView(buttons)
    column.addView(card, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT))
  }

  fun clearHistorySelection() {
    expanded.clear()
    historyList = null
  }

  private fun showHistory(column: LinearLayout, data: JSONObject?, loading: Boolean, position: Int, offset: Int) {
    val items = data?.optJSONArray("items")
    if (items == null || items.length() == 0) {
      when {
        loading -> column.addView(centerText("Loading transcriptions…"))
        data?.optBoolean("unavailable") == true -> {
          column.addView(centerText("Transcriptions are unavailable right now"))
          column.addView(action("Retry") { ime.requestHistory() })
        }
        else -> {
          column.addView(KeyboardIcon("history", secondary), LayoutParams(dp(32), dp(32)))
          column.addView(centerText("No saved transcriptions"))
        }
      }
      return
    }
    val footer = column()
    if (data.optBoolean("hasMore")) {
      footer.addView(action(if (loading) "Loading…" else "Load more transcriptions") { ime.requestHistory(more = true) }
        .apply { isEnabled = !loading })
    }
    if (data.optBoolean("unavailable")) {
      footer.addView(action("Retry history sync") { ime.requestHistory() })
    }
    historyList = ListView(context).apply {
      divider = ColorDrawable(keyboardBackground)
      dividerHeight = dp(12)
      setPadding(0, 0, 0, dp(12))
      clipToPadding = false
      itemsCanFocus = true
      if (footer.childCount > 0) addFooterView(footer, null, false)
      adapter = object : BaseAdapter() {
        override fun getCount() = items.length()
        override fun getItem(position: Int): JSONObject = items.optJSONObject(position) ?: JSONObject()
        override fun getItemId(position: Int) = position.toLong()
        override fun getView(position: Int, convertView: View?, parent: ViewGroup): View =
          convertView?.takeIf { it.tag == position } ?: historyCard(getItem(position)).apply { tag = position }
      }
      column.addView(this, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
      setSelectionFromTop(position.coerceAtMost(items.length() - 1), offset)
    }
  }

  private fun historyCard(item: JSONObject): View {
    val id = item.optString("id")
    val translation = item.optString("feature") == "translation"
    val name = if (translation) "Translation" else "Transcription"
    val finalText = item.optString("text")
    val original = item.optString("rawText")
    val status = item.optString("status")
    val canExpand = finalText.isNotBlank() && status != "failed"
    val date = DateUtils.formatDateTime(context, item.optLong("timestamp"),
      DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_ABBREV_MONTH or DateUtils.FORMAT_SHOW_TIME)
    val card = column().apply {
      gravity = Gravity.START
      setPadding(dp(16), dp(12), dp(16), dp(16))
      background = fill(surface, 16, border)
    }
    val header = row().apply { gravity = Gravity.TOP; minimumHeight = dp(48) }
    val details = listOfNotNull(
        item.optString("language").takeIf { it.isNotBlank() && it != "auto" },
        if (item.optString("source") == "keyboard_toolbar") "Humm Keyboard"
          else item.optString("platform").takeIf(String::isNotBlank)?.replaceFirstChar(Char::uppercase),
        "Recovered on this device".takeIf { item.optBoolean("recovered") },
        "Failed".takeIf { status == "failed" },
      ).joinToString(" · ")
    val metadata = column().apply {
      gravity = Gravity.START or Gravity.CENTER_VERTICAL
      addView(text(date, 12, secondary))
      addView(text(item.optInt("wordCount").toString() + " words", 12, secondary),
        LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT).apply { topMargin = dp(4) })
    }
    header.addView(metadata, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f).apply { gravity = Gravity.CENTER_VERTICAL })
    val more = column().apply { gravity = Gravity.START; visibility = GONE }
    val originalView = column().apply {
      gravity = Gravity.START
      visibility = if (id in expanded) VISIBLE else GONE
      addView(View(context).apply { setBackgroundColor(border) }, LayoutParams(LayoutParams.MATCH_PARENT, dp(1)).apply {
        bottomMargin = dp(12)
      })
      addView(text("Original text", 12, secondary, true),
        LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(8) })
      if (original.isBlank() || original == "null") addView(text("Original text unavailable", 13, secondary))
      else addView(historyText(original, "Copy original " + name.lowercase()) {
        ime.copyText(original, "Original " + name.lowercase() + " copied.")
      })
    }
    val preview = historyText(finalText.ifBlank { if (status == "pending") "Transcript pending." else "Transcription unavailable." },
      "Copy " + name.lowercase()) { ime.copyText(finalText, name + " copied.") }.apply {
      isClickable = finalText.isNotBlank()
      isFocusable = isClickable
      maxLines = if (id in expanded) Int.MAX_VALUE else 3
      ellipsize = TextUtils.TruncateAt.END
    }
    if (canExpand) {
      header.addView(iconButton(if (id in expanded) "up" else "down", if (id in expanded) "Collapse" else "Expand") {
        if (!expanded.add(id)) expanded.remove(id)
        val open = id in expanded
        preview.maxLines = if (open) Int.MAX_VALUE else 3
        originalView.visibility = if (open) VISIBLE else GONE
        val toggle = header.getChildAt(1) as KeyboardIcon
        toggle.symbol = if (open) "up" else "down"
        toggle.contentDescription = if (open) "Hide full " + name.lowercase() else "Show full " + name.lowercase()
        toggle.invalidate()
      }.apply { background = stateFill(surface, surfacePressed, 12) }, LayoutParams(dp(48), dp(48)))
    }
    header.addView(iconButton("more", name + " actions") {
      more.visibility = if (more.visibility == VISIBLE) GONE else VISIBLE
    }.apply { background = stateFill(surface, surfacePressed, 12) }, LayoutParams(dp(48), dp(48)))
    if (finalText.isNotBlank()) more.addView(action("Copy") {
      ime.copyText(finalText, name + " copied.")
      more.visibility = GONE
    }.apply { gravity = Gravity.START or Gravity.CENTER_VERTICAL },
      LayoutParams(LayoutParams.MATCH_PARENT, dp(48)))
    more.addView(action("Delete") { ime.requestHistory(deleteId = id) }.apply {
      gravity = Gravity.START or Gravity.CENTER_VERTICAL
      setTextColor(danger)
    }, LayoutParams(LayoutParams.MATCH_PARENT, dp(48)))
    card.addView(header, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
    card.addView(preview, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) })
    if (details.isNotBlank()) card.addView(text(details, 11, secondary),
      LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT).apply { topMargin = dp(8) })
    if (canExpand) card.addView(originalView,
      LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT).apply { topMargin = dp(12) })
    card.addView(more, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT).apply { topMargin = dp(12) })
    return card
  }

  private fun historyText(value: String, label: String, action: () -> Unit) =
    text(value, 15).apply {
      setLineSpacing(dp(3).toFloat(), 1f)
      minHeight = dp(48)
      gravity = Gravity.CENTER_VERTICAL
      background = stateFill(surface, surfacePressed, 8)
      setAccessibilityDelegate(object : AccessibilityDelegate() {
        override fun onInitializeAccessibilityNodeInfo(host: View, info: android.view.accessibility.AccessibilityNodeInfo) {
          super.onInitializeAccessibilityNodeInfo(host, info)
          if (!host.isClickable) return
          info.removeAction(android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction.ACTION_CLICK)
          info.addAction(android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction(
            android.view.accessibility.AccessibilityNodeInfo.ACTION_CLICK, label,
          ))
        }
      })
      activate(action = action)
    }

  private fun row() = LinearLayout(context).apply { orientation = HORIZONTAL }

  private fun column() = LinearLayout(context).apply {
    orientation = VERTICAL
    gravity = Gravity.CENTER
  }

  private fun text(value: String, size: Int, color: Int = Color.WHITE, bold: Boolean = false) =
    TextView(context).apply {
      text = value
      textSize = size.toFloat()
      typeface = if (bold) medium else regular
      setTextColor(color)
      includeFontPadding = false
    }

  private fun centerText(value: String, size: Int = 13, color: Int = secondary, bold: Boolean = false) =
    text(value, size, color, bold).apply {
      gravity = Gravity.CENTER
      setPadding(dp(8), dp(4), dp(8), dp(4))
    }

  private fun action(value: String, primary: Boolean = false, action: () -> Unit) =
    text(value, 13, if (primary) keyboardBackground else Color.WHITE, true).apply {
      minHeight = dp(48)
      gravity = Gravity.CENTER
      setPadding(dp(12), 0, dp(12), 0)
      background = stateFill(
        if (primary) orange else surface, if (primary) Color.rgb(255, 178, 74) else surfacePressed, 13,
      )
      activate(action = action)
    }

  private fun iconButton(symbol: String, label: String, primary: Boolean = false, action: () -> Unit) =
    KeyboardIcon(symbol, if (primary) keyboardBackground else Color.WHITE).apply {
      minimumWidth = dp(48)
      minimumHeight = dp(48)
      background = stateFill(
        if (primary) orange else keyboardBackground, if (primary) Color.rgb(255, 178, 74) else surfacePressed, 14,
      )
      activate(label, action)
    }

  private fun View.activate(label: String? = null, action: () -> Unit) {
    contentDescription = label
    isFocusable = true
    if (label != null) accessibilityDelegate = object : AccessibilityDelegate() {
      override fun onInitializeAccessibilityNodeInfo(host: View, info: android.view.accessibility.AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(host, info)
        info.className = "android.widget.Button"
      }
    }
    setOnClickListener {
      if (DictationController.keyboardHaptics()) performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY)
      action()
    }
  }

  private fun fill(color: Int, radius: Int, stroke: Int? = null) = GradientDrawable().apply {
    setColor(color)
    cornerRadius = dp(radius).toFloat()
    stroke?.let { setStroke(dp(1), it) }
  }

  private fun stateFill(color: Int, pressed: Int, radius: Int, stroke: Int? = null) =
    StateListDrawable().apply {
      addState(intArrayOf(android.R.attr.state_pressed), fill(pressed, radius, stroke))
      addState(intArrayOf(android.R.attr.state_focused), fill(pressed, radius, stroke))
      addState(intArrayOf(), fill(color, radius, stroke))
    }

  private fun dp(size: Int) = (size * resources.displayMetrics.density + .5f).toInt()

  private inner class KeyboardIcon(var symbol: String, tint: Int) : View(this@HummKeyboardPanel.context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = tint
      style = Paint.Style.STROKE
      strokeWidth = 1.8f
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
    }

    override fun onDraw(canvas: Canvas) {
      super.onDraw(canvas)
      val size = minOf(dp(22), width, height)
      canvas.save()
      canvas.translate((width - size) / 2f, (height - size) / 2f)
      canvas.scale(size / 24f, size / 24f)
      fun line(x: Float, y: Float, x2: Float, y2: Float) = canvas.drawLine(x, y, x2, y2, paint)
      fun path(vararg coords: Float) = canvas.drawPath(Path().apply {
        moveTo(coords[0], coords[1])
        for (index in 2 until coords.size step 2) lineTo(coords[index], coords[index + 1])
      }, paint)
      fun dot(x: Float, y: Float) = canvas.drawPoint(x, y, paint)
      when (symbol) {
        "keyboard" -> {
          canvas.drawRoundRect(2f, 5f, 22f, 19f, 2f, 2f, paint)
          for (x in listOf(6f, 10f, 14f, 18f)) for (y in listOf(9f, 12f)) dot(x, y)
          line(8f, 15.5f, 16f, 15.5f)
        }
        "mic" -> {
          canvas.drawRoundRect(9f, 2f, 15f, 14f, 3f, 3f, paint)
          canvas.drawArc(5f, 5f, 19f, 18f, 0f, 180f, false, paint)
          line(12f, 18f, 12f, 22f)
          line(9f, 22f, 15f, 22f)
        }
        "translate" -> {
          line(2f, 5f, 14f, 5f)
          line(8f, 2f, 8f, 5f)
          path(11f, 5f, 9f, 10f, 4f, 15f)
          path(5f, 8f, 8f, 11f, 10f, 13f)
          path(12f, 21f, 17f, 10f, 22f, 21f)
          line(14f, 17f, 20f, 17f)
        }
        "back" -> { path(11f, 5f, 4f, 12f, 11f, 19f); line(4f, 12f, 21f, 12f) }
        "menu" -> for (y in listOf(6f, 12f, 18f)) line(4f, y, 20f, y)
        "cancel" -> { line(6f, 6f, 18f, 18f); line(18f, 6f, 6f, 18f) }
        "done" -> path(4f, 12f, 9f, 17f, 20f, 6f)
        "down" -> path(6f, 9f, 12f, 15f, 18f, 9f)
        "up" -> path(6f, 15f, 12f, 9f, 18f, 15f)
        "more" -> for (y in listOf(5f, 12f, 19f)) dot(12f, y)
        "history" -> {
          canvas.drawRoundRect(5f, 3f, 19f, 21f, 2f, 2f, paint)
          for (y in listOf(8f, 12f, 16f)) line(8f, y, 16f, y)
        }
      }
      canvas.restore()
    }
  }

  private inner class KeyboardWaveform : View(this@HummKeyboardPanel.context) {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = orange }
    private val target = FloatArray(12)
    private val heights = FloatArray(12)
    private var lastFrame = 0L

    fun update(levels: FloatArray) {
      if (levels.isEmpty()) return
      for (i in target.indices) {
        val sample = i.toFloat() / target.lastIndex * levels.lastIndex
        val lower = sample.toInt()
        val fraction = sample - lower
        val level = levels[lower] * (1f - fraction) + levels[minOf(lower + 1, levels.lastIndex)] * fraction
        val envelope = .55f + .45f * (1f - kotlin.math.abs(i - 5.5f) / 5.5f)
        target[i] = (level * envelope).coerceIn(0f, 1f)
      }
      postInvalidateOnAnimation()
    }

    override fun onDraw(canvas: Canvas) {
      val reduced = android.os.Build.VERSION.SDK_INT >= 26 && !android.animation.ValueAnimator.areAnimatorsEnabled()
      val now = SystemClock.uptimeMillis()
      val elapsed = if (lastFrame == 0L) 16L else (now - lastFrame).coerceIn(1L, 40L)
      lastFrame = now
      val bar = dp(3).toFloat()
      val area = dp(140).coerceAtMost(width).toFloat()
      val start = (width - area) / 2f
      var animating = false
      for (i in target.indices) {
        val response = if (target[i] > heights[i]) 55f else 95f
        heights[i] += (target[i] - heights[i]) * (1f - exp(-elapsed / response))
        val h = dp(3) + (height - dp(6)) * heights[i] * if (reduced) .28f else 1f
        val x = start + (i + .5f) * area / target.size - bar / 2
        val y = (height - h) / 2
        canvas.drawRoundRect(x, y, x + bar, y + h, bar / 2, bar / 2, paint)
        animating = animating || kotlin.math.abs(heights[i] - target[i]) > .005f
      }
      if (animating) postInvalidateOnAnimation()
    }
  }
}
