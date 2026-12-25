package io.github.mayurkharad.paperloom

import androidx.test.core.app.ActivityScenario
import org.junit.AfterClass
import org.junit.BeforeClass
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.Parameterized

/** Every tool, on a real Android system. The checks themselves are in tests/mobile/device.js. */
@RunWith(Parameterized::class)
class ToolsTest(private val check: String) {
    @Test
    fun works() {
        phone.js("window.checks.$check().then(()=>true)", 150)
    }

    companion object {
        private lateinit var scenario: ActivityScenario<MainActivity>
        private lateinit var phone: Phone

        @JvmStatic
        @Parameterized.Parameters(name = "{0}")
        fun checks() = listOf(
            "walls", "organize", "compress", "ocr", "pictures", "webfile", "website", "export", "marks", "seal",
            "protect", "forms", "translate", "bigfile", "stop",
        )

        @JvmStatic
        @BeforeClass
        fun open() {
            scenario = ActivityScenario.launch(MainActivity::class.java)
            phone = Phone(scenario)
            phone.prepare()
        }

        @JvmStatic
        @AfterClass
        fun shut() = scenario.close()
    }
}
