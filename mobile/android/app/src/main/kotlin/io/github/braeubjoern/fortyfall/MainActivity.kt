package io.github.braeubjoern.fortyfall

import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.view.RoundedCorner
import android.view.View
import android.view.WindowManager
import androidx.core.graphics.Insets
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    // The shell goes up to the top edge while the status bar is hidden, and keeps clear of the camera itself (AppUiPlugin).
    var under = false
        set(value) {
            field = value
            ViewCompat.requestApplyInsets(findViewById(android.R.id.content))
        }
    private var lastCutout = emptyList<Float>()

    // For a server's page: like the shell's, but nothing at the top while the page starts below the status bar.
    val cutout: List<Float> get() = if (under) lastCutout else lastCutout.mapIndexed { i, v -> if (i < 4) 0f else v }

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        // The routes are read before the bridge is built in super.onCreate.
        val json = assets.open("public/routes.json").bufferedReader().use { it.readText() }
        val routes = FortyfallRoutes(FortyfallRoutes.parse(json))
        bridgeBuilder.setRouteProcessor(routes)
        // Registered before the bridge is built: the plugins are part of it.
        registerPlugin(LanHostPlugin::class.java)
        registerPlugin(AppUiPlugin::class.java)
        registerPlugin(ServerViewPlugin::class.java)
        registerPlugin(ServerSearchPlugin::class.java)
        super.onCreate(savedInstanceState)
        // Without any WebView there is no bridge: Capacitor shows its own page, and nothing is set up here.
        if (bridge == null) return
        // Beside a camera cutout the window goes on, also while the status bar is hidden (AppUiPlugin): without this the
        // system would leave a black strip there. The pages keep clear of it (tellCutout).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                } else {
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                }
            }
        }
        // The window is edge to edge: the content starts below the status bar and ends above the navigation bar
        // or the keyboard. The padding is the app's (Capacitor's SystemBars is off, see capacitor.config.json); the
        // dark background of the window shows behind the bars. The insets go on to the WebView as zero, so the
        // page's env(safe-area-inset-*) adds nothing on top of this padding.
        ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { view, insets ->
            val system = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            view.setPadding(system.left, if (under) 0 else bars.top, system.right, maxOf(bars.bottom, ime.bottom))
            tellCutout(insets, system)
            WindowInsetsCompat.Builder(insets)
                .setInsets(WindowInsetsCompat.Type.systemBars(), Insets.NONE)
                .setInsets(WindowInsetsCompat.Type.displayCutout(), Insets.NONE)
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                .build()
        }
        bridge.setWebViewClient(FortyfallWebViewClient(bridge, routes))
    }

    // Upright the camera is in the top edge. Sideways it is at a side: there and in the round corners the page keeps free
    // what the padding (system) does not cover.
    private fun tellCutout(insets: WindowInsetsCompat, system: Insets) {
        val left = system.left
        val upright = resources.configuration.orientation == Configuration.ORIENTATION_PORTRAIT
        val cut = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
        val top = cut.top
        val holes = insets.displayCutout?.boundingRects.orEmpty().filter { upright && it.top < top && it.bottom <= top }
        val radius = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            insets.toWindowInsets()?.getRoundedCorner(RoundedCorner.POSITION_TOP_LEFT)?.radius ?: 0
        } else {
            0
        }
        val round = if (upright) 0 else (radius * 0.35f).toInt() // enough for a button that is a little below the edge
        val px = resources.displayMetrics.density
        val now = listOf(
            (holes.minOfOrNull { it.left } ?: left) - left, (holes.maxOfOrNull { it.right } ?: left) - left,
            holes.maxOfOrNull { it.bottom } ?: 0, if (upright) radius else 0,
            if (upright) 0 else maxOf(cut.left, round) - system.left, if (upright) 0 else maxOf(cut.right, round) - system.right,
        ).map { maxOf(it, 0) / px }
        val same = now == lastCutout
        lastCutout = now
        (bridge.getPlugin("ServerView")?.instance as? ServerViewPlugin)?.cutout()
        if (!same) (bridge.getPlugin("AppUi")?.instance as? AppUiPlugin)?.cutout(now)
    }
}
