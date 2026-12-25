package io.github.mayurkharad.paperloom

import android.content.Context
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentAdapter.LayoutResultCallback
import android.print.PrintDocumentAdapter.WriteResultCallback
import android.print.PrintDocumentInfo
import android.print.PrintManager
import kotlin.concurrent.thread

/** Hands a PDF to Android's own print screen, where people choose the printer and the pages. */
object PaperPrinter {
    fun print(activity: MainActivity, files: Files, path: String, name: String) {
        val manager = activity.getSystemService(Context.PRINT_SERVICE) as PrintManager
        manager.print(name, Document(files, path, name), null)
    }

    private class Document(val files: Files, val path: String, val name: String) : PrintDocumentAdapter() {
        override fun onLayout(
            old: PrintAttributes?, new: PrintAttributes, stop: CancellationSignal, done: LayoutResultCallback, extras: Bundle?,
        ) {
            if (stop.isCanceled) return done.onLayoutCancelled()
            val info = PrintDocumentInfo.Builder(name)
                .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                .setPageCount(PrintDocumentInfo.PAGE_COUNT_UNKNOWN)
                .build()
            done.onLayoutFinished(info, old != new)
        }

        override fun onWrite(pages: Array<out PageRange>, to: ParcelFileDescriptor, stop: CancellationSignal, done: WriteResultCallback) {
            thread {
                try {
                    files.stream(path).use { from ->
                        ParcelFileDescriptor.AutoCloseOutputStream(to).use { from.copyTo(it) }
                    }
                    if (stop.isCanceled) done.onWriteCancelled() else done.onWriteFinished(arrayOf(PageRange.ALL_PAGES))
                } catch (_: Exception) {
                    done.onWriteFailed(null)
                }
            }
        }
    }
}
