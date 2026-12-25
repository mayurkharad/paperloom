package io.github.mayurkharad.paperloom

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import kotlin.concurrent.thread

/** Writes down what the screen's thread is busy with when it stops answering. Android ends a test without saying so. */
object Watch {
    @Volatile
    private var answered = 0L

    init {
        val main = Handler(Looper.getMainLooper())
        thread(isDaemon = true, name = "watch") {
            while (true) {
                val asked = SystemClock.uptimeMillis()
                main.post { answered = asked }
                SystemClock.sleep(1500)
                while (answered < asked) {
                    val where = Looper.getMainLooper().thread.stackTrace.take(40).joinToString("\n") { "  in $it" }
                    Log.w("Paperloom", "stuck for ${SystemClock.uptimeMillis() - asked} ms\n$where")
                    SystemClock.sleep(1000)
                }
            }
        }
    }

    /** Using it once is enough to start it. */
    fun start() = Unit
}
