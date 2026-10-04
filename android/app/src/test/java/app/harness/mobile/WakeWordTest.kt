package app.harness.mobile

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WakeWordTest {
    @Test
    fun wakePhrasesAreHeard() {
        assertTrue(WakeWord.heard(listOf("oi" to 1.0, "ema" to 0.9)))
        assertTrue(WakeWord.heard(listOf("ei" to 0.6, "ema" to 1.0, "[unk]" to 0.4)))
        assertTrue(WakeWord.heard(listOf("o" to 0.9, "oi" to 0.9, "ema" to 0.9)))
    }

    @Test
    fun lookAlikesAndDoubtfulOnesAreIgnored() {
        assertFalse(WakeWord.heard(listOf("o" to 1.0, "tema" to 1.0)))
        assertFalse(WakeWord.heard(listOf("ema" to 1.0)))
        assertFalse(WakeWord.heard(listOf("ema" to 1.0, "oi" to 1.0)))
        assertFalse(WakeWord.heard(listOf("oi" to 0.38, "ema" to 1.0)))
        assertFalse(WakeWord.heard(emptyList()))
    }

    @Test
    fun theMicrophoneHasOneUserAtATime() {
        Mic.take("panel")
        assertTrue(Mic.busy())
        Mic.release("panel")
        assertTrue(Mic.busy()) // a short grace period before the wake word takes it back
        Mic.lastReleased = 0
        assertFalse(Mic.busy())
    }
}
