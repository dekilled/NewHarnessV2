package app.harness.mobile

import android.app.Activity
import android.os.Bundle

/**
 * "Falar com Lumna": the assistant panel in a transparent screen, for shortcuts that can only open
 * an app (e.g. the side key's double press). The app underneath stays visible.
 */
class AssistActivity : Activity() {
    private var panel: AssistPanel? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val p = AssistPanel(this) { finish() }
        panel = p
        setContentView(p.view)
    }

    override fun onResume() {
        super.onResume()
        panel?.shown()
    }

    override fun onPause() {
        panel?.hidden()
        super.onPause()
        // Leaving (home, another app) closes it: it is a quick panel, not a screen to come back to.
        if (!isChangingConfigurations) finish()
    }

    override fun onDestroy() {
        panel?.destroy()
        panel = null
        super.onDestroy()
    }
}
