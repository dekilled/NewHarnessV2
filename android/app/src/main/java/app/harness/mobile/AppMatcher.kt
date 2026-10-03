package app.harness.mobile

import java.text.Normalizer

/** Finds an installed app by the name the user said ("spotfy", "whats", "câmera"). Pure logic, unit tested. */
object AppMatcher {
    data class App(val label: String, val pkg: String)

    sealed class Match {
        data class Found(val app: App) : Match()
        data class Ambiguous(val options: List<App>) : Match()
        object None : Match()
    }

    fun normalize(s: String): String =
        Normalizer.normalize(s, Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "").lowercase()
            .replace(Regex("[^a-z0-9]+"), " ").trim()

    /** 100 = same name … 0 = unrelated. */
    fun score(query: String, label: String): Int {
        val q = normalize(query)
        val l = normalize(label)
        if (q.isEmpty() || l.isEmpty()) return 0
        if (q == l) return 100
        if (l.replace(" ", "") == q.replace(" ", "")) return 95
        if (l.startsWith(q)) return 85
        val words = l.split(" ")
        if (words.any { it.startsWith(q) }) return 80
        if (l.contains(q)) return 70
        // Typos: compare with the whole name and with each word.
        val best = (words + l).maxOf { similarity(q, it) }
        return if (best >= 0.7) (best * 65).toInt() else 0
    }

    fun find(query: String, apps: List<App>): Match {
        val scored = apps.map { it to score(query, it.label) }.filter { it.second > 0 }.sortedByDescending { it.second }
        if (scored.isEmpty()) return Match.None
        val top = scored[0].second
        val tied = scored.filter { it.second >= top - (if (top >= 70) 0 else 3) }
        return if (tied.size == 1 || (top == 100 && scored.count { it.second == 100 } == 1)) Match.Found(scored[0].first)
        else Match.Ambiguous(tied.take(6).map { it.first })
    }

    private fun similarity(a: String, b: String): Double {
        if (a.isEmpty() || b.isEmpty()) return 0.0
        return 1.0 - levenshtein(a, b).toDouble() / maxOf(a.length, b.length)
    }

    private fun levenshtein(a: String, b: String): Int {
        var prev = IntArray(b.length + 1) { it }
        for (i in 1..a.length) {
            val cur = IntArray(b.length + 1)
            cur[0] = i
            for (j in 1..b.length) {
                cur[j] = minOf(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + if (a[i - 1] == b[j - 1]) 0 else 1)
            }
            prev = cur
        }
        return prev[b.length]
    }
}
