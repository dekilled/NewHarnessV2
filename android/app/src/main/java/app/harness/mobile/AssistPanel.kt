package app.harness.mobile

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebMessage
import android.webkit.WebMessagePort
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject

/**
 * The assistant panel shown over any app: a transparent WebView with the /assistant page, plus the
 * same native channel as the main screen for voice (VoiceBridge) and phone tools (DeviceTools).
 * Hosted by the assistant session (the system gesture, LumnaSession) and by AssistActivity.
 * Starts the backend when it isn't running and waits for it.
 */
@SuppressLint("SetJavaScriptEnabled")
class AssistPanel(private val context: Context, private val close: () -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private var port: WebMessagePort? = null
    private var loaded = false
    private var ended = false
    private val tools = DeviceTools(context)

    // The screen under the panel (see ScreenCapture): in memory only, cleared when the panel closes.
    @Volatile private var screenText: String? = null
    @Volatile private var screenUrl = ""
    @Volatile private var screenImage = ""
    private val voice = VoiceBridge(context) { m -> main.post { send(m) } }

    private val status = TextView(context).apply {
        setTextColor(Color.WHITE)
        textSize = 15f
        gravity = Gravity.CENTER
        setPadding(48, 36, 48, 36)
        setBackgroundColor(0xE6131226.toInt())
        setOnClickListener { close() }
    }

    private var web = createWeb()

    private fun createWeb(): WebView = WebView(context).apply {
        setBackgroundColor(Color.TRANSPARENT)
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true // same login as the app (shared storage)
        settings.allowFileAccess = false
        settings.mediaPlaybackRequiresUserGesture = false
        settings.userAgentString = "${settings.userAgentString} ${MainActivity.USER_AGENT_TAG} LumnaAssist/1"
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.host == "127.0.0.1") return false
                runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, request.url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                close()
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (Uri.parse(url).let { it.host == "127.0.0.1" && it.port == HarnessService.PORT }) connect(view)
            }

            // The system took the page's process (memory). Unanswered, it closes the whole app, and the backend
            // with it in the middle of her work: the panel gets a new page instead.
            override fun onRenderProcessGone(gone: WebView, detail: RenderProcessGoneDetail): Boolean {
                main.post { rebuild(gone) }
                return true
            }
        }
        webChromeClient = object : WebChromeClient() {
            // Recording in the page (Fish fallback) needs the app's microphone permission, granted in the app.
            override fun onPermissionRequest(request: PermissionRequest) {
                val local = request.origin.host == "127.0.0.1" && request.origin.port == HarnessService.PORT
                if (local && PermissionRequest.RESOURCE_AUDIO_CAPTURE in request.resources &&
                    context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                ) request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else request.deny()
            }
        }
    }

    val view = FrameLayout(context).apply {
        addView(web, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        addView(status, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.BOTTOM))
    }

    private val unobserve = HarnessStatus.observe { state ->
        when (state) {
            HarnessState.Ready -> {
                status.visibility = android.view.View.GONE
                if (!loaded) {
                    loaded = true
                    web.loadUrl("${HarnessService.BASE_URL}assistant")
                }
            }
            is HarnessState.Installing -> showStatus(context.getString(R.string.assist_waking))
            HarnessState.Starting -> showStatus(context.getString(R.string.assist_waking))
            is HarnessState.Failed -> showStatus(context.getString(R.string.assist_failed))
            HarnessState.Idle -> {
                showStatus(context.getString(R.string.assist_waking))
                // The backend isn't running (app closed): start it. Android may refuse from the background.
                runCatching { HarnessService.start(context) }.onFailure { showStatus(context.getString(R.string.assist_open_app)) }
            }
        }
    }

    private fun rebuild(gone: WebView) {
        if (ended || gone !== web) return
        view.removeView(gone)
        gone.destroy()
        port = null
        web = createWeb()
        view.addView(web, 0, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        loaded = HarnessStatus.current == HarnessState.Ready
        if (loaded) web.loadUrl("${HarnessService.BASE_URL}assistant")
    }

    private fun showStatus(text: String) {
        status.text = text
        status.visibility = android.view.View.VISIBLE
    }

    private fun connect(view: WebView) {
        val (pagePort, appPort) = view.createWebMessageChannel()
        appPort.setWebMessageCallback(object : WebMessagePort.WebMessageCallback() {
            override fun onMessage(port: WebMessagePort, message: WebMessage) {
                main.post { handle(message.data ?: "") }
            }
        })
        port?.close()
        port = appPort
        view.postWebMessage(WebMessage(MainActivity.CHANNEL_HELLO, arrayOf(pagePort)), Uri.parse(HarnessService.BASE_URL))
        sendTools() // unasked too: a query the page sent on an older channel may have been lost
        send(JSONObject().put("type", "voice").put("stt", voice.sttAvailable))
    }

    private fun sendTools() = send(JSONObject().put("type", "tools").put("names", JSONArray(DeviceTools.NAMES)))

    private fun send(message: JSONObject) {
        port?.postMessage(WebMessage(message.toString()))
    }

    private fun handle(action: String) {
        when {
            action.startsWith("tool:") -> {
                val call = runCatching { JSONObject(action.removePrefix("tool:")) }.getOrNull() ?: return
                val reply = tools.run(call.optString("name"), call.optJSONObject("args") ?: JSONObject(), call.optBoolean("check"))
                send(JSONObject().put("type", "tool-result").put("id", call.optString("id")).put("ok", reply.ok).put("summary", reply.summary).put("content", reply.content))
            }
            action.startsWith("reminders:") -> Reminders.sync(context, action.removePrefix("reminders:"))
            action.startsWith("tts:") -> {
                val json = runCatching { JSONObject(action.removePrefix("tts:")) }.getOrNull() ?: return
                voice.speak(json.optString("id"), json.optString("text"), json.optString("engine"))
            }
            action == "tools-query" -> sendTools()
            action == "screen-get" -> send(
                JSONObject().put("type", "screen").put("available", screenText != null || screenImage.isNotEmpty())
                    .put("text", screenText ?: "").put("url", screenUrl).put("image", screenImage),
            )
            action == "voice-query" -> send(JSONObject().put("type", "voice").put("stt", voice.sttAvailable))
            action == "stt-start" -> if (!voice.listen(MainActivity.VOICE_LANGUAGE)) {
                // No microphone permission yet: it can only be asked from the app.
                send(JSONObject().put("type", "stt-error").put("message", context.getString(R.string.assist_mic_permission)))
            }
            action == "stt-stop" -> voice.finish()
            action == "stt-cancel" -> voice.cancel()
            action == "tts-stop" -> voice.stopSpeaking()
            action.startsWith("barge-start:") -> voice.bargeStart(action.removePrefix("barge-start:").toFloatOrNull() ?: 12f)
            action == "barge-stop" -> voice.bargeStop()
            action == "tts-engines" -> send(voice.engines())
            action == "bio-query" -> send(JSONObject().put("type", "bio").put("supported", false).put("enrolled", false))
            action == "assist-close" -> close()
            action == "assist-open-app" -> {
                context.startActivity(MainActivity.open(context))
                close()
            }
        }
    }

    fun setScreenText(text: String, url: String) {
        screenText = text
        screenUrl = url
    }

    /** JPEG-compressing takes a moment: off the main thread. */
    fun setScreenshot(bitmap: android.graphics.Bitmap?) {
        val copy = bitmap?.takeIf { !it.isRecycled }?.copy(android.graphics.Bitmap.Config.ARGB_8888, false)
        kotlin.concurrent.thread(name = "screen-jpeg") { screenImage = ScreenCapture.jpegBase64(copy); copy?.recycle() }
    }

    private fun forgetScreen() {
        screenText = null
        screenUrl = ""
        screenImage = ""
    }

    /** The panel came (back) on screen: the page starts a new conversation and listens. */
    fun shown() {
        Mic.take("panel") // "Oi Emma" steps aside while the panel is up
        sendTools()
        send(JSONObject().put("type", "assist-shown"))
    }

    /** Off screen: stop the microphone and the voice. */
    fun hidden() {
        Mic.release("panel")
        forgetScreen()
        voice.cancel()
        voice.stopSpeaking()
        send(JSONObject().put("type", "stt-cancelled"))
    }

    fun destroy() {
        ended = true
        Mic.release("panel")
        unobserve()
        voice.destroy()
        port?.close()
        web.destroy()
    }
}
