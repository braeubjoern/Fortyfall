package io.github.braeubjoern.fortyfall

import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class QrDecoderTest {
    private val text = "http://192.168.1.5:3000/play?claim=ab12"

    // A camera picture with a code in it; each line has some bytes more than the picture is wide.
    private fun picture(dark: Int, light: Int, turned: Boolean = false): ByteArray {
        val code = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, SIZE, SIZE)
        val luma = ByteArray(STRIDE * HEIGHT) { light.toByte() }
        for (y in 0 until SIZE) for (x in 0 until SIZE) {
            val on = if (turned) code.get(y, SIZE - 1 - x) else code.get(x, y)
            if (on) luma[(y + 100) * STRIDE + x + 200] = dark.toByte()
        }
        return luma
    }

    @Test
    fun aCodeIsReadWithPaddedLinesTurnedAndInverted() {
        val decoder = QrDecoder()
        assertNull(decoder.decode(ByteArray(STRIDE * HEIGHT), STRIDE, WIDTH, HEIGHT))
        assertEquals(text, decoder.decode(picture(20, 230), STRIDE, WIDTH, HEIGHT))
        assertEquals(text, decoder.decode(picture(20, 230, turned = true), STRIDE, WIDTH, HEIGHT))
        assertEquals(text, decoder.decode(picture(230, 20), STRIDE, WIDTH, HEIGHT))
    }

    private companion object {
        const val WIDTH = 1280
        const val HEIGHT = 720
        const val STRIDE = 1344
        const val SIZE = 400
    }
}
