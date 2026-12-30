import XCTest
@testable import LanServer

final class AddressChoiceTests: XCTestCase {
    func testWifiFirstThenOtherLanPrivateOnly() {
        let list = [
            NetworkAddress(interface: "eth0", address: "172.16.0.3"),
            NetworkAddress(interface: "en0", address: "192.168.1.5"),
            NetworkAddress(interface: "lo", address: "127.0.0.1"),
            NetworkAddress(interface: "wlan0", address: "192.168.2.9"),
            NetworkAddress(interface: "bridge0", address: "172.20.0.1"),
            NetworkAddress(interface: "eth1", address: "8.8.8.8"),
        ]
        XCTAssertEqual(AddressChoice.choose(list), ["192.168.1.5", "192.168.2.9", "172.16.0.3", "172.20.0.1"])
    }

    func testVpnAndMobileDataAreLeftOut() {
        let list = ["tun0", "utun3", "ppp0", "rmnet0", "pdp_ip0", "ccmni0"].map {
            NetworkAddress(interface: $0, address: "10.8.0.2")
        }
        XCTAssertEqual(AddressChoice.choose(list), [])
    }

    func testOnlyIPv4PrivateRangesCount() {
        let list = [
            NetworkAddress(interface: "wlan0", address: "11.0.0.1"),
            NetworkAddress(interface: "wlan0", address: "172.32.0.1"),
            NetworkAddress(interface: "wlan0", address: "172.31.0.1"),
            NetworkAddress(interface: "wlan0", address: "fe80::1"),
            NetworkAddress(interface: "wlan0", address: "10.0.0.256"),
        ]
        XCTAssertEqual(AddressChoice.choose(list), ["172.31.0.1"])
    }

    func testSameAddressTwiceIsListedOnce() {
        let list = [
            NetworkAddress(interface: "en0", address: "192.168.1.5"),
            NetworkAddress(interface: "wlan0", address: "192.168.1.5"),
        ]
        XCTAssertEqual(AddressChoice.choose(list), ["192.168.1.5"])
    }

    func testIPsecTunnelsAreLeftOutToo() {
        let list = [
            NetworkAddress(interface: "ipsec0", address: "10.1.1.1"),
            NetworkAddress(interface: "wlan0", address: "192.168.1.9"),
        ]
        XCTAssertEqual(AddressChoice.choose(list), ["192.168.1.9"])
    }
}
