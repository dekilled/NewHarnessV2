package app.harness.mobile

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/**
 * The "Oi Emma" switch in the notification shade's quick settings: on, her microphone listens for
 * her name (WakeService); off, it stops. Turning on goes through [WakeTileActivity], an invisible
 * screen: Android 14+ only lets a microphone service start while the app is in the foreground.
 * The first time (no voice model yet, or no microphone permission) it opens the app instead.
 */
class WakeTile : TileService() {
    override fun onStartListening() = refresh()

    override fun onClick() {
        if (WakeWord.enabled(this)) {
            WakeWord.turnOff(this)
            refresh()
            return
        }
        val ready = WakeWord.modelReady(this) && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        val target = if (ready) Intent(this, WakeTileActivity::class.java)
        else Intent(this, MainActivity::class.java).setAction(MainActivity.ACTION_WAKE_SETUP)
        open(target.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    @SuppressLint("StartActivityAndCollapseDeprecated")
    private fun open(intent: Intent) {
        if (Build.VERSION.SDK_INT >= 34) {
            startActivityAndCollapse(PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(intent)
        }
    }

    private fun refresh() {
        val tile = qsTile ?: return
        val on = WakeWord.enabled(this)
        tile.state = if (on) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        tile.label = getString(R.string.wake_tile)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            tile.subtitle = getString(
                when {
                    !on -> R.string.wake_tile_off
                    WakeWord.progress >= 0 -> R.string.wake_tile_downloading
                    WakeWord.running -> R.string.wake_tile_listening
                    else -> R.string.wake_tile_starting
                })
        }
        tile.updateTile()
    }

    companion object {
        /** The app, the notification or the service changed it: the tile shows it next time it is seen. */
        fun changed(context: Context) {
            runCatching { requestListeningState(context, ComponentName(context, WakeTile::class.java)) }
        }
    }
}

/** Invisible: starts the microphone while the app counts as in the foreground, then closes. */
class WakeTileActivity : Activity() {
    override fun onResume() {
        super.onResume()
        WakeWord.turnOn(this)
        WakeTile.changed(this)
        finish()
        @Suppress("DEPRECATION")
        overridePendingTransition(0, 0)
    }
}
