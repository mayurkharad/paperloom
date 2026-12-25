package android.print;

import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;

/**
 * Writes what a web view shows into a PDF file, without the print dialog.
 * It lives in this package because Android only lets its neighbours create the two callbacks below.
 */
public final class PagePrinter {
    public interface Done {
        void finished(String error);
    }

    private PagePrinter() {}

    public static void write(PrintDocumentAdapter adapter, PrintAttributes how, ParcelFileDescriptor to, Done done) {
        adapter.onStart();
        adapter.onLayout(null, how, new CancellationSignal(), new PrintDocumentAdapter.LayoutResultCallback() {
            @Override
            public void onLayoutFinished(PrintDocumentInfo info, boolean changed) {
                adapter.onWrite(new PageRange[] {PageRange.ALL_PAGES}, to, new CancellationSignal(),
                        new PrintDocumentAdapter.WriteResultCallback() {
                            @Override
                            public void onWriteFinished(PageRange[] pages) {
                                adapter.onFinish();
                                done.finished(pages == null || pages.length == 0 ? "empty" : null);
                            }

                            @Override
                            public void onWriteFailed(CharSequence error) {
                                adapter.onFinish();
                                done.finished(error == null ? "write" : error.toString());
                            }

                            @Override
                            public void onWriteCancelled() {
                                adapter.onFinish();
                                done.finished("cancelled");
                            }
                        });
            }

            @Override
            public void onLayoutFailed(CharSequence error) {
                adapter.onFinish();
                done.finished(error == null ? "layout" : error.toString());
            }
        }, new Bundle());
    }
}
