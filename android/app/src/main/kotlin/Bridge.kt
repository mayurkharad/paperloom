package io.github.mayurkharad.paperloom

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import androidx.core.net.toUri
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * Does what a web page cannot: choosing and saving files, sharing, printing. The page asks with
 * {id, op, args} and gets {id, ok, value} back. Only our own page can reach it, see [ORIGINS].
 */
@SuppressLint("RequiresFeature") // MainActivity checks both before it starts
class Bridge(private val activity: MainActivity, page: WebView, private val files: Files) {
    private val main = Handler(Looper.getMainLooper())
    /** One at a time and in order, because a file arrives in pieces. */
    private val writer = Executors.newSingleThreadExecutor()
    private val workers = Executors.newCachedThreadPool()
    private val vault = Vault(activity.applicationContext)
    private val pages = PageMaker(activity, files)
    private var line: JavaScriptReplyProxy? = null
    private var awake = false
    private var closed = false
    private var arrived = listOf<String>()
    private var bringing = 0
    private var target: Files.Target? = null
    private var expected = 0L
    private var written = 0L

    // ---- answers from other screens: the file chooser, the camera, "save as"
    private var waiting: ((ActivityResult) -> Unit)? = null
    private val launcher =
        activity.activityResultRegistry.register("paperloom", activity, ActivityResultContracts.StartActivityForResult()) { r ->
            val w = waiting
            waiting = null
            w?.invoke(r)
        }

    init {
        WebViewCompat.addWebMessageListener(page, "PaperloomNative", ORIGINS) { _, message, origin, isMainFrame, reply ->
            // a last message can still be on its way when the screen closes
            if (!closed && isMainFrame && origin.toString() == Web.ORIGIN) {
                line = reply
                receive(message)
            }
        }
    }

    fun close() {
        if (closed) return
        closed = true
        awake = false
        line = null
        writer.execute { target?.drop() }
        writer.shutdown()
        workers.shutdown()
        pages.close()
    }

    /** The page is loading again, so it cannot listen yet. */
    fun asleep() {
        awake = false
    }

    /** True when the page takes care of the back button. */
    fun back(): Boolean {
        if (awake) event("back")
        return awake
    }

    /** Documents from other apps. They wait here until the page can show them. */
    fun bring(uris: List<Uri>) {
        if (closed || uris.isEmpty()) return
        bringing++
        workers.execute {
            val paths = uris.mapNotNull { runCatching { files.receive(it) }.getOrNull() }
            main.post {
                bringing--
                arrived = arrived + paths
                if (awake) handOver()
            }
        }
    }

    private fun handOver() {
        if (arrived.isNotEmpty()) event("open-files", JSONArray(arrived))
        arrived = emptyList()
    }

    private fun event(name: String, vararg args: Any) {
        line?.postMessage(JSONObject().put("event", name).put("args", JSONArray(args.toList())).toString())
    }

    private fun receive(message: WebMessageCompat) {
        if (message.type == WebMessageCompat.TYPE_ARRAY_BUFFER) {
            val bytes = message.arrayBuffer
            return writer.execute {
                written += bytes.size
                try {
                    if (written <= expected) target?.out?.write(bytes)
                } catch (_: java.io.IOException) {
                    // told to the page when it asks for the finished file
                    written = Long.MIN_VALUE
                }
            }
        }
        val m = JSONObject(message.data ?: return)
        val id = m.getInt("id")
        val args = m.optJSONObject("args") ?: JSONObject()
        fun answer(r: Result<Any?>) = main.post {
            val o = JSONObject().put("id", id).put("ok", r.isSuccess)
            r.onSuccess { o.put("value", if (it == null || it == Unit) JSONObject.NULL else it) }
            r.onFailure {
                val known = it as? Trouble
                o.put("code", known?.code ?: "internal")
                o.put("message", known?.message ?: "Something went wrong. Please try again.")
                if (BuildConfig.DEBUG) android.util.Log.w("Paperloom", m.optString("op"), it)
            }
            line?.postMessage(o.toString())
        }
        fun inOrder(job: () -> Any?) = writer.execute { answer(runCatching(job)) }
        fun aside(job: () -> Any?) = workers.execute { answer(runCatching(job)) }
        try {
            when (m.getString("op")) {
                "ready" -> {
                    awake = true
                    answer(Result.success(JSONObject().put("files", JSONArray(arrived)).put("version", BuildConfig.VERSION_NAME)))
                    arrived = emptyList()
                }
                "pick" -> pick(args.getJSONArray("exts").strings(), args.optBoolean("multi")) { uris ->
                    aside { JSONArray(uris.map(files::receive)) }
                }
                "camera" -> camera { answer(it) }
                "store-begin" -> inOrder {
                    target?.drop()
                    expected = args.getLong("size")
                    written = 0
                    target = files.Target(args.getString("kind"), args.getString("name"), args.optString("folder"))
                    null
                }
                "store-wait" -> inOrder { null }
                "store-end" -> inOrder {
                    val t = target ?: throw Trouble("save", "The file could not be saved.")
                    target = null
                    if (written != expected) {
                        t.drop()
                        throw Trouble("space", "The file could not be saved. Check that your phone has enough free space.")
                    }
                    t.finish()
                }
                "remove" -> inOrder { files.own(args.getString("path")).deleteRecursively().let { null } }
                "forget" -> aside { args.getJSONArray("paths").strings().forEach(files::forget) }
                "secret-set" -> inOrder { vault.put(args.getString("name"), args.getString("value")) }
                "secret-get" -> inOrder { vault.get(args.getString("name")) }
                "html-pdf" -> pages.make(args) { answer(it) }
                "theme" -> answer(runCatching { activity.look(args.getBoolean("dark")) })
                "fullscreen" -> {
                    val on = args.getBoolean("on")
                    answer(runCatching { activity.fullscreen(on) })
                    event("fullscreen", on)
                }
                "share" -> answer(runCatching { share(args.getJSONArray("paths").strings()) })
                "view" -> answer(runCatching { view(args.getString("path")) })
                "open-url" -> answer(runCatching { browse(args.getString("url")) })
                "save-as" -> saveAs(args.getString("path"), args.getString("name")) { answer(it) }
                "print" -> answer(runCatching { PaperPrinter.print(activity, files, args.getString("path"), args.getString("name")) })
                "exit" -> answer(runCatching { activity.moveTaskToBack(true) })
                else -> throw Trouble("unknown", "This is not available on Android.")
            }
        } catch (e: Exception) {
            answer(Result.failure(e))
        }
    }

    private fun JSONArray.strings() = List(length()) { getString(it) }

    // ---- other screens
    private fun ask(intent: Intent, then: (ActivityResult) -> Unit) {
        // only one can be open; an older question is answered as cancelled
        waiting?.invoke(ActivityResult(Activity.RESULT_CANCELED, null))
        waiting = then
        try {
            launcher.launch(intent)
        } catch (_: ActivityNotFoundException) {
            waiting = null
            throw Trouble("missing", "This phone has no app for that.")
        }
    }

    private fun pick(exts: List<String>, multi: Boolean, then: (List<Uri>) -> Unit) {
        val types = exts.map { files.typeOf("x.$it") }.distinct()
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(types.singleOrNull() ?: "*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray())
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multi)
        ask(intent) { r ->
            val several = r.data?.clipData
            then(
                when {
                    r.resultCode != Activity.RESULT_OK -> emptyList()
                    several != null -> List(several.itemCount) { several.getItemAt(it).uri }
                    else -> listOfNotNull(r.data?.data)
                },
            )
        }
    }

    /** The phone's own camera app takes the picture, so Paperloom needs no permission for the camera. */
    private fun camera(done: (Result<Any?>) -> Unit) {
        val photo = files.fresh("Photo.jpg")
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.files", photo)
        val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE)
            .putExtra(MediaStore.EXTRA_OUTPUT, uri)
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        intent.clipData = ClipData.newRawUri(null, uri)
        ask(intent) { r ->
            val ok = r.resultCode == Activity.RESULT_OK && photo.length() > 0
            done(Result.success(if (ok) files.add(photo) else null))
        }
    }

    private fun saveAs(path: String, name: String, done: (Result<Any?>) -> Unit) {
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(files.typeOf(name))
            .putExtra(Intent.EXTRA_TITLE, name)
        ask(intent) { r ->
            val to = r.data?.data
            if (r.resultCode != Activity.RESULT_OK || to == null) return@ask done(Result.success(false))
            workers.execute {
                done(
                    runCatching {
                        activity.contentResolver.openOutputStream(to, "wt")!!.use { out ->
                            files.stream(path).use { it.copyTo(out) }
                        }
                        true
                    },
                )
            }
        }
    }

    private fun share(paths: List<String>) {
        val uris = ArrayList(paths.map(files::forOthers))
        val types = paths.map(files::typeOf).distinct()
        val intent = Intent(if (uris.size == 1) Intent.ACTION_SEND else Intent.ACTION_SEND_MULTIPLE)
            .setType(types.singleOrNull() ?: "*/*")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        if (uris.size == 1) intent.putExtra(Intent.EXTRA_STREAM, uris[0])
        else intent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
        intent.clipData = ClipData.newRawUri(null, uris[0]).apply { uris.drop(1).forEach { addItem(ClipData.Item(it)) } }
        activity.startActivity(Intent.createChooser(intent, activity.getString(R.string.share)))
    }

    private fun view(path: String) = start(
        Intent(Intent.ACTION_VIEW)
            .setDataAndType(files.forOthers(path), files.typeOf(path))
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),
    )

    private fun browse(url: String) {
        val uri = url.toUri()
        if (uri.scheme != "https" && uri.scheme != "mailto") throw Trouble("address", "That link can’t be opened.")
        start(Intent(Intent.ACTION_VIEW, uri))
    }

    private fun start(intent: Intent) = try {
        activity.startActivity(intent)
    } catch (_: ActivityNotFoundException) {
        throw Trouble("missing", "This phone has no app that can open that.")
    }

    private companion object {
        val ORIGINS = setOf(Web.ORIGIN)
    }
}
