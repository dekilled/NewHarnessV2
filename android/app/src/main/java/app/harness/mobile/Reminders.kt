package app.harness.mobile

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject

/**
 * The Lumna's reminders (G5) on the phone. The page hands over the pending ones whenever they may
 * have changed ("reminders:[{id, text, at}]", at in epoch ms); each gets an alarm that shows a
 * notification at its time, with the app closed too. The list is kept so the alarms come back after a
 * reboot (BootReceiver), when Android clears them.
 */
object Reminders {
    private const val CHANNEL = "reminders"
    private const val LATE_MS = 24 * 3_600_000L
    private fun prefs(context: Context) = context.getSharedPreferences("harness_reminders", Context.MODE_PRIVATE)

    fun sync(context: Context, json: String) {
        val list = runCatching { JSONArray(json) }.getOrNull() ?: return
        cancelAll(context)
        prefs(context).edit().putString("list", list.toString()).apply()
        scheduleAll(context)
    }

    /** After a reboot: the alarms are gone, the list is not. */
    fun scheduleAll(context: Context) {
        val list = stored(context)
        val now = System.currentTimeMillis()
        val alarms = context.getSystemService(AlarmManager::class.java)
        for (i in 0 until list.length()) {
            val r = list.optJSONObject(i) ?: continue
            val at = r.optLong("at")
            if (at <= now - 60_000) continue
            val pending = pendingIntent(context, r)
            // Exact when allowed (USE_EXACT_ALARM / SCHEDULE_EXACT_ALARM); otherwise Android may delay it a little.
            if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
            } else {
                alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)
            }
        }
    }

    /** The phone was off at their time: they show now, late, instead of never. */
    fun showMissed(context: Context) {
        val list = stored(context)
        val now = System.currentTimeMillis()
        for (i in 0 until list.length()) {
            val r = list.optJSONObject(i) ?: continue
            if (r.optLong("at") in (now - LATE_MS)..(now - 60_000) && r.optString("id") !in shown(context)) show(context, r.optString("id"), r.optString("text"))
        }
    }

    private fun shown(context: Context): Set<String> = prefs(context).getStringSet("shown", emptySet()).orEmpty()

    private fun cancelAll(context: Context) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        val list = stored(context)
        for (i in 0 until list.length()) list.optJSONObject(i)?.let { alarms.cancel(pendingIntent(context, it)) }
    }

    private fun stored(context: Context) = runCatching { JSONArray(prefs(context).getString("list", "[]")) }.getOrDefault(JSONArray())

    private fun pendingIntent(context: Context, r: JSONObject): PendingIntent {
        val intent = Intent(context, ReminderReceiver::class.java)
            .setAction("app.harness.mobile.REMINDER.${r.optString("id")}")
            .putExtra("id", r.optString("id"))
            .putExtra("text", r.optString("text"))
        return PendingIntent.getBroadcast(context, r.optString("id").hashCode(), intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    fun show(context: Context, id: String, text: String) {
        prefs(context).edit().putStringSet("shown", (shown(context) + id).toList().takeLast(200).toSet()).apply()
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL, context.getString(R.string.reminders_channel), NotificationManager.IMPORTANCE_HIGH).apply {
                description = context.getString(R.string.reminders_channel_description)
            },
        )
        val open = PendingIntent.getActivity(
            context, id.hashCode(),
            MainActivity.open(context),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = Notification.Builder(context, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle(context.getString(R.string.reminders_title))
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setCategory(Notification.CATEGORY_REMINDER)
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        runCatching { nm.notify(id.hashCode(), notification) } // no notification permission: nothing to show
    }
}

/** A reminder's time came: its notification. */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        Reminders.show(context, intent.getStringExtra("id") ?: return, intent.getStringExtra("text") ?: return)
    }
}
