package io.github.braeubjoern.fortyfall

import io.github.braeubjoern.fortyfall.lan.LanFile
import io.github.braeubjoern.fortyfall.lan.LanFiles
import java.io.IOException
import java.io.InputStream
import java.util.concurrent.ConcurrentHashMap

// A folder of the assets, by path relative to the folder. A missing path throws IOException.
internal interface AssetFolder {
    fun open(path: String): InputStream

    // What list gives for a folder: its entries. A file or a missing path gives an empty array.
    fun list(path: String): Array<String>

    // The length of a file that the APK stores uncompressed, or null: a compressed file has no length without reading it.
    fun knownLength(path: String): Long?
}

// The pages of the LAN server: the files of one folder of the assets, served by path under that folder.
internal class AssetLanFiles(private val folder: AssetFolder, private val root: String) : LanFiles {
    // The lengths of compressed files are counted once: the answer needs Content-Length, but the file is not kept.
    private val lengths = ConcurrentHashMap<String, Long>()

    override fun open(path: String): LanFile? {
        val full = "$root/$path"
        if (folder.list(full).isNotEmpty()) return null
        val length = try {
            lengths[full] ?: (folder.knownLength(full) ?: countBytes(full)).also { lengths[full] = it }
        } catch (e: IOException) {
            return null
        }
        return LanFile(length) { folder.open(full) }
    }

    private fun countBytes(full: String): Long {
        folder.open(full).use { input ->
            val buffer = ByteArray(8192)
            var total = 0L
            while (true) {
                val n = input.read(buffer)
                if (n < 0) return total
                total += n
            }
        }
    }
}
