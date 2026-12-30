package io.github.braeubjoern.vibelife.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;

/**
 * The dashboard of the chosen server (http://host:port/dash) in full screen. The screen stays on.
 * If the server is gone (restart, update), the page is loaded again every few seconds.
 * Back returns to the server choice. The dashboard has its own reload button in its top bar.
 */
public class DashActivity extends Activity {
    static final String EXTRA_URL = "url";
    private static final long RETRY_MS = 3000;
    private static final long STOP_MS = 5000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView web;
    private TextView notice;
    private String base;
    private boolean stopping;

    @SuppressLint("SetJavaScriptEnabled") // the dashboard is a JavaScript page of the chosen server
    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        base = getIntent().getStringExtra(EXTRA_URL);
        if (base == null) {
            finish();
            return;
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.bg));
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.bg));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        // The page comes from the network only: no access to files or content providers of the TV
        // (allowed by default before Android 11).
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        // Tells the dashboard it runs in the TV app, which is full screen already: it hides its fullscreen button.
        // keeps the old name: display.js and fx.js look for this token
        s.setUserAgentString(s.getUserAgentString() + " VibeLifeTV/" + BuildConfig.VERSION_NAME);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // The TV only shows the dashboard: links (addresses, About, …) open nothing.
                Uri u = request.getUrl();
                boolean same = Uri.parse(base).getAuthority().equals(u.getAuthority());
                return !(same && "/dash".equals(u.getPath()));
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                notice.setVisibility(View.GONE);
                web.requestFocus(); // the dashboard focuses its reload button
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError err) {
                if (!request.isForMainFrame() || stopping) return;
                notice.setVisibility(View.VISIBLE);
                main.removeCallbacksAndMessages(null);
                main.postDelayed(DashActivity.this::load, RETRY_MS);
            }
        });
        // Only for the server on this TV: the dashboard then offers to stop it (display.js).
        if (ServerService.LOCAL_URL.equals(base)) web.addJavascriptInterface(new Bridge(), "FortyfallTv");
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        notice = new TextView(this);
        notice.setText(R.string.connection_lost);
        notice.setTextColor(Color.WHITE);
        notice.setTextSize(22);
        notice.setGravity(Gravity.CENTER);
        notice.setBackgroundColor(0xCC0D1019);
        notice.setVisibility(View.GONE);
        root.addView(notice, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        setContentView(root);
        fullScreen();
        load();
        Toast.makeText(this, R.string.back_hint, Toast.LENGTH_LONG).show();
    }

    /** What the dashboard of this TV's own server can ask of the app. Called on a thread of the web view. */
    private final class Bridge {
        @JavascriptInterface
        public void stopServer() {
            main.post(DashActivity.this::askStop);
        }
    }

    private void askStop() {
        if (stopping || isFinishing()) return;
        new AlertDialog.Builder(this)
                .setMessage(R.string.server_stop_q)
                .setPositiveButton(R.string.server_stop_yes, (d, w) -> stopServer())
                .setNegativeButton(R.string.pin_cancel, null)
                .show();
    }

    /** Stops the server and goes back to the server choice once it no longer answers, so that it is not listed as running. */
    private void stopServer() {
        stopping = true;
        notice.setText(R.string.server_stopping);
        notice.setVisibility(View.VISIBLE);
        ServerService.stop(this);
        SharedPreferences prefs = getSharedPreferences(MainActivity.PREFS, MODE_PRIVATE);
        if (base.equals(prefs.getString(MainActivity.LAST, null))) prefs.edit().remove(MainActivity.LAST).apply();
        new Thread(() -> {
            long end = SystemClock.elapsedRealtime() + STOP_MS;
            while (SystemClock.elapsedRealtime() < end && Discovery.probe(ServerService.LOCAL_URL, 500) != null) SystemClock.sleep(200);
            runOnUiThread(this::finish);
        }).start();
    }

    private void load() {
        if (web != null) web.loadUrl(base + "/dash");
    }

    @SuppressWarnings("deprecation") // the system UI flags: the way before Android 11
    private void fullScreen() {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
