package io.github.braeubjoern.fortyfall.lan

import java.io.ByteArrayInputStream
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue

class LanRulesTest {
    private val routes = mapOf("/play" to "play.html", "/about" to "about.html")

    @Test
    fun `addresses - Wi-Fi first, then other LAN, never loopback, VPN or mobile data`() {
        val chosen = LanAddresses.choose(
            listOf(
                "tun0" to "10.8.0.2",
                "wlan0" to "10.0.1.20",
                "eth0" to "172.16.0.5",
                "lo" to "127.0.0.1",
                "ap0" to "172.16.43.1",
                "rmnet_data0" to "10.20.30.40",
                "en0" to "10.0.0.9",
                "wlan1" to "8.8.8.8",
                "utun3" to "10.0.0.2",
                "ccmni0" to "10.1.2.3",
                "pdp_ip0" to "10.5.6.7",
                "ppp0" to "172.20.9.9",
                "ipsec0" to "10.6.6.6",
                "eth1" to "169.254.1.1",
            ),
        )
        assertEquals(listOf("10.0.1.20", "10.0.0.9", "172.16.0.5", "172.16.43.1"), chosen)
    }

    @Test
    fun `addresses - none gives an empty list`() {
        assertTrue(LanAddresses.choose(listOf("lo" to "127.0.0.1", "tun0" to "10.0.0.1")).isEmpty())
    }

    @Test
    fun `addresses - a missing or failing interface list gives none`() {
        assertEquals(emptyList<String>(), LanAddresses.addressesOf { null })
        assertEquals(emptyList<String>(), LanAddresses.addressesOf { throw java.net.SocketException("gone") })
    }

    @Test
    fun `files - only plain names of lan, routes map to their page`() {
        assertEquals("play.html", LanRules.fileFor("/play", routes))
        assertEquals("socket.io/socket.io.js", LanRules.fileFor("/socket.io/socket.io.js", routes))
        assertEquals("css/shell.css", LanRules.fileFor("/css/shell.css", routes))
        assertEquals("about.html", LanRules.fileFor("/about", routes))
    }

    @Test
    fun `files - escapes, null bytes, double slashes, dot segments and trailing slashes never give a file`() {
        val bad = listOf(
            "/../host.js", "/..%2fhost.js", "/%2e%2e/host.js", "/%2e%2e%2fhost.js", "/..\\host.js",
            "/%2e%2e%5chost.js", "/play%00.html", "//host.js", "/css/../../host.js", "/.hidden",
            "/play/", "/css//x.css", "/a\\b", "play.html", "", "/play?x=1",
        )
        for (target in bad) assertNull(LanRules.fileFor(target, routes), target)
    }

    @Test
    fun `host - an address, localhost or a local name, with any port`() {
        for (host in listOf("10.0.1.5:8080", "10.0.0.2", "localhost:1", "phone.local:80", "[::1]:8080", "phone.local")) {
            assertTrue(LanRules.hostAllowed(host), host)
        }
        for (host in listOf("example.com", "localhost.evil.com", "evil.example.com:80", "x.local.example.com", "", null)) {
            assertFalse(LanRules.hostAllowed(host), host.toString())
        }
    }

    @Test
    fun `origin - must be the page's own host and port`() {
        assertTrue(LanRules.originAllowed("http://10.0.1.5:8080", "10.0.1.5:8080"))
        assertTrue(LanRules.originAllowed("http://PHONE.local", "phone.local"))
        assertFalse(LanRules.originAllowed("http://10.0.1.5:8081", "10.0.1.5:8080"))
        assertFalse(LanRules.originAllowed("http://example.com", "10.0.1.5:8080"))
        assertFalse(LanRules.originAllowed("null", "10.0.1.5:8080"))
        assertFalse(LanRules.originAllowed(null, "10.0.1.5:8080"))
    }

    @Test
    fun `outgoing queue - at most 256 waiting, the 257th is refused until one is sent`() {
        val q = OutgoingQueue(256)
        repeat(256) { assertTrue(q.offer()) }
        assertFalse(q.offer())
        q.sent()
        assertTrue(q.offer())
    }
}
