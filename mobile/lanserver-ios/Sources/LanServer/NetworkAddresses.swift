#if canImport(Glibc)
import Glibc
#elseif canImport(Musl)
import Musl
#elseif canImport(Darwin)
import Darwin
#endif

// The IPv4 addresses of this device, as the system lists them.
public enum NetworkAddresses {
    public static func current() -> [NetworkAddress] {
        var list: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&list) == 0, let first = list else { return [] }
        defer { freeifaddrs(list) }
        var result: [NetworkAddress] = []
        var node: UnsafeMutablePointer<ifaddrs>? = first
        while let entry = node?.pointee {
            node = entry.ifa_next
            guard let addr = entry.ifa_addr, Int32(addr.pointee.sa_family) == AF_INET else { continue }
            var sin = addr.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { $0.pointee }
            var text = [CChar](repeating: 0, count: Int(INET_ADDRSTRLEN))
            guard inet_ntop(AF_INET, &sin.sin_addr, &text, socklen_t(text.count)) != nil else { continue }
            result.append(NetworkAddress(interface: String(cString: entry.ifa_name), address: String(cString: text)))
        }
        return result
    }
}
