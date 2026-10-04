package app.harness.mobile

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/**
 * Voice mode on the phone: the system speech recognizer (live partial results, end of speech
 * detected by itself) and the system text-to-speech, driven by the page through the native channel.
 * Replies: stt-ready, stt-level, stt-partial, stt-final (text may be empty), stt-error; tts-start, tts-end;
 * tts-engines (the installed speech engines, e.g. PocketTTS with a cloned voice); barge-in (the user talked over her).
 */
class VoiceBridge(private val context: Context, private val send: (JSONObject) -> Unit) {
    private var recognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private var ttsEngine = "" // package of the engine `tts` uses; "" = the system's default
    private var ttsReady = false
    private var pendingSpeech: Pair<String, String>? = null
    private var lastLevel = 0L

    val sttAvailable: Boolean get() = SystemRecognizer.find(context) != null

    private fun msg(type: String) = JSONObject().put("type", type)

    private var language = ""
    private var offline = false // the online recognizer failed for lack of network: this turn uses the on-device one
    private var heard = false   // the recognizer already got speech this turn (a retry would lose it)
    private val hints by lazy { biasingWords() }
    private val barge = BargeIn { send(msg("barge-in")) }

    /** While she speaks: the microphone waits for the user to talk over her (see BargeIn). */
    fun bargeStart(margin: Float) {
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return
        barge.start(margin.coerceIn(4f, 30f))
    }

    fun bargeStop() = barge.stop()

    /** Returns false when the microphone permission still has to be asked (the page retries after it). */
    fun listen(language: String, offline: Boolean = false): Boolean {
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return false
        if (!sttAvailable) {
            send(msg("stt-error").put("message", context.getString(R.string.voice_no_recognizer)))
            return true
        }
        barge.stop() // one user of the microphone at a time
        Mic.take("stt")
        this.language = language
        this.offline = offline
        heard = false
        recognizer?.destroy()
        // The system's real recognizer, named explicitly: when LUMNA is the default assistant, the
        // "default" one is LUMNA's own (a relay, see LumnaRecognitionService).
        recognizer = SpeechRecognizer.createSpeechRecognizer(context, SystemRecognizer.find(context)).apply { setRecognitionListener(listener) }
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L)
            .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L)
            // The online model understands names and running speech much better; the on-device one is the
            // fallback when there is no network (see onError).
            .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, offline)
        // Words it should lean towards: her name, the app's, the phone's apps (Android 13+, where the recognizer supports it).
        if (android.os.Build.VERSION.SDK_INT >= 33) intent.putStringArrayListExtra(RecognizerIntent.EXTRA_BIASING_STRINGS, hints)
        recognizer?.startListening(intent)
        return true
    }

    private fun biasingWords(): ArrayList<String> {
        val words = linkedSetOf("Emma", "Oi Emma", "LUMNA", "Lumna", "lanterna", "Yeelight", "lembrete")
        runCatching {
            val pm = context.packageManager
            pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
                .map { it.loadLabel(pm).toString().trim() }
                .filter { it.length in 3..24 }
                .sorted()
                .forEach { if (words.size < 60) words += it }
        }
        return ArrayList(words)
    }

    /** "I'm done": the recognizer finishes with what it heard so far. */
    fun finish() = recognizer?.stopListening()

    fun cancel() {
        barge.stop()
        Mic.release("stt")
        recognizer?.cancel()
        recognizer?.destroy()
        recognizer = null
    }

    private val listener = object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) = send(msg("stt-ready"))
        override fun onBeginningOfSpeech() { heard = true }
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
            if (text.isNotBlank()) {
                heard = true
                send(msg("stt-partial").put("text", text))
            }
        }

        override fun onResults(results: Bundle?) {
            Mic.release("stt")
            send(msg("stt-final").put("text", results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: ""))
        }

        override fun onError(error: Int) {
            val retry = !offline && !heard && error in listOf(SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT, SpeechRecognizer.ERROR_SERVER)
            if (!retry) Mic.release("stt")
            when (error) {
                // Nothing (understandable) was said: an empty result, the page decides what to do.
                SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> send(msg("stt-final").put("text", ""))
                SpeechRecognizer.ERROR_CLIENT -> Unit // after cancel()
                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> send(msg("stt-error").put("message", context.getString(R.string.no_mic_permission)))
                // No network for the online model: once, the on-device one listens instead (before any
                // speech was heard; after it, the words are gone and the page asks again).
                SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT, SpeechRecognizer.ERROR_SERVER ->
                    if (!offline && !heard) android.os.Handler(android.os.Looper.getMainLooper()).post { listen(language, offline = true) }
                    else send(msg("stt-error").put("message", context.getString(R.string.voice_network)))
                else -> send(msg("stt-error").put("message", context.getString(R.string.voice_failed, error)))
            }
        }
    }

    /** The installed speech engines and the system's default, for the voice choice in the settings. */
    fun engines(): JSONObject {
        val probe = TextToSpeech(context) {}
        val list = JSONArray()
        probe.engines.forEach { list.put(JSONObject().put("name", it.name).put("label", it.label)) }
        val default = probe.defaultEngine ?: ""
        probe.shutdown()
        return msg("tts-engines").put("engines", list).put("default", default)
    }

    /** engine: package of the speech engine to use ("" = the system's default). */
    fun speak(id: String, text: String, engine: String = "") {
        if (tts != null && engine != ttsEngine) {
            tts?.shutdown()
            tts = null
            ttsReady = false
        }
        if (tts == null) {
            ttsEngine = engine
            // The engine starts asynchronously; what arrives before it is ready waits in pendingSpeech.
            val ready = TextToSpeech.OnInitListener { status ->
                ttsReady = status == TextToSpeech.SUCCESS
                val waiting = pendingSpeech
                pendingSpeech = null
                if (!ttsReady) {
                    waiting?.let { send(msg("tts-end").put("id", it.first).put("error", true)) }
                    return@OnInitListener
                }
                tts?.language = Locale.forLanguageTag("pt-BR")
                waiting?.let { (i, t) -> say(i, t) }
            }
            tts = if (engine.isBlank()) TextToSpeech(context, ready) else TextToSpeech(context, ready, engine)
            // An assistant speaking: other audio (music) ducks instead of stopping.
            tts?.setAudioAttributes(
                AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build(),
            )
            tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) = send(msg("tts-start").put("id", utteranceId ?: ""))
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
