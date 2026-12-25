package io.github.mayurkharad.paperloom

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import androidx.core.content.edit
import androidx.core.net.toUri
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileNotFoundException
import java.io.InputStream
import java.io.OutputStream
import java.security.SecureRandom

/** A problem worth telling the person about, in words the screens can show. */
class Trouble(val code: String, message: String) : Exception(message)

/**
 * Gives documents short made-up paths, so the web part never sees or guesses a real location.
 *
 *   /docs/<key>/<name>  a document the person picked, or a file Paperloom made
 *   /data/...           Paperloom's private folder: settings, language packs
 */
class Files(private val app: Context) {
    private class Entry(val uri: Uri, val name: String)

    private val saved = app.getSharedPreferences("documents", Context.MODE_PRIVATE)
    private val known = HashMap<String, Entry>()
    private val data = File(app.filesDir, "data").apply { mkdirs() }.canonicalFile
    val work: File = File(app.cacheDir, "work").apply {
        // leftovers from last time
        deleteRecursively()
        mkdirs()
    }

    // ---- names and types
    fun typeOf(name: String): String =
        MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
            ?: when (name.substringAfterLast('.', "").lowercase()) {
                "md" -> "text/markdown"
                "p12", "pfx" -> "application/x-pkcs12"
                else -> "application/octet-stream"
            }

    private fun clean(name: String) =
        name.replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]"), "-").trim().trimStart('.').take(150).ifEmpty { "Document" }

    private fun nameOf(uri: Uri): String {
        var name = ""
        try {
            app.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                if (it.moveToFirst()) name = it.getString(0) ?: ""
            }
        } catch (_: Exception) {
            // some apps share files without a name
        }
        if (name.isEmpty()) name = uri.lastPathSegment?.substringAfterLast('/') ?: ""
        if (!name.contains('.')) {
            val ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(app.contentResolver.getType(uri))
            if (ext != null) name = "${name.ifEmpty { "Document" }}.$ext"
        }
        return clean(name)
    }

    // ---- documents
    @Synchronized
    fun add(uri: Uri, name: String = nameOf(uri), keep: Boolean = false): String {
        val key = ByteArray(9).also(SecureRandom()::nextBytes).joinToString("") { "%02x".format(it) }
        known[key] = Entry(uri, name)
        if (keep) {
            val o = JSONObject().put("uri", uri.toString()).put("name", name).put("at", System.currentTimeMillis())
            saved.edit { putString(key, o.toString()) }
            tidy()
        }
        return "/docs/$key/$name"
    }

    /** Remember the last hundred. Android limits how many files an app may hold on to. */
    private fun tidy() {
        val all = saved.all.mapValues { JSONObject(it.value as String).optLong("at") }
        all.entries.sortedByDescending { it.value }.drop(100).forEach { forget("/docs/${it.key}/") }
    }

    fun add(file: File): String = add(Uri.fromFile(file), clean(file.name))

    /** A document from another app. Online ones are fetched first, because the engine has to jump around in them. */
    fun receive(uri: Uri): String {
        if (uri.scheme != "content" || uri.authority == "${app.packageName}.files")
            throw Trouble("missing", "This file can’t be opened.")
        val name = nameOf(uri)
        val direct = try {
            app.contentResolver.openFileDescriptor(uri, "r")?.use { it.statSize >= 0 && canSeek(it) } ?: false
        } catch (_: Exception) {
            false
        }
        if (direct) {
            val keep = try {
                app.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
                true
            } catch (_: SecurityException) {
                false
            }
            return add(uri, name, keep)
        }
        val copy = fresh(name)
        try {
            app.contentResolver.openInputStream(uri)!!.use { from -> copy.outputStream().use { from.copyTo(it) } }
        } catch (_: Exception) {
            throw Trouble("missing", "“$name” could not be read. If it is stored online, check your connection.")
        }
        return add(copy)
    }

    private fun canSeek(fd: ParcelFileDescriptor) = try {
        FileInputStream(fd.fileDescriptor).channel.position(0)
        true
    } catch (_: Exception) {
        false
    }

    @Synchronized
    private fun entry(path: String): Entry {
        val key = path.split('/').getOrElse(2) { "" }
        known[key]?.let { return it }
        val json = saved.getString(key, null) ?: throw FileNotFoundException(path)
        return JSONObject(json).let { Entry(it.getString("uri").toUri(), it.getString("name")) }.also { known[key] = it }
    }

    /** The recent list was cleared: let go of the right to read those files. */
    @Synchronized
    fun forget(path: String) {
        val key = path.split('/').getOrElse(2) { "" }
        val e = try { entry(path) } catch (_: FileNotFoundException) { return }
        saved.edit { remove(key) }
        try {
            app.contentResolver.releasePersistableUriPermission(e.uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } catch (_: SecurityException) {
            // it was never kept
        }
    }

    /** A private file. Paths that try to climb out of the folder are refused. */
    fun own(path: String): File {
        val f = File(data, path.removePrefix("/data").trimStart('/')).canonicalFile
        if (f != data && !f.path.startsWith(data.path + File.separator)) throw FileNotFoundException(path)
        return f
    }

    private fun local(path: String): File? = when {
        path == "/data" || path.startsWith("/data/") -> own(path)
        path.startsWith("/docs/") -> entry(path).uri.takeIf { it.scheme == "file" }?.path?.let(::File)
        else -> throw FileNotFoundException(path)
    }

    fun read(path: String): ParcelFileDescriptor =
        local(path)?.let { ParcelFileDescriptor.open(it, ParcelFileDescriptor.MODE_READ_ONLY) }
            ?: app.contentResolver.openFileDescriptor(entry(path).uri, "r")
            ?: throw FileNotFoundException(path)

    fun stream(path: String): InputStream = ParcelFileDescriptor.AutoCloseInputStream(read(path))

    fun stat(path: String): JSONObject = try {
        val f = local(path)
        if (f != null) {
            if (!f.exists()) throw FileNotFoundException(path)
            JSONObject().put("size", if (f.isDirectory) 0 else f.length()).put("at", f.lastModified()).put("dir", f.isDirectory)
        } else {
            read(path).use { JSONObject().put("size", it.statSize).put("at", 0).put("dir", false) }
        }
    } catch (_: Exception) {
        JSONObject().put("size", -1).put("at", 0)
    }

    fun list(path: String): List<String> = own(path).list()?.sorted() ?: emptyList()

    /** An address other apps may read, for sharing, viewing and printing. */
    fun forOthers(path: String): Uri {
        val f = local(path) ?: return entry(path).uri
        if (!f.canonicalPath.startsWith(work.canonicalPath)) throw FileNotFoundException(path)
        return FileProvider.getUriForFile(app, "${app.packageName}.files", f)
    }

    fun title(path: String) = entry(path).name

    fun fresh(name: String): File {
        val dir = File(work, System.nanoTime().toString(36)).apply { mkdirs() }
        return File(dir, clean(name))
    }

    // ---- saving
    /** Somewhere to write one file. Nobody sees it until [finish], and [drop] leaves nothing behind. */
    inner class Target(kind: String, private val path: String, folder: String) {
        private var item: Uri? = null
        private var part: File? = null
        private var place = ""
        val out: OutputStream

        init {
            when (kind) {
                "download" -> {
                    val sub = folder.split('/').filter { it.isNotBlank() && it != ".." && it != "." }.map { s -> clean(s) }
                    place = (listOf("Paperloom") + sub).joinToString("/")
                    val name = clean(path)
                    val row = ContentValues().apply {
                        put(MediaStore.Downloads.DISPLAY_NAME, name)
                        put(MediaStore.Downloads.MIME_TYPE, typeOf(name))
                        put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/$place")
                        put(MediaStore.Downloads.IS_PENDING, 1)
                    }
                    item = app.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, row)
                        ?: throw Trouble("save", "The file could not be saved to Downloads.")
                    out = app.contentResolver.openOutputStream(item!!, "w")!!
                }
                "data" -> {
                    val to = own(path)
                    to.parentFile!!.mkdirs()
                    part = File(to.parentFile, "${to.name}.part")
                    out = part!!.outputStream()
                }
                else -> {
                    part = fresh(path)
                    out = part!!.outputStream()
                }
            }
        }

        private val isData = kind == "data"

        fun finish(): JSONObject {
            out.close()
            val size: Long
            val made: String
            if (item != null) {
                app.contentResolver.update(item!!, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
                size = app.contentResolver.openFileDescriptor(item!!, "r")!!.use { it.statSize }
                // Android adds a number when the name is taken, so ask what it became
                made = add(item!!, nameOf(item!!), keep = true)
            } else if (isData) {
                val to = own(path)
                if (!part!!.renameTo(to)) throw Trouble("save", "Paperloom could not save its settings.")
                size = to.length()
                made = path
            } else {
                size = part!!.length()
                made = add(part!!)
            }
            return JSONObject().put("path", made).put("size", size).put("place", "Downloads/$place")
        }

        fun drop() {
            try { out.close() } catch (_: Exception) {}
            item?.let { app.contentResolver.delete(it, null, null) }
            part?.delete()
        }
    }
}
