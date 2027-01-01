package app.harness.mobile

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import android.provider.Settings
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.zip.ZipInputStream

/**
 * "Oi Emma" on the phone: a foreground service (microphone) listens offline with Vosk for her name
 * only — the same closed grammar as the PC (backend/wake.py): the two wake phrases plus look-alike
 * words that absorb ordinary speech. Nothing is recorded or sent. When it hears her, the assistant
 * panel opens over whatever is on screen (LUMNA must be the phone's digital assistant).
 *
 * The microphone has one user at a time (see [Mic]): while the panel, the recognizer or the
 * barge-in listen, the wake word steps aside and comes back when they are done.
 */
object WakeWord {
    const val MODEL_NAME = "vosk-model-small-pt-0.3"
    private const val MODEL_URL = "https://alphacephei.com/vosk/models/$MODEL_NAME.zip"
    private const val PREFS = "wake_word"
    val PHRASES = listOf("oi ema", "ei ema")
    val DECOYS = listOf("tema", "poema", "sistema", "problema", "esquema", "cinema", "gema", "lema", "uma", "ela", "o", "hoje",
        "me", "meu", "eu", "espera", "oi", "ei", "[unk]")
    const val MIN_CONF = 0.5

    /** Who waits for news (the settings page): progress, state. */
    @Volatile var listener: ((JSONObject) -> Unit)? = null
    @Volatile var progress = -1 // model download, 0..100; -1 = not downloading
    @Volatile var error = ""
    @Volatile var running = false

    fun modelDir(context: Context) = File(context.filesDir, "wake/$MODEL_NAME")
    fun modelReady(context: Context) = File(modelDir(context), "final.mdl").exists() || File(modelDir(context), "am/final.mdl").exists()
    fun enabled(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("on", false)
    private fun setEnabled(context: Context, on: Boolean) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("on", on).apply()

    /** LUMNA is the phone's digital assistant (only then can the panel open from the background). */
    fun isAssistant(context: Context): Boolean =
        Settings.Secure.getString(context.contentResolver, "voice_interaction_service")?.startsWith(context.packageName + "/") == true

    /** The decision on one Vosk result: "oi/ei" then "ema", both confident. */
    fun heard(words: List<Pair<String, Double>>): Boolean =
        words.zipWithNext().any { (a, b) -> (a.first == "oi" || a.first == "ei") && b.first == "ema" && a.second >= MIN_CONF && b.second >= MIN_CONF }

    fun status(context: Context): JSONObject = JSONObject().put("type", "wake")
        .put("on", enabled(context)).put("running", running).put("model", modelReady(context))
        .put("assistant", isAssistant(context)).put("progress", progress).put("error", error)

    private fun publish(context: Context) {
        listener?.invoke(status(context))
        WakeTile.changed(context)  // the quick settings switch follows
    }

    /** Turn on: downloads the model the first time (about 40 MB), then starts listening. */
    fun turnOn(context: Context) {
        val app = context.applicationContext
        setEnabled(app, true)
        error = ""
        if (modelReady(app)) return start(app)
        if (progress >= 0) return
        progress = 0
        publish(app)
        Thread({
            runCatching { download(app) }
                .onSuccess { progress = -1; start(app) }
                .onFailure { progress = -1; error = app.getString(R.string.wake_download_failed, it.message ?: it.javaClass.simpleName); setEnabled(app, false) }
            publish(app)
        }, "wake-model").start()
    }

    fun turnOff(context: Context) {
        setEnabled(context, false)
        context.stopService(Intent(context, WakeService::class.java))
        running = false
        publish(context)
    }

    /** After the app opens or the phone restarts: back on if it was on. */
    fun resume(context: Context) {
        if (enabled(context) && modelReady(context) && !running) runCatching { start(context.applicationContext) }
    }

    private fun start(context: Context) {
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            error = context.getString(R.string.no_mic_permission)
            publish(context)
            return
        }
        // Android 14+ refuses a microphone service started from the background (e.g. at boot): it
        // starts the next time the app opens.
        runCatching { context.startForegroundService(Intent(context, WakeService::class.java)) }
            .onFailure { error = it.message ?: ""; publish(context) }
    }

    private fun download(context: Context) {
        val dest = File(context.filesDir, "wake").apply { mkdirs() }
        val tmp = File(dest, "$MODEL_NAME.tmp").apply { deleteRecursively() }
        val conn = URL(MODEL_URL).openConnection() as HttpURLConnection
        conn.connectTimeout = 20_000
        conn.readTimeout = 60_000
        try {
            if (conn.responseCode != 200) error("HTTP ${conn.responseCode}")
            val total = conn.contentLengthLong.coerceAtLeast(1)
            var got = 0L
            ZipInputStream(object : java.io.FilterInputStream(conn.inputStream.buffered(1 shl 16)) {
                override fun read(b: ByteArray, off: Int, len: Int): Int = super.read(b, off, len).also {
                    if (it > 0) {
                        got += it
                        val p = (got * 100 / total).toInt().coerceAtMost(99)
                        if (p != progress) { progress = p; publish(context) }
                    }
                }
            }).use { zip ->
                val root = tmp.canonicalPath + File.separator
                generateSequence { zip.nextEntry }.forEach { e ->
                    val name = e.name.removePrefix("$MODEL_NAME/")
                    if (name.isEmpty()) return@forEach
                    val out = File(tmp, name)
                    if (!out.canonicalPath.startsWith(root)) error("arquivo do modelo inesperado")
                    if (e.isDirectory) out.mkdirs() else { out.parentFile?.mkdirs(); out.outputStream().use { zip.copyTo(it) } }
                }
            }
        } finally {
            conn.disconnect()
        }
        val final = modelDir(context)
        final.deleteRecursively()
        if (!tmp.renameTo(final)) error("não consegui guardar o modelo")
    }

    internal fun changed(context: Context) = publish(context)
}

/** One user of the microphone at a time: the wake word listens only while nobody else does. */
object Mic {
    private val users = mutableSetOf<String>()
    @Volatile var lastReleased = 0L

    @Synchronized fun take(who: String) { users += who }
    @Synchronized fun release(who: String) {
        if (users.remove(who)) lastReleased = System.currentTimeMillis()
    }
    @Synchronized fun busy(): Boolean = users.isNotEmpty() || System.currentTimeMillis() - lastReleased < 800
}

class WakeService : Service() {
    @Volatile private var alive = false
    private var thread: Thread? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            WakeWord.turnOff(this)
            stopSelf()
            return START_NOT_STICKY
        }
        // A restart by the system from the background is refused for the microphone (Android 14+): it
        // comes back when the app opens (WakeWord.resume).
        if (runCatching { startInForeground() }.isFailure) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (thread?.isAlive != true) {
            alive = true
            thread = Thread({ listen() }, "wake-word").apply { start() }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        alive = false
        thread?.join(500)
        WakeWord.running = false
        WakeWord.changed(this)
        super.onDestroy()
    }

    private fun startInForeground() {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.wake_channel), NotificationManager.IMPORTANCE_MIN))
        val open = PendingIntent.getActivity(this, 0, MainActivity.open(this), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getService(this, 2, Intent(this, WakeService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE)
        val n = Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle(getString(R.string.wake_notification))
            .setContentIntent(open)
            .addAction(Notification.Action.Builder(null, getString(R.string.wake_turn_off), stop).build())
            .setOngoing(true)
            .build()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
        else startForeground(NOTIFICATION_ID, n)
    }

    @SuppressLint("MissingPermission") // checked before the service starts
    private fun listen() {
        val model = try {
            org.vosk.Model(WakeWord.modelDir(this).path)
        } catch (e: Throwable) {
            WakeWord.error = getString(R.string.wake_model_failed, e.message ?: e.javaClass.simpleName)
            WakeWord.changed(this)
            stopSelf()
            return
        }
        val grammar = JSONArray(WakeWord.PHRASES + WakeWord.DECOYS).toString()
        val block = RATE / 10
        val buf = ShortArray(block)
        WakeWord.running = true
        WakeWord.error = ""
        WakeWord.changed(this)
        try {
            while (alive) {
                if (Mic.busy()) { Thread.sleep(250); continue }
                val rec = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT,
                    maxOf(AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT), block * 4))
                if (rec.state != AudioRecord.STATE_INITIALIZED) { rec.release(); Thread.sleep(2000); continue }
                val recognizer = org.vosk.Recognizer(model, RATE.toFloat(), grammar).apply { setWords(true) }
                var heard = false
                try {
                    rec.startRecording()
                    while (alive && !Mic.busy()) {
                        val n = rec.read(buf, 0, block)
                        if (n < 0) { Thread.sleep(1000); break } // the microphone died (another app, the system): opened again
                        if (n == 0) continue
                        if (recognizer.acceptWaveForm(buf, n) && hit(recognizer.result)) { heard = true; break }
                    }
                } catch (e: IllegalStateException) { // somebody else has the microphone now
                    Log.w(TAG, "microphone refused", e)
                    Thread.sleep(2000)
                } finally {
                    runCatching { rec.stop() }
                    rec.release()
                    recognizer.close()
                }
                if (heard) wake()
            }
        } catch (e: Exception) {
            Log.w(TAG, "wake word stopped", e)
            WakeWord.error = e.message ?: e.javaClass.simpleName
        } finally {
            model.close()
            WakeWord.running = false
            WakeWord.changed(this)
        }
    }

    private fun hit(result: String): Boolean {
        val words = runCatching { JSONObject(result).optJSONArray("result") }.getOrNull() ?: return false
        return WakeWord.heard((0 until words.length()).map { words.getJSONObject(it).let { w -> w.optString("word") to w.optDouble("conf", 0.0) } })
    }

    /** Her name was heard: the assistant panel opens (it takes the microphone while it is up). */
    private fun wake() {
        Mic.take("waking")
        val opened = LumnaAssistService.instance?.let { runCatching { it.showSession(Bundle().apply { putBoolean("wake", true) }, 0) }.isSuccess } == true
        if (!opened) notifyTapToTalk()
        Thread.sleep(1500) // the panel takes the microphone in the meantime
        Mic.release("waking")
    }

    /** Not the digital assistant: Android doesn't let an app open itself from the background; a tap does. */
    private fun notifyTapToTalk() {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL_HEARD, getString(R.string.wake_heard_channel), NotificationManager.IMPORTANCE_HIGH))
        val open = PendingIntent.getActivity(this, 3, Intent(this, AssistActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE)
        nm.notify(NOTIFICATION_HEARD, Notification.Builder(this, CHANNEL_HEARD)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle(getString(R.string.wake_heard))
            .setContentText(getString(R.string.wake_heard_tap))
            .setContentIntent(open)
            .setAutoCancel(true)
            .setTimeoutAfter(15_000)
            .build())
    }

    companion object {
        private const val TAG = "WakeService"
        private const val RATE = 16000
        private const val CHANNEL = "wake_word"
        private const val CHANNEL_HEARD = "wake_word_heard"
        private const val NOTIFICATION_ID = 7
        private const val NOTIFICATION_HEARD = 8
        const val ACTION_STOP = "app.harness.mobile.WAKE_STOP"
    }
}
