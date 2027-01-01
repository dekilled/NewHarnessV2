package app.harness.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.system.Os
import android.util.Log
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Foreground service that owns the Linux runtime: installs the rootfs from the APK assets on first
 * run (or after an update), then runs the backend under PRoot and watches it. Android may still kill
 * it under memory pressure; the foreground notification only lowers that chance.
 */
class HarnessService : Service() {
    private var process: Process? = null
    private var worker: Thread? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopRuntime()
            stopSelf()
            return START_NOT_STICKY
        }
        startInForeground()
        if (intent?.action == ACTION_RESTART) stopRuntime()
        if (worker?.isAlive != true && process?.isAlive != true) {
            worker = thread(name = "harness-runtime") { runRuntime() }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        stopRuntime()
        super.onDestroy()
    }

    /** Runs the backend; with "Manter a LUMNA ativa" on, starts it again when it stops by itself
     * (at most 3 times in 10 minutes: something that keeps crashing is shown, not retried forever). */
    private fun runRuntime() {
        val restarts = ArrayDeque<Long>()
        while (runOnce() && KeepAlive.enabled(this)) {
            val now = System.currentTimeMillis()
            while (restarts.isNotEmpty() && now - restarts.first() > 600_000) restarts.removeFirst()
            if (restarts.size >= 3) return
            restarts.addLast(now)
            try {
                Thread.sleep(3_000)
            } catch (e: InterruptedException) {
                return
            }
        }
    }

    /** One run of the backend; true when it stopped by itself (not stopped/restarted by the app). */
    private fun runOnce(): Boolean {
        try {
            val layout = RuntimeLayout(this)
            installRootfsIfNeeded(layout)
            HarnessStatus.set(HarnessState.Starting)
            clearLeftovers(layout)
            val boot = java.util.UUID.randomUUID().toString()
            val proc = launchBackend(layout, boot)
            process = proc
            if (waitUntilHealthy(proc, boot)) {
                // Healthy = the startup seed already ran, so a requested password reset is done.
                Credentials(this).resetPending = false
                HarnessStatus.set(HarnessState.Ready)
                while (!proc.waitFor(2, java.util.concurrent.TimeUnit.SECONDS)) keepAwake(layout)
                val code = proc.exitValue()
                if (process === proc) {
                    HarnessStatus.set(HarnessState.Failed("O backend parou (código $code).\n\n${layout.logTail()}"))
                    return true
                }
            } else if (process === proc) {
                proc.destroy()
                HarnessStatus.set(HarnessState.Failed("O backend não respondeu.\n\n${layout.logTail()}"))
            }
        } catch (e: InterruptedException) {
            // stopRuntime(): restart or stop requested, state already updated there.
        } catch (e: Exception) {
            Log.e(TAG, "runtime failed", e)
            HarnessStatus.set(HarnessState.Failed("${e.javaClass.simpleName}: ${e.message}"))
        } finally {
            awake?.takeIf { it.isHeld }?.release()
        }
        return false
    }

    private var awake: android.os.PowerManager.WakeLock? = null

    /**
     * While Emma works, the processor stays on with the screen off. The backend touches the file while
     * an answer is being made (not while it waits for the user); the lock lets go by itself if it stops.
     */
    private fun keepAwake(layout: RuntimeLayout) {
        if (System.currentTimeMillis() - layout.working.lastModified() < WORKING_MS) {
            val lock = awake ?: getSystemService(android.os.PowerManager::class.java)
                .newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "lumna:trabalho")
                .also { it.setReferenceCounted(false); awake = it }
            lock.acquire(WORKING_MS)
        } else {
            awake?.takeIf { it.isHeld }?.release()
        }
    }

    private fun installRootfsIfNeeded(layout: RuntimeLayout) {
        val bundled = assets.open(ROOTFS_VERSION_ASSET).bufferedReader().use { it.readText().trim() }
        if (layout.installedVersion.takeIf { it.exists() }?.readText()?.trim() == bundled && layout.rootfs.isDirectory) return

        HarnessStatus.set(HarnessState.Installing(0))
        val total = runCatching { assets.openFd(ROOTFS_ASSET).use { it.length } }.getOrDefault(-1L)
        val staging = File(layout.base, "rootfs.new").also { it.deleteRecursively() }
        RootfsExtractor { read ->
            if (total > 0) HarnessStatus.set(HarnessState.Installing((read * 100 / total).toInt().coerceIn(0, 99)))
        }.extract(assets.open(ROOTFS_ASSET).buffered(1 shl 16), staging)

        // Swap in the new rootfs; user data lives outside it (layout.home), so it survives updates.
        val old = File(layout.base, "rootfs.old").also { it.deleteRecursively() }
        if (layout.rootfs.exists() && !layout.rootfs.renameTo(old)) error("Não consegui substituir o rootfs antigo")
        if (!staging.renameTo(layout.rootfs)) error("Não consegui ativar o rootfs novo")
        old.deleteRecursively()
        layout.installedVersion.writeText(bundled)
    }

    private fun launchBackend(layout: RuntimeLayout, boot: String): Process {
        val nativeDir = applicationInfo.nativeLibraryDir
        layout.prepareDirectories()
        // proot is linked against "libtalloc.so.2"; the APK can only ship it as libtalloc.so.
        File(layout.libs, "libtalloc.so.2").let {
            it.delete()
            Os.symlink("$nativeDir/libtalloc.so", it.path)
        }
        File(layout.rootfs, "etc/resolv.conf").let { it.delete(); it.writeText("nameserver 8.8.8.8\nnameserver 1.1.1.1\n") }
        // "localhost" must mean 127.0.0.1: dev servers bind to it and the preview connects over IPv4.
        File(layout.rootfs, "etc/hosts").writeText("127.0.0.1 localhost\n::1 ip6-localhost ip6-loopback\n")

        val command = listOf(
            "$nativeDir/libproot.so",
            "--kill-on-exit", "-0", "--link2symlink",
            "-r", layout.rootfs.path,
            "-b", "/dev", "-b", "/proc", "-b", "/sys",
            "-b", "${layout.home.path}:/root",
            "-b", "${layout.tmp.path}:/tmp",
            "-w", "/root",
            "/bin/sh", "/opt/harness/entry.sh",
        )
        val builder = ProcessBuilder(command).redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.appendTo(layout.log))
        builder.environment().apply {
            clear()
            put("PROOT_LOADER", "$nativeDir/libproot-loader.so")
            put("PROOT_TMP_DIR", layout.tmp.path)
            put("LD_LIBRARY_PATH", "${layout.libs.path}:$nativeDir")
            put("HOME", "/root")
            put("PATH", "/usr/local/bin:/usr/bin:/bin")
            put("LANG", "C.UTF-8")
            put("HARNESS_PORT", PORT.toString())
            put("HARNESS_BOOT_ID", boot) // echoed by GET /api/, so the health check knows it is this process
            put("HARNESS_WORKING", "/root/${layout.working.name}") // see keepAwake
            putAll(Credentials(this@HarnessService).environment())
        }
        layout.log.appendText("\n==== ${java.util.Date()} iniciando backend ====\n")
        return builder.start()
    }

    private fun waitUntilHealthy(proc: Process, boot: String): Boolean {
        val deadline = System.currentTimeMillis() + STARTUP_TIMEOUT_MS
        while (System.currentTimeMillis() < deadline && proc.isAlive) {
            if (bootId() == boot) return true
            Thread.sleep(500)
        }
        return false
    }

    /**
     * A previous backend can outlive its PRoot (app killed by the system, a restart): it keeps port
     * 8001, the new one fails to bind, and the old one answered the health check. Before each start,
     * every other process of this app's user (the runtime: proot, python, dev servers) is killed —
     * the app itself and the WebView renderers (separate users) are not touched — and the port must
     * be free.
     */
    private fun clearLeftovers(layout: RuntimeLayout) {
        val me = android.os.Process.myPid()
        val uid = android.os.Process.myUid()
        val killed = File("/proc").listFiles { f -> f.name.all(Char::isDigit) }.orEmpty().mapNotNull { dir ->
            val pid = dir.name.toInt()
            if (pid == me) return@mapNotNull null
            val owner = runCatching { File(dir, "status").readLines().first { it.startsWith("Uid:") }.split(Regex("\\s+"))[1].toInt() }.getOrNull()
            if (owner != uid) return@mapNotNull null
            val cmd = runCatching { File(dir, "cmdline").readText().replace('\u0000', ' ').trim() }.getOrDefault("")
            if (cmd.startsWith(packageName)) return@mapNotNull null // the app's own process(es)
            android.os.Process.sendSignal(pid, android.os.Process.SIGNAL_KILL)
            "$pid ${cmd.take(60)}"
        }
        if (killed.isNotEmpty()) layout.log.appendText("\n==== processos antigos encerrados: ${killed.joinToString("; ")} ====\n")
        val deadline = System.currentTimeMillis() + 8_000
        while (portInUse() && System.currentTimeMillis() < deadline) Thread.sleep(250)
    }

    private fun portInUse(): Boolean = runCatching { java.net.Socket().use { it.connect(java.net.InetSocketAddress("127.0.0.1", PORT), 300) }; true }.getOrDefault(false)

    private fun stopRuntime() {
        val proc = process
        process = null
        proc?.destroy()
        worker?.interrupt()
        worker = null
        HarnessStatus.set(HarnessState.Idle)
    }

    private fun startInForeground() {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.channel_name), NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getService(this, 1, Intent(this, HarnessService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE)
        val notification = Notification.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_upload_done)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(getString(R.string.notification_text))
            .setContentIntent(open)
            .addAction(Notification.Action.Builder(null, getString(R.string.stop), stop).build())
            .setOngoing(true)
            .build()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    companion object {
        private const val TAG = "HarnessService"
        const val PORT = BuildConfig.HARNESS_PORT
        const val BASE_URL = "http://127.0.0.1:$PORT/"
        const val ACTION_RESTART = "app.harness.mobile.RESTART"
        const val ACTION_STOP = "app.harness.mobile.STOP"
        private const val CHANNEL = "harness_runtime"
        private const val NOTIFICATION_ID = 1
        private const val ROOTFS_ASSET = "rootfs.bin" // gzip'd tar; not ".gz": the packager would gunzip and rename it
        private const val ROOTFS_VERSION_ASSET = "rootfs.version"
        private const val WORKING_MS = 90_000L
        private const val STARTUP_TIMEOUT_MS = 180_000L

        /** The boot id reported by the backend on the port, or null if nothing answers. */
        fun bootId(): String? = runCatching {
            (URL("${BASE_URL}api/").openConnection() as HttpURLConnection).run {
                connectTimeout = 1000
                readTimeout = 2000
                try {
                    if (responseCode != 200) null
                    else Regex("\"boot\"\\s*:\\s*\"([^\"]*)\"").find(inputStream.bufferedReader().readText())?.groupValues?.get(1)
                } finally { disconnect() }
            }
        }.getOrNull()

        fun isHealthy(): Boolean = runCatching {
            (URL("${BASE_URL}api/").openConnection() as HttpURLConnection).run {
                connectTimeout = 1000
                readTimeout = 2000
                try { responseCode == 200 } finally { disconnect() }
            }
        }.getOrDefault(false)

        fun start(context: Context, action: String? = null) {
            context.startForegroundService(Intent(context, HarnessService::class.java).setAction(action))
        }
    }
}

/** Where the runtime lives inside the app's private storage. */
class RuntimeLayout(context: Context) {
    val base: File = File(context.filesDir, "runtime")
    val rootfs = File(base, "rootfs")
    val installedVersion = File(base, "rootfs.installed")
    val home = File(base, "home")        // mounted as /root: workspace, database, pip/npm caches
    val working = File(home, ".emma-trabalhando")
    val tmp = File(base, "tmp")
    val libs = File(base, "lib")
    val log = File(base, "backend.log")
    private val webLog = File(base, "webview.log")

    fun prepareDirectories() {
        listOf(base, home, tmp, libs).forEach { it.mkdirs() }
        if (log.length() > MAX_LOG_BYTES) log.writeText(log.readText().takeLast(MAX_LOG_BYTES / 2))
    }

    fun logTail(lines: Int = 40): String =
        if (log.exists()) log.readLines().takeLast(lines).joinToString("\n") else "(sem log)"

    fun appendWebLog(line: String) = runCatching {
        base.mkdirs()
        if (webLog.length() > MAX_LOG_BYTES / 4) webLog.writeText(webLog.readText().takeLast(MAX_LOG_BYTES / 8))
        webLog.appendText("${java.text.SimpleDateFormat("dd/MM HH:mm:ss", java.util.Locale.US).format(java.util.Date())} $line\n")
    }

    fun webLogTail(lines: Int = 40): String =
        if (webLog.exists()) webLog.readLines().takeLast(lines).joinToString("\n") else "(nenhum)"

    private companion object {
        const val MAX_LOG_BYTES = 1 shl 20
    }
}
