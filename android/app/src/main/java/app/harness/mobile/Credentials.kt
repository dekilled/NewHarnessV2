package app.harness.mobile

import android.content.Context
import java.security.SecureRandom

/**
 * Secrets the backend needs (JWT signing, at-rest encryption, admin login), generated once per
 * install and kept in app-private preferences. They reach the backend only as environment variables.
 * SECRETS_KEY must never change: it decrypts the provider API keys stored in the database.
 */
class Credentials(context: Context) {
    private val prefs = context.getSharedPreferences("harness_credentials", Context.MODE_PRIVATE)

    val adminEmail: String get() = ADMIN_EMAIL
    val adminPassword: String get() = value("admin_password") { token(8) }
    private val jwtSecret: String get() = value("jwt_secret") { token(32) }
    private val secretsKey: String get() = value("secrets_key") { token(32) }

    var passwordShown: Boolean
        get() = prefs.getBoolean("password_shown", false)
        set(v) = prefs.edit().putBoolean("password_shown", v).apply()

    /** The user changed the password inside the Harness: the generated one no longer works. */
    var passwordChanged: Boolean
        get() = prefs.getBoolean("password_changed", false)
        set(v) = prefs.edit().putBoolean("password_changed", v).apply()

    /** Set by "Esqueci a senha": the next backend start resets the admin password to the new one. */
    var resetPending: Boolean
        get() = prefs.getBoolean("password_reset_pending", false)
        set(v) = prefs.edit().putBoolean("password_reset_pending", v).commit().let {}

    /** Forgot password: a fresh generated password, applied by the backend on its next start. */
    fun resetPassword() {
        prefs.edit()
            .putString("admin_password", token(8))
            .putBoolean("password_changed", false)
            .putBoolean("password_shown", false)
            .putBoolean("password_reset_pending", true)
            .commit()
    }

    fun environment(): Map<String, String> = mapOf(
        "ADMIN_EMAIL" to adminEmail,
        "ADMIN_PASSWORD" to adminPassword,
        "JWT_SECRET" to jwtSecret,
        "SECRETS_KEY" to secretsKey,
    ) + (if (resetPending) mapOf("ADMIN_PASSWORD_RESET" to "1") else emptyMap())

    @Synchronized
    private fun value(key: String, create: () -> String): String =
        prefs.getString(key, null) ?: create().also { prefs.edit().putString(key, it).commit() }

    private fun token(bytes: Int): String {
        val raw = ByteArray(bytes).also { SecureRandom().nextBytes(it) }
        return raw.joinToString("") { "%02x".format(it) }.let { if (bytes <= 8) it.chunked(4).joinToString("-") else it }
    }

    companion object {
        const val ADMIN_EMAIL = "admin@harness.app"
    }
}
