package dev.veniceweb.mobile;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Hands-free talk. The studio's own full-duplex voice runs in a page (/handsfree/) that lives in a window of one
 * pixel: it keeps listening while the chat window is closed and other apps are used. This class is its body on the phone.
 */
final class Voice {
    interface Owner {
        void changed();
        /** The voice started a chat of its own. */
        void session(String id);
        void trouble(String text);
        /** spoken: how long the words before it took, in milliseconds. */
        void picture(int spoken, Got then);
        /** Everything the page tells, many times a second: for the character. */
        void lively(JSONObject o);
        void ended();
    }
    interface Got { void shot(JSONObject o); }

    static final String PAGE = "/handsfree/";
    String phase = "loading", caption = "", text = "연결하는 중", session;
    /** Seconds this model usually takes, or 0. */
    int wait;
    /** 0-1, smoothed where it is drawn. */
    float level;
    boolean muted, ready;

    private final Context c;
    private final Owner owner;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final WindowManager wm;
    private final AudioManager audio;
    private final FrameLayout box;
    private WebView web;
    private boolean loaded, over;
    private volatile String choice = "{}";
    /** Where the pages come from. */
    String base = "";
    private AudioFocusRequest focus;
    private final AudioManager.OnAudioFocusChangeListener quiet = change -> {};

    /** window: a full window context that may show overlays. */
    Voice(Context window, WindowManager wm, WindowManager.LayoutParams at, String session, Owner owner) throws Exception {
        c = window;
        this.wm = wm;
        this.owner = owner;
        this.session = session;
        audio = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        box = new FrameLayout(c);
        at.flags |= WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
        wm.addView(box, at);
    }

    /** The microphone is only given to a page over HTTPS: asks the server for that address when the app uses another one. */
    void start() {
        final String server = Prefs.server(c);
        if (server.startsWith("https://")) { load(server); return; }
        new Thread(() -> {
            String found = "", why = "";
            try { found = Prefs.clean(Net.json(c, "GET", "../access-info", null).optString("httpsUrl")); } catch (Throwable t) { why = Net.why(t); }
            final String url = found, error = why;
            main.post(() -> {
                if (over) return;
                if (url.startsWith("https://")) load(url);
                else fail(error.isEmpty() ? "핸즈프리는 https로 시작하는 서버 주소가 있어야 써요." : error);
            });
        }, "venice-voice").start();
    }

    @SuppressLint({ "SetJavaScriptEnabled", "AddJavascriptInterface" })
    private void load(final String server) {
        if (over) return;
        base = server;
        web = new WebView(c);
        web.setBackgroundColor(Color.TRANSPARENT);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new Page(), "VeniceVoice");
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest r) {
                boolean ours = Uri.parse(server).getHost() != null && Uri.parse(server).getHost().equals(r.getOrigin().getHost());
                for (String what : r.getResources())
                    if (ours && what.equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) { r.grant(new String[] { what }); return; }
                r.deny();
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) { if (r.isForMainFrame()) fail("서버에 닿지 않아요. PC와 VPN이 켜져 있는지 확인하세요."); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { fail("음성 기능이 멈췄어요. 마이크를 다시 눌러 주세요."); return true; }
        });
        // An older server answers with the studio itself: then nothing reports back
        main.postDelayed(() -> { if (!loaded) fail("PC의 VeniceWeb 서버를 다시 실행하면 쓸 수 있어요."); }, 25000);
        hold();
        main.postDelayed(call, 1000);
        box.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        web.loadUrl(server + PAGE);
    }

    /** What the page may use for the next words. */
    void choose(String chat, String model, String effort, boolean always, boolean camera, String voice, boolean character) {
        try {
            choice = new JSONObject().put("session", chat).put("model", model).put("effort", effort).put("always", always).put("camera", camera).put("voice", voice).put("character", character).toString();
        } catch (Exception ignored) {}
        if (!chat.equals(session)) {
            session = chat;
            run("handsfree.chat(" + JSONObject.quote(chat) + ")");
        }
    }
    void mute(boolean on) { muted = on; run("handsfree.mute(" + on + ")"); owner.changed(); }
    void hush() { run("handsfree.hush()"); }
    /** Lets the chosen voice be heard. */
    void sample() { run("handsfree.sample()"); }
    private void run(String js) { if (web != null && loaded && !over) web.evaluateJavascript("window.handsfree&&" + js, null); }

    void stop() {
        if (over) return;
        run("handsfree.stop()");
        over = true;
        main.removeCallbacks(call);
        release();
        final WebView w = web;
        web = null;
        main.postDelayed(() -> {
            if (w != null) { box.removeView(w); w.loadUrl("about:blank"); w.destroy(); }
            try { wm.removeViewImmediate(box); } catch (Exception ignored) {}
        }, 250);
        MicService.done(c, MicService.MIC);
        owner.ended();
    }
    private void fail(String why) {
        if (over) return;
        owner.trouble(why);
        stop();
    }

    // ---------- Other sounds ----------
    /** Music and videos pause, or they would be taken for the user's words. They may be started again by hand. */
    @SuppressWarnings("deprecation")
    private void hold() {
        if (Build.VERSION.SDK_INT >= 26) {
            focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                .setOnAudioFocusChangeListener(quiet, main).build();
            audio.requestAudioFocus(focus);
        } else audio.requestAudioFocus(quiet, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT);
    }
    @SuppressWarnings("deprecation")
    private void release() {
        if (Build.VERSION.SDK_INT >= 26) { if (focus != null) audio.abandonAudioFocusRequest(focus); } else audio.abandonAudioFocus(quiet);
    }
    /** A phone call takes the microphone. */
    private final Runnable call = new Runnable() {
        @Override public void run() {
            if (over) return;
            int mode = audio.getMode();
            if (mode == AudioManager.MODE_RINGTONE || mode == AudioManager.MODE_IN_CALL) { fail("전화가 와서 핸즈프리를 껐어요."); return; }
            main.postDelayed(this, 1000);
        }
    };

    /** What the page says and asks. */
    private final class Page {
        @JavascriptInterface public String choice() { return choice; }
        @JavascriptInterface public void shot(final String id, final int spoken) {
            main.post(() -> owner.picture(spoken, o -> run("handsfree.shot(" + JSONObject.quote(id) + "," + (o == null ? "null" : o.toString()) + ")")));
        }
        @JavascriptInterface public void event(final String json) {
            main.post(() -> {
                if (over) return;
                try { take(new JSONObject(json)); } catch (Exception ignored) {}
            });
        }
    }
    private void take(JSONObject o) {
        if (o.optBoolean("loaded")) { loaded = true; run("handsfree.start()"); if (muted) run("handsfree.mute(true)"); }
        if (o.optBoolean("ready")) ready = true;
        if (o.has("level")) level = (float) o.optDouble("level", 0);
        if (o.has("phase")) {
            phase = o.optString("phase");
            caption = o.optString("caption");
            text = o.optString("text");
            wait = o.optInt("wait");
        }
        owner.lively(o);
        if (o.has("mouth")) return;
        if (o.has("trouble")) owner.trouble(o.optString("trouble"));
        if (o.has("session")) {
            session = o.optString("session");
            owner.session(session);
        }
        if (o.has("end")) {
            if (o.optString("end").equals("idle")) owner.trouble("한동안 말이 없어서 핸즈프리를 껐어요.");
            stop();
            return;
        }
        // The level alone comes many times a second and needs no new layout
        if (o.length() > 1 || !o.has("level")) owner.changed();
    }

    /** What stands under the animation. */
    String status() {
        switch (phase) {
            case "loading": return text.isEmpty() ? "준비하는 중" : text;
            case "muted": return "마이크가 꺼져 있어요";
            case "hearing": return caption.isEmpty() ? "듣는 중" : caption;
            case "thinking": return wait > 3 ? "생각하는 중 · 보통 " + (wait < 90 ? wait + "초" : Math.round(wait / 60f) + "분") + "쯤 걸려요" : "생각하는 중";
            case "working": return "작업하는 중";
            case "speaking": return caption.isEmpty() ? "말하는 중" : caption;
            default: return "말해 보세요. 듣고 있어요";
        }
    }
    int color() {
        switch (phase) {
            case "hearing": return Glass.GREEN;
            case "speaking": return 0xFFC084FC;
            case "thinking": case "working": return Glass.INDIGO;
            case "loading": case "muted": return Glass.SOFT;
            default: return Glass.SKY;
        }
    }
}
