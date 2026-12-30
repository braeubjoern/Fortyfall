import NIOCore
import Foundation

// The time limits of the server. The standard values are the rules; tests use shorter ones.
struct LanTiming: Sendable {
    let head: TimeAmount
    let progress: TimeAmount
    let closeDelay: TimeAmount

    static let standard = LanTiming(head: .seconds(10), progress: .seconds(30), closeDelay: .seconds(1))
}

// Connection ids for the whole life of one server: an id is never given out twice, not even after a restart.
final class LanIds: @unchecked Sendable {
    private let lock = NSLock()
    private var next = 1

    func take() -> String {
        lock.withLock {
            defer { next += 1 }
            return String(next)
        }
    }
}

// What the server's event loops, the actor and the upgrade checks share. One lock guards it all:
// every access is short and none waits for a write.
final class LanRegistry: @unchecked Sendable {
    static let maxChannels = 128
    static let maxPhones = 32

    let listener: any LanListener
    let ids: LanIds
    let timing: LanTiming
    private let lock = NSLock()
    private var channels: [ObjectIdentifier: Channel] = [:]
    private var phones: [String: LanConnection] = [:]
    private var phoneSlots = 0
    private var stopping = false
    private var dead = false

    init(listener: any LanListener, ids: LanIds = LanIds(), timing: LanTiming = .standard) {
        self.listener = listener
        self.ids = ids
        self.timing = timing
    }

    // Every accepted TCP connection counts, phones or not. Returns the count with this one.
    func addChannel(_ channel: Channel) -> Int {
        lock.withLock {
            channels[ObjectIdentifier(channel)] = channel
            return channels.count
        }
    }

    func removeChannel(_ channel: Channel) {
        lock.withLock { _ = channels.removeValue(forKey: ObjectIdentifier(channel)) }
    }

    // A slot is taken when a phone is accepted for the upgrade, and given back when its channel closes.
    func reservePhoneSlot() -> Bool {
        lock.withLock {
            guard phoneSlots < Self.maxPhones else { return false }
            phoneSlots += 1
            return true
        }
    }

    func releasePhoneSlot() {
        lock.withLock { phoneSlots -= 1 }
    }

    // Checks that the server is not stopping and adds the phone in the same step: a phone that is
    // added is one that gets events, and none is added once stop() has begun
    // or the server has ended by itself.
    func addPhone(_ phone: LanConnection) -> Bool {
        lock.withLock {
            guard !stopping, !dead else { return false }
            phones[phone.id] = phone
            return true
        }
    }

    func removePhone(_ id: String) {
        lock.withLock { _ = phones.removeValue(forKey: id) }
    }

    func phone(_ id: String) -> LanConnection? {
        lock.withLock { phones[id] }
    }

    var allPhones: [LanConnection] {
        lock.withLock { Array(phones.values) }
    }

    var allChannels: [Channel] {
        lock.withLock { Array(channels.values) }
    }

    var isStopping: Bool {
        lock.withLock { stopping }
    }

    var isDead: Bool {
        lock.withLock { dead }
    }

    func markStopping() {
        lock.withLock { stopping = true }
    }

    // The listening socket closed by itself: the phones are closed, and the listener is told.
    func listenerClosed() {
        let phonesToClose: [LanConnection] = lock.withLock {
            if stopping { return [] }
            dead = true
            return Array(phones.values)
        }
        if phonesToClose.isEmpty && !isDead { return }
        for phone in phonesToClose {
            phone.closeNow()
        }
        for channel in allChannels {
            channel.close(promise: nil)
        }
        listener.stopped(reason: "NETWORK", message: "the listening socket closed")
    }
}
