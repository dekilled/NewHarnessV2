package app.harness.mobile

import android.content.Context
import android.os.Bundle
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.view.View
import android.view.WindowManager

/**
 * LUMNA as the phone's digital assistant (Settings → Default apps → Digital assistant app):
 * the assistant gesture opens the panel (AssistPanel) over whatever app is on screen.
 */
class LumnaAssistService : VoiceInteractionService()

class LumnaSessionService : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?): VoiceInteractionSession = LumnaSession(this)
}

class LumnaSession(context: Context) : VoiceInteractionSession(context) {
    private var panel: AssistPanel? = null

    override fun onCreate() {
        super.onCreate()
        // The typed answer box must stay above the keyboard.
        window.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
    }

    override fun onCreateContentView(): View = AssistPanel(context) { hide() }.also { panel = it }.view

    override fun onShow(args: Bundle?, showFlags: Int) {
        super.onShow(args, showFlags)
        panel?.shown()
    }

    override fun onHide() {
        panel?.hidden()
        super.onHide()
    }

    override fun onDestroy() {
        panel?.destroy()
        panel = null
        super.onDestroy()
    }
}
