package io.github.braeubjoern.fortyfall

import java.util.concurrent.ConcurrentHashMap

// The phones that the LAN server has open, from its open and close events. A phone that is not here is skipped
// by send: its close event has told the shell already. The server itself drops such a message without a word.
internal class LanPhones {
    private val open = ConcurrentHashMap.newKeySet<String>()

    fun open(id: String) {
        open.add(id)
    }

    fun close(id: String) {
        open.remove(id)
    }

    fun has(id: String): Boolean = open.contains(id)

    // The ids of the list that are open, in the list's order: a phone that is gone is skipped.
    fun openOf(ids: List<String>): List<String> = ids.filter { open.contains(it) }

    fun clear() {
        open.clear()
    }
}
