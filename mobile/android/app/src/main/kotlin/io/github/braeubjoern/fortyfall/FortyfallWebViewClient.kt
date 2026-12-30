package io.github.braeubjoern.fortyfall

import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import com.getcapacitor.Bridge
import com.getcapacitor.BridgeWebViewClient
import java.io.IOException

// Capacitor serves a path without an extension only as the start page, or not at all (html5mode is off), and asks
// the RouteProcessor only for paths with one. So the pages of the app's routes are served here, from the same
// routes.json, as the asset of their page. Every other request goes to Capacitor as before.
class FortyfallWebViewClient(
    private val bridge: Bridge,
    private val routes: FortyfallRoutes,
) : BridgeWebViewClient(bridge) {

    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        val page = request.url.path?.let { routes.pageFor(it) }
        if (page == null || request.method != "GET" || request.url.host != bridge.host) {
            return super.shouldInterceptRequest(view, request)
        }
        return try {
            WebResourceResponse("text/html", "utf-8", view.context.assets.open("public/$page"))
        } catch (e: IOException) {
            super.shouldInterceptRequest(view, request)
        }
    }

    // The process of the page is gone: too little memory, or a server's page in the same process crashed it. Without
    // this the system ends the app. The start screen comes back, the saved game is still there.
    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
        super.onRenderProcessGone(view, detail)
        bridge.activity.runOnUiThread { bridge.activity.recreate() }
        return true
    }
}
