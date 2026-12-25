package dev.veniceweb.mobile;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Point;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.util.function.Supplier;
import org.json.JSONArray;
import org.json.JSONObject;

/** The 3D character that stands on the screen during a hands-free talk. It is drawn by a page of its own, apart from the voice. */
final class Figure {
    private final Hover box;
    private final Glass g;
    private final WebView web;
    private boolean large, over;
    private String state = "";

    @SuppressLint("SetJavaScriptEnabled")
    Figure(Context c, WindowManager wm, WindowManager.LayoutParams at, Supplier<Point> area, Glass g, String server) throws Exception {
        this.g = g;
        at.flags |= WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED;
        at.width = g.px(150);
        at.height = g.px(220);
        box = new Hover(c, wm, at, area, "figure", 0, .06f) {
            @Override public boolean onInterceptTouchEvent(android.view.MotionEvent e) { super.onInterceptTouchEvent(e); return true; }
        };
        box.setContentDescription("3D 캐릭터. 누르면 크기가 바뀌고, 끌면 옮겨져요");
        box.setOnClickListener(v -> { large = !large; box.size(g.px(large ? 250 : 150), g.px(large ? 366 : 220)); });
        web = new WebView(c);
        web.setBackgroundColor(Color.TRANSPARENT);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @Override public void onPageFinished(WebView v, String url) { if (!state.isEmpty()) run(state); }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { drop(); return true; }
        });
        box.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        if (!box.show()) { web.destroy(); throw new Exception("no window"); }
        web.loadUrl(server + Voice.PAGE + "character.html");
    }
    private void run(String js) { if (!over) web.evaluateJavascript("window.character&&" + js, null); }
    void state(String phase, String words, float level) {
        state = "character.state(" + JSONObject.quote(phase) + "," + JSONObject.quote(words) + "," + level + ")";
        run(state);
    }
    void mouth(JSONArray shape) { run("character.mouth(" + shape + ")"); }
    void see(int how) { if (!over) box.see(how); }
    void turned() { if (!over) box.turned(); }
    void drop() {
        if (over) return;
        over = true;
        box.drop();
        box.removeAllViews();
        web.destroy();
    }
}
