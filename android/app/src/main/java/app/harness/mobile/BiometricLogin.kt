package app.harness.mobile

import android.annotation.TargetApi
import android.app.Activity
import android.content.Context
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_STRONG
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * "Entrar com digital": the login (email + password) is encrypted with an Android Keystore key that
 * only a strong biometric (fingerprint) unlocks, for each use. Enrolling a new fingerprint on the
 * phone invalidates the key, and so does changing or resetting the password here (clear()).
 * Android 11+ only (the per-use biometric key parameters need API 30).
 */
class BiometricLogin(private val activity: Activity) {
    private val prefs = activity.getSharedPreferences("harness_biometric", Context.MODE_PRIVATE)

    sealed class Result {
        class Credentials(val email: String, val password: String) : Result()
        object Cancelled : Result()
        class Failed(val message: String) : Result()
    }

    val supported: Boolean
        get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R &&
            activity.getSystemService(BiometricManager::class.java).canAuthenticate(BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS

    val enrolled: Boolean get() = prefs.contains(DATA) && prefs.contains(IV)

    /** "Não perguntar mais" on the offer after a password login. */
    var declined: Boolean
        get() = prefs.getBoolean(DECLINED, false)
        set(v) = prefs.edit().putBoolean(DECLINED, v).apply()

    fun clear() {
        prefs.edit().remove(DATA).remove(IV).apply()
        runCatching { keyStore().deleteEntry(ALIAS) }
    }

    fun enroll(email: String, password: String, done: (Result) -> Unit) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || !supported) return done(Result.Failed(activity.getString(R.string.bio_unavailable)))
        clear()
        val cipher = try {
            Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.ENCRYPT_MODE, newKey()) }
        } catch (e: Exception) {
            return done(Result.Failed(e.message ?: e.javaClass.simpleName))
        }
        prompt(cipher, R.string.bio_enroll_title, R.string.bio_enroll_subtitle, done) { c ->
            val json = JSONObject().put("email", email).put("password", password).toString()
            val data = c.doFinal(json.toByteArray(Charsets.UTF_8))
            prefs.edit().putString(DATA, b64(data)).putString(IV, b64(c.iv)).putBoolean(DECLINED, false).apply()
            Result.Credentials(email, password)
        }
    }

    fun unlock(done: (Result) -> Unit) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || !supported) return done(Result.Failed(activity.getString(R.string.bio_unavailable)))
        val data = prefs.getString(DATA, null)
        val iv = prefs.getString(IV, null)
        val key = runCatching { keyStore().getKey(ALIAS, null) as? SecretKey }.getOrNull()
        if (data == null || iv == null || key == null) {
            clear()
            return done(Result.Failed(activity.getString(R.string.bio_not_enrolled)))
        }
        val cipher = try {
            Cipher.getInstance(TRANSFORMATION).apply { init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, unb64(iv))) }
        } catch (e: KeyPermanentlyInvalidatedException) {
            // A fingerprint was added or removed on the phone: the stored login can't be trusted anymore.
            clear()
            return done(Result.Failed(activity.getString(R.string.bio_invalidated)))
        } catch (e: Exception) {
            return done(Result.Failed(e.message ?: e.javaClass.simpleName))
        }
        prompt(cipher, R.string.bio_login_title, R.string.bio_login_subtitle, done) { c ->
            val json = JSONObject(String(c.doFinal(unb64(data)), Charsets.UTF_8))
            Result.Credentials(json.getString("email"), json.getString("password"))
        }
    }

    @TargetApi(Build.VERSION_CODES.R)
    private fun prompt(cipher: Cipher, title: Int, subtitle: Int, done: (Result) -> Unit, onUnlocked: (Cipher) -> Result) {
        val executor = activity.mainExecutor
        BiometricPrompt.Builder(activity)
            .setTitle(activity.getString(title))
            .setSubtitle(activity.getString(subtitle))
            .setAllowedAuthenticators(BIOMETRIC_STRONG)
            .setNegativeButton(activity.getString(R.string.bio_use_password), executor) { _, _ -> done(Result.Cancelled) }
            .build()
            .authenticate(BiometricPrompt.CryptoObject(cipher), CancellationSignal(), executor, object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    val unlocked = result.cryptoObject?.cipher ?: return done(Result.Failed("cipher"))
                    done(runCatching { onUnlocked(unlocked) }.getOrElse { Result.Failed(it.message ?: it.javaClass.simpleName) })
                }

                override fun onAuthenticationError(code: Int, message: CharSequence) {
                    // "Usar senha" calls the negative button listener above, not this.
                    val cancelled = code == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED || code == BiometricPrompt.BIOMETRIC_ERROR_CANCELED
                    done(if (cancelled) Result.Cancelled else Result.Failed(message.toString()))
                }
            })
    }

    @TargetApi(Build.VERSION_CODES.R)
    private fun newKey(): SecretKey {
        val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setUserAuthenticationRequired(true)
            .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
            .setInvalidatedByBiometricEnrollment(true)
            .build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE).run {
            init(spec)
            generateKey()
        }
    }

    private fun keyStore() = KeyStore.getInstance(KEYSTORE).apply { load(null) }
    private fun b64(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.NO_WRAP)
    private fun unb64(text: String) = Base64.decode(text, Base64.NO_WRAP)

    companion object {
        private const val KEYSTORE = "AndroidKeyStore"
        private const val ALIAS = "lumna_biometric_login"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val DATA = "login"
        private const val IV = "iv"
        private const val DECLINED = "declined"
    }
}
