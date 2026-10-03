package app.harness.mobile

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.speech.RecognitionService

/** The phone's real speech recognizer (Google, Samsung…), never LUMNA's own relay. */
object SystemRecognizer {
    private val PREFERRED = listOf("com.google.android.googlequicksearchbox", "com.google.android.tts", "com.samsung.android.bixby.agent")

    fun find(context: Context): ComponentName? {
        val services = context.packageManager.queryIntentServices(Intent(RecognitionService.SERVICE_INTERFACE), 0)
            .map { it.serviceInfo }
            .filter { it.packageName != context.packageName }
        val best = services.minByOrNull { PREFERRED.indexOf(it.packageName).let { i -> if (i < 0) PREFERRED.size else i } } ?: return null
        return ComponentName(best.packageName, best.name)
    }
}
