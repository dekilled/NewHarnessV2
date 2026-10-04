package app.harness.mobile

import android.app.assist.AssistStructure
import android.graphics.Bitmap
import android.text.InputType
import android.util.Base64
import android.view.View
import java.io.ByteArrayOutputStream

/**
 * What the assistant session hands over when the panel opens (only if the user turned on "Usar texto
 * da tela" / "Usar captura de tela" for the assistant): the text on the screen and a screenshot. Used
 * only when the user taps 👁 in the panel, kept in memory only while the panel is open, never stored
 * here. Password fields and windows an app marks as private (FLAG_SECURE, "assist blocked") are left out.
 */
object ScreenCapture {
    const val MAX_CHARS = 12_000
    private const val MAX_SIDE = 1280
    private const val QUALITY = 70

    /** Text lines of every visible node: tidy, no repeated neighbours, capped. */
    fun text(structure: AssistStructure?): String {
        if (structure == null) return ""
        val lines = ArrayList<String>()
        for (i in 0 until structure.windowNodeCount) walk(structure.getWindowNodeAt(i).rootViewNode, lines)
        return join(lines, MAX_CHARS)
    }

    private fun walk(node: AssistStructure.ViewNode?, out: MutableList<String>) {
        if (node == null || node.visibility != View.VISIBLE || node.isAssistBlocked || isSecret(node)) return
        val own = listOfNotNull(node.text?.toString(), node.contentDescription?.toString().takeIf { node.text.isNullOrBlank() })
        out.addAll(own)
        for (i in 0 until node.childCount) walk(node.getChildAt(i), out)
    }

    private fun isSecret(node: AssistStructure.ViewNode): Boolean {
        val type = node.inputType
        if (type and InputType.TYPE_MASK_CLASS == InputType.TYPE_CLASS_TEXT) {
            val variation = type and InputType.TYPE_MASK_VARIATION
            if (variation == InputType.TYPE_TEXT_VARIATION_PASSWORD || variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD ||
                variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD
            ) return true
        }
        if (type and InputType.TYPE_MASK_CLASS == InputType.TYPE_CLASS_NUMBER && type and InputType.TYPE_MASK_VARIATION == InputType.TYPE_NUMBER_VARIATION_PASSWORD) return true
        return node.autofillHints?.any { it.contains("password", ignoreCase = true) } == true
    }

    /** Tidy lines: collapsed spaces, no empties, no immediate repeats, cut at max characters. */
    fun join(lines: List<String>, max: Int): String {
        val out = StringBuilder()
        var previous = ""
        for (raw in lines) {
            val line = raw.replace(Regex("\\s+"), " ").trim()
            if (line.isEmpty() || line == previous) continue
            previous = line
            if (out.length + line.length + 1 > max) {
                out.append("\n…")
                break
            }
            if (out.isNotEmpty()) out.append('\n')
            out.append(line)
        }
        return out.toString()
    }

    /** The screenshot as a small JPEG in base64 (longest side 1280 px). */
    fun jpegBase64(bitmap: Bitmap?): String {
        if (bitmap == null || bitmap.isRecycled) return ""
        val scale = minOf(1f, MAX_SIDE.toFloat() / maxOf(bitmap.width, bitmap.height))
        val small = if (scale < 1f) Bitmap.createScaledBitmap(bitmap, (bitmap.width * scale).toInt(), (bitmap.height * scale).toInt(), true) else bitmap
        val bytes = ByteArrayOutputStream().also { small.compress(Bitmap.CompressFormat.JPEG, QUALITY, it) }.toByteArray()
        if (small !== bitmap) small.recycle()
        return Base64.encodeToString(bytes, Base64.NO_WRAP)
    }
}
