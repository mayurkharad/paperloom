package io.github.mayurkharad.paperloom

import android.graphics.Bitmap
import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.File
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/** Drives the app in the tests: runs scripts in its page, waits for things to appear and takes pictures. */
class Phone(private val scenario: ActivityScenario<MainActivity>) {
    private var n = 0

    fun <T> onScreen(job: (MainActivity) -> T): T {
        val done = CompletableFuture<T>()
        scenario.onActivity { a -> runCatching { job(a) }.onSuccess(done::complete).onFailure(done::completeExceptionally) }
        return done.get(20, TimeUnit.SECONDS)
    }

    private fun evaluate(code: String): Any? {
        val done = CompletableFuture<String>()
        onScreen { it.web!!.evaluateJavascript(code, done::complete) }
        return JSONTokener(done.get(60, TimeUnit.SECONDS) ?: "null").nextValue()
    }

    /** The value of an expression, or of the promise it gives. */
    fun js(code: String, seconds: Int = 30): Any? {
        val id = "__r${n++}"
        evaluate("Promise.resolve().then(()=>($code)).then(v=>{window.$id={v:v??null}},e=>{window.$id={e:String(e&&e.message||e)}});0")
        val end = SystemClock.uptimeMillis() + seconds * 1000
        while (SystemClock.uptimeMillis() < end) {
            val r = evaluate("window.$id??null")
            if (r is JSONObject) {
                if (r.has("e")) throw AssertionError(r.getString("e"))
                return r.get("v").takeIf { it != JSONObject.NULL }
            }
            SystemClock.sleep(80)
        }
        throw AssertionError("no answer after $seconds s: ${code.take(80)}")
    }

    fun waitFor(condition: String, seconds: Int = 30) {
        val end = SystemClock.uptimeMillis() + seconds * 1000
        while (SystemClock.uptimeMillis() < end) {
            if (evaluate("!!($condition)") == true) return
            SystemClock.sleep(120)
        }
        throw AssertionError("still not true: $condition. ${evaluate(STATE)} The page shows: ${evaluate("document.body.innerText.slice(0,200)")}")
    }

    /** Copy the test documents into the app and load the checks. */
    fun prepare() {
        waitFor("document.querySelector('.home')", 60)
        val from = InstrumentationRegistry.getInstrumentation().context.assets
        val paths = JSONObject()
        for (name in from.list("samples")!!) {
            val path = onScreen { a ->
                val f = a.files.fresh(name)
                from.open("samples/$name").use { i -> f.outputStream().use { i.copyTo(it) } }
                a.files.add(f)
            }
            paths.put(name, path)
        }
        evaluate("window.samples=$paths;0")
        evaluate(from.open("device.js").bufferedReader().readText() + ";0")
    }

    fun picture(name: String) {
        SystemClock.sleep(700)
        val i = InstrumentationRegistry.getInstrumentation()
        val shot = i.uiAutomation.takeScreenshot() ?: return
        val dir = File(i.targetContext.getExternalFilesDir(null), "shots").apply { mkdirs() }
        File(dir, "$name.png").outputStream().use { shot.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    /** Runs a test and, if it fails, keeps a picture of the screen at that moment. */
    fun <T> watched(name: String, test: () -> T): T = try {
        test()
    } catch (e: Throwable) {
        runCatching { picture("failed-$name") }
        throw e
    }

    fun texts(code: String): List<String> = (js(code) as JSONArray).let { a -> List(a.length()) { a.getString(it) } }

    private companion object {
        /** What a document on screen is doing, for the message of a failed test. */
        const val STATE = """JSON.stringify((()=>{
            const pages=[...document.querySelectorAll('.pdfViewer .page')],box=pages[0]?.closest('.pdfViewer').parentElement;
            return {seen:document.visibilityState,focus:document.hasFocus(),web:navigator.userAgent.match(/Chrome.(\d+)/)?.[1],
              top:box?.scrollTop,high:box?.scrollHeight,view:box?.clientHeight,
              drawn:pages.flatMap((p,i)=>p.querySelector('canvas')?[i+1]:[]).join(' '),
              text:pages.flatMap((p,i)=>p.querySelector('.textLayer span')?[i+1]:[]).join(' '),
              last:pages.at(-1)?.innerHTML.slice(0,160)};
        })())"""
    }
}
