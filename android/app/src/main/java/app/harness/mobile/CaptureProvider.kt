package app.harness.mobile

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import java.io.File

/**
 * Hands the camera app a place to write the photo (content://app.harness.mobile.capture/<name>),
 * without storage permissions and without AndroidX's FileProvider. Only files directly inside
 * cache/camera are reachable; the camera gets temporary write access through the intent.
 */
class CaptureProvider : ContentProvider() {
    override fun onCreate() = true

    private fun fileFor(uri: Uri): File {
        val name = uri.lastPathSegment ?: throw SecurityException("sem arquivo")
        require(uri.pathSegments.size == 1 && NAME.matches(name)) { "nome inválido" }
        return File(dir(context!!), name)
    }

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor =
        ParcelFileDescriptor.open(fileFor(uri), ParcelFileDescriptor.parseMode(mode))

    override fun getType(uri: Uri) = "image/jpeg"

    override fun query(uri: Uri, projection: Array<out String>?, selection: String?, args: Array<out String>?, sort: String?): Cursor {
        val file = fileFor(uri)
        return MatrixCursor(arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)).apply { addRow(arrayOf(file.name, file.length())) }
    }

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun update(uri: Uri, values: ContentValues?, selection: String?, args: Array<out String>?) = 0
    override fun delete(uri: Uri, selection: String?, args: Array<out String>?) = 0

    companion object {
        const val AUTHORITY = "${BuildConfig.APPLICATION_ID}.capture"
        private val NAME = Regex("foto-[0-9]+\\.jpg")

        fun dir(context: Context) = File(context.cacheDir, "camera").apply { mkdirs() }

        /** A fresh, empty target for one photo (older photos are already uploaded: removed). */
        fun newPhoto(context: Context): Pair<File, Uri> {
            dir(context).listFiles()?.forEach { it.delete() }
            val file = File(dir(context), "foto-${System.currentTimeMillis()}.jpg")
            return file to Uri.parse("content://$AUTHORITY/${file.name}")
        }
    }
}
