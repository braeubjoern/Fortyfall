package io.github.braeubjoern.fortyfall

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LanPhonesTest {
    @Test
    fun aPhoneIsKnownFromItsOpenUntilItsClose() {
        val phones = LanPhones()
        assertFalse(phones.has("1"))
        phones.open("1")
        phones.open("2")
        assertTrue(phones.has("1"))
        phones.close("1")
        assertFalse(phones.has("1"))
        assertTrue(phones.has("2"))
    }

    @Test
    fun clearForgetsEveryPhone() {
        val phones = LanPhones()
        phones.open("1")
        phones.clear()
        assertFalse(phones.has("1"))
    }

    @Test
    fun aCloseOfAnUnknownPhoneChangesNothing() {
        val phones = LanPhones()
        phones.open("3")
        phones.close("9")
        assertEquals(true, phones.has("3"))
    }

    @Test
    fun onlyTheOpenPhonesOfAListAreKeptInItsOrder() {
        val phones = LanPhones()
        phones.open("1")
        phones.open("2")
        assertEquals(listOf("2", "1"), phones.openOf(listOf("2", "9", "1")))
        assertEquals(emptyList<String>(), phones.openOf(emptyList()))
    }
}
