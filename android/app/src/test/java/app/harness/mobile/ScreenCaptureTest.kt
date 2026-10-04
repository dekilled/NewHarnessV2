package app.harness.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ScreenCaptureTest {
    @Test fun tidiesLines() {
        assertEquals("Olá mundo\nSegunda linha", ScreenCapture.join(listOf("  Olá   mundo ", "", "Olá mundo", "Segunda\n linha"), 100))
    }

    @Test fun dropsOnlyImmediateRepeats() {
        assertEquals("A\nB\nA", ScreenCapture.join(listOf("A", "A", "B", "A"), 100))
    }

    @Test fun cutsAtTheLimit() {
        val text = ScreenCapture.join(List(50) { "linha número $it com algum texto" }, 200)
        assertTrue(text.length <= 210)
        assertTrue(text.endsWith("…"))
    }

    @Test fun emptyInputGivesEmptyText() {
        assertEquals("", ScreenCapture.join(listOf("", "  "), 100))
    }
}
