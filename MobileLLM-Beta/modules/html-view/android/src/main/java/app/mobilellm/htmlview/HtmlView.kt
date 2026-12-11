package app.mobilellm.htmlview

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.view.MotionEvent
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.ByteArrayInputStream

/**
 * A WebView with everything a page could do harm with switched off: no scripts,
 * no files, no other pages, and no network except pictures the user asked for.
 * It is as tall as its content and tells JS that height, so it never scrolls
 * up and down by itself.
 */
@SuppressLint("ViewConstructor")
class HtmlView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onHeight by EventDispatcher()
  private val onLink by EventDispatcher()
  private val onGone by EventDispatcher()

  var html = ""

  /** Read by WebView's own threads. */
  @Volatile var pictures = false

  private var web: WebView? = null
  private var loaded: Pair<String, Boolean>? = null
  private var reported = -1
  private var measuring = false
  private var updatesLeft = MAX_UPDATES

  fun load() {
    val wanted = html to pictures
    if (wanted == loaded) return
    loaded = wanted
    reported = -1
    updatesLeft = MAX_UPDATES
    val view = web ?: create() ?: return
    view.settings.blockNetworkLoads = !pictures
    // Without an address of its own, so the page has no one to act as.
    view.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
    scheduleMeasure()
  }

  fun release() {
    web?.let {
      web = null
      removeView(it)
      it.destroy()
    }
  }

  private fun create(): WebView? {
    val view = try {
      WebView(context)
    } catch (e: Exception) {
      // Android's WebView is missing, turned off or being updated.
      onGone(mapOf())
      return null
    }
    view.settings.apply {
      javaScriptEnabled = false
      allowFileAccess = false
      allowContentAccess = false
      domStorageEnabled = false
      blockNetworkLoads = true
      setGeolocationEnabled(false)
      setSupportZoom(false)
    }
    view.setBackgroundColor(Color.TRANSPARENT)
    view.isVerticalScrollBarEnabled = false
    view.overScrollMode = OVER_SCROLL_NEVER
    view.importantForAutofill = IMPORTANT_FOR_AUTOFILL_NO
    view.webViewClient = Guard()
    // "Wrap content" makes the WebView report the height of its page, also when that shrinks.
    addView(view, LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
    web = view
    return view
  }

  private inner class Guard : WebViewClient() {
    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
      val scheme = request.url.scheme
      if (scheme == "data") return null
      val allowed = pictures && !request.isForMainFrame && request.method == "GET" && (scheme == "https" || scheme == "http")
      return if (allowed) null else WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
    }

    /** The page itself never goes anywhere. A link the user tapped is JS's to ask about. */
    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
      if (request.hasGesture()) onLink(mapOf("url" to request.url.toString()))
      return true
    }

    override fun onPageFinished(view: WebView, url: String?) = scheduleMeasure()

    /** A page that is too much for WebView must not take the app down with it. */
    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
      if (view === web) {
        release()
        onGone(mapOf())
      }
      return true
    }
  }

  // ---------------------------------------------------------------- size -----
  // React Native decides this view's size, and doesn't lay out what is inside.

  override fun requestLayout() {
    super.requestLayout()
    scheduleMeasure()
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) =
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    if (changed) scheduleMeasure()
  }

  override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
    // The user may be opening a part of the page.
    if (event.actionMasked == MotionEvent.ACTION_UP) updatesLeft = MAX_UPDATES
    return false
  }

  private fun scheduleMeasure() {
    // Also called while the superclass is being constructed, before anything here is set.
    if (measuring || web == null) return
    measuring = true
    postDelayed({
      measuring = false
      measureWeb()
    }, MEASURE_DELAY_MS)
  }

  private fun measureWeb() {
    val view = web ?: return
    if (width == 0) return
    view.measure(
      MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
      MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED),
    )
    val height = view.measuredHeight
    view.layout(0, 0, width, height)
    // A page can be made to change its height for ever.
    if (height <= 0 || height == reported || updatesLeft <= 0) return
    updatesLeft--
    reported = height
    onHeight(mapOf("height" to height / resources.displayMetrics.density))
  }

  private companion object {
    const val MEASURE_DELAY_MS = 32L
    const val MAX_UPDATES = 40
  }
}
