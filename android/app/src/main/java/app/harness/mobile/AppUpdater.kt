package app.harness.mobile

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import org.json.JSONObject
import java.io.File
import java.io.IOException
import kotlin.concurrent.thread

/**
 * The app's "Atualizar" (see backend app_update.py): the backend downloads the newer APK into the
 * app's own storage (files/runtime/home/.lumna-update, the backend's ~/.lumna-update); this installs
 * it with the system's PackageInstaller, which tells the real reason when Android refuses (instead of
 * the generic "Aplicativo não instalado"). An "app-*.apk" is another app, made by a build of a project of
 * his (backend git_tools.py): same path, and Android always asks him. Results go to the page as {"type":"update", state, message}.
 */
object AppUpdater {
    const val ACTION = "app.harness.mobile.UPDATE_STATUS"
    private val main = Handler(Looper.getMainLooper())

    /** Set by the screen showing the page; results arrive here (on the main thread). */
    @Volatile var listener: ((JSONObject) -> Unit)? = null

    fun report(state: String, message: String = "") {
        val m = JSONObject().put("type", "update").put("state", state).put("message", message)
        main.post { listener?.invoke(m) }
    }

    private fun updateDir(context: Context) = File(RuntimeLayout(context).home, ".lumna-update").canonicalFile

    fun install(activity: Activity, relative: String) {
        val dir = updateDir(activity)
        val file = File(RuntimeLayout(activity).home, relative).canonicalFile
        if (file.parentFile != dir || !file.name.endsWith(".apk") || !file.isFile) return report("error", "Arquivo de atualização não encontrado. Baixe de novo.")
        if (!activity.packageManager.canRequestPackageInstalls()) {
            // Once: "Instalar apps desconhecidos" for the LUMNA itself.
            runCatching { activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}"))) }
            return report("permission", "Permita \"Instalar apps desconhecidos\" para a LUMNA e toque em Instalar de novo.")
        }
        val self = !file.name.startsWith("app-")
        report("installing")
        thread(name = "app-update") {
            try {
                val installer = activity.packageManager.packageInstaller
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                    if (self) setAppPackageName(activity.packageName)
                    setSize(file.length())
                    if (self && Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
                }
                val id = installer.createSession(params)
                installer.openSession(id).use { session ->
                    file.inputStream().use { input ->
                        session.openWrite(file.name, 0, file.length()).use { out ->
                            input.copyTo(out, 1 shl 20)
                            session.fsync(out)
                        }
                    }
                    val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                    val callback = PendingIntent.getBroadcast(activity, id, Intent(activity, UpdateReceiver::class.java).setAction(ACTION), flags)
                    session.commit(callback.intentSender)
                }
            } catch (e: IOException) {
                val full = e.message?.contains("space", ignoreCase = true) == true
                report("error", if (full) "Sem espaço livre no celular para instalar. Libere espaço e tente de novo." else "Falha ao preparar a instalação: ${e.message}")
            } catch (e: Exception) {
                report("error", "Falha ao preparar a instalação: ${e.message ?: e.javaClass.simpleName}")
            }
        }
    }

    /** After the update (or on any start): the downloaded files are no longer needed. */
    fun cleanup(context: Context) {
        updateDir(context).listFiles()?.forEach { it.delete() }
    }

    fun reason(status: Int, message: String?): String = when (status) {
        PackageInstaller.STATUS_FAILURE_STORAGE -> "Sem espaço livre no celular."
        PackageInstaller.STATUS_FAILURE_CONFLICT -> "Conflito com a versão instalada (assinatura diferente?)."
        PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "Versão incompatível com este celular, ou assinatura diferente da instalada."
        PackageInstaller.STATUS_FAILURE_INVALID -> "O arquivo de instalação está inválido ou corrompido. Baixe de novo."
        PackageInstaller.STATUS_FAILURE_BLOCKED -> "O Android (ou o Play Protect) bloqueou a instalação."
        PackageInstaller.STATUS_FAILURE_ABORTED -> "Instalação cancelada."
        PackageInstaller.STATUS_FAILURE_TIMEOUT -> "A instalação demorou demais."
        else -> "O Android recusou a instalação."
    } + (message?.takeIf { it.isNotBlank() }?.let { " ($it)" } ?: "")
}

/** The installer's answer: ask the user to confirm, or tell how it went. */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != AppUpdater.ACTION) return
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)
        when (status) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                val confirm = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
                else @Suppress("DEPRECATION") intent.getParcelableExtra(Intent.EXTRA_INTENT)
                if (confirm != null) {
                    runCatching { context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                    AppUpdater.report("confirm", "Confirme a instalação na tela do Android.")
                }
            }
            PackageInstaller.STATUS_SUCCESS -> {
                val other = intent.getStringExtra(PackageInstaller.EXTRA_PACKAGE_NAME)?.let { it != context.packageName } == true
                AppUpdater.report("done", if (other) "Instalado! Ele já está na sua lista de apps." else "Atualizado! A LUMNA vai reiniciar.")
            }
            else -> AppUpdater.report("error", AppUpdater.reason(status, message))
        }
    }
}
