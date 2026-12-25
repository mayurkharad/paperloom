package io.github.mayurkharad.paperloom

import android.content.res.AssetManager
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.util.Base64
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import org.json.JSONArray
import java.io.ByteArrayInputStream
import java.io.FileInputStream
import java.io.FileNotFoundException
import java.io.InputStream
import java.net.URL
import javax.net.ssl.HttpsURLConnection

/**
 * Answers every request the screens make. They have no network of their own: a page address leads to a file
 * inside the app, a document the person picked, or one of the three servers that hold language packs.
 */
class Web(private val assets: AssetManager, private val files: Files) {
    fun answer(request: WebResourceRequest): WebResourceResponse {
        val url = request.url
        if (url.scheme != "https" || url.host != HOST) return empty(403)
        return try {
            val parts = url.pathSegments
            when (parts.firstOrNull()) {
                "~file" -> document(plain(parts[1]), url.getQueryParameter("r"))
                "~stat" -> json(files.stat(plain(parts[1])).toString())
                "~list" -> json(JSONArray(files.list(plain(parts[1]))).toString())
                "~dir" -> whole(files.stream("${plain(parts[1])}/${parts[2].substringAfterLast('/')}"), "application/octet-stream")
                "~net" -> download(plain(parts[1]))
                else -> asset(url)
            }
        } catch (_: FileNotFoundException) {
            empty(404)
        } catch (_: SecurityException) {
            // the right to read this file has ended
            empty(404)
        } catch (_: Exception) {
            empty(500)
        }
    }

    private fun plain(code: String) = String(Base64.decode(code, Base64.URL_SAFE or Base64.NO_WRAP))

    private fun asset(url: Uri): WebResourceResponse {
        val path = url.path!!.trimStart('/').ifEmpty { "index.html" }
        val type = when (path.substringAfterLast('.')) {
            "html" -> "text/html"
            "js", "mjs" -> "text/javascript"
            "css" -> "text/css"
            "wasm" -> "application/wasm"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "woff2" -> "font/woff2"
            "json" -> "application/json"
            else -> "application/octet-stream"
        }
        // the Android build tools unpack .gz files unless they are called something else
        val file = if (path.endsWith(".gz")) "$path.bin" else path
        return reply(200, "OK", type, assets.open("web/$file"), mapOf("Cache-Control" to "no-cache"))
    }

    /** A whole document, or with "from-to" just that part, so a large PDF opens without reading all of it. */
    private fun document(path: String, range: String?): WebResourceResponse {
        val type = files.typeOf(path)
        val fd = files.read(path)
        val size = fd.statSize
        if (range == null) return reply(
            200, "OK", type, ParcelFileDescriptor.AutoCloseInputStream(fd),
            mapOf("Accept-Ranges" to "bytes", "Content-Length" to "$size"),
        )
        val from = range.substringBefore('-').toLong()
        val to = minOf(range.substringAfter('-').toLongOrNull() ?: (size - 1), size - 1)
        if (from > to) {
            fd.close()
            return empty(416)
        }
        val input = FileInputStream(fd.fileDescriptor)
        input.channel.position(from)
        val bytes = ByteArray((to - from + 1).toInt())
        var got = 0
        fd.use {
            while (got < bytes.size) {
                val n = input.read(bytes, got, bytes.size - got)
                if (n < 0) throw FileNotFoundException(path)
                got += n
            }
        }
        return reply(
            206, "Partial Content", type, ByteArrayInputStream(bytes),
            mapOf("Accept-Ranges" to "bytes", "Content-Range" to "bytes $from-$to/$size", "Content-Length" to "${bytes.size}"),
        )
    }

    private fun download(address: String): WebResourceResponse {
        val url = URL(address)
        if (url.protocol != "https" || url.host !in SERVERS) return empty(403)
        val c = url.openConnection() as HttpsURLConnection
        c.connectTimeout = 15_000
        c.readTimeout = 30_000
        c.instanceFollowRedirects = false
        c.useCaches = false
        return try {
            if (c.responseCode == 200) whole(c.inputStream, "application/octet-stream") else empty(c.responseCode.takeIf { it >= 400 } ?: 502)
        } catch (_: java.io.IOException) {
            c.disconnect()
            empty(504)
        }
    }

    private fun json(s: String) = whole(ByteArrayInputStream(s.toByteArray()), "application/json")

    private fun whole(input: InputStream, type: String) =
        reply(200, "OK", type, input, mapOf("Accept-Ranges" to "bytes"))

    private fun empty(status: Int) =
        reply(status, "Not available", "text/plain", ByteArrayInputStream(ByteArray(0)), emptyMap())

    private fun reply(status: Int, reason: String, type: String, body: InputStream, more: Map<String, String>) =
        WebResourceResponse(
            type, if (type.startsWith("text/") || type.endsWith("json")) "utf-8" else null, status, reason,
            mapOf("X-Content-Type-Options" to "nosniff", "Cache-Control" to "no-store") + more, body,
        )

    companion object {
        /** An address Android reserves for pages inside apps. It never leads to the internet. */
        const val HOST = "appassets.androidplatform.net"
        const val ORIGIN = "https://$HOST"
        private val SERVERS = setOf(
            "cdn.jsdelivr.net",
            "firefox.settings.services.mozilla.com",
            "firefox-settings-attachments.cdn.mozilla.net",
        )
    }
}
