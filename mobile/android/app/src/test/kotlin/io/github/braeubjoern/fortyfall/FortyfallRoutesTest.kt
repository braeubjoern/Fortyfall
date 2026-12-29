package io.github.braeubjoern.fortyfall

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FortyfallRoutesTest {
    // The same shape as the build's routes.json: only "app" is answered by the app.
    private val json = """
        {
          "app": { "/play": "play.html", "/about": "about.html", "/dash": "dashboard.html", "/admin": "dashboard.html" },
          "lan": { "/play": "play.html", "/about": "about.html", "/lan-only": "lan.html" }
        }
    """.trimIndent()
    private val routes = FortyfallRoutes(FortyfallRoutes.parse(json))

    @Test
    fun knownRoutesGiveTheirPage() {
        assertEquals("/play.html", routes.process("", "/play").path)
        assertEquals("/about.html", routes.process("", "/about").path)
        assertEquals("/dashboard.html", routes.process("", "/dash").path)
        assertEquals("/dashboard.html", routes.process("", "/admin").path)
    }

    @Test
    fun routesAreAssetsOfTheAppFolder() {
        assertTrue(routes.process("", "/play").isAsset)
    }

    @Test
    fun aFileIsItsOwnPath() {
        val css = routes.process("", "/css/play.css")
        assertEquals("/css/play.css", css.path)
        assertTrue(css.isAsset)
    }

    @Test
    fun unknownPathIsPassedOn() {
        assertEquals("/no-such-page", routes.process("", "/no-such-page").path)
    }

    @Test
    fun queryAndFragmentAreIgnored() {
        assertEquals("/play.html", routes.process("", "/play?pin=1").path)
        assertEquals("/about.html", routes.process("", "/about#top").path)
    }

    @Test
    fun theStartPageIsInTheBaseFolder() {
        // Capacitor asks for the start page with its base folder ("public"), and takes the path as it is.
        assertEquals("public/index.html", routes.process("public", "/index.html").path)
    }

    @Test
    fun pageOfARouteIsItsPage() {
        assertEquals("play.html", routes.pageFor("/play"))
        assertEquals("play.html", routes.pageFor("/play?pin=1"))
        assertNull(routes.pageFor("/css/play.css"))
        assertNull(routes.pageFor("/no-such-page"))
        assertNull(routes.pageFor("/lan-only"))
    }

    @Test
    fun onlyTheAppRoutesAreRead() {
        assertEquals("/lan-only", routes.process("", "/lan-only").path)
        assertFalse(FortyfallRoutes.parse(json).containsValue("lan.html"))
        assertEquals(4, FortyfallRoutes.parse(json).size)
    }

    @Test
    fun theLanRoutesAreTheLanSection() {
        assertEquals(
            mapOf("/play" to "play.html", "/about" to "about.html", "/lan-only" to "lan.html"),
            FortyfallRoutes.parse(json, "lan"),
        )
    }
}
