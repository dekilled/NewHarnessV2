package app.harness.mobile

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BargeDetectorTest {
    /** Feeds [ms] of a constant level in 30 ms frames; true when it fired. */
    private fun BargeDetector.hear(db: Float, ms: Int): Boolean {
        var fired = false
        repeat(ms / 30) { if (feed(db, 30)) fired = true }
        return fired
    }

    @Test
    fun herOwnVoiceAtASteadyLevelDoesNotTrigger() {
        val d = BargeDetector(margin = 12f)
        assertFalse(d.hear(-30f, 5000))
    }

    @Test
    fun herPausesAndLouderWordsDoNotTrigger() {
        val d = BargeDetector(margin = 12f)
        assertFalse(d.hear(-30f, 1000))
        repeat(5) {
            assertFalse(d.hear(-55f, 600)) // a pause between sentences
            assertFalse(d.hear(-24f, 400)) // an emphatic word
            assertFalse(d.hear(-30f, 1000))
        }
    }

    @Test
    fun theUserTalkingOverHerTriggers() {
        val d = BargeDetector(margin = 12f)
        assertFalse(d.hear(-34f, 2000))
        assertTrue(d.hear(-16f, 600))
    }

    @Test
    fun aShortNoiseDoesNotTrigger() {
        val d = BargeDetector(margin = 12f)
        assertFalse(d.hear(-34f, 2000))
        assertFalse(d.hear(-12f, 150)) // a cough, a door
        assertFalse(d.hear(-34f, 2000))
    }

    @Test
    fun aQuietRoomNeedsARealVoice() {
        val d = BargeDetector(margin = 12f)
        assertFalse(d.hear(-80f, 1000))
        assertFalse(d.hear(-60f, 1000)) // louder than silence, but far from a voice
        assertTrue(d.hear(-30f, 600))
    }
}
