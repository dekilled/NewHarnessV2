package app.harness.mobile

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.Uri
import android.provider.AlarmClock
import android.provider.CalendarContract
import android.provider.Settings
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDateTime
import java.time.ZoneId
import java.util.Calendar

/**
 * The Lumna's tools that act on the phone (Modo Full). The page relays each call from the backend
 * (see MainActivity "tool:"), this runs it and the answer goes back the same way. Everything here
 * uses public intents/APIs; nothing reads the user's data from other apps.
 */
class DeviceTools(private val context: Context) {
    class Reply(val ok: Boolean, val summary: String, val content: String = summary)

    /**
     * check = true only confirms that an action which opens another screen can run (the app exists,
     * the link is allowed), without opening anything: the Lumna answers first and the page runs it
     * for real after her answer (see the assistant panel).
     */
    fun run(name: String, args: JSONObject, check: Boolean = false): Reply = try {
        when (name) {
            "open_app" -> openApp(args.optString("name"), check)
            "open_link" -> openLink(args.optString("url"), check)
            "set_alarm" -> setAlarm(args)
            "set_timer" -> setTimer(args)
            "add_calendar_event" -> addEvent(args, check)
            "flashlight" -> flashlight(args.optBoolean("on", true))
            "set_brightness" -> setBrightness(args.optInt("percent", -1))
            "set_volume" -> setVolume(args.optInt("percent", -1), args.optString("stream", "media"))
            "open_settings" -> openSettings(args.optString("screen"), check)
            else -> Reply(false, "Ação desconhecida: $name")
        }
    } catch (e: SecurityException) {
        Reply(false, "O Android não permitiu: ${e.message ?: name}")
    } catch (e: Exception) {
        Reply(false, "Falhou: ${e.message ?: e.javaClass.simpleName}")
    }

    private fun launch(intent: Intent, ok: String, missing: String): Reply = try {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        Reply(true, ok)
    } catch (e: ActivityNotFoundException) {
        Reply(false, missing)
    }

    // ---- apps ----
    private fun installedApps(): List<AppMatcher.App> {
        val pm = context.packageManager
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        return pm.queryIntentActivities(intent, PackageManager.MATCH_ALL)
            .map { AppMatcher.App(it.loadLabel(pm).toString(), it.activityInfo.packageName) }
            .filter { it.pkg != context.packageName }
            .distinctBy { it.pkg }
    }

    private fun openApp(name: String, check: Boolean): Reply {
        if (name.isBlank()) return Reply(false, "Diga o nome do app")
        return when (val m = AppMatcher.find(name, installedApps())) {
            is AppMatcher.Match.Found -> {
                val intent = context.packageManager.getLaunchIntentForPackage(m.app.pkg) ?: return Reply(false, "${m.app.label} não pode ser aberto")
                if (check) Reply(true, "Vai abrir ${m.app.label}") else launch(intent, "Abriu ${m.app.label}", "${m.app.label} não pode ser aberto")
            }
            is AppMatcher.Match.Ambiguous -> Reply(
                false, "Mais de um app combina com \"$name\"",
                "Mais de um app combina com \"$name\": ${m.options.joinToString(", ") { it.label }}. Pergunte ao usuário qual (ou use o nome exato).",
            )
            AppMatcher.Match.None -> Reply(false, "Nenhum app chamado \"$name\"", "Nenhum app instalado combina com \"$name\".")
        }
    }

    private fun openLink(url: String, check: Boolean): Reply {
        val uri = Uri.parse(url.trim())
        val scheme = uri.scheme?.lowercase() ?: return Reply(false, "Link inválido")
        // Links that could reach into apps' private data or run code are not opened.
        if (scheme in setOf("intent", "file", "content", "javascript", "data", "android-app")) return Reply(false, "Tipo de link não permitido ($scheme:)")
        if (check) return Reply(true, "Vai abrir ${uri.host ?: "$scheme:"}")
        return launch(Intent(Intent.ACTION_VIEW, uri), "Abriu ${uri.host ?: "$scheme:"}", "Nenhum app abre esse link")
    }

    // ---- clock ----
    private fun setAlarm(a: JSONObject): Reply {
        val hour = a.optInt("hour", -1)
        val minute = a.optInt("minute", 0)
        if (hour !in 0..23 || minute !in 0..59) return Reply(false, "Horário inválido")
        val label = a.optString("label", "")
        val intent = Intent(AlarmClock.ACTION_SET_ALARM)
            .putExtra(AlarmClock.EXTRA_HOUR, hour)
            .putExtra(AlarmClock.EXTRA_MINUTES, minute)
            .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
        if (label.isNotBlank()) intent.putExtra(AlarmClock.EXTRA_MESSAGE, label)
        val days = weekdays(a.optJSONArray("days"))
        if (days.isNotEmpty()) intent.putExtra(AlarmClock.EXTRA_DAYS, ArrayList(days))
        val time = "%02d:%02d".format(hour, minute)
        return launch(intent, "Despertador às $time${if (label.isNotBlank()) " ($label)" else ""}${if (days.isNotEmpty()) " · repete" else ""}", "Nenhum app de relógio aceitou o despertador")
    }

    private fun weekdays(list: JSONArray?): List<Int> {
        if (list == null) return emptyList()
        val names = mapOf(
            "dom" to Calendar.SUNDAY, "seg" to Calendar.MONDAY, "ter" to Calendar.TUESDAY, "qua" to Calendar.WEDNESDAY,
            "qui" to Calendar.THURSDAY, "sex" to Calendar.FRIDAY, "sab" to Calendar.SATURDAY,
        )
        return (0 until list.length()).mapNotNull { names[AppMatcher.normalize(list.optString(it)).take(3)] }.distinct()
    }

    private fun setTimer(a: JSONObject): Reply {
        val seconds = a.optInt("seconds", 0)
        if (seconds !in 1..86_400) return Reply(false, "Duração inválida")
        val label = a.optString("label", "")
        val intent = Intent(AlarmClock.ACTION_SET_TIMER)
            .putExtra(AlarmClock.EXTRA_LENGTH, seconds)
            .putExtra(AlarmClock.EXTRA_SKIP_UI, true)
        if (label.isNotBlank()) intent.putExtra(AlarmClock.EXTRA_MESSAGE, label)
        val text = if (seconds >= 60) "${seconds / 60} min${if (seconds % 60 > 0) " ${seconds % 60} s" else ""}" else "$seconds s"
        return launch(intent, "Timer de $text${if (label.isNotBlank()) " ($label)" else ""}", "Nenhum app de relógio aceitou o timer")
    }

    // The calendar opens with the event filled in; the user confirms by saving it.
    private fun addEvent(a: JSONObject, check: Boolean): Reply {
        val title = a.optString("title").ifBlank { return Reply(false, "Falta o título do evento") }
        val start = LocalDateTime.parse(a.optString("start")).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
        val end = a.optString("end").takeIf { it.isNotBlank() }?.let { LocalDateTime.parse(it).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli() } ?: (start + 3_600_000)
        val intent = Intent(Intent.ACTION_INSERT).setData(CalendarContract.Events.CONTENT_URI)
            .putExtra(CalendarContract.Events.TITLE, title)
            .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, start)
            .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, end)
        a.optString("location").takeIf { it.isNotBlank() }?.let { intent.putExtra(CalendarContract.Events.EVENT_LOCATION, it) }
        if (check) return Reply(true, "Vai abrir a agenda com \"$title\" (falta só salvar)")
        return launch(intent, "Abriu a agenda com \"$title\" (falta só salvar)", "Nenhum app de agenda instalado")
    }

    // ---- hardware ----
    private fun flashlight(on: Boolean): Reply {
        val cameras = context.getSystemService(CameraManager::class.java)
        val id = cameras.cameraIdList.firstOrNull { cameras.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true }
            ?: return Reply(false, "Este aparelho não tem lanterna")
        cameras.setTorchMode(id, on)
        return Reply(true, if (on) "Lanterna ligada" else "Lanterna desligada")
    }

    private fun setBrightness(percent: Int): Reply {
        if (percent !in 0..100) return Reply(false, "Brilho deve ser de 0 a 100%")
        if (!Settings.System.canWrite(context)) {
            context.startActivity(Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            return Reply(false, "Falta permissão para mudar o brilho",
                "Abri a tela de permissão \"Modificar configurações do sistema\" do LUMNA. O usuário precisa ativar e pedir de novo.")
        }
        val resolver = context.contentResolver
        Settings.System.putInt(resolver, Settings.System.SCREEN_BRIGHTNESS_MODE, Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL)
        Settings.System.putInt(resolver, Settings.System.SCREEN_BRIGHTNESS, (percent * 255 / 100).coerceIn(1, 255))
        return Reply(true, "Brilho em $percent%")
    }

    private fun setVolume(percent: Int, stream: String): Reply {
        if (percent !in 0..100) return Reply(false, "Volume deve ser de 0 a 100%")
        val (type, label) = when (AppMatcher.normalize(stream)) {
            "ring", "toque", "chamada" -> AudioManager.STREAM_RING to "do toque"
            "alarm", "alarme" -> AudioManager.STREAM_ALARM to "do alarme"
            "notification", "notificacao", "notificacoes" -> AudioManager.STREAM_NOTIFICATION to "das notificações"
            else -> AudioManager.STREAM_MUSIC to "da mídia"
        }
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val max = audio.getStreamMaxVolume(type)
        audio.setStreamVolume(type, (percent * max + 50) / 100, AudioManager.FLAG_SHOW_UI)
        return Reply(true, "Volume $label em $percent%")
    }

    private fun openSettings(screen: String, check: Boolean): Reply {
        val action = when (AppMatcher.normalize(screen)) {
            "wifi", "wi fi", "internet" -> Settings.ACTION_WIFI_SETTINGS
            "bluetooth" -> Settings.ACTION_BLUETOOTH_SETTINGS
            "bateria", "battery" -> Intent.ACTION_POWER_USAGE_SUMMARY
            "som", "sound", "sons" -> Settings.ACTION_SOUND_SETTINGS
            "tela", "display" -> Settings.ACTION_DISPLAY_SETTINGS
            "localizacao", "location", "gps" -> Settings.ACTION_LOCATION_SOURCE_SETTINGS
            "apps", "aplicativos" -> Settings.ACTION_APPLICATION_SETTINGS
            "modo aviao", "aviao", "airplane" -> Settings.ACTION_AIRPLANE_MODE_SETTINGS
            "dados", "dados moveis", "data" -> Settings.ACTION_DATA_ROAMING_SETTINGS
            "armazenamento", "storage" -> Settings.ACTION_INTERNAL_STORAGE_SETTINGS
            else -> Settings.ACTION_SETTINGS
        }
        if (check) return Reply(true, "Vai abrir as configurações${if (screen.isNotBlank()) " ($screen)" else ""}")
        return launch(Intent(action), "Abriu as configurações${if (screen.isNotBlank()) " ($screen)" else ""}", "Essa tela de configurações não existe aqui")
    }

    companion object {
        val NAMES = listOf("open_app", "open_link", "set_alarm", "set_timer", "add_calendar_event", "flashlight", "set_brightness", "set_volume", "open_settings")
    }
}
