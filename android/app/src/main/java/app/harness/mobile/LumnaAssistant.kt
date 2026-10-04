package app.harness.mobile

import android.app.assist.AssistContent
import android.app.assist.AssistStructure
import android.content.Context
import android.graphics.Bitmap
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
class LumnaAssistService : VoiceInteractionService() {
    // The running service (when LUMNA is the default assistant): "Oi Emma" opens the panel through it.
    override fun onReady() {
        super.onReady()
        instance = this
    }

    override fun onShutdown() {
        if (instance === this) instance = null
        super.onShutdown()
    }

    companion object {
        @Volatile var instance: LumnaAssistService? = null
    }
}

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

    // The text and the screenshot of what was on screen when the panel opened (delivered by the system
    // only if the user allows it for the assistant); the panel keeps them while it is open, for the 👁.
    @Suppress("OVERRIDE_DEPRECATION", "DEPRECATION")
    override fun onHandleAssist(data: Bundle?, structure: AssistStructure?, content: AssistContent?) {
        panel?.setScreenText(ScreenCapture.text(structure), content?.webUri?.toString() ?: "")
    }

    override fun onHandleScreenshot(screenshot: Bitmap?) {
        panel?.setScreenshot(screenshot)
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
