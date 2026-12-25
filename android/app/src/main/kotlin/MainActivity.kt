package io.github.mayurkharad.paperloom

import android.annotation.SuppressLint
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.content.IntentCompat
import androidx.core.net.toUri
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

/** The only screen. Everything on it is drawn by the web part, which ships inside the app. */
class MainActivity : ComponentActivity() {
    lateinit var root: FrameLayout
        private set
    var web: WebView? = null
        private set
    lateinit var files: Files
        private set
    private var bridge: Bridge? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        window.isNavigationBarContrastEnforced = false
        root = FrameLayout(this)
        root.setBackgroundColor(getColor(R.color.bar))
        // keep clear of the clock, the camera hole, the navigation bar and the keyboard
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, all ->
            val i = all.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime(),
            )
            v.setPadding(i.left, i.top, i.right, i.bottom)
            WindowInsetsCompat.CONSUMED
        }
        setContentView(root)
        if (!webViewIsNewEnough()) return askForUpdate()

        files = Files(applicationContext)
        val page = newPage(Web(assets, files))
        val b = Bridge(this, page, files)
        web = page
        bridge = b
        // a fresh start only: after a rotation or a return from the background the files are already open
        if (savedInstanceState == null) b.bring(incoming(intent))
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (!b.back()) moveTaskToBack(true)
            }
        })
        page.loadUrl("${Web.ORIGIN}/")
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        bridge?.bring(incoming(intent))
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        web?.settings?.textZoom = textSize(newConfig)
    }

    override fun onDestroy() {
        bridge?.close()
        web?.let {
            root.removeView(it)
            it.destroy()
        }
        web = null
        super.onDestroy()
    }

    /** Documents another app asked to open or shared with us. */
    private fun incoming(intent: Intent?): List<Uri> = when (intent?.action) {
        Intent.ACTION_VIEW -> listOfNotNull(intent.data)
        Intent.ACTION_SEND ->
            listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
        Intent.ACTION_SEND_MULTIPLE ->
            IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
        else -> emptyList()
    }

    /** Large system text is respected, up to the size at which the buttons still fit. */
    private fun textSize(c: Configuration) = (c.fontScale * 100).toInt().coerceIn(85, 130)

    @SuppressLint("SetJavaScriptEnabled")
    private fun newPage(web: Web): WebView {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        val page = WebView(this)
        page.settings.apply {
            // the scripts are our own and ship with the app; nothing else can be loaded, see Web.kt
            javaScriptEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setGeolocationEnabled(false)
            setSupportZoom(false)
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_NO_CACHE
            textZoom = textSize(resources.configuration)
        }
        page.setBackgroundColor(Color.TRANSPARENT)
        page.overScrollMode = View.OVER_SCROLL_NEVER
        page.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) = web.answer(request)

            // the page never leaves: links are opened in the browser through the bridge
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) =
                !request.url.toString().startsWith("${Web.ORIGIN}/")

            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                bridge?.asleep()
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                // the phone ran out of memory: start again instead of disappearing
                recreate()
                return true
            }
        }
        root.addView(page, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        return page
    }

    /** Colours behind the clock and the navigation buttons follow the page. */
    fun look(dark: Boolean) {
        val night = Configuration(resources.configuration).apply {
            uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or
                (if (dark) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO)
        }
        root.setBackgroundColor(createConfigurationContext(night).getColor(R.color.bar))
        bars().apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }

    fun fullscreen(on: Boolean) = bars().run {
        systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        if (on) hide(WindowInsetsCompat.Type.systemBars()) else show(WindowInsetsCompat.Type.systemBars())
    }

    private fun bars() = WindowCompat.getInsetsController(window, root)

    // ---- phones whose web view was never updated
    private fun webViewIsNewEnough(): Boolean {
        val version = WebViewCompat.getCurrentWebViewPackage(this)?.versionName?.substringBefore('.')?.toIntOrNull() ?: 0
        return version >= OLDEST_WEBVIEW &&
            WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) &&
            WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER)
    }

    private fun askForUpdate() {
        val gap = (24 * resources.displayMetrics.density).toInt()
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(gap, gap, gap, gap)
        }
        val title = TextView(this).apply {
            setText(R.string.old_webview_title)
            textSize = 22f
            gravity = Gravity.CENTER
            setTextColor(getColor(R.color.ink))
        }
        val text = TextView(this).apply {
            setText(R.string.old_webview_text)
            textSize = 16f
            gravity = Gravity.CENTER
            setTextColor(getColor(R.color.ink))
            setPadding(0, gap / 2, 0, gap)
        }
        val go = Button(this).apply {
            setText(R.string.old_webview_button)
            setOnClickListener {
                val app = WebViewCompat.getCurrentWebViewPackage(this@MainActivity)?.packageName ?: "com.google.android.webview"
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, "market://details?id=$app".toUri()))
                } catch (_: android.content.ActivityNotFoundException) {
                    startActivity(Intent(Intent.ACTION_VIEW, "https://play.google.com/store/apps/details?id=$app".toUri()))
                }
            }
        }
        box.addView(title)
        box.addView(text)
        box.addView(go, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT))
        root.addView(box, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    }

    private companion object {
        /** The version the screens are built for, see vite.mobile.config.ts. */
        const val OLDEST_WEBVIEW = 120
    }
}
