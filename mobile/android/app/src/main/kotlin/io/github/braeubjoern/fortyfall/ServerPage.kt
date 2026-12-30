package io.github.braeubjoern.fortyfall

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.net.http.SslError
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.webkit.ClientCertRequest
import android.webkit.GeolocationPermissions
import android.webkit.HttpAuthHandler
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ServiceWorkerClient
import android.webkit.ServiceWorkerController
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.io.ByteArrayInputStream

// The page of a server in a web view of its own. The server is not ours: the web view has no Capacitor bridge, no
// script interface, no files, and it stays on the one origin (ServerRules). Native code only runs the
// expressions below: two fixed ones that answer true or false, and one that hands over six numbers. UI thread only, except where a comment says otherwise.
internal class ServerPage(
    private val activity: AppCompatActivity,
    private val origin: String,
    menuLabel: String,
    private val events: Events,
) {
    interface Events {
        // The first page is there and can be shown.
        fun ready()
        // The first page could not be loaded.
        fun failed(failure: ServerProbe.Failure)
        fun menu()
        fun leave()
        fun crashed()
    }

    private val main = Handler(Looper.getMainLooper())
    private val strip = strip(menuLabel)
    private val root = LinearLayout(activity).apply {
        orientation = LinearLayout.VERTICAL
        setBackgroundColor(ContextCompat.getColor(activity, R.color.app_background))
        isClickable = true // no tap goes through to the shell
        visibility = View.INVISIBLE
        addView(strip, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
    }
    private val overlay = Overlay(activity, root)
    private var web: WebView? = null
    private var ready = false
    private var closed = false

    // Counts the main pages, so that a late answer of an older one is not used.
    private var load = 0
    private var loadFailed = false

    // The menu entry of the page, null when it is another page or did not load.
    val entry: String? get() = if (loadFailed) null else ServerRules.entryOf(web?.url)

    fun open(url: String) {
        val view = web ?: create().also { web = it }
        view.loadUrl(url)
    }

    fun show() = overlay.cover()

    fun close() {
        if (closed) return
        closed = true
        main.removeCallbacksAndMessages(null)
        overlay.remove()
        destroyWeb()
    }

    // Closes an open sheet or dialog of the page. False when there is none, or when the page does not answer.
    fun closeLayer(done: (Boolean) -> Unit) = ask(CLOSE_LAYER, done)

    // The page asks in its own look whether to leave. False: an older server, or the page does not answer.
    fun askLeave(done: (Boolean) -> Unit) = ask(ASK_LEAVE, done)

    // The page goes around the camera like the shell's own pages (setCut in public/themes.js). The strip does it here.
    fun tellCutout() {
        val cut = (activity as? MainActivity)?.cutout?.takeIf { it.size == AppUiPlugin.CUTOUT.size } ?: return
        val dp = activity.resources.displayMetrics.density
        strip.setPadding((cut[4] * dp).toInt(), (cut[2] * dp).toInt(), (cut[5] * dp).toInt(), 0)
        ask(setCut(cut)) {}
    }

    private fun ask(expression: String, done: (Boolean) -> Unit) {
        val view = web ?: return done(false)
        var answered = false
        val once = { value: Boolean ->
            if (!answered && !closed) {
                answered = true
                done(value)
            }
        }
        view.evaluateJavascript(expression) { once(it == "true") }
        main.postDelayed({ once(false) }, ANSWER_MS)
    }

    // A page of an older server has no menu button of its own: then the strip above it has one. A page can add its
    // button a moment after it is loaded, so the question is asked again before the strip comes, and after.
    private fun loaded() {
        val now = load
        val current = { then: () -> Unit -> if (now == load && !closed) then() }
        fun look(waits: List<Long>, last: Boolean) {
            ask(HAS_MENU) { has ->
                current {
                    if (has || last) {
                        strip.visibility = if (has) View.GONE else View.VISIBLE
                        if (!ready) {
                            ready = true
                            events.ready()
                        }
                    }
                    if (!has && waits.isNotEmpty()) main.postDelayed({ current { look(waits.drop(1), true) } }, waits[0])
                }
            }
        }
        look(listOf(400L, 1500L, 4000L), loadFailed)
    }

    private fun destroyWeb() {
        val view = web ?: return
        web = null
        root.removeView(view)
        view.stopLoading()
        view.destroy()
    }

    @SuppressLint("SetJavaScriptEnabled") // the game is a script; what it may reach is limited here
    private fun create(): WebView {
        val view = WebView(activity)
        limitStorage(view)
        view.setBackgroundColor(ContextCompat.getColor(activity, R.color.app_background))
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            @Suppress("DEPRECATION")
            allowFileAccessFromFileURLs = false
            @Suppress("DEPRECATION")
            allowUniversalAccessFromFileURLs = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            javaScriptCanOpenWindowsAutomatically = false
            // A new window loads in place, through shouldOverrideUrlLoading like every link.
            setSupportMultipleWindows(false)
            setGeolocationEnabled(false)
            userAgentString = "$userAgentString FortyfallApp/1"
        }
        view.setDownloadListener { _, _, _, _, _ -> } // no downloads
        view.webViewClient = Client()
        view.webChromeClient = Chrome()
        root.addView(view, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        return view
    }

    // The pages of servers get a profile of their own where the web view has profiles: their storage, cookies and
    // service workers are apart from the app's pages, and a crash of their process does not take the shell with it.
    // Must come before anything else is done with the web view. The storage is kept, separated by origin.
    private fun limitStorage(view: WebView) {
        val workers = if (WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            WebViewCompat.setProfile(view, PROFILE)
            ProfileStore.getInstance().getOrCreateProfile(PROFILE).serviceWorkerController
        } else {
            // One for the whole app: this replaces Capacitor's. The app's own pages have no service worker.
            ServiceWorkerController.getInstance()
        }
        workers.serviceWorkerWebSettings.apply {
            allowContentAccess = false
            allowFileAccess = false
        }
        workers.setServiceWorkerClient(object : ServiceWorkerClient() {
            override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? =
                if (ServerRules.mayRequest(request.url.toString(), origin, false)) null else refusal()
        })
    }

    private fun openInBrowser(url: Uri) {
        try {
            activity.startActivity(Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (e: ActivityNotFoundException) {
            // no browser: the link does nothing
        } catch (e: SecurityException) {
            // the same for an app that does not let itself be opened
        }
    }

    private fun strip(label: String): View {
        val dp = activity.resources.displayMetrics.density
        val button = Button(activity, null, android.R.attr.borderlessButtonStyle).apply {
            text = activity.getString(R.string.menu_button, label)
            contentDescription = label
            isAllCaps = false
            textSize = 16f
            setTextColor(ContextCompat.getColor(activity, R.color.native_text))
            minHeight = (44 * dp).toInt()
            minimumHeight = minHeight
            setPadding((16 * dp).toInt(), 0, (16 * dp).toInt(), 0)
            setOnClickListener { events.menu() }
        }
        return LinearLayout(activity).apply {
            gravity = Gravity.END
            visibility = View.GONE
            addView(button, LinearLayout.LayoutParams(WRAP_CONTENT, (44 * dp).toInt()))
        }
    }

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
            when (ServerRules.navigation(request.url.toString(), origin, request.isForMainFrame, request.hasGesture())) {
                ServerRules.Nav.LOAD -> false
                ServerRules.Nav.MENU -> true.also { if (ready) events.menu() }
                // Later: it ends the web view that is asking.
                ServerRules.Nav.LEAVE -> true.also { if (ready) main.post { events.leave() } }
                ServerRules.Nav.BROWSER -> true.also { openInBrowser(request.url) }
                ServerRules.Nav.DROP -> true
            }

        // On a thread of the web view. Android asks here for each request, but not again after a redirect.
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
            if (ServerRules.mayRequest(request.url.toString(), origin, request.isForMainFrame)) null else refusal()

        override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
            load += 1
            loadFailed = false
            // What got here past the checks above (about:blank, blob:, a form that was sent on) goes back.
            if (ServerRules.origin(url) != origin) {
                view.stopLoading()
                view.loadUrl(origin + ServerRules.DEFAULT_PAGE)
            }
        }

        override fun onPageCommitVisible(view: WebView, url: String) {
            if (view === web) tellCutout()
        }

        override fun onPageFinished(view: WebView, url: String) {
            if (view !== web || ServerRules.origin(url) != origin) return
            tellCutout()
            loaded()
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) {
                fail(if (error.errorCode == ERROR_FAILED_SSL_HANDSHAKE) ServerProbe.Failure.CERT else ServerProbe.Failure.UNREACHABLE)
            }
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
            if (request.isForMainFrame) fail(ServerProbe.Failure.NOT_FORTYFALL)
        }

        // A bad certificate always ends the load, there is no way around it.
        @SuppressLint("WebViewClientOnReceivedSslError")
        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
            handler.cancel()
            if (ServerRules.origin(error.url) == origin) fail(ServerProbe.Failure.CERT)
        }

        override fun onReceivedHttpAuthRequest(view: WebView, handler: HttpAuthHandler, host: String?, realm: String?) = handler.cancel()

        override fun onReceivedClientCertRequest(view: WebView, request: ClientCertRequest) = request.cancel()

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (view === web) {
                load += 1
                destroyWeb()
                events.crashed()
            }
            return true // else the system ends the whole app
        }

        private fun fail(failure: ServerProbe.Failure) {
            loadFailed = true
            if (!ready && !closed) events.failed(failure)
        }
    }

    // Everything a page can ask for is refused. Its own dialogs too: a page could hold the player with them, and
    // the game has dialogs of its own.
    private class Chrome : WebChromeClient() {
        override fun onPermissionRequest(request: PermissionRequest) = request.deny()

        override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) =
            callback.invoke(origin, false, false)

        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            callback.onReceiveValue(null)
            return true
        }

        override fun onJsAlert(view: WebView, url: String?, message: String?, result: JsResult) = refuse(result)

        override fun onJsConfirm(view: WebView, url: String?, message: String?, result: JsResult) = refuse(result)

        override fun onJsPrompt(view: WebView, url: String?, message: String?, value: String?, result: JsPromptResult) = refuse(result)

        // Leaving is never held up by the page.
        override fun onJsBeforeUnload(view: WebView, url: String?, message: String?, result: JsResult): Boolean {
            result.confirm()
            return true
        }

        private fun refuse(result: JsResult): Boolean {
            result.cancel()
            return true
        }
    }

    private companion object {
        const val PROFILE = "servers"
        const val ANSWER_MS = 500L

        // The only scripts the app runs in the page.
        const val HAS_MENU = "!!document.querySelector('[data-app-menu]')"
        const val CLOSE_LAYER = "!!(window.VL && VL.closeLayer && VL.closeLayer())"
        const val ASK_LEAVE = "!!(window.VL && VL.pageState && VL.askLeave && (VL.askLeave(), true))"

        fun setCut(values: List<Float>): String {
            val cut = AppUiPlugin.CUTOUT.zip(values).joinToString(",") { (name, value) -> "$name:$value" }
            return "window.VLThemes && VLThemes.setCut && VLThemes.setCut({$cut})"
        }

        fun refusal() = WebResourceResponse("text/plain", "utf-8", 403, "Refused", emptyMap(), ByteArrayInputStream(ByteArray(0)))
    }
}
