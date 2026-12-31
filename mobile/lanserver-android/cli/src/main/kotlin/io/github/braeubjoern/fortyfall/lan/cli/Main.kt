package io.github.braeubjoern.fortyfall.lan.cli

import io.github.braeubjoern.fortyfall.lan.DirectoryFiles
import io.github.braeubjoern.fortyfall.lan.LanErrorCode
import io.github.braeubjoern.fortyfall.lan.LanException
import io.github.braeubjoern.fortyfall.lan.LanListener
import io.github.braeubjoern.fortyfall.lan.LanServer
import java.io.File
import java.io.FileDescriptor
import java.io.FileOutputStream
import java.io.InputStreamReader
import java.io.PrintStream
import kotlin.system.exitProcess

// The program of the conformance suite (mobile/conformance/bridge.mjs): it serves a lan/ folder with the network
// part and speaks JSON lines. Out, one per line: {"ev":"ready","port":n}, then open, message and close events.
// In, one per line: {"op":"send","id","text"}, {"op":"close","id"} and {"op":"stop"}, which ends the program.
// Logs and errors go to stderr. The routes are those of mobile/routes.json ("lan").

private val ROUTES = mapOf("/play" to "play.html", "/about" to "about.html", "/dash" to "dashboard.html")

private val out = PrintStream(FileOutputStream(FileDescriptor.out), true, "UTF-8")

fun main(args: Array<String>) {
    val port = option(args, "--port")?.toIntOrNull() ?: fail("usage: lanserver --port <n> --root <lan folder>")
    val root = File(option(args, "--root") ?: fail("usage: lanserver --port <n> --root <lan folder>"))
    val listener = object : LanListener {
        override fun open(id: String) = emit("""{"ev":"open","id":${quote(id)}}""")
        override fun message(id: String, text: String) = emit("""{"ev":"message","id":${quote(id)},"text":${quote(text)}}""")
        override fun close(id: String) = emit("""{"ev":"close","id":${quote(id)}}""")
        override fun stopped(reason: LanErrorCode, message: String) {
            System.err.println("the server stopped: $reason $message")
        }
    }
    val server = LanServer(DirectoryFiles(root), listener, ROUTES)
    val started = try {
        server.start(port)
    } catch (e: LanException) {
        fail("cannot start: ${e.code} ${e.message}")
    }
    emit("""{"ev":"ready","port":${started.port}}""")
    val input = InputStreamReader(System.`in`, Charsets.UTF_8).buffered()
    while (true) {
        val line = input.readLine() ?: break
        val cmd = parseFlatObject(line)
        when (cmd["op"]) {
            "send" -> server.send(cmd["id"].orEmpty(), cmd["text"].orEmpty())
            "close" -> server.close(cmd["id"].orEmpty())
            "stop" -> {
                server.stop()
                out.flush()
                exitProcess(0)
            }
            else -> System.err.println("unknown command: $line")
        }
    }
    server.stop()
    exitProcess(0)
}

private fun emit(line: String) {
    synchronized(out) {
        out.print(line)
        out.print("\n")
        out.flush()
    }
}

private fun option(args: Array<String>, name: String): String? {
    val i = args.indexOf(name)
    return if (i >= 0 && i + 1 < args.size) args[i + 1] else null
}

private fun fail(message: String): Nothing {
    System.err.println(message)
    exitProcess(1)
}

/**
 * A JSON string, escaped for one line. Line breaks that some readers split on (U+2028 and U+2029 among them)
 * are escaped too, so that one message is one line.
 */
internal fun quote(s: String): String {
    val sb = StringBuilder("\"")
    for (c in s) {
        when {
            c == '"' -> sb.append("\\\"")
            c == '\\' -> sb.append("\\\\")
            c < ' ' || c in '\u007f'..'\u009f' || c == '\u2028' || c == '\u2029' ->
                sb.append(String.format("\\u%04x", c.code))
            else -> sb.append(c)
        }
    }
    return sb.append('"').toString()
}

/** The string values of a flat JSON object; other values are read and left out. */
internal fun parseFlatObject(text: String): Map<String, String> {
    val p = Json(text)
    val result = HashMap<String, String>()
    p.skipSpace()
    p.expect('{')
    p.skipSpace()
    if (p.peek() == '}') return result
    while (true) {
        val key = p.string()
        p.skipSpace()
        p.expect(':')
        p.skipSpace()
        if (p.peek() == '"') result[key] = p.string() else p.skipValue()
        p.skipSpace()
        if (p.peek() == ',') { p.next(); p.skipSpace(); continue }
        p.expect('}')
        return result
    }
}

private class Json(private val s: String) {
    private var i = 0

    fun peek(): Char = if (i < s.length) s[i] else '\u0000'
    fun next(): Char = s[i++]

    fun skipSpace() {
        while (i < s.length && s[i].isWhitespace()) i++
    }

    fun expect(c: Char) {
        if (peek() != c) throw IllegalArgumentException("expected $c at $i in $s")
        i++
    }

    fun string(): String {
        expect('"')
        val sb = StringBuilder()
        while (true) {
            val c = next()
            when (c) {
                '"' -> return sb.toString()
                '\\' -> when (val e = next()) {
                    'n' -> sb.append('\n')
                    't' -> sb.append('\t')
                    'r' -> sb.append('\r')
                    'b' -> sb.append('\b')
                    'f' -> sb.append('\u000c')
                    'u' -> {
                        sb.append(s.substring(i, i + 4).toInt(16).toChar())
                        i += 4
                    }
                    else -> sb.append(e)
                }
                else -> sb.append(c)
            }
        }
    }

    fun skipValue() {
        when (peek()) {
            '"' -> string()
            '{', '[' -> {
                var depth = 0
                do {
                    val c = next()
                    if (c == '"') { i--; string() } else if (c == '{' || c == '[') depth++ else if (c == '}' || c == ']') depth--
                } while (depth > 0)
            }
            else -> while (i < s.length && s[i] != ',' && s[i] != '}') i++
        }
    }
}
