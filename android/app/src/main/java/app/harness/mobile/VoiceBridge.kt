package app.harness.mobile

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import org.json.JSONObject
import java.util.Locale

/**
 * Voice mode on the phone: the system speech recognizer (live partial results, end of speech
 * detected by itself) and the system text-to-speech, driven by the page through the native channel.
 * Replies: stt-ready, stt-level, stt-partial, stt-final (text may be empty), stt-error; tts-end.
 */
class VoiceBridge(private val context: Context, private val send: (JSONObject) -> Unit) {
    private var recognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var pendingSpeech: Pair<String, String>? = null
    private var lastLevel = 0L

    val sttAvailable: Boolean get() = SystemRecognizer.find(context) != null

    private fun msg(type: String) = JSONObject().put("type", type)

    /** Returns false when the microphone permission still has to be asked (the page retries after it). */
    fun listen(language: String): Boolean {
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return false
        if (!sttAvailable) {
            send(msg("stt-error").put("message", context.getString(R.string.voice_no_recognizer)))
            return true
        }
        recognizer?.destroy()
        // The system's real recognizer, named explicitly: when LUMNA is the default assistant, the
        // "default" one is LUMNA's own (a relay, see LumnaRecognitionService).
        recognizer = SpeechRecognizer.createSpeechRecognizer(context, SystemRecognizer.find(context)).apply { setRecognitionListener(listener) }
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1200L)
        recognizer?.startListening(intent)
        return true
    }

    /** "I'm done": the recognizer finishes with what it heard so far. */
    fun finish() = recognizer?.stopListening()

    fun cancel() {
        recognizer?.cancel()
        recognizer?.destroy()
        recognizer = null
    }

    private val listener = object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) = send(msg("stt-ready"))
        override fun onBeginningOfSpeech() = Unit
        override fun onRmsChanged(rmsdB: Float) {
            val now = System.currentTimeMillis()
            if (now - lastLevel < 90) return
            lastLevel = now
            // About -2 (silence) to 10 (loud) dB: 0..1 for the page's animation.
            send(msg("stt-level").put("level", ((rmsdB + 2f) / 12f).coerceIn(0f, 1f).toDouble()))
        }
        override fun onBufferReceived(buffer: ByteArray?) = Unit
        override fun onEndOfSpeech() = Unit
        override fun onEvent(eventType: Int, params: Bundle?) = Unit

        override fun onPartialResults(partialResults: Bundle?) {
            val text = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: return
            if (text.isNotBlank()) send(msg("stt-partial").put("text", text))
        }

        override fun onResults(results: Bundle?) {
            send(msg("stt-final").put("text", results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: ""))
        }

        override fun onError(error: Int) {
            when (error) {
                // Nothing (understandable) was said: an empty result, the page decides what to do.
                SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> send(msg("stt-final").put("text", ""))
                SpeechRecognizer.ERROR_CLIENT -> Unit // after cancel()
                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> send(msg("stt-error").put("message", context.getString(R.string.no_mic_permission)))
                SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT, SpeechRecognizer.ERROR_SERVER ->
                    send(msg("stt-error").put("message", context.getString(R.string.voice_network)))
                else -> send(msg("stt-error").put("message", context.getString(R.string.voice_failed, error)))
            }
        }
    }

    fun speak(id: String, text: String) {
        if (tts == null) {
            // The engine starts asynchronously; what arrives before it is ready waits in pendingSpeech.
            tts = TextToSpeech(context) { status ->
                ttsReady = status == TextToSpeech.SUCCESS
                val waiting = pendingSpeech
                pendingSpeech = null
                if (!ttsReady) {
                    waiting?.let { send(msg("tts-end").put("id", it.first).put("error", true)) }
                    return@TextToSpeech
                }
                tts?.language = Locale.forLanguageTag("pt-BR")
                waiting?.let { (i, t) -> say(i, t) }
            }
            tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) = Unit
                override fun onDone(utteranceId: String?) = send(msg("tts-end").put("id", utteranceId ?: ""))
                override fun onStop(utteranceId: String?, interrupted: Boolean) = send(msg("tts-end").put("id", utteranceId ?: ""))
                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) = send(msg("tts-end").put("id", utteranceId ?: "").put("error", true))
            })
        }
        if (ttsReady) say(id, text) else pendingSpeech = id to text
    }

    private fun say(id: String, text: String) {
        tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, id)
    }

    fun stopSpeaking() {
        pendingSpeech = null
        tts?.stop()
    }

    fun destroy() {
        cancel()
        tts?.shutdown()
        tts = null
        ttsReady = false
    }
}
