package app.harness.mobile

import app.harness.mobile.AppMatcher.App
import app.harness.mobile.AppMatcher.Match
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AppMatcherTest {
    private val apps = listOf(
        App("Spotify", "com.spotify.music"),
        App("WhatsApp", "com.whatsapp"),
        App("WhatsApp Business", "com.whatsapp.w4b"),
        App("Câmera", "com.sec.android.app.camera"),
        App("Google Drive", "com.google.android.apps.docs"),
        App("Google Fotos", "com.google.android.apps.photos"),
        App("Yeelight", "com.yeelight.cherry"),
        App("Configurações", "com.android.settings"),
    )

    private fun found(query: String) = (AppMatcher.find(query, apps) as? Match.Found)?.app?.label

    @Test fun exactAndCaseInsensitive() = assertEquals("Spotify", found("spotify"))
    @Test fun ignoresAccents() = assertEquals("Câmera", found("camera"))
    @Test fun prefix() = assertEquals("Yeelight", found("yee"))
    @Test fun typo() = assertEquals("Spotify", found("spotfy"))
    @Test fun wordInsideName() = assertEquals("Google Fotos", found("fotos"))
    @Test fun exactWinsOverLongerName() = assertEquals("WhatsApp", found("whatsapp"))
    @Test fun settingsInPortuguese() = assertEquals("Configurações", found("configuracoes"))

    @Test fun ambiguousWhenNamesTie() {
        val m = AppMatcher.find("google", apps)
        assertTrue(m is Match.Ambiguous)
        assertEquals(setOf("Google Drive", "Google Fotos"), (m as Match.Ambiguous).options.map { it.label }.toSet())
    }

    @Test fun unknownApp() = assertTrue(AppMatcher.find("netflix", apps) is Match.None)
}
