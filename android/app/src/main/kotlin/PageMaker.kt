package io.github.mayurkharad.paperloom

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.print.PagePrinter
import android.print.PrintAttributes
import android.view.View
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import org.json.JSONObject
import kotlin.math.ceil
import kotlin.math.min

/**
 * Turns HTML into PDF pages with a second, hidden web view. It draws the marks people add to a page, and web
 * pages they want to keep. It has no bridge and no access to files, so a web page can do nothing here.
 */
class PageMaker(private val activity: MainActivity, private val files: Files) {
    private val main = Handler(Looper.getMainLooper())
    private val running = mutableSetOf<Job>()

    fun make(a: JSONObject, done: (Result<Any?>) -> Unit) {
        running += Job(a, done).apply { start() }
    }

    fun close() = running.toList().forEach { it.end(Result.failure(Trouble("cancelled", "Stopped."))) }

    private inner class Job(private val a: JSONObject, private val done: (Result<Any?>) -> Unit) {
        private val address = a.optString("url")
        private val html = a.optString("html")
        private val fromWeb = a.optBoolean("web")
        private val long = a.optBoolean("long")
        private val margin = a.optDouble("margin", 0.0)
        private val view = WebView(activity)
        private var over = false
        private var failed: Trouble? = null
        private var looking = false

        @SuppressLint("SetJavaScriptEnabled")
        fun start() {
            view.settings.apply {
                javaScriptEnabled = true
                allowFileAccess = false
                allowContentAccess = false
                setGeolocationEnabled(false)
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                cacheMode = WebSettings.LOAD_NO_CACHE
                textZoom = 100
                useWideViewPort = true
                // paper is as wide as a tablet, so ask sites for that version of the page
                userAgentString = userAgentString.replace("; wv", "").replace(" Mobile", "")
            }
            view.setBackgroundColor(0)
            view.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
            view.isFocusable = false
            view.webViewClient = client
            val wide = if (long) a.optDouble("width", 1000.0) else a.getDouble("w") / 72 * 96
            val scale = activity.resources.displayMetrics.density
            // behind the page people see, at the size it will be printed
            activity.root.addView(view, 0, FrameLayout.LayoutParams(ceil(wide * scale).toInt(), (1100 * scale).toInt()))
            main.postDelayed({ late() }, if (fromWeb) 45_000 else 30_000)
            view.loadUrl(address.ifEmpty { PAGE })
        }

        /** Some sites never stop loading. Keep what is there by now. */
        private fun late() {
            if (over) return
            if (looking || !fromWeb) return end(Result.failure(Trouble("web", "The page took too long to open.")))
            view.stopLoading()
            look()
        }

        private val client = object : WebViewClient() {
            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? = when {
                r.url.toString() == PAGE -> WebResourceResponse("text/html", "utf-8", html.byteInputStream())
                // marks and signatures are complete in themselves; only a page from the web may load more
                r.url.scheme == "https" && fromWeb && r.url.host != Web.HOST -> null
                r.url.scheme == "data" || r.url.scheme == "blob" -> null
                // refused by Android itself, because the connection would not be private
                r.url.scheme == "http" && r.isForMainFrame -> null
                else -> WebResourceResponse("text/plain", "utf-8", 403, "Not allowed", emptyMap(), "".byteInputStream())
            }

            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest) = r.url.scheme != "https"

            override fun onPageStarted(v: WebView, url: String, icon: Bitmap?) {
                if (!looking) failed = null
            }

            override fun onReceivedError(v: WebView, r: WebResourceRequest, e: WebResourceError) {
                if (r.isForMainFrame) failed = Trouble("web", reason(e.errorCode, r.url))
            }

            override fun onReceivedHttpError(v: WebView, r: WebResourceRequest, e: WebResourceResponse) {
                if (r.isForMainFrame)
                    failed = Trouble("web", "The site answered with an error (${e.statusCode}), so there is no page to save.")
            }

            override fun onPageFinished(v: WebView, url: String) {
                if (over || looking) return
                failed?.let { return end(Result.failure(it)) }
                look()
            }

            override fun onRenderProcessGone(v: WebView, d: RenderProcessGoneDetail): Boolean {
                end(Result.failure(Trouble("crash", "This page is too large for the phone’s memory.")))
                return true
            }
        }

        private fun reason(code: Int, url: Uri) = when {
            url.scheme == "http" -> "This site has no secure connection (https), so it can’t be opened safely."
            code == WebViewClient.ERROR_HOST_LOOKUP || code == WebViewClient.ERROR_CONNECT ->
                "That address could not be found. Check the spelling and your internet connection."
            else -> "The page could not be opened. Check the address and your internet connection."
        }

        /** Wait for pictures and fonts, and measure. */
        private fun look() {
            looking = true
            val plain = if (a.optBoolean("plain")) PLAIN else ""
            view.evaluateJavascript(if (fromWeb) "$plain$SCROLL" else SETTLE, null)
            check()
        }

        private fun check() {
            if (over) return
            view.evaluateJavascript("window.__paperloomHeight||0") { v ->
                val height = v?.toDoubleOrNull() ?: 0.0
                if (over) return@evaluateJavascript
                if (height > 0) print(height) else main.postDelayed({ check() }, 60)
            }
        }

        private fun print(height: Double) {
            val w = if (long) a.optDouble("width", 1000.0) / 96 * 72 + margin * 2 else a.getDouble("w")
            // 14400 points is the tallest page a PDF can have
            val h = if (long) min(14400.0, height / 96 * 72 + margin * 2 + 4) else a.getDouble("h")
            val edge = mils(margin)
            val how = PrintAttributes.Builder()
                .setMediaSize(PrintAttributes.MediaSize("paperloom", "Paperloom", mils(w), mils(h)))
                .setResolution(PrintAttributes.Resolution("paperloom", "Paperloom", 300, 300))
                .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                .setMinMargins(PrintAttributes.Margins(edge, edge, edge, edge))
                .build()
            val title = view.title.orEmpty().takeIf { it != PAGE }.orEmpty()
            val to = files.fresh("page.pdf")
            val fd = ParcelFileDescriptor.open(
                to,
                ParcelFileDescriptor.MODE_READ_WRITE or ParcelFileDescriptor.MODE_CREATE or ParcelFileDescriptor.MODE_TRUNCATE,
            )
            PagePrinter.write(view.createPrintDocumentAdapter("page"), how, fd) { error ->
                fd.close()
                end(
                    if (error == null) Result.success(JSONObject().put("path", files.add(to)).put("title", title))
                    else Result.failure(Trouble("print", "The page could not be drawn.")),
                )
            }
        }

        private fun mils(points: Double) = ceil(points / 72 * 1000 - 0.01).toInt()

        fun end(r: Result<Any?>) {
            if (over) return
            over = true
            running -= this
            done(r)
            // the web view may still be in the middle of telling us something
            main.post {
                activity.root.removeView(view)
                view.destroy()
                if (fromWeb && running.none { it.fromWeb }) {
                    CookieManager.getInstance().removeAllCookies(null)
                    WebStorage.getInstance().deleteAllData()
                }
            }
        }
    }

    private companion object {
        /** An address that can never exist on the internet. The page is handed over by shouldInterceptRequest. */
        const val PAGE = "https://page.invalid/"
        const val MEASURE =
            "Math.max(1,document.documentElement.scrollHeight,document.body?document.body.scrollHeight:0)"
        const val SETTLE =
            "document.fonts.ready.then(()=>Promise.all([...document.images].map(i=>i.decode().catch(()=>{}))))" +
                ".then(()=>{window.__paperloomHeight=$MEASURE})"
        const val PLAIN =
            "{const s=document.createElement('style');s.textContent='*,*::before,*::after{background:none!important;" +
                "box-shadow:none!important}';document.head.append(s)}"

        /** Scroll through once so that pictures further down load too. */
        const val SCROLL =
            "(async()=>{const s=ms=>new Promise(r=>setTimeout(r,ms)),h=()=>$MEASURE;" +
                "for(let y=0;y<Math.min(h(),30000);y+=800){scrollTo(0,y);await s(60)}scrollTo(0,0);" +
                "await Promise.race([Promise.all([...document.images].filter(i=>!i.complete)" +
                ".map(i=>new Promise(r=>{i.onload=i.onerror=r}))),s(5000)]);" +
                "await Promise.race([document.fonts.ready,s(2000)]);await s(300);window.__paperloomHeight=h()})()"
    }
}
