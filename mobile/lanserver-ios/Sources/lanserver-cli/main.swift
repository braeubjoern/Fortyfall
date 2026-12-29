#if canImport(Glibc)
import Glibc
#elseif canImport(Darwin)
import Darwin
#endif
import Foundation
import LanServer

// The command line program of the conformance suite (mobile/conformance/bridge.mjs): JSON lines
// on stdout and stdin, logs on stderr.
struct Line: Encodable {
    let ev: String
    var port: Int?
    var id: String?
    var text: String?
    var reason: String?
    var message: String?
}

let output = DispatchQueue(label: "lanserver.stdout")

// U+2028 and U+2029 are escaped: the readers of the suite split lines at them, which JSON allows.
func emit(_ line: Line) {
    guard let data = try? JSONEncoder().encode(line), let json = String(data: data, encoding: .utf8) else { return }
    let escaped = json
        .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
        .replacingOccurrences(of: "\u{2029}", with: "\\u2029")
    output.async {
        FileHandle.standardOutput.write(Data((escaped + "\n").utf8))
    }
}

struct StdoutListener: LanListener {
    func open(id: String) { emit(Line(ev: "open", id: id)) }
    func message(id: String, text: String) { emit(Line(ev: "message", id: id, text: text)) }
    func close(id: String) { emit(Line(ev: "close", id: id)) }
    func stopped(reason: String, message: String) { emit(Line(ev: "stopped", reason: reason, message: message)) }
}

func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(1)
}

var port = 0
var root: String?
var arguments = CommandLine.arguments.dropFirst().makeIterator()
while let argument = arguments.next() {
    switch argument {
    case "--port":
        guard let value = arguments.next(), let number = Int(value) else { fail("--port needs a number") }
        port = number
    case "--root":
        guard let value = arguments.next() else { fail("--root needs a folder") }
        root = value
    default:
        fail("unknown argument \(argument)")
    }
}
guard let root else { fail("usage: lanserver-cli --port <n> --root <lan folder>") }

struct Command: Decodable {
    let op: String
    let id: String?
    let text: String?
}

let (commands, continuation) = AsyncStream<Command>.makeStream()
DispatchQueue.global().async {
    while let line = readLine() {
        guard let data = line.data(using: .utf8), let command = try? JSONDecoder().decode(Command.self, from: data) else {
            FileHandle.standardError.write(Data("bad line on stdin: \(line)\n".utf8))
            continue
        }
        continuation.yield(command)
    }
    continuation.finish()
}

let server = LanServer()
do {
    let started = try await server.start(port: port, root: root, listener: StdoutListener())
    emit(Line(ev: "ready", port: started.port))
} catch let error as LanServerError {
    fail("start failed: \(error.code) \(error)")
} catch {
    fail("start failed: \(error)")
}

// The commands are handled one after the other, so the order of the suite's requests is kept.
for await command in commands {
    switch command.op {
    case "send":
        try? await server.send(id: command.id ?? "", text: command.text ?? "")
    case "close":
        try? await server.close(id: command.id ?? "")
    case "stop":
        await server.stop()
        output.sync {}
        _exit(0)
    default:
        FileHandle.standardError.write(Data("unknown op \(command.op)\n".utf8))
    }
}
await server.stop()
output.sync {}
_exit(0)
