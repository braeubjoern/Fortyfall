package io.github.braeubjoern.fortyfall

import io.github.braeubjoern.fortyfall.ServerRules.Nav
import java.io.File
import java.net.InetAddress
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerRulesTest {
    // The cases of the shell, one ["typed text", "page or reason"] each (mobile/conformance/addresses.json). The shell
    // completes what a player types, so this side gets the page it opens.
    private fun shellCases(part: String): List<Pair<String, String>> {
        val text = File("../../conformance/addresses.json").readText().substringAfter("\"$part\"").substringBefore("\n  ]")
        return Regex("\\[\"([^\"]*)\", \"([^\"]*)\"]").findAll(text).map { it.groupValues[1] to it.groupValues[2] }.toList()
    }

    private val opened = mapOf(
        // the ones of this side; full addresses as they are typed
        "HTTP://172.20.1.1:3000/play?claim=ab12" to "http://172.20.1.1:3000/play?claim=ab12",
        "http://192.168.1.5:3000/about?x=1#y" to "http://192.168.1.5:3000/play",
        "http://100.64.0.1:3000" to "http://100.64.0.1:3000/play",
        "http://169.254.3.4/" to "http://169.254.3.4/play",
        "http://[fd12:3456::7]/play" to "http://[fd12:3456::7]/play",
        "http://nas:80/play#x" to "http://nas/play",
        "https://Life.Example.org:443/dash" to "https://life.example.org/dash",
        "https://my_nas.example.org/play" to "https://my_nas.example.org/play",
    )

    private val refused = listOf(
        "192.168.1.5", "http://user:pass@192.168.1.5/play", "http://192.168.1.5:99999", "http://192.168.1.5:0",
        "http://192.168.1.5\\@example.org/", "http:/192.168.1.5", "http://192.168.1.5/\n", "http://100.128.0.1",
        "http://[2001:db8::1]/play", "http://nas./play", "http://.local", "http://a..local", "http://n%61s/play", "http://münchen",
        "file:///data/x", "content://x/y", "intent://x#Intent;end", "data:text/html,x", "blob:http://nas/1", "about:blank",
        "fortyfall-app://menu", "http://", "https://", "http://[::1", "http://[1.2.3.4]/", "http://[fe80::1::2]",
    )

    private val loopback = listOf(
        "localhost", "localhost:3000", "LOCALHOST", "app.localhost", "localhost.", "127.0.0.1", "127.0.0.1:3000", "127.8.9.1",
        "127.1", "2130706433", "0x7f000001", "0x7f.1", "0177.0.0.1", "127.0.0.01", "0", "0.0.0.0", "[::1]", "[::1]:3000", "[0:0:0:0:0:0:0:1]", "[::]",
        "[::ffff:127.0.0.1]", "[::ffff:7f00:1]", "ip6-localhost",
    )

    @Test
    fun theAddressesOfTheShellAreOpened() {
        val shell = shellCases("opened").map { it.second }
        assertTrue(shell.isNotEmpty())
        for (url in shell) assertEquals(url, url, ServerRules.check(url))
        for ((url, expected) in opened) assertEquals(url, expected, ServerRules.check(url))
    }

    @Test
    fun theAddressesTheShellRefusesAreRefused() {
        val shell = shellCases("refused").map { it.first }
        assertTrue(shell.isNotEmpty())
        for (url in shell + refused) assertNull(url, ServerRules.check(url))
    }

    @Test
    fun loopbackIsRefusedInEveryForm() {
        for (host in loopback) for (scheme in listOf("http", "https")) {
            val url = "$scheme://$host/play"
            assertNull(url, ServerRules.check(url))
            assertFalse(url, ServerRules.mayRequest(url, "http://nas:3000", false))
            assertEquals(url, Nav.DROP, ServerRules.navigation(url, "http://nas:3000", mainFrame = true, tapped = true))
        }
    }

    @Test
    fun theMainPageStaysOnItsOrigin() {
        val origin = "http://192.168.1.5:3000"
        fun nav(url: String, main: Boolean = true, tapped: Boolean = true) = ServerRules.navigation(url, origin, main, tapped)
        assertEquals(Nav.LOAD, nav("$origin/about?x#y", tapped = false))
        assertEquals(Nav.LOAD, nav("$origin/play", main = false))
        assertEquals(Nav.BROWSER, nav("https://example.org/x"))
        assertEquals(Nav.BROWSER, nav("http://192.168.1.5:3001/play"))
        assertEquals(Nav.BROWSER, nav("https://192.168.1.5:3000/play"))
        assertEquals(Nav.DROP, nav("https://example.org/x", tapped = false))
        assertEquals(Nav.DROP, nav("https://example.org/x", main = false))
        assertEquals(Nav.DROP, nav("http://example.org/x"))
        for (url in listOf(
            "file:///etc/hosts", "content://a/b", "intent://a#Intent;end", "javascript:1", "data:text/html,x", "blob:$origin/1",
            "about:blank", "tel:1", "market://x", "$origin@example.org/", "http://192.168.1.5:3000.example.org/",
        )) assertEquals(url, Nav.DROP, nav(url))
    }

    @Test
    fun onlyTheMainPageOpensTheMenu() {
        val origin = "http://nas:3000"
        assertEquals(Nav.MENU, ServerRules.navigation("fortyfall-app://menu", origin, mainFrame = true, tapped = false))
        assertEquals(Nav.MENU, ServerRules.navigation("fortyfall-app://menu?x=1&y=2&w=3&h=4", origin, mainFrame = true, tapped = true))
        assertEquals(Nav.DROP, ServerRules.navigation("fortyfall-app://menu", origin, mainFrame = false, tapped = true))
        assertEquals(Nav.LEAVE, ServerRules.navigation("fortyfall-app://leave", origin, mainFrame = true, tapped = true))
        assertEquals(Nav.DROP, ServerRules.navigation("fortyfall-app://leave", origin, mainFrame = false, tapped = true))
        assertEquals(Nav.DROP, ServerRules.navigation("fortyfall-app://other", origin, mainFrame = true, tapped = true))
        assertEquals(Nav.DROP, ServerRules.navigation("fortyfall-app://menu.example.org", origin, mainFrame = true, tapped = true))
    }

    @Test
    fun whatAPageLoadsFollowsTheRulesForHttp() {
        val origin = "https://life.example.org"
        for (url in listOf("$origin/a.js", "https://cdn.example.org/a.js", "http://192.168.1.5/a.png", "http://nas/x", "data:image/png;base64,AA")) {
            assertTrue(url, ServerRules.mayRequest(url, origin, false))
        }
        for (url in listOf("http://example.org/a.js", "file:///data/a", "content://a/b", "ftp://nas/x", "chrome://crash")) {
            assertFalse(url, ServerRules.mayRequest(url, origin, false))
        }
        assertTrue(ServerRules.mayRequest("$origin/dash", origin, true))
        assertFalse(ServerRules.mayRequest("https://cdn.example.org/", origin, true))
        assertFalse(ServerRules.mayRequest("data:text/html,x", origin, true))
    }

    @Test
    fun oneRedirectFromHttpToHttpsOfTheSameHost() {
        assertEquals("https://nas", ServerRules.secureRedirect("http://nas:3000", "https://nas/play"))
        assertEquals("https://nas:8443", ServerRules.secureRedirect("http://nas", "https://NAS:8443/"))
        for (to in listOf(null, "", "/play", "//nas/play", "http://nas/play", "https://other/play", "https://nas@other/")) {
            assertNull(to, ServerRules.secureRedirect("http://nas:3000", to))
        }
        assertNull(ServerRules.secureRedirect("https://nas", "https://nas/x"))
    }

    @Test
    fun aServerIsKnownByItsPageAndItsHealth() {
        val page = "<!doctype html><title>Fortyfall</title>"
        assertTrue(ServerRules.isFortyfall(200, "text/html; charset=UTF-8", page))
        assertFalse(ServerRules.isFortyfall(404, "text/html", page))
        assertFalse(ServerRules.isFortyfall(200, "text/plain", page))
        assertFalse(ServerRules.isFortyfall(200, null, page))
        assertFalse(ServerRules.isFortyfall(200, "text/html", "<title>Router</title>"))
        assertTrue(ServerRules.isFullServer(200, """{"ok":true,"app":"fortyfall","version":"1"}"""))
        assertFalse(ServerRules.isFullServer(404, """{"app":"fortyfall"}"""))
        assertFalse(ServerRules.isFullServer(200, """{"app":"other"}"""))
    }

    @Test
    fun privateAddressesOfAName() {
        for (ip in listOf("192.168.1.5", "10.1.1.1", "172.16.0.1", "100.100.1.1", "169.254.1.1", "fd00::1", "fe80::1")) {
            assertTrue(ip, ServerRules.isPrivate(InetAddress.getByName(ip)))
        }
        for (ip in listOf("8.8.8.8", "172.32.0.1", "100.128.0.1", "2001:db8::1")) {
            assertFalse(ip, ServerRules.isPrivate(InetAddress.getByName(ip)))
        }
        assertTrue(ServerRules.isLocal("http://nas:3000/play"))
        assertTrue(ServerRules.isLocal("https://192.168.1.5/play"))
        assertFalse(ServerRules.isLocal("https://life.example.org/play"))
    }

    @Test
    fun menuEntriesAndPages() {
        assertEquals("seat", ServerRules.entryOf("http://nas:3000/play?seat=1#a"))
        assertEquals("dashboard", ServerRules.entryOf("http://nas:3000/dash"))
        assertEquals("settings", ServerRules.entryOf("http://nas:3000/admin"))
        assertNull(ServerRules.entryOf("http://nas:3000/about"))
        assertNull(ServerRules.entryOf(null))
        assertEquals("/admin", ServerRules.pageOf("settings"))
        assertNull(ServerRules.pageOf("leave"))
    }

    @Test
    fun theThirdBackPressWithinThreeSecondsLeaves() {
        val b = BackPresses()
        assertEquals(listOf(false, false, false, true, false), listOf(0L, 1000L, 3500L, 3900L, 4000L).map(b::insists))
    }

    @Test
    fun aSecondCrashWithinAMinuteIsNotLoadedAgain() {
        val c = CrashGuard()
        assertEquals(listOf(true, true, false), listOf(0L, 60_000L, 119_999L).map(c::mayReload))
    }

    @Test
    fun aMenuHasOneToSixEntriesAndMarksTheCurrentOne() {
        val items = listOf(SheetItem("table", "Table"), SheetItem("leave", "Leave"))
        assertTrue(SheetRules.isMenu(items, "Cancel"))
        assertFalse(SheetRules.isMenu(items, " "))
        assertFalse(SheetRules.isMenu(emptyList(), "Cancel"))
        assertFalse(SheetRules.isMenu(items + items, "Cancel"))
        assertFalse(SheetRules.isMenu(listOf(SheetItem("a", "")), "Cancel"))
        assertFalse(SheetRules.isMenu((1..7).map { SheetItem("$it", "$it") }, "Cancel"))
        assertEquals(listOf("✓ Table", "Leave"), SheetRules.labels(items, "table"))
        assertEquals(listOf("Table", "Leave"), SheetRules.labels(items, null))
    }
}
