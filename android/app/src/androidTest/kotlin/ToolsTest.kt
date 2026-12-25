package io.github.mayurkharad.paperloom

import androidx.test.core.app.ActivityScenario
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.Parameterized

/** Every tool, on a real Android system. The checks themselves are in tests/mobile/device.js. */
@RunWith(Parameterized::class)
class ToolsTest(private val check: String) {
    init {
        Watch.start()
    }

    // Android's test runner closes every open screen between two tests, so each check opens the app anew
    @Test
    fun works() {
        ActivityScenario.launch(MainActivity::class.java).use {
            val phone = Phone(it)
            phone.watched(check) {
                phone.prepare()
                phone.js("window.checks.$check().then(()=>true)", 150)
            }
        }
    }

    companion object {
        @JvmStatic
        @Parameterized.Parameters(name = "{0}")
        fun checks() = listOf(
            "walls", "organize", "compress", "ocr", "pictures", "webfile", "website", "export", "marks", "seal",
            "protect", "forms", "translate", "bigfile", "stop",
        )
    }
}
