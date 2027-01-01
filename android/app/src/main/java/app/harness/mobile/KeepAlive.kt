package app.harness.mobile

import android.annotation.SuppressLint
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import org.json.JSONObject

/**
 * "Manter a LUMNA ativa": the backend stays on in the background so the assistant answers at once.
 * When on: the app asks to be left out of battery optimization, the backend starts with the phone
 * (and after an app update), and HarnessService brings it back if it stops by itself.
 */
object KeepAlive {
    private fun prefs(context: Context) = context.getSharedPreferences("harness_keep_alive", Context.MODE_PRIVATE)

    fun enabled(context: Context) = prefs(context).getBoolean("on", false)

    fun setEnabled(context: Context, on: Boolean) = prefs(context).edit().putBoolean("on", on).apply()

    fun batteryExempt(context: Context) =
        context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName)

    fun status(context: Context): JSONObject =
        JSONObject().put("type", "keep-alive").put("on", enabled(context)).put("battery_exempt", batteryExempt(context))

    /** The system dialog "deixar o app sempre em segundo plano?" (or the list, if that dialog is unavailable). */
    @SuppressLint("BatteryLife") // a personal assistant with a local server is what this exemption is for
    fun askBatteryExemption(activity: Activity) {
        if (batteryExempt(activity)) return
        runCatching {
            activity.startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${activity.packageName}")))
        }.onFailure { runCatching { activity.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) } }
    }

    /** The app's page in the system settings (Samsung: Bateria → "Sem restrições" / apps que nunca suspendem). */
    fun openAppSettings(activity: Activity) {
        runCatching { activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${activity.packageName}"))) }
    }
}

/** When the phone boots or the app was updated: the reminders' alarms again, and the backend if
 * "Manter a LUMNA ativa" is on. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        runCatching { Reminders.scheduleAll(context) }
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) runCatching { Reminders.showMissed(context) }
        if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) runCatching { AppUpdater.cleanup(context) } // the update is installed
        if (KeepAlive.enabled(context)) runCatching { HarnessService.start(context) }
        runCatching { WakeWord.resume(context) } // allowed before Android 14; later, when the app opens
    }
}
