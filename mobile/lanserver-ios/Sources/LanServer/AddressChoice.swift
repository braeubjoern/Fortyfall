// The addresses a phone shows to the others: private IPv4 only, Wi-Fi first. Loopback, VPN and
// mobile data never reach a phone on the same network, so they are left out.
public struct NetworkAddress: Sendable, Equatable {
    public let interface: String
    public let address: String

    public init(interface: String, address: String) {
        self.interface = interface
        self.address = address
    }
}

public enum AddressChoice {
    private static let excludedPrefixes = ["tun", "ppp", "utun", "ipsec", "rmnet", "pdp_ip", "ccmni"]

    public static func choose(_ addresses: [NetworkAddress]) -> [String] {
        var wifi: [String] = []
        var others: [String] = []
        for item in addresses {
            guard isPrivateIPv4(item.address), !excludedPrefixes.contains(where: { item.interface.hasPrefix($0) }) else {
                continue
            }
            if item.interface.hasPrefix("wlan") || item.interface == "en0" {
                wifi.append(item.address)
            } else {
                others.append(item.address)
            }
        }
        var result: [String] = []
        for address in wifi + others where !result.contains(address) {
            result.append(address)
        }
        return result
    }

    static func isPrivateIPv4(_ address: String) -> Bool {
        let parts = address.split(separator: ".", omittingEmptySubsequences: false).map { Int($0) }
        guard parts.count == 4, parts.allSatisfy({ ($0 ?? -1) >= 0 && ($0 ?? 256) <= 255 }) else { return false }
        let a = parts[0]!, b = parts[1]!
        return a == 10 || (a == 172 && b >= 16 && b <= 31) || (a == 192 && b == 168)
    }
}
