package app.flowreader.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;

/** Shows the bundled reading page full screen and hands it the keys of the remote. */
public class MainActivity extends Activity {
  /** Reserved by Google for pages bundled in an app. Modules do not load from file addresses. */
  private static final String HOST = "appassets.androidplatform.net";
  private WebView web;

  @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    web = new WebView(this);
    web.setBackgroundColor(Color.BLACK);
    if (Build.VERSION.SDK_INT >= 26) web.setDefaultFocusHighlightEnabled(false);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setUseWideViewPort(true);
    s.setTextZoom(100);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    web.addJavascriptInterface(new Bridge(), "FlowTV");
    web.setWebViewClient(new Pages());
    setContentView(web);
    web.requestFocus();
    web.loadUrl("https://" + HOST + "/index.html");
  }

  private final class Pages extends WebViewClient {
    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
      String path = request.getUrl().getPath(), host = request.getUrl().getHost();
      // The reader's own database is the only thing that comes from the network.
      if ("https".equals(request.getUrl().getScheme()) && host != null && (host.endsWith(".firebasedatabase.app") || host.endsWith(".firebaseio.com"))) return null;
      if (HOST.equals(host) && path != null) {
        try {
          return new WebResourceResponse(type(path), path.endsWith(".woff2") ? null : "utf-8", getAssets().open("web" + path));
        } catch (IOException e) {
          // Falls through to "not found".
        }
      }
      return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
      return true;
    }

    @Override
    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
      finish();
      return true;
    }
  }

  private static String type(String path) {
    if (path.endsWith(".html")) return "text/html";
    if (path.endsWith(".js")) return "text/javascript";
    if (path.endsWith(".css")) return "text/css";
    if (path.endsWith(".woff2")) return "font/woff2";
    return "application/octet-stream";
  }

  private final class Bridge {
    /** The screen saver waits only while the text moves. */
    @JavascriptInterface
    public void awake(final boolean on) {
      runOnUiThread(() -> {
        if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
      });
    }
  }

  private static String name(int code) {
    switch (code) {
      case KeyEvent.KEYCODE_DPAD_UP: return "ArrowUp";
      case KeyEvent.KEYCODE_DPAD_DOWN: return "ArrowDown";
      case KeyEvent.KEYCODE_DPAD_LEFT: return "ArrowLeft";
      case KeyEvent.KEYCODE_DPAD_RIGHT: return "ArrowRight";
      case KeyEvent.KEYCODE_DPAD_CENTER:
      case KeyEvent.KEYCODE_ENTER:
      case KeyEvent.KEYCODE_NUMPAD_ENTER:
      case KeyEvent.KEYCODE_BUTTON_A: return "Enter";
      case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
      case KeyEvent.KEYCODE_MEDIA_PLAY:
      case KeyEvent.KEYCODE_MEDIA_PAUSE: return "MediaPlayPause";
      case KeyEvent.KEYCODE_BACK: return "GoBack";
      default: return null;
    }
  }

  /** WebView versions differ in what they do with these keys, so the page always gets them from here. */
  @Override
  public boolean dispatchKeyEvent(KeyEvent e) {
    final String key = name(e.getKeyCode());
    if (key == null) return super.dispatchKeyEvent(e);
    final boolean back = key.equals("GoBack"), repeat = e.getRepeatCount() > 0;
    if (e.getAction() == KeyEvent.ACTION_DOWN && !(back && repeat)) {
      web.evaluateJavascript("window.dispatchEvent(new KeyboardEvent('keydown',{key:'" + key + "',repeat:" + repeat + ",cancelable:true}))", (kept) -> {
        // "false" means that the page used the key.
        if (back && !"false".equals(kept)) finish();
      });
    }
    return true;
  }

  @Override
  public void onWindowFocusChanged(boolean focused) {
    super.onWindowFocusChanged(focused);
    if (focused) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
  }

  @Override
  protected void onPause() {
    web.onPause();
    super.onPause();
  }

  @Override
  protected void onResume() {
    super.onResume();
    web.onResume();
  }

  @Override
  protected void onDestroy() {
    web.destroy();
    super.onDestroy();
  }
}
