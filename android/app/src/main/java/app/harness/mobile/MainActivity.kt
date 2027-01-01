package app.harness.mobile

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.app.KeyguardManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.RenderProcessGoneDetail
import android.webkit.URLUtil
import android.webkit.WebChromeClient
import android.webkit.WebMessage
import android.webkit.WebMessagePort
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject

class MainActivity : Activity() {
    private lateinit var root: FrameLayout
    private lateinit var web: WebView
    private lateinit var statusPanel: ScrollView
    private lateinit var statusText: TextView
    private lateinit var progress: ProgressBar
    private lateinit var retry: Button
    private lateinit var logsButton: Button
    private var unobserve: (() -> Unit)? = null
    private var loaded = false
    private var nativePort: WebMessagePort? = null
    private var splash: WebView? = null
    private var splashReady = false
    private var splashCommand: String? = null
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingMic: PermissionRequest? = null
    private var pendingDownload: String? = null
    private var pendingPhoto: Pair<java.io.File, Uri>? = null
    private val biometric by lazy { BiometricLogin(this) }
    private val deviceTools by lazy { DeviceTools(this) }
    private val updates: (JSONObject) -> Unit = { sendToPage(it) }
    private val wakeNews: (JSONObject) -> Unit = { m -> runOnUiThread { sendToPage(m) } }
    private var voiceBridge: VoiceBridge? = null
    // Speech/TTS callbacks may come from other threads; the channel is used from the UI thread.
    private fun voice() = voiceBridge ?: VoiceBridge(this) { m -> runOnUiThread { sendToPage(m) } }.also { voiceBridge = it }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        AppUpdater.listener = updates
        buildViews()
        drawBehindSystemBars()
        getSharedPreferences(UI_PREFS, MODE_PRIVATE).getString(UI_BG, null)?.let { applyBackground(it, save = false) }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        }
        HarnessService.start(this)
        unobserve = HarnessStatus.observe(::render)
        handleWakeSetup(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleWakeSetup(intent)
    }

    /** The quick settings "Oi Emma" switch, the first time: asks for the microphone and/or downloads the voice model here. */
    private fun handleWakeSetup(intent: Intent?) {
        if (intent?.action != ACTION_WAKE_SETUP) return
        intent.action = null
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) WakeWord.turnOn(this)
        else requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQUEST_WAKE)
        if (!WakeWord.modelReady(this)) Toast.makeText(this, R.string.wake_tile_setup, Toast.LENGTH_LONG).show()
    }

    // The WebView must follow the activity's lifecycle; otherwise, after locking the screen or
    // switching apps, it may come back blank until the next touch forces a redraw.
    override fun onPause() {
        // Leaving the app stops listening (the page's voice mode goes idle); speech already playing goes on.
        if (voiceBridge != null) {
            voiceBridge?.cancel()
            sendToPage(JSONObject().put("type", "stt-cancelled"))
        }
        web.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        redraw()
        // Back from the battery dialog or the system settings: the page shows the new state.
        sendToPage(KeepAlive.status(this))
        // "Oi Emma" comes back after a restart (Android doesn't let it start from the background), and
        // the page learns whether LUMNA became the assistant meanwhile.
        WakeWord.listener = wakeNews
        WakeWord.resume(this)
        sendToPage(WakeWord.status(this))
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) redraw()
    }

    private fun redraw() {
        if (web.visibility != View.VISIBLE) return
        web.invalidate()
        web.postDelayed({ web.invalidate() }, 150) // again once the surface is back
    }

    override fun onDestroy() {
        if (AppUpdater.listener === updates) AppUpdater.listener = null
        if (WakeWord.listener === wakeNews) WakeWord.listener = null
        voiceBridge?.destroy()
        unobserve?.invoke()
        super.onDestroy()
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQUEST_UNLOCK) {
            if (resultCode == RESULT_OK) resetPassword()
            return
        }
        if (requestCode == REQUEST_SAVE) return saveDownload(data?.data.takeIf { resultCode == RESULT_OK })
        if (requestCode == REQUEST_CAMERA) {
            val photo = pendingPhoto
            pendingPhoto = null
            val ok = resultCode == RESULT_OK && photo != null && photo.first.length() > 0
            fileCallback?.onReceiveValue(if (ok) arrayOf(photo!!.second) else null)
            fileCallback = null
            return
        }
        if (requestCode != REQUEST_FILE) return super.onActivityResult(requestCode, resultCode, data)
        // Always answer the page, also on cancel: otherwise the input stops opening pickers.
        val uris = WebChromeClient.FileChooserParams.parseResult(resultCode, data)
            ?: data?.clipData?.takeIf { resultCode == RESULT_OK }?.let { clip -> Array(clip.itemCount) { clip.getItemAt(it).uri } }
        fileCallback?.onReceiveValue(uris)
        fileCallback = null
    }

    // Downloads (files, folders as .zip, attachments) come from short-lived /api/dl/ links of the local
    // backend. The user picks where to save with the system picker: no storage permission needed.
    private fun startDownload(url: String, contentDisposition: String?, mimeType: String?) {
        val uri = Uri.parse(url)
        if (uri.host != "127.0.0.1" || uri.port != HarnessService.PORT || uri.path?.startsWith("/api/dl/") != true) return
        pendingDownload = url
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mimeType?.takeIf { it.isNotBlank() } ?: "application/octet-stream")
            .putExtra(Intent.EXTRA_TITLE, URLUtil.guessFileName(url, contentDisposition, mimeType))
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(intent, REQUEST_SAVE)
        } catch (e: ActivityNotFoundException) {
            pendingDownload = null
            Toast.makeText(this, R.string.no_file_picker, Toast.LENGTH_SHORT).show()
        }
    }

    private fun saveDownload(target: Uri?) {
        val url = pendingDownload ?: return
        pendingDownload = null
        if (target == null) return
        Thread {
            val ok = runCatching {
                val conn = java.net.URL(url).openConnection() as java.net.HttpURLConnection
                try {
                    if (conn.responseCode != 200) error("HTTP ${conn.responseCode}")
                    conn.inputStream.use { input -> contentResolver.openOutputStream(target)!!.use { input.copyTo(it) } }
                } finally {
                    conn.disconnect()
                }
            }.onFailure { RuntimeLayout(this).appendWebLog("download falhou: $it") }.isSuccess
            runOnUiThread { Toast.makeText(this, if (ok) R.string.download_done else R.string.download_failed, Toast.LENGTH_SHORT).show() }
        }.start()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        if (requestCode == REQUEST_WAKE) {
            if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) WakeWord.turnOn(this)
            else sendToPage(WakeWord.status(this).put("error", getString(R.string.no_mic_permission)))
            return
        }
        if (requestCode == REQUEST_VOICE) {
            if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) voice().listen(VOICE_LANGUAGE)
            else sendToPage(JSONObject().put("type", "stt-error").put("message", getString(R.string.no_mic_permission)))
            return
        }
        if (requestCode != REQUEST_MIC) return super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        val request = pendingMic ?: return
        pendingMic = null
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
            request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
        } else {
            request.deny()
            Toast.makeText(this, R.string.no_mic_permission, Toast.LENGTH_LONG).show()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (web.visibility == View.VISIBLE && web.canGoBack()) web.goBack() else @Suppress("DEPRECATION") super.onBackPressed()
    }

    private fun render(state: HarnessState) {
        if (splash != null) return renderSplash(state)
        when (state) {
            is HarnessState.Ready -> {
                statusPanel.visibility = View.GONE
                web.visibility = View.VISIBLE
                if (!loaded) {
                    loaded = true
                    web.loadUrl(HarnessService.BASE_URL)
                }
                showCredentialsOnce()
            }
            is HarnessState.Installing -> status(getString(R.string.installing, state.percent), indeterminate = false, value = state.percent)
            HarnessState.Starting -> status(getString(R.string.starting))
            HarnessState.Idle -> status(getString(R.string.idle))
            is HarnessState.Failed -> {
                loaded = false
                status(getString(R.string.failed, state.message), busy = false)
                retry.visibility = View.VISIBLE
                logsButton.visibility = View.VISIBLE
            }
        }
    }

    // ---- LUMNA startup screen (assets/splash): shown on launch until the app page has loaded ----
    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    private fun createSplash(): WebView = WebView(this).apply {
        setBackgroundColor(Color.parseColor(SPLASH_BG))
        settings.javaScriptEnabled = true
        settings.allowFileAccess = false // android_asset is still readable; nothing else on disk is
        settings.mediaPlaybackRequiresUserGesture = true
        isVerticalScrollBarEnabled = false
        isHorizontalScrollBarEnabled = false
        // The page only ever calls splashDone(); it is our own bundled file, never remote content.
        addJavascriptInterface(object {
            @JavascriptInterface
            fun splashDone() = runOnUiThread { removeSplash() }
        }, "LumnaNative")
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
            override fun onPageFinished(view: WebView, url: String) {
                splashReady = true
                splashCommand?.let { view.evaluateJavascript(it, null) }
            }

            // Unanswered, the loss of the page's process closes the whole app.
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                removeSplash()
                return true
            }
        }
        loadUrl("file:///android_asset/splash/index.html")
    }

    private fun splashJs(js: String) {
        splashCommand = js
        if (splashReady) splash?.evaluateJavascript(js, null)
    }

    private fun renderSplash(state: HarnessState) {
        when (state) {
            is HarnessState.Installing -> splashJs("lumna.status('Instalando Ubuntu…');lumna.progress(${state.percent / 100.0})")
            HarnessState.Starting, HarnessState.Idle -> splashJs("lumna.progress(null);lumna.status('Iniciando backend…')")
            HarnessState.Ready -> {
                splashJs("lumna.progress(null);lumna.status('Conectando serviços…')")
                // The app page loads underneath; the splash leaves once it has finished (or after 20 s).
                statusPanel.visibility = View.GONE
                web.visibility = View.VISIBLE
                if (!loaded) {
                    loaded = true
                    web.loadUrl(HarnessService.BASE_URL)
                }
                root.postDelayed({ finishSplash() }, 20_000)
            }
            is HarnessState.Failed -> { removeSplash(); render(state) }
        }
    }

    /** The app page is ready: play the splash exit (it waits for its intro to complete). */
    private fun finishSplash() {
        if (splash == null) return
        splashCommand = "lumna.done()"
        if (splashReady) splash?.evaluateJavascript("lumna.done()", null) else removeSplash()
    }

    private fun removeSplash() {
        val view = splash ?: return
        splash = null
        view.animate().alpha(0f).setDuration(220).withEndAction {
            root.removeView(view)
            view.destroy()
        }.start()
        render(HarnessStatus.current)
    }

    private fun status(text: String, indeterminate: Boolean = true, value: Int = 0, busy: Boolean = true) {
        web.visibility = View.GONE
        statusPanel.visibility = View.VISIBLE
        retry.visibility = View.GONE
        logsButton.visibility = View.GONE
        statusText.text = text
        progress.visibility = if (busy) View.VISIBLE else View.GONE
        progress.isIndeterminate = indeterminate
        progress.progress = value
    }

    // ---- Forgot password: only the phone's owner (screen lock) can reset it; data is kept ----
    private fun confirmPasswordReset() {
        AlertDialog.Builder(this)
            .setTitle(R.string.reset_title)
            .setMessage(R.string.reset_message)
            .setNegativeButton(android.R.string.cancel, null)
            .setPositiveButton(R.string.reset_confirm) { _, _ ->
                val keyguard = getSystemService(KeyguardManager::class.java)
                if (keyguard.isDeviceSecure) {
                    @Suppress("DEPRECATION")
                    val intent = keyguard.createConfirmDeviceCredentialIntent(getString(R.string.reset_title), getString(R.string.reset_lock_prompt))
                    @Suppress("DEPRECATION")
                    if (intent != null) startActivityForResult(intent, REQUEST_UNLOCK) else resetPassword()
                } else {
                    resetPassword()
                }
            }
            .show()
    }

    private fun resetPassword() {
        Credentials(this).resetPassword()
        biometric.clear()
        loaded = false
        HarnessService.start(this, HarnessService.ACTION_RESTART)
        Toast.makeText(this, R.string.reset_started, Toast.LENGTH_LONG).show()
    }

    private fun showCredentialsOnce() {
        val creds = Credentials(this)
        if (!creds.passwordShown) {
            creds.passwordShown = true
            showCredentials()
        }
    }

    private fun showCredentials() {
        val creds = Credentials(this)
        if (creds.passwordChanged) {
            AlertDialog.Builder(this).setTitle(R.string.login_title)
                .setMessage(getString(R.string.login_message_changed, creds.adminEmail))
                .setPositiveButton(android.R.string.ok, null).show()
            return
        }
        AlertDialog.Builder(this)
            .setTitle(R.string.login_title)
            .setMessage(getString(R.string.login_message, creds.adminEmail, creds.adminPassword))
            .setPositiveButton(R.string.copy_password) { _, _ ->
                getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("senha", creds.adminPassword))
                Toast.makeText(this, R.string.copied, Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton(android.R.string.ok, null)
            .show()
    }

    private fun showLogs() {
        val text = TextView(this).apply {
            val layout = RuntimeLayout(this@MainActivity)
            text = "${layout.logTail(150)}\n\n==== Erros da interface ====\n${layout.webLogTail(50)}"
            setTextIsSelectable(true)
            typeface = android.graphics.Typeface.MONOSPACE
            textSize = 11f
            setPadding(32, 16, 32, 16)
        }
        AlertDialog.Builder(this).setTitle(R.string.logs).setView(ScrollView(this).apply { addView(text) })
            .setPositiveButton(android.R.string.ok, null).show()
    }

    /**
     * Actions of the Harness page's app menu (the web header shows it only inside this app, which
     * announces itself in the user agent). After each load of the Harness page, a message channel
     * is handed to its top frame only (targetOrigin = the backend); the page sends action names
     * through it. Apps shown in the preview iframe never get the port, and nothing navigates.
     */
    private fun connectNativeChannel(view: WebView) {
        val (pagePort, appPort) = view.createWebMessageChannel()
        appPort.setWebMessageCallback(object : WebMessagePort.WebMessageCallback() {
            override fun onMessage(port: WebMessagePort, message: WebMessage) {
                runOnUiThread { runNativeAction(message.data ?: "") }
            }
        })
        nativePort?.close()
        nativePort = appPort
        view.postWebMessage(WebMessage(CHANNEL_HELLO, arrayOf(pagePort)), Uri.parse(HarnessService.BASE_URL))
        // Unasked too: a query the page sent on an older channel may have been lost.
        sendToPage(JSONObject().put("type", "voice").put("stt", SystemRecognizer.find(this) != null))
        sendToPage(JSONObject().put("type", "tools").put("names", org.json.JSONArray(DeviceTools.NAMES)))
    }

    private fun runNativeAction(action: String) {
        if (action.startsWith("bg:")) return applyBackground(action.removePrefix("bg:"), save = true)
        if (action.startsWith("bio-offer:")) return offerBiometric(action.removePrefix("bio-offer:"))
        if (action.startsWith("bio-enroll:")) return enrollBiometric(action.removePrefix("bio-enroll:"))
        if (action.startsWith("tool:")) return runDeviceTool(action.removePrefix("tool:"))
        if (action.startsWith("reminders:")) return Reminders.sync(this, action.removePrefix("reminders:"))
        if (action.startsWith("update-install:")) {
            val file = runCatching { JSONObject(action.removePrefix("update-install:")).optString("file") }.getOrDefault("")
            return AppUpdater.install(this, file)
        }
        if (action.startsWith("tts:")) {
            val json = runCatching { JSONObject(action.removePrefix("tts:")) }.getOrNull() ?: return
            return voice().speak(json.optString("id"), json.optString("text"), json.optString("engine"))
        }
        if (action.startsWith("barge-start:")) return voice().bargeStart(action.removePrefix("barge-start:").toFloatOrNull() ?: 12f)
        if (action == "password-changed") {
            Credentials(this).passwordChanged = true
            biometric.clear()
            return sendBiometricStatus()
        }
        when (action) {
            "bio-query" -> sendBiometricStatus()
            "voice-query" -> sendToPage(JSONObject().put("type", "voice").put("stt", voice().sttAvailable))
            "stt-start" -> if (!voice().listen(VOICE_LANGUAGE)) requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQUEST_VOICE)
            "stt-stop" -> voiceBridge?.finish()
            "stt-cancel" -> voiceBridge?.cancel()
            "tts-stop" -> voiceBridge?.stopSpeaking()
            "barge-stop" -> voiceBridge?.bargeStop()
            "tts-engines" -> sendToPage(voice().engines())
            "keep-alive-query" -> sendToPage(KeepAlive.status(this))
            "wake-query" -> sendToPage(WakeWord.status(this))
            "wake-on" -> if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) WakeWord.turnOn(this)
                else requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQUEST_WAKE)
            "wake-off" -> WakeWord.turnOff(this)
            "assistant-settings" -> runCatching { startActivity(Intent(android.provider.Settings.ACTION_VOICE_INPUT_SETTINGS)) }
                .recoverCatching { startActivity(Intent(android.provider.Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS)) }
            "keep-alive-on" -> {
                KeepAlive.setEnabled(this, true)
                HarnessService.start(this)
                KeepAlive.askBatteryExemption(this)
                sendToPage(KeepAlive.status(this))
            }
            "keep-alive-off" -> {
                KeepAlive.setEnabled(this, false)
                sendToPage(KeepAlive.status(this))
            }
            "battery-exemption" -> KeepAlive.askBatteryExemption(this)
            "app-settings" -> KeepAlive.openAppSettings(this)
            "tools-query" -> sendToPage(JSONObject().put("type", "tools").put("names", org.json.JSONArray(DeviceTools.NAMES)))
            "bio-login" -> loginWithBiometric()
            "bio-clear" -> { biometric.clear(); sendBiometricStatus() }
            "login" -> showCredentials()
            "reset-password" -> confirmPasswordReset()
            "logs" -> showLogs()
            "reload" -> web.reload()
            "restart" -> { loaded = false; HarnessService.start(this, HarnessService.ACTION_RESTART) }
        }
    }

    // Replies to the page travel back on the same channel, as JSON with a "type".
    private fun sendToPage(message: JSONObject) {
        nativePort?.postMessage(WebMessage(message.toString()))
    }

    /** A Lumna tool that acts on the phone, relayed by the page from the backend; the result goes back the same way. */
    private fun runDeviceTool(call: String) {
        val json = runCatching { JSONObject(call) }.getOrNull() ?: return
        val reply = deviceTools.run(json.optString("name"), json.optJSONObject("args") ?: JSONObject(), json.optBoolean("check"))
        sendToPage(
            JSONObject().put("type", "tool-result").put("id", json.optString("id"))
                .put("ok", reply.ok).put("summary", reply.summary).put("content", reply.content),
        )
    }

    // ---- "Entrar com digital" (see BiometricLogin) ----
    private fun sendBiometricStatus() = sendToPage(
        JSONObject().put("type", "bio").put("supported", biometric.supported).put("enrolled", biometric.enrolled),
    )

    /** After a password login in the app: offer to remember it behind the fingerprint. */
    private fun offerBiometric(login: String) {
        if (!biometric.supported || biometric.enrolled || biometric.declined) return
        AlertDialog.Builder(this)
            .setTitle(R.string.bio_offer_title)
            .setMessage(R.string.bio_offer_message)
            .setPositiveButton(R.string.bio_offer_enable) { _, _ -> enrollBiometric(login) }
            .setNegativeButton(R.string.bio_offer_later, null)
            .setNeutralButton(R.string.bio_offer_never) { _, _ -> biometric.declined = true }
            .show()
    }

    private fun enrollBiometric(login: String) {
        val json = runCatching { JSONObject(login) }.getOrNull() ?: return
        biometric.enroll(json.optString("email"), json.optString("password")) { result ->
            when (result) {
                is BiometricLogin.Result.Credentials -> Toast.makeText(this, R.string.bio_enabled, Toast.LENGTH_SHORT).show()
                is BiometricLogin.Result.Failed -> Toast.makeText(this, result.message, Toast.LENGTH_LONG).show()
                BiometricLogin.Result.Cancelled -> Unit
            }
            sendBiometricStatus()
        }
    }

    private fun loginWithBiometric() = biometric.unlock { result ->
        when (result) {
            is BiometricLogin.Result.Credentials -> sendToPage(
                JSONObject().put("type", "bio-credentials").put("email", result.email).put("password", result.password),
            )
            BiometricLogin.Result.Cancelled -> sendToPage(JSONObject().put("type", "bio-cancel"))
            is BiometricLogin.Result.Failed -> {
                sendToPage(JSONObject().put("type", "bio-error").put("message", result.message))
                sendBiometricStatus()
            }
        }
    }

    // The base tone chosen in the Harness appearance settings also paints the native screens.
    private fun applyBackground(hex: String, save: Boolean) {
        if (!Regex("#[0-9a-fA-F]{6}").matches(hex)) return
        val color = Color.parseColor(hex)
        root.setBackgroundColor(color)
        window.navigationBarColor = color
        if (save) getSharedPreferences(UI_PREFS, MODE_PRIVATE).edit().putString(UI_BG, hex).apply()
    }

    /**
     * No native title bar: the Harness page has its own header. The content is drawn edge to edge
     * (Android 15 enforces it) and padded by the system bars and the keyboard.
     */
    private fun drawBehindSystemBars() {
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.parseColor(BACKGROUND)
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
        }
        root.setOnApplyWindowInsetsListener { v, insets ->
            if (Build.VERSION.SDK_INT >= 30) {
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                WindowInsets.CONSUMED
            } else {
                @Suppress("DEPRECATION")
                v.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
                @Suppress("DEPRECATION")
                insets.consumeSystemWindowInsets()
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(): WebView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true // the login token lives in localStorage
            settings.allowFileAccess = false
            settings.mediaPlaybackRequiresUserGesture = false // "read answers aloud" starts after the reply arrives
            settings.userAgentString = "${settings.userAgentString} $USER_AGENT_TAG"
            setDownloadListener { url, _, contentDisposition, mimeType, _ -> startDownload(url, contentDisposition, mimeType) }
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    if (request.url.host == "127.0.0.1") return false
                    // Anything outside the local backend opens in the regular browser.
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(request.url.toString()))) }
                    return true
                }

                override fun onPageFinished(view: WebView, url: String) {
                    if (Uri.parse(url).let { it.host == "127.0.0.1" && it.port == HarnessService.PORT }) {
                        connectNativeChannel(view)
                        finishSplash()
                    }
                }

                // The system may kill the WebView renderer (memory): rebuild it instead of showing a blank page.
                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    RuntimeLayout(this@MainActivity).appendWebLog("renderer da WebView encerrado (crash=${detail.didCrash()}), recriando")
                    root.removeView(view)
                    view.destroy()
                    web = createWebView()
                    root.addView(web, 0, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
                    loaded = false
                    render(HarnessStatus.current)
                    return true
                }
            }
            // JavaScript errors go to the log shown in the app menu → Logs.
            webChromeClient = object : WebChromeClient() {
                // <input type="file"> does nothing in a WebView unless the app opens a picker. The
                // system picker returns only what the user chooses: no storage permission needed.
                override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                    fileCallback?.onReceiveValue(null)
                    fileCallback = callback
                    // <input capture>: straight to the camera app.
                    if (params.isCaptureEnabled && params.acceptTypes.any { it.isBlank() || it.startsWith("image") }) {
                        val photo = CaptureProvider.newPhoto(this@MainActivity)
                        val camera = Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE)
                            .putExtra(android.provider.MediaStore.EXTRA_OUTPUT, photo.second)
                            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        try {
                            pendingPhoto = photo
                            @Suppress("DEPRECATION")
                            startActivityForResult(camera, REQUEST_CAMERA)
                            return true
                        } catch (e: ActivityNotFoundException) {
                            pendingPhoto = null
                            Toast.makeText(this@MainActivity, R.string.no_camera, Toast.LENGTH_SHORT).show()
                        }
                    }
                    val intent = params.createIntent().addCategory(Intent.CATEGORY_OPENABLE)
                    if (params.mode == FileChooserParams.MODE_OPEN_MULTIPLE) intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    return try {
                        @Suppress("DEPRECATION")
                        startActivityForResult(intent, REQUEST_FILE)
                        true
                    } catch (e: ActivityNotFoundException) {
                        fileCallback = null
                        Toast.makeText(this@MainActivity, R.string.no_file_picker, Toast.LENGTH_SHORT).show()
                        false
                    }
                }

                // Only the local Harness page may use the mic (voice input), and only the mic.
                override fun onPermissionRequest(request: PermissionRequest) {
                    val origin = request.origin
                    val local = origin.scheme == "http" && origin.host == "127.0.0.1" && origin.port == HarnessService.PORT
                    if (!local || PermissionRequest.RESOURCE_AUDIO_CAPTURE !in request.resources) return request.deny()
                    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        return request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                    }
                    pendingMic?.deny()
                    pendingMic = request
                    requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQUEST_MIC)
                }

                override fun onPermissionRequestCanceled(request: PermissionRequest) {
                    if (pendingMic == request) pendingMic = null
                }

                override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                    if (message.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                        RuntimeLayout(this@MainActivity).appendWebLog("${message.message()} (${message.sourceId().substringAfterLast('/')}:${message.lineNumber()})")
                    }
                    return false
                }
            }
            visibility = View.GONE
        }

    private fun buildViews() {
        web = createWebView()
        statusText = TextView(this).apply {
            textSize = 16f
            gravity = Gravity.CENTER
            setTextColor(Color.LTGRAY)
            setTextIsSelectable(true)
        }
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100 }
        retry = Button(this).apply {
            setText(R.string.retry)
            setOnClickListener { HarnessService.start(this@MainActivity, HarnessService.ACTION_RESTART) }
        }
        logsButton = Button(this).apply {
            setText(R.string.logs)
            setOnClickListener { showLogs() }
        }
        val statusContent = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(48, 48, 48, 48)
            addView(statusText, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
            addView(progress, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = 32 })
            addView(retry, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { topMargin = 32 })
            addView(logsButton, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { topMargin = 8 })
        }
        statusPanel = ScrollView(this).apply { isFillViewport = true; addView(statusContent) }
        root = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor(BACKGROUND))
            addView(web, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            addView(statusPanel, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        }
        splash = createSplash().also { root.addView(it, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT)) }
        setContentView(root)
    }

    companion object {
        /** The app's screen, the one already open when there is one (a second copy would run the page twice). */
        fun open(context: Context): Intent =
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

        const val CHANNEL_HELLO = "harness-app-port"
        const val REQUEST_FILE = 42
        const val REQUEST_MIC = 43
        const val REQUEST_SAVE = 44
        const val REQUEST_CAMERA = 45
        const val REQUEST_UNLOCK = 46
        const val REQUEST_VOICE = 47
        const val REQUEST_WAKE = 48
        const val ACTION_WAKE_SETUP = "app.harness.mobile.WAKE_SETUP"
        const val VOICE_LANGUAGE = "pt-BR"
        const val USER_AGENT_TAG = "HarnessAndroid/1"
        const val BACKGROUND = "#0b0f19"
        const val SPLASH_BG = "#07060d"
        const val UI_PREFS = "harness_ui"
        const val UI_BG = "background"
    }
}
