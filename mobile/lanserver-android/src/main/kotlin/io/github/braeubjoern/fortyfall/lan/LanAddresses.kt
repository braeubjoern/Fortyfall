package io.github.braeubjoern.fortyfall.lan

import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.SocketException
import java.util.Collections

/** The private IPv4 addresses a phone can be reached at, Wi-Fi first. */
public object LanAddresses {
    private val WIFI = Regex("^(wlan\\d+|en0)$")
    private val NOT_LAN = Regex("^(tun|ppp|utun|ipsec|rmnet|pdp_ip|ccmni)")

    public fun current(): List<String> = addressesOf { NetworkInterface.getNetworkInterfaces()?.let { Collections.list(it) } }

    /**
     * The addresses of the interfaces that [interfaces] lists. A list that is missing or fails gives no address,
     * so the server reports NETWORK; an interface that fails is skipped.
     */
    internal fun addressesOf(interfaces: () -> List<NetworkInterface>?): List<String> {
        val list = mutableListOf<Pair<String, String>>()
        val nics = try {
            interfaces()
        } catch (e: SocketException) {
            null
        } ?: return emptyList()
        for (nic in nics) {
            try {
                if (!nic.isUp || nic.isLoopback) continue
                for (a in nic.inetAddresses.toList()) {
                    if (a is Inet4Address) list += nic.name to (a.hostAddress ?: continue)
                }
            } catch (e: SocketException) {
                continue
            }
        }
        return choose(list)
    }

    /** The private addresses of (interface name, address) pairs: Wi-Fi first, then the other LAN ones. */
    internal fun choose(candidates: List<Pair<String, String>>): List<String> {
        val usable = candidates.filter { (name, address) -> !NOT_LAN.containsMatchIn(name) && isPrivate(address) }
        val wifi = usable.filter { WIFI.matches(it.first) }.map { it.second }
        val others = usable.filterNot { WIFI.matches(it.first) }.map { it.second }
        return (wifi + others).distinct()
    }

    private fun isPrivate(address: String): Boolean {
        val p = address.split(".").map { it.toIntOrNull() ?: return false }
        if (p.size != 4) return false
        return p[0] == 10 || (p[0] == 172 && p[1] in 16..31) || (p[0] == 192 && p[1] == 168)
    }
}
