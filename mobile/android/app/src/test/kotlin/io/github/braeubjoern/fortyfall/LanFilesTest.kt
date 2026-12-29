package io.github.braeubjoern.fortyfall

import io.github.braeubjoern.fortyfall.lan.LanFile
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.FileNotFoundException
import java.io.InputStream

class LanFilesTest {
    // An asset folder on a map. A file with knownLength null is compressed in the APK: openFd gives no length.
    private class FakeAssets(private val files: Map<String, ByteArray>, private val compressed: Set<String> = emptySet()) : AssetFolder {
        val opened = mutableListOf<String>()
        private val directories = files.keys.flatMap { p -> p.split('/').dropLast(1).runningReduce { a, b -> "$a/$b" } }.toSet()

        override fun open(path: String): InputStream {
            opened.add(path)
            return ByteArrayInputStream(files[path] ?: throw FileNotFoundException(path))
        }

        override fun list(path: String): Array<String> {
            if (path !in directories) return emptyArray()
            return files.keys.filter { it.startsWith("$path/") }.map { it.removePrefix("$path/").substringBefore('/') }.distinct().toTypedArray()
        }

        override fun knownLength(path: String): Long? {
            val bytes = files[path] ?: throw FileNotFoundException(path)
            return if (path in compressed) null else bytes.size.toLong()
        }
    }

    private val page = "<!doctype html><p>play</p>".toByteArray()
    private val css = "body { margin: 0 }".toByteArray()

    private fun read(file: LanFile): ByteArray = file.bytes().use { it.readBytes() }

    @Test
    fun aFileOfTheRootHasItsLengthAndItsBytes() {
        val files = AssetLanFiles(FakeAssets(mapOf("lan/play.html" to page)), "lan")
        val file = files.open("play.html")!!
        assertEquals(page.size.toLong(), file.length)
        assertArrayEquals(page, read(file))
    }

    @Test
    fun aCompressedFileHasTheLengthItsBytesHave() {
        val assets = FakeAssets(mapOf("lan/css/play.css" to css), compressed = setOf("lan/css/play.css"))
        val file = AssetLanFiles(assets, "lan").open("css/play.css")!!
        assertEquals(css.size.toLong(), file.length)
        assertArrayEquals(css, read(file))
    }

    @Test
    fun theLengthOfACompressedFileIsCountedOnceAndNotStored() {
        val assets = FakeAssets(mapOf("lan/css/play.css" to css), compressed = setOf("lan/css/play.css"))
        val files = AssetLanFiles(assets, "lan")
        assertEquals(css.size.toLong(), files.open("css/play.css")!!.length)
        assertEquals(css.size.toLong(), files.open("css/play.css")!!.length)
        // one open to count, and nothing for the second answer: the length is cached
        assertEquals(listOf("lan/css/play.css"), assets.opened)
    }

    @Test
    fun aMissingFileIsNull() {
        assertNull(AssetLanFiles(FakeAssets(mapOf("lan/play.html" to page)), "lan").open("missing.html"))
    }

    @Test
    fun aFolderIsNotAFile() {
        assertNull(AssetLanFiles(FakeAssets(mapOf("lan/css/play.css" to css)), "lan").open("css"))
    }

    @Test
    fun aFileOutsideTheRootIsNotServed() {
        // The root is the only folder the files come from: a file of the app's other folders is not in the map.
        assertNull(AssetLanFiles(FakeAssets(mapOf("public/index.html" to page)), "lan").open("index.html"))
    }
}
