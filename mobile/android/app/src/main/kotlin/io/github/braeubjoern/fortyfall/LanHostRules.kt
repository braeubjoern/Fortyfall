package io.github.braeubjoern.fortyfall

import io.github.braeubjoern.fortyfall.lan.LanErrorCode

// The decisions of the LanHost plugin that need no Android classes, so that the unit tests can check them.
internal object LanHostRules {
    // ACCESS_LOCAL_NETWORK exists from Android 17 on; before, the app is not asked for it.
    private const val LOCAL_NETWORK_SDK = 37

    fun needsLocalNetworkPermission(sdk: Int): Boolean = sdk >= LOCAL_NETWORK_SDK

    fun isValidPort(port: Int): Boolean = port in 1..65535

    // The folder of the pages in the assets: a plain name, never a path.
    fun isValidRoot(root: String): Boolean = Regex("^[a-z0-9-]{1,32}$").matches(root)

    // The code of a reject, as native.js reads it: PORT or NETWORK.
    fun codeOf(error: LanErrorCode): String = error.name
}
