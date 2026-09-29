package app.harness.mobile

import android.os.Handler
import android.os.Looper

/** Runtime state shared between [HarnessService] (producer) and [MainActivity] (UI). */
sealed class HarnessState {
    data object Idle : HarnessState()
    data class Installing(val percent: Int) : HarnessState()
    data object Starting : HarnessState()
    data object Ready : HarnessState()
    data class Failed(val message: String) : HarnessState()
}

object HarnessStatus {
    private val main = Handler(Looper.getMainLooper())
    private val listeners = mutableSetOf<(HarnessState) -> Unit>()

    @Volatile
    var current: HarnessState = HarnessState.Idle
        private set

    fun set(state: HarnessState) {
        current = state
        main.post { listeners.toList().forEach { it(state) } }
    }

    /** Registers [listener] on the main thread and immediately replays the current state. */
    fun observe(listener: (HarnessState) -> Unit): () -> Unit {
        listeners += listener
        listener(current)
        return { listeners -= listener }
    }
}
