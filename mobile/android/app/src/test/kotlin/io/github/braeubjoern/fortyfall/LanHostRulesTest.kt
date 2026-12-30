package io.github.braeubjoern.fortyfall

import io.github.braeubjoern.fortyfall.lan.LanErrorCode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LanHostRulesTest {
    @Test
    fun theLocalNetworkPermissionIsAskedFromAndroid17Only() {
        assertFalse(LanHostRules.needsLocalNetworkPermission(26))
        assertFalse(LanHostRules.needsLocalNetworkPermission(36))
        assertTrue(LanHostRules.needsLocalNetworkPermission(37))
        assertTrue(LanHostRules.needsLocalNetworkPermission(38))
    }

    @Test
    fun aPortIsAnyOfTheTcpRange() {
        assertFalse(LanHostRules.isValidPort(0))
        assertTrue(LanHostRules.isValidPort(1))
        assertTrue(LanHostRules.isValidPort(18080))
        assertTrue(LanHostRules.isValidPort(65535))
        assertFalse(LanHostRules.isValidPort(65536))
        assertFalse(LanHostRules.isValidPort(-1))
    }

    @Test
    fun aRootIsAFolderNameOfTheAssets() {
        assertTrue(LanHostRules.isValidRoot("lan"))
        assertFalse(LanHostRules.isValidRoot(""))
        assertFalse(LanHostRules.isValidRoot("../lan"))
        assertFalse(LanHostRules.isValidRoot("lan/css"))
    }

    @Test
    fun theRejectCodesAreThoseOfTheShell() {
        assertEquals("PORT", LanHostRules.codeOf(LanErrorCode.PORT))
        assertEquals("NETWORK", LanHostRules.codeOf(LanErrorCode.NETWORK))
    }
}
