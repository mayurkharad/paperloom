package io.github.mayurkharad.paperloom

import android.app.Activity
import android.app.Instrumentation.ActivityResult
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.provider.MediaStore
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** How the app gets on with the rest of the phone. */
@RunWith(AndroidJUnit4::class)
class ScreenTest {
    private val tests = InstrumentationRegistry.getInstrumentation()
    private val app: Context = tests.targetContext

    init {
        Watch.start()
    }

    /** A document in Downloads, the way another app would hand it over. */
    private fun download(sample: String, name: String, type: String): Uri {
        val row = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, name)
            put(MediaStore.Downloads.MIME_TYPE, type)
        }
        val uri = app.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, row)!!
        app.contentResolver.openOutputStream(uri)!!.use { o -> tests.context.assets.open("samples/$sample").use { it.copyTo(o) } }
        return uri
    }

    private fun open(intent: Intent? = null, job: (Phone, ActivityScenario<MainActivity>) -> Unit) {
        val s = if (intent == null) ActivityScenario.launch(MainActivity::class.java) else ActivityScenario.launch(intent)
        s.use {
            val phone = Phone(it)
            phone.watched("screen") { job(phone, it) }
        }
    }

    private fun ours(action: String) = Intent(action).setClass(app, MainActivity::class.java)

    @Test
    fun aPdfFromAnotherAppOpensAndLargeFilesAreReadInParts() {
        val uri = download("long.pdf", "Long voyage.pdf", "application/pdf")
        open(ours(Intent.ACTION_VIEW).setDataAndType(uri, "application/pdf")) { phone, _ ->
            phone.waitFor("document.querySelector('.pdfViewer .textLayer span')", 60)
            assertEquals(800, phone.js("document.querySelectorAll('.pdfViewer .page').length"))
            // an A4 page is taller than it is wide, also in an older web view
            assertEquals(true, phone.js("(r=>r.width>250&&r.height>r.width*1.3)(document.querySelector('.pdfViewer .page').getBoundingClientRect())"))
            phone.picture("2-viewer")
            phone.js("document.querySelectorAll('.pdfViewer .page')[799].scrollIntoView()")
            phone.waitFor("document.querySelectorAll('.pdfViewer .page')[799].querySelector('.textLayer span')", 30)
            // the Android back button goes home, and from there out of the app
            phone.onScreen { it.onBackPressedDispatcher.onBackPressed() }
            phone.waitFor("document.querySelector('.stack > .page:not([hidden]) .quickacts,.home:not([hidden]) .quickacts')")
        }
    }

    @Test
    fun aSharedPictureOpensImageToPdf() {
        // a new name each time, because Android adds a number to one that is taken
        val name = "Notice ${System.currentTimeMillis()}.png"
        val uri = download("picture.png", name, "image/png")
        open(ours(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM, uri)) { phone, _ ->
            phone.waitFor("document.body.innerText.includes('Image to PDF') && document.body.innerText.includes('$name')")
        }
    }

    @Test
    fun closingInTheMiddleOfWorkIsSafe() = repeat(3) {
        open { phone, _ ->
            phone.waitFor("document.querySelector('.home')", 60)
            // a steady stream of requests, so that some are still on their way when the screen closes
            phone.js("setInterval(()=>PaperloomNative.postMessage(JSON.stringify({id:9000000,op:'store-wait',args:{}})),4)")
        }
    }

    @Test
    fun chooseMergeAndShare() {
        val a = download("ledger.pdf", "Tide ledger.pdf", "application/pdf")
        val b = download("report.pdf", "Quay report.pdf", "application/pdf")
        open { phone, _ ->
            phone.waitFor("document.querySelector('.home')", 60)
            phone.picture("1-home")
            // stands in for the system file chooser and hands back two documents
            val chosen = Intent().apply {
                clipData = android.content.ClipData.newRawUri(null, a).apply { addItem(android.content.ClipData.Item(b)) }
            }
            val chooser = IntentFilter(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                addDataType("*/*")
                addDataType("application/pdf")
            }
            val monitor = tests.addMonitor(chooser, ActivityResult(Activity.RESULT_OK, chosen), true)
            phone.js("document.querySelector('.home [data-tool=\"merge\"]').click()")
            phone.waitFor("document.querySelector('.tray')")
            phone.js("document.querySelector('.tray').click()")
            phone.waitFor("document.body.innerText.includes('Quay report.pdf')")
            tests.removeMonitor(monitor)
            phone.picture("3-merge")
            phone.waitFor("document.querySelector('.go:not([disabled])')")
            phone.js("document.querySelector('.go').click()")
            phone.waitFor("document.querySelector('.dcard')", 60)
            phone.picture("4-done")
            assertTrue(phone.js("document.body.innerText") .toString().contains("Downloads/Paperloom"))
            app.contentResolver.query(
                MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                arrayOf(MediaStore.Downloads.RELATIVE_PATH, MediaStore.Downloads.SIZE),
                "${MediaStore.Downloads.DISPLAY_NAME} LIKE ?", arrayOf("Tide ledger-merged%"), null,
            )!!.use {
                assertTrue("the finished file is not in Downloads", it.moveToFirst())
                assertEquals("Download/Paperloom/", it.getString(0))
                assertTrue(it.getLong(1) > 500)
            }
            val sent = tests.addMonitor(IntentFilter(Intent.ACTION_CHOOSER), ActivityResult(0, null), true)
            phone.js("[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='Share').click()")
            tests.waitForMonitorWithTimeout(sent, 3000)
            assertEquals("nothing was shared", 1, sent.hits)
        }
    }

    @Test
    fun darkThemeAndTurningThePhone() = open { phone, s ->
        phone.waitFor("document.querySelector('.home')", 60)
        phone.js("window.paperloom.call('settings',{theme:'dark'})")
        phone.waitFor("document.documentElement.dataset.theme==='dark'")
        phone.picture("5-dark")
        s.onActivity { it.requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE }
        phone.waitFor("innerWidth>innerHeight")
        android.os.SystemClock.sleep(1500)
        phone.onScreen { assertEquals(it.root.width - it.root.paddingLeft - it.root.paddingRight, it.web!!.width) }
        phone.picture("6-landscape")
        phone.js("window.paperloom.call('settings',{theme:'system'})")
        s.onActivity { it.requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED }
    }

    @Test
    fun thePageStaysClearOfTheClockAndTheNavigationBar() = open { phone, _ ->
        phone.waitFor("document.querySelector('.home')", 60)
        phone.onScreen {
            assertTrue("top", it.root.paddingTop > 0)
            assertEquals(it.root.height - it.root.paddingTop - it.root.paddingBottom, it.web!!.height)
        }
    }

    @Test
    fun secretsAreStoredEncrypted() {
        val vault = Vault(app)
        vault.put("test", "tide-table-4417")
        assertEquals("tide-table-4417", vault.get("test"))
        val raw = app.getSharedPreferences("vault", Context.MODE_PRIVATE).getString("test", "")!!
        assertFalse(raw.contains("tide"))
        assertEquals("", vault.get("nothing"))
    }

    @Test
    fun onlyTheInternetPermissionIsAsked() {
        val info = app.packageManager.getPackageInfo(app.packageName, android.content.pm.PackageManager.GET_PERMISSIONS)
        assertNotNull(info.requestedPermissions)
        val asked = info.requestedPermissions!!.filterNot { it.startsWith(app.packageName) }
        assertEquals(listOf(android.Manifest.permission.INTERNET), asked)
    }
}
