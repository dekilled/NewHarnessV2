package app.harness.mobile

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Talking over her ("barge-in"): while she speaks, the microphone listens in the call mode (with the
 * phone's echo canceller, so less of her own voice comes back) and only measures the level — nothing
 * is transcribed. A voice clearly louder than what the microphone has been hearing (her echo, the
 * room) for a short while means the user is talking: [onBarge] fires once and the microphone is
 * released, so the recognizer can take it.
 */
class BargeIn(private val onBarge: () -> Unit) {
    @Volatile private var running = false
    private var thread: Thread? = null

    /** margin: how many dB above the learned level counts as the user talking (smaller = more sensitive). */
    @SuppressLint("MissingPermission") // the caller checks RECORD_AUDIO
    fun start(margin: Float) {
        stop()
        running = true
        thread = Thread({ run(margin) }, "barge-in").apply { isDaemon = true; start() }
    }

    fun stop() {
        running = false
        thread?.join(300)
        thread = null
    }

    @SuppressLint("MissingPermission")
    private fun run(margin: Float) {
        Mic.take("barge")
        try {
            capture(margin)
        } finally {
            Mic.release("barge")
        }
    }

    @SuppressLint("MissingPermission")
    private fun capture(margin: Float) {
        val rate = 16000
        val frame = rate * 30 / 1000 // 30 ms
        val size = max(AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT), frame * 4)
        val rec = runCatching {
            AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, size)
        }.getOrNull()
        if (rec == null || rec.state != AudioRecord.STATE_INITIALIZED) {
            rec?.release()
            return
        }
        val aec = if (AcousticEchoCanceler.isAvailable()) runCatching { AcousticEchoCanceler.create(rec.audioSessionId)?.apply { enabled = true } }.getOrNull() else null
        val ns = if (NoiseSuppressor.isAvailable()) runCatching { NoiseSuppressor.create(rec.audioSessionId)?.apply { enabled = true } }.getOrNull() else null
        val detector = BargeDetector(margin)
        val buf = ShortArray(frame)
        try {
            rec.startRecording()
            while (running) {
                val n = rec.read(buf, 0, frame)
                if (n < 0) break
                if (n == 0) continue
                var sum = 0.0
                for (i in 0 until n) sum += buf[i].toDouble() * buf[i]
                val db = 20 * log10(max(sqrt(sum / n), 1.0) / 32768.0).toFloat()
                if (detector.feed(db, 30)) {
                    running = false
                    onBarge()
                }
            }
        } catch (_: Exception) {
            // The microphone went away (another app, the recognizer): nothing to interrupt with.
        } finally {
            runCatching { rec.stop() }
            aec?.release()
            ns?.release()
            rec.release()
        }
    }
}

/**
 * The decision, apart from the microphone (tested on its own). The level it has been hearing is
 * learned quickly at the start (her voice through the speaker, the room) and then follows slowly
 * — up a few dB per second, down a bit slower — so her pauses and louder words don't trigger it,
 * while a voice [margin] dB above it for [holdMs] does.
 */
class BargeDetector(private val margin: Float, private val warmupMs: Int = 700, private val holdMs: Int = 300) {
    private var elapsed = 0
    private var hot = 0
    private var level = -90f

    fun feed(db: Float, ms: Int): Boolean {
        elapsed += ms
        val s = ms / 1000f
        if (elapsed <= warmupMs) {
            level = max(level, db)
            return false
        }
        val loud = db > level + margin && db > ABSOLUTE_MIN
        hot = if (loud) hot + ms else max(0, hot - ms)
        level = if (db > level) min(db, level + RISE_PER_S * s) else max(db, level - FALL_PER_S * s)
        return hot >= holdMs
    }

    companion object {
        const val ABSOLUTE_MIN = -45f // dBFS: quieter than this is never a voice next to the phone
        const val RISE_PER_S = 4f
        const val FALL_PER_S = 2f
    }
}
