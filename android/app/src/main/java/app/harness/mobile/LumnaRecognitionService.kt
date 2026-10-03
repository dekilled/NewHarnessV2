package app.harness.mobile

import android.content.Intent
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognitionService
import android.speech.SpeechRecognizer

/**
 * An assistant must declare a speech recognizer, and Android may make it the system default while
 * LUMNA is the assistant. So this one just relays to the phone's real recognizer: dictation in other
 * apps keeps working exactly as before.
 */
class LumnaRecognitionService : RecognitionService() {
    private var inner: SpeechRecognizer? = null

    override fun onStartListening(intent: Intent?, listener: Callback) {
        val target = SystemRecognizer.find(this) ?: return runCatching { listener.error(SpeechRecognizer.ERROR_CLIENT) }.let {}
        inner?.destroy()
        inner = SpeechRecognizer.createSpeechRecognizer(this, target).apply {
            setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) = relay { listener.readyForSpeech(params) }
                override fun onBeginningOfSpeech() = relay { listener.beginningOfSpeech() }
                override fun onRmsChanged(rmsdB: Float) = relay { listener.rmsChanged(rmsdB) }
                override fun onBufferReceived(buffer: ByteArray?) = relay { listener.bufferReceived(buffer) }
                override fun onEndOfSpeech() = relay { listener.endOfSpeech() }
                override fun onError(error: Int) = relay { listener.error(error) }
                override fun onResults(results: Bundle?) = relay { listener.results(results) }
                override fun onPartialResults(partialResults: Bundle?) = relay { listener.partialResults(partialResults) }
                override fun onEvent(eventType: Int, params: Bundle?) = Unit
            })
            startListening(intent ?: Intent())
        }
    }

    override fun onStopListening(listener: Callback?) {
        inner?.stopListening()
    }

    override fun onCancel(listener: Callback?) {
        inner?.cancel()
    }

    override fun onDestroy() {
        inner?.destroy()
        inner = null
        super.onDestroy()
    }

    // The caller may be gone (RemoteException): nothing to do then.
    private fun relay(block: () -> Unit) {
        runCatching(block)
    }
}
