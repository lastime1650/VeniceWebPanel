package dev.veniceweb.mobile;

import android.animation.ValueAnimator;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.graphics.Rect;
import android.graphics.RectF;
import android.hardware.display.DisplayManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.Editable;
import android.text.InputType;
import android.text.TextUtils;
import android.text.TextWatcher;
import android.text.method.LinkMovementMethod;
import android.util.Base64;
import android.view.ContextThemeWrapper;
import android.view.Display;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The chat that floats over the other apps: a circle at the edge, and the small window it opens. The window takes the
 * keyboard only while something is typed into it, so the app underneath stays usable.
 */
final class Bubble implements Chat.Listener {
    private static final int SIZE = 56;
    private final ControlService service;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Context c;
    private final WindowManager wm;
    private final Glass g;
    private final Chat chat;

    private Orb orb;
    private WindowManager.LayoutParams orbAt;
    private View bin, note;
    private Panel panel;
    private WindowManager.LayoutParams panelAt;
    private Voice voice;
    private volatile Camera camera;
    private Figure figure;
    private JSONArray voices;
    private String standard = "";
    private boolean opened, dismissed, unread;
    private JSONObject shot;
    private boolean sharing;

    Bubble(ControlService service) {
        this.service = service;
        Context app = service.getApplicationContext();
        if (Build.VERSION.SDK_INT >= 30) {
            Display d = ((DisplayManager) app.getSystemService(Context.DISPLAY_SERVICE)).getDisplay(Display.DEFAULT_DISPLAY);
            app = app.createDisplayContext(d).createWindowContext(WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, null);
        }
        c = new ContextThemeWrapper(app, R.style.Venice);
        wm = (WindowManager) app.getSystemService(Context.WINDOW_SERVICE);
        g = new Glass(c);
        chat = new Chat(c, this);
    }

    static boolean allowed(Context c) { return Settings.canDrawOverlays(c); }
    static boolean on(Context c) { return Prefs.of(c).getBoolean("bubble", true); }

    // ---------- When it is there ----------
    /** Shows or removes everything to match the state of the app. */
    void update() {
        boolean wanted = Link.state != Link.OFF && on(service) && allowed(service) && !dismissed && !MainActivity.shown;
        if (wanted) show(); else gone();
        if (Link.state == Link.OFF || dismissed) { unlisten(); unwatch(); }
    }

    // ---------- Hands-free ----------
    void trouble(String text) {
        chat.trouble = text;
        if (!opened) Toast.makeText(service.getApplicationContext(), text, Toast.LENGTH_LONG).show();
        changed();
    }
    /** From the microphone button: the way leads over a screen of the app, see VoiceActivity. */
    private void microphone() {
        if (voice != null) { unlisten(); return; }
        chat.trouble = "";
        try { VoiceActivity.open(service, MicService.MIC); } catch (RuntimeException e) { trouble("마이크를 켜지 못했어요."); }
    }
    void listen() {
        if (voice != null) return;
        if (!allowed(service) || Link.state == Link.OFF) { MicService.done(service, MicService.MIC); return; }
        Sample.stop();
        try {
            voice = new Voice(c, wm, at(1, 1, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED), chat.session, new Voice.Owner() {
                @Override public void changed() { Bubble.this.changed(); }
                @Override public void session(String id) { if (!id.equals(chat.session)) chat.go(id); }
                @Override public void trouble(String text) { Bubble.this.trouble(text); }
                @Override public void picture(int spoken, Voice.Got then) { gather(always(), spoken, null, then::shot); }
                @Override public void lively(JSONObject o) {
                    if (figure == null || voice == null) return;
                    if (o.has("mouth")) figure.mouth(o.optJSONArray("mouth"));
                    else if (o.has("phase") || voice.phase.equals("hearing")) figure.state(voice.phase, voice.caption, voice.level);
                }
                @Override public void ended() { voice = null; Bubble.this.changed(); }
            });
            choose();
            voice.start();
        } catch (Exception e) {
            voice = null;
            MicService.done(service, MicService.MIC);
            trouble("핸즈프리를 켜지 못했어요.");
        }
        changed();
    }
    void unlisten() { if (voice != null) voice.stop(); }
    private boolean always() { return Prefs.of(c).getBoolean("always", false); }
    private boolean character() { return Prefs.of(c).getBoolean("character", false); }
    private String speaks() { return Prefs.of(c).getString("voice", ""); }
    private void choose() {
        if (voice != null) voice.choose(chat.session, chat.model, chat.effort, always(), camera != null, speaks(), figure != null);
    }

    // ---------- The 3D character ----------
    /** There while a talk runs and it is wanted; it comes after the voice is ready, which matters more. */
    private void embody() {
        boolean wanted = voice != null && voice.ready && character();
        if (wanted == (figure != null)) return;
        if (!wanted) { figure.drop(); figure = null; return; }
        try {
            figure = new Figure(c, wm, at(1, 1, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE), this::area, g, voice.base);
            figure.state(voice.phase, voice.caption, 0);
        } catch (Exception e) {
            Prefs.of(c).edit().putBoolean("character", false).apply();
            chat.trouble = "3D 캐릭터를 띄우지 못했어요.";
        }
    }

    // ---------- The camera ----------
    Camera camera() { return camera; }
    private void eye() {
        if (camera != null) { unwatch(); return; }
        chat.trouble = "";
        try { VoiceActivity.open(service, MicService.CAMERA); } catch (RuntimeException e) { trouble("카메라를 켜지 못했어요."); }
    }
    void watch() {
        if (camera != null) return;
        if (!allowed(service) || Link.state == Link.OFF) { MicService.done(service, MicService.CAMERA); return; }
        try {
            camera = new Camera(c, wm, at(1, 1, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE), this::area, g, new Camera.Owner() {
                @Override public void changed() { Bubble.this.changed(); }
                @Override public void trouble(String text) { Bubble.this.trouble(text); }
                @Override public void ended() { camera = null; MicService.done(service, MicService.CAMERA); Bubble.this.changed(); }
            });
        } catch (Exception e) {
            camera = null;
            MicService.done(service, MicService.CAMERA);
            trouble("카메라를 켜지 못했어요.");
        }
        changed();
    }
    void unwatch() { Camera k = camera; if (k != null) k.stop(); }
    /** What goes with a message: the screen when it is wanted (or the one kept before), and what the camera sees while it is on. */
    private void gather(boolean screen, final long spoken, JSONObject had, final Got then) {
        final Got more = o -> {
            final Camera k = camera;
            if (k == null) { then.shot(o); return; }
            new Thread(() -> {
                final JSONObject seen = k.seen(spoken);
                main.post(() -> {
                    JSONObject all = o;
                    if (seen != null) try { all = (o == null ? new JSONObject() : o).put("camera", seen); } catch (org.json.JSONException ignored) {}
                    then.shot(all);
                });
            }, "venice-seen").start();
        };
        if (screen) share(more); else more.shot(had);
    }
    /** The app was opened: a circle that was thrown away comes back afterwards. */
    void again() { dismissed = false; update(); }

    void destroy() {
        unlisten();
        unwatch();
        Sample.stop();
        gone();
        chat.stop();
    }
    private void gone() {
        close();
        drop(orb);
        orb = null;
        drop(bin);
        bin = null;
        drop(note);
        note = null;
        if (!chat.running) chat.stop();
    }
    private void drop(View v) { if (v != null) try { wm.removeViewImmediate(v); } catch (Exception ignored) {} }
    private boolean add(View v, WindowManager.LayoutParams p) {
        try { wm.addView(v, p); return true; } catch (Exception e) { return false; }
    }
    private void move(View v, WindowManager.LayoutParams p) { if (v != null && v.isAttachedToWindow()) try { wm.updateViewLayout(v, p); } catch (Exception ignored) {} }

    @SuppressWarnings("deprecation")
    private static WindowManager.LayoutParams at(int w, int h, int flags) {
        WindowManager.LayoutParams p = new WindowManager.LayoutParams(w, h,
            Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE, flags, PixelFormat.TRANSLUCENT);
        p.gravity = Gravity.TOP | Gravity.LEFT;
        p.setTitle("VeniceWeb");
        return p;
    }
    /** The part of the screen between the system bars. */
    @SuppressWarnings("deprecation")
    private Point area() {
        if (Build.VERSION.SDK_INT >= 30) {
            android.view.WindowMetrics m = wm.getCurrentWindowMetrics();
            android.graphics.Insets i = m.getWindowInsets().getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            Rect b = m.getBounds();
            return new Point(b.width() - i.left - i.right, b.height() - i.top - i.bottom);
        }
        Point p = new Point();
        wm.getDefaultDisplay().getSize(p);
        return p;
    }

    private void show() {
        if (orb != null) { orb.state(); return; }
        Point a = area();
        int s = g.px(SIZE);
        orbAt = at(s, s, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
        orbAt.x = Prefs.of(c).getBoolean("left", false) ? 0 : a.x - s;
        orbAt.y = Math.round(Math.max(0, Math.min(1, Prefs.of(c).getFloat("height", .38f))) * (a.y - s));
        orb = new Orb();
        if (!add(orb, orbAt)) { orb = null; return; }
        orb.state();
    }

    /** The phone was turned. */
    void turned() {
        if (orb != null) {
            Point a = area();
            int s = g.px(SIZE);
            orbAt.x = Prefs.of(c).getBoolean("left", false) ? 0 : a.x - s;
            orbAt.y = Math.round(Prefs.of(c).getFloat("height", .38f) * (a.y - s));
            move(orb, orbAt);
        }
        if (opened) { place(); move(panel, panelAt); }
        if (camera != null) camera.turned();
        if (figure != null) figure.turned();
    }
    private void hovers(int how) {
        if (camera != null) camera.see(how);
        if (figure != null) figure.see(how);
    }

    // ---------- The agent works on the screen ----------
    /** From the thread of the link: out of the way. A look only hides everything; an action also closes the window. */
    void aside(final boolean look) throws InterruptedException {
        final CountDownLatch done = new CountDownLatch(1);
        final long[] pause = { 0 };
        main.post(() -> {
            if (look) { if (hide()) pause[0] = 420; else if (orb != null || camera != null || figure != null) pause[0] = 120; }
            else {
                if (opened) { close(); pause[0] = 350; }
                if (orb != null) {
                    // Half clear, so the touches of the agent reach the app underneath (Android 12+)
                    orbAt.flags |= WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
                    orbAt.alpha = .5f;
                    move(orb, orbAt);
                    if (pause[0] == 0) pause[0] = 60;
                }
                hovers(Hover.CLEAR);
                drop(note);
                note = null;
            }
            done.countDown();
        });
        if (done.await(2, TimeUnit.SECONDS) && pause[0] > 0) Thread.sleep(pause[0]);
    }
    void back() {
        main.post(() -> {
            unhide();
            if (orb == null) return;
            orbAt.flags &= ~WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
            orbAt.alpha = 1;
            move(orb, orbAt);
        });
    }
    /** Invisible for a picture. True when the keyboard had to go as well. */
    private boolean hide() {
        boolean typing = opened && panel.focus(false);
        if (panel != null) panel.setVisibility(View.INVISIBLE);
        if (orb != null) orb.setVisibility(View.INVISIBLE);
        if (note != null) note.setVisibility(View.INVISIBLE);
        hovers(Hover.HIDDEN);
        return typing;
    }
    private void unhide() {
        if (panel != null) panel.setVisibility(View.VISIBLE);
        if (orb != null) orb.setVisibility(View.VISIBLE);
        if (note != null) note.setVisibility(View.VISIBLE);
        hovers(Hover.SHOWN);
    }

    private interface Got { void shot(JSONObject o); }
    /** What is on the screen behind this window. */
    private void share(final Got then) {
        if (sharing) { then.shot(null); return; }
        sharing = true;
        final boolean typing = hide();
        new Thread(() -> {
            JSONObject o = null;
            String error = "";
            try {
                Thread.sleep(typing ? 450 : 200);
                o = service.share();
            } catch (Throwable t) { error = t.getMessage() == null ? t.toString() : t.getMessage(); }
            final JSONObject got = o;
            final String why = error;
            main.post(() -> {
                sharing = false;
                unhide();
                if (got == null) chat.trouble = why;
                then.shot(got);
                changed();
            });
        }, "venice-share").start();
    }

    // ---------- The window ----------
    void open() {
        dismissed = false;
        if (!allowed(service) || Link.state == Link.OFF) {
            service.startActivity(new Intent(service, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return;
        }
        if (MainActivity.shown) { // from the notification while the app itself is in front: leave it first
            service.performGlobalAction(ControlService.GLOBAL_ACTION_HOME);
            main.postDelayed(() -> { if (!MainActivity.shown) open(); }, 700);
            return;
        }
        show();
        if (orb == null) return;
        if (opened) return;
        drop(note);
        note = null;
        unread = false;
        if (panel == null) panel = new Panel();
        place();
        if (!add(panel, panelAt)) return;
        opened = true;
        panel.setAlpha(0);
        panel.setTranslationY(g.px(18));
        panel.animate().alpha(1).translationY(0).setDuration(180).setInterpolator(new DecelerateInterpolator()).start();
        orb.state();
        chat.overview();
        chat.follow();
        panel.bottom = true;
        changed();
    }
    void close() {
        if (!opened) return;
        panel.focus(false);
        opened = false;
        drop(panel);
        if (orb != null) orb.state();
        if (!chat.running) chat.stop();
    }

    private void place() {
        Point a = area();
        boolean typing = panel.typing, flat = a.x > a.y;
        int w = Math.min(a.x - g.px(16), g.px(440));
        int h = flat ? a.y - g.px(typing ? 0 : 12) : Math.min(Math.round(a.y * (typing ? .47f : .58f)), g.px(typing ? 400 : 540));
        int flags = WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL | WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED
            | (typing ? 0 : WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
        int up = panelAt == null ? g.px(8) : panelAt.y;
        panelAt = at(w, h, flags);
        panelAt.gravity = Gravity.BOTTOM | (flat ? Gravity.RIGHT : Gravity.CENTER_HORIZONTAL);
        panelAt.y = Math.max(0, Math.min(a.y - h, up));
        // Above the keyboard
        if (Build.VERSION.SDK_INT >= 30) panelAt.setFitInsetsTypes(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
        panelAt.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE;
    }

    @Override public void changed() {
        embody();
        choose();
        if (orb != null) orb.state();
        if (opened) panel.fill();
    }
    @Override public void finished(Chat.Msg m) {
        if (opened) return;
        chat.stop();
        if (orb == null || voice != null) return; // it is being said
        unread = true;
        orb.state();
        String text = m == null ? "" : Rich.format(m.text).toString().replaceAll("\\s+", " ").trim();
        if (!text.isEmpty()) peek(text.length() > 110 ? text.substring(0, 110) + "…" : text);
    }

    /** The first words of an answer, beside the circle for a moment. */
    private void peek(String text) {
        drop(note);
        final TextView t = g.text(text, 13, Glass.TEXT, false);
        t.setMaxLines(3);
        t.setEllipsize(TextUtils.TruncateAt.END);
        t.setPadding(g.px(14), g.px(10), g.px(14), g.px(10));
        t.setBackground(g.pane(16, 0xF51A1F33, 0xF50F1220, 0x59FFFFFF));
        t.setOnClickListener(v -> open());
        Point a = area();
        int w = Math.min(g.px(260), a.x - g.px(SIZE + 24));
        WindowManager.LayoutParams p = at(w, ViewGroup.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
        p.x = orbAt.x < a.x / 2 ? g.px(SIZE + 6) : a.x - w - g.px(SIZE + 6);
        p.y = orbAt.y;
        note = t;
        if (!add(t, p)) { note = null; return; }
        main.postDelayed(() -> { if (note == t) { drop(t); note = null; } }, 7000);
    }

    /** The circle: the star, a turning ring while the agent works, a dot for an answer not seen yet. */
    private final class Orb extends FrameLayout {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final int slop = ViewConfiguration.get(c).getScaledTouchSlop();
        private final ValueAnimator spin = ValueAnimator.ofFloat(0, 360);
        private ValueAnimator glide;
        private float downX, downY;
        private int fromX, fromY;
        private boolean dragged, over;
        private final View star;

        Orb() {
            super(c);
            setWillNotDraw(false);
            star = g.spark(26);
            addView(star, new LayoutParams(g.px(26), g.px(26), Gravity.CENTER));
            setContentDescription("VeniceWeb 대화 열기");
            setClickable(true);
            spin.setDuration(1100);
            spin.setInterpolator(null);
            spin.setRepeatCount(ValueAnimator.INFINITE);
            spin.addUpdateListener(x -> invalidate());
        }
        void state() {
            star.setVisibility(voice == null ? VISIBLE : GONE);
            boolean busy = voice != null || chat.running || Link.state == Link.WORKING;
            if (busy && !spin.isStarted()) spin.start(); else if (!busy && spin.isStarted()) spin.cancel();
            setContentDescription(opened ? "VeniceWeb 대화 닫기" : unread ? "VeniceWeb 대화 열기, 새 답이 있어요" : "VeniceWeb 대화 열기");
            invalidate();
        }
        @Override protected void onDetachedFromWindow() { spin.cancel(); super.onDetachedFromWindow(); }
        @Override protected void onDraw(Canvas cv) {
            float k = g.dp, m = getWidth() / 2f, r = m - 4 * k;
            p.setStyle(Paint.Style.FILL);
            p.setColor(opened ? 0xF23A3F8F : 0xF0141829);
            p.setShadowLayer(3 * k, 0, k, 0x80000000);
            cv.drawCircle(m, m, r, p);
            p.clearShadowLayer();
            if (voice != null) { Wave.rings(cv, p, voice, m, m, r, k, true); return; }
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(k);
            p.setColor(Link.state == Link.FAILED ? 0x99FB7185 : 0x59FFFFFF);
            cv.drawCircle(m, m, r - k / 2, p);
            if (spin.isStarted()) {
                p.setStrokeWidth(2.5f * k);
                p.setStrokeCap(Paint.Cap.ROUND);
                p.setColor(chat.waiting ? Glass.AMBER : Glass.SKY);
                float at = (float) spin.getAnimatedValue();
                cv.drawArc(new RectF(m - r + 2 * k, m - r + 2 * k, m + r - 2 * k, m + r - 2 * k), at, 90, false, p);
            }
            if (unread) {
                p.setStyle(Paint.Style.FILL);
                p.setColor(Glass.ROSE);
                cv.drawCircle(getWidth() - 10 * k, 10 * k, 5.5f * k, p);
            }
        }

        @Override public boolean performClick() {
            super.performClick();
            if (opened) close(); else open();
            return true;
        }
        @Override public boolean onTouchEvent(MotionEvent e) {
            Point a = area();
            int s = g.px(SIZE);
            switch (e.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    if (glide != null) glide.cancel();
                    downX = e.getRawX();
                    downY = e.getRawY();
                    fromX = orbAt.x;
                    fromY = orbAt.y;
                    dragged = over = false;
                    return true;
                case MotionEvent.ACTION_MOVE: {
                    float dx = e.getRawX() - downX, dy = e.getRawY() - downY;
                    if (!dragged && Math.hypot(dx, dy) < slop) return true;
                    if (!dragged) { dragged = true; drop(note); note = null; binShow(); }
                    orbAt.x = Math.max(0, Math.min(a.x - s, Math.round(fromX + dx)));
                    orbAt.y = Math.max(0, Math.min(a.y - s, Math.round(fromY + dy)));
                    boolean now = orbAt.y > a.y - s - g.px(84) && Math.abs(orbAt.x + s / 2 - a.x / 2) < g.px(64);
                    if (now != over) { over = now; if (bin != null) { bin.setScaleX(over ? 1.25f : 1); bin.setScaleY(over ? 1.25f : 1); } }
                    move(this, orbAt);
                    return true;
                }
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    drop(bin);
                    bin = null;
                    if (!dragged) { if (e.getActionMasked() == MotionEvent.ACTION_UP) performClick(); return true; }
                    if (over) {
                        dismissed = true;
                        update();
                        Toast.makeText(service.getApplicationContext(), "알림의 \"대화 열기\"를 누르면 다시 나타나요", Toast.LENGTH_LONG).show();
                        return true;
                    }
                    final boolean left = orbAt.x + s / 2 < a.x / 2;
                    Prefs.of(c).edit().putBoolean("left", left).putFloat("height", orbAt.y / (float) Math.max(1, a.y - s)).apply();
                    glide = ValueAnimator.ofInt(orbAt.x, left ? 0 : a.x - s);
                    glide.setDuration(220);
                    glide.setInterpolator(new DecelerateInterpolator());
                    glide.addUpdateListener(v -> { orbAt.x = (int) v.getAnimatedValue(); move(Orb.this, orbAt); });
                    glide.start();
                    return true;
                default: return true;
            }
        }
        private void binShow() {
            TextView x = g.text("✕", 20, 0xFFFFFFFF, true);
            x.setGravity(Gravity.CENTER);
            x.setBackground(g.pane(32, 0xE6331520, 0xE61F0D16, 0x99FB7185));
            FrameLayout box = new FrameLayout(c);
            box.addView(x, new LayoutParams(g.px(56), g.px(56), Gravity.CENTER));
            WindowManager.LayoutParams q = at(g.px(76), g.px(76), WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE);
            q.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
            q.y = g.px(20);
            q.alpha = .8f;
            bin = box;
            if (!add(box, q)) bin = null;
        }
    }

    private final class Panel extends FrameLayout {
        private final LinearLayout list = g.column(), choices = g.column();
        private final ScrollView scroll = new ScrollView(c), picker = new ScrollView(c);
        private final TextView title, model, effort, auto, eye, tone, body, state, send, look, shotNote;
        private final LinearLayout extras, shotRow, foot, talk = g.column();
        private final TextView said, mute, hush, halt;
        private final View mic;
        private final ImageView thumb = new ImageView(c);
        private final EditText input = new EditText(c);
        private final Map<String, Line> lines = new HashMap<>();
        private String picking = "";
        boolean typing, bottom = true, gathering;

        Panel() {
            super(c);
            LinearLayout all = g.column();
            all.setBackground(g.pane(22, 0xF7141829, 0xF70A0C16, 0x59FFFFFF));
            all.setPadding(g.px(12), g.px(6), g.px(12), g.px(10));
            addView(all, new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

            LinearLayout top = g.row();
            title = g.text("새 대화", 14.5f, Glass.TEXT, true);
            title.setSingleLine(true);
            title.setEllipsize(TextUtils.TruncateAt.END);
            title.setGravity(Gravity.CENTER_VERTICAL);
            title.setPadding(g.px(4), 0, g.px(6), 0);
            top.addView(title, new LinearLayout.LayoutParams(0, g.px(44), 1));
            top.addView(icon("☰", "다른 대화 고르기", () -> pick(picking.equals("chats") ? "" : "chats")));
            top.addView(icon("＋", "새 대화", () -> { pick(""); setShot(null); chat.go(""); }));
            top.addView(icon("–", "대화창 접기", Bubble.this::close));
            title.setOnTouchListener(new Mover());
            all.addView(top);

            LinearLayout chips = g.row();
            model = chip(() -> pick(picking.equals("models") ? "" : "models"));
            effort = chip(() -> pick(picking.equals("efforts") ? "" : "efforts"));
            auto = chip(() -> { Prefs.of(c).edit().putBoolean("always", !always()).apply(); fill(); });
            LinearLayout.LayoutParams wide = new LinearLayout.LayoutParams(0, g.px(36), 1);
            chips.addView(model, wide);
            LinearLayout.LayoutParams p1 = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, g.px(36));
            p1.leftMargin = g.px(6);
            chips.addView(effort, p1);
            chips.addView(auto, new LinearLayout.LayoutParams(p1));
            all.addView(chips);
            // What the talk looks and sounds like
            extras = g.row();
            eye = chip(Bubble.this::eye);
            tone = chip(() -> pick(picking.equals("voices") ? "" : "voices"));
            body = chip(() -> {
                boolean on = !character();
                Prefs.of(c).edit().putBoolean("character", on).apply();
                if (on && voice == null) Toast.makeText(service.getApplicationContext(), "마이크를 눌러 대화를 시작하면 나타나요", Toast.LENGTH_SHORT).show();
                Bubble.this.changed();
            });
            for (TextView t : new TextView[] { eye, tone, body }) {
                LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(0, g.px(36), 1);
                if (t != eye) q.leftMargin = g.px(6);
                t.setPadding(g.px(6), 0, g.px(6), 0);
                extras.addView(t, q);
            }
            Glass.gap(extras, g.px(6));
            all.addView(extras);

            FrameLayout middle = new FrameLayout(c);
            list.setPadding(g.px(2), g.px(6), g.px(2), g.px(6));
            scroll.addView(list);
            picker.addView(choices);
            picker.setVisibility(GONE);
            middle.addView(scroll);
            middle.addView(picker);
            LinearLayout.LayoutParams rest = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1);
            rest.topMargin = g.px(6);
            all.addView(middle, rest);
            scroll.setOnTouchListener((v, e) -> {
                if (e.getActionMasked() == MotionEvent.ACTION_MOVE || e.getActionMasked() == MotionEvent.ACTION_UP)
                    bottom = list.getHeight() - scroll.getScrollY() - scroll.getHeight() < g.px(60);
                return false;
            });
            scroll.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> { if (bottom) down(); });
            list.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> { if (bottom) down(); });

            state = g.text("", 12, Glass.SOFT, false);
            state.setMaxLines(3);
            state.setPadding(g.px(4), g.px(4), g.px(4), 0);
            all.addView(state);

            shotRow = g.row();
            thumb.setScaleType(ImageView.ScaleType.CENTER_CROP);
            shotRow.addView(thumb, new LinearLayout.LayoutParams(g.px(30), g.px(44)));
            shotNote = g.text("", 12.5f, 0xFFCBD5E1, false);
            shotNote.setPadding(g.px(10), 0, 0, 0);
            shotRow.addView(shotNote, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            shotRow.addView(icon("✕", "담은 화면 빼기", () -> setShot(null)));
            shotRow.setVisibility(GONE);
            all.addView(shotRow);

            foot = g.row();
            foot.setGravity(Gravity.BOTTOM);
            look = g.button("화면", false, () -> share(o -> { if (o != null) setShot(o); }));
            look.setContentDescription("보고 있는 화면 담기");
            look.setPadding(g.px(12), 0, g.px(12), 0);
            foot.addView(look, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, g.px(46)));
            input.setHint("메시지");
            input.setHintTextColor(0xFF7C8AA0);
            input.setTextColor(Glass.TEXT);
            input.setTextSize(14.5f);
            input.setMaxLines(4);
            input.setMinHeight(g.px(46));
            input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
            input.setImeOptions(EditorInfo.IME_FLAG_NO_EXTRACT_UI | EditorInfo.IME_FLAG_NO_FULLSCREEN);
            input.setBackground(g.field(false));
            input.setPadding(g.px(12), g.px(10), g.px(12), g.px(10));
            input.setOnTouchListener((v, e) -> { if (e.getActionMasked() == MotionEvent.ACTION_UP) focus(true); return false; });
            input.addTextChangedListener(new TextWatcher() {
                @Override public void beforeTextChanged(CharSequence s, int a, int b, int d) {}
                @Override public void onTextChanged(CharSequence s, int a, int b, int d) {}
                @Override public void afterTextChanged(Editable s) { button(); }
            });
            LinearLayout.LayoutParams mid = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1);
            mid.leftMargin = mid.rightMargin = g.px(6);
            foot.addView(input, mid);
            send = g.button("보내기", true, this::press);
            send.setTextSize(13.5f);
            send.setPadding(g.px(14), 0, g.px(14), 0);
            mic = new Wave.Mic(c, g, Bubble.this::microphone);
            LinearLayout.LayoutParams round = new LinearLayout.LayoutParams(g.px(46), g.px(46));
            foot.addView(mic, round);
            LinearLayout.LayoutParams out = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, g.px(46));
            foot.addView(send, out);
            Glass.gap(foot, g.px(8));
            all.addView(foot);

            // Hands-free: the animation, what is heard or said, and three buttons in place of the text field
            talk.setGravity(Gravity.CENTER_HORIZONTAL);
            talk.addView(new Wave(c, g, () -> voice), new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, g.px(92)));
            said = g.text("", 14, Glass.SOFT, false);
            said.setGravity(Gravity.CENTER);
            said.setMinLines(2);
            said.setMaxLines(2);
            said.setEllipsize(TextUtils.TruncateAt.START);
            said.setPadding(g.px(10), 0, g.px(10), 0);
            talk.addView(said, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            LinearLayout keys = g.row();
            keys.setGravity(Gravity.CENTER);
            mute = g.button("마이크 끄기", false, () -> { if (voice != null) voice.mute(!voice.muted); });
            hush = g.button("말 멈추기", false, () -> { if (voice != null) voice.hush(); });
            halt = g.button("작업 멈추기", false, chat::halt);
            TextView end = g.button("끝내기", true, Bubble.this::unlisten);
            end.setTextSize(13.5f);
            for (TextView b : new TextView[] { mute, hush, halt, end }) {
                LinearLayout.LayoutParams q = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, g.px(46));
                q.leftMargin = q.rightMargin = g.px(4);
                keys.addView(b, q);
            }
            Glass.gap(keys, g.px(8));
            talk.addView(keys);
            talk.setVisibility(GONE);
            Glass.gap(talk, g.px(4));
            all.addView(talk);
        }

        private TextView icon(String sign, String name, Runnable press) {
            TextView t = g.button(sign, false, press);
            t.setTextSize(16);
            t.setPadding(0, 0, 0, 0);
            t.setMinHeight(0);
            t.setBackground(null);
            t.setContentDescription(name);
            t.setLayoutParams(new LinearLayout.LayoutParams(g.px(44), g.px(44)));
            return t;
        }
        private TextView chip(Runnable press) {
            TextView t = g.button("", false, press);
            t.setTextSize(12.5f);
            t.setMinHeight(0);
            t.setSingleLine(true);
            t.setEllipsize(TextUtils.TruncateAt.END);
            t.setPadding(g.px(12), 0, g.px(12), 0);
            return t;
        }

        /** Drags the window up and down by its title. */
        private final class Mover implements OnTouchListener {
            private float from;
            private int y;
            @Override public boolean onTouch(View v, MotionEvent e) {
                if (e.getActionMasked() == MotionEvent.ACTION_DOWN) { from = e.getRawY(); y = panelAt.y; }
                else if (e.getActionMasked() == MotionEvent.ACTION_MOVE) {
                    panelAt.y = Math.max(0, Math.min(area().y - panelAt.height, Math.round(y - (e.getRawY() - from))));
                    move(Panel.this, panelAt);
                }
                return true;
            }
        }

        /** Takes or gives back the keyboard. True when it had it. */
        boolean focus(boolean want) {
            boolean had = typing;
            if (want == typing) return had;
            typing = want;
            InputMethodManager keys = (InputMethodManager) c.getSystemService(Context.INPUT_METHOD_SERVICE);
            if (!want) { keys.hideSoftInputFromWindow(getWindowToken(), 0); input.clearFocus(); }
            input.setBackground(g.field(want));
            input.setPadding(g.px(12), g.px(10), g.px(12), g.px(10));
            extras.setVisibility(want ? GONE : VISIBLE); // room for the words above the keyboard
            place();
            move(this, panelAt);
            if (want) {
                input.requestFocus();
                input.postDelayed(() -> { if (typing) { input.requestFocus(); keys.showSoftInput(input, InputMethodManager.SHOW_IMPLICIT); } }, 120);
            }
            return had;
        }
        @Override public void onWindowFocusChanged(boolean has) {
            super.onWindowFocusChanged(has);
            if (has && typing) { input.requestFocus(); ((InputMethodManager) c.getSystemService(Context.INPUT_METHOD_SERVICE)).showSoftInput(input, InputMethodManager.SHOW_IMPLICIT); }
        }
        @Override public boolean onTouchEvent(MotionEvent e) {
            if (e.getActionMasked() == MotionEvent.ACTION_OUTSIDE) focus(false);
            return true;
        }
        @Override public boolean dispatchKeyEvent(KeyEvent e) {
            if (e.getKeyCode() == KeyEvent.KEYCODE_BACK) {
                if (e.getAction() == KeyEvent.ACTION_UP) { if (!picking.isEmpty()) pick(""); else focus(false); }
                return true;
            }
            return super.dispatchKeyEvent(e);
        }

        void setShot(JSONObject o) {
            shot = o;
            shotRow.setVisibility(o == null ? GONE : VISIBLE);
            thumb.setImageBitmap(null);
            if (o == null) return;
            String image = o.optString("image");
            if (!image.isEmpty()) {
                byte[] b = Base64.decode(image, Base64.NO_WRAP);
                BitmapFactory.Options half = new BitmapFactory.Options();
                half.inSampleSize = 8;
                thumb.setImageBitmap(BitmapFactory.decodeByteArray(b, 0, b.length, half));
            }
            thumb.setVisibility(image.isEmpty() ? GONE : VISIBLE);
            JSONObject m = chat.spec();
            boolean sees = m == null || m.optBoolean("vision");
            shotNote.setText(o.optString("app") + " 화면을 함께 보내요" + (image.isEmpty() ? "\n이 앱은 캡처를 막아서 글자만 보내요" : sees ? "" : "\n이 모델은 그림을 못 봐서 글자만 읽어요"));
        }

        private void press() {
            final String text = input.getText().toString().trim();
            if (chat.running && text.isEmpty() && shot == null) { chat.halt(); return; }
            if (chat.sending || sharing || (text.isEmpty() && shot == null)) return;
            final boolean fresh = always() && shot == null;
            if (!fresh && camera == null) { out(text, shot); return; }
            if (gathering) return;
            gathering = true;
            button();
            gather(fresh, 0, shot, o -> { gathering = false; if (o != null || !fresh) out(text, o); else button(); });
        }
        private void out(final String text, final JSONObject with) {
            bottom = true;
            pick("");
            input.setText("");
            setShot(null);
            chat.send(text, with, ok -> {
                if (ok) return;
                if (input.getText().length() == 0) input.setText(text); // nothing typed is lost
                if (shot == null && with != null && with.has("screen")) { with.remove("camera"); setShot(with); }
            });
        }

        private void button() {
            boolean stop = chat.running && input.getText().toString().trim().isEmpty() && shot == null;
            boolean text = !input.getText().toString().trim().isEmpty() || shot != null;
            mic.setVisibility(text ? GONE : VISIBLE);
            send.setVisibility(text || stop ? VISIBLE : GONE);
            ((LinearLayout.LayoutParams) send.getLayoutParams()).leftMargin = text ? 0 : g.px(6);
            send.setText(stop ? "멈추기" : "보내기");
            send.setAlpha(chat.sending || sharing || gathering ? .5f : 1);
        }

        // ---------- Choices ----------
        private void pick(String what) {
            final String before = picking;
            picking = what;
            picker.setVisibility(what.isEmpty() ? GONE : VISIBLE);
            scroll.setVisibility(what.isEmpty() ? VISIBLE : GONE);
            if (!what.isEmpty()) { focus(false); if (!what.equals(before)) picker.scrollTo(0, 0); chooser(); }
        }
        private void chooser() {
            choices.removeAllViews();
            switch (picking) {
                case "models":
                    for (int i = 0; i < chat.models.length(); i++) {
                        final JSONObject m = chat.models.optJSONObject(i);
                        JSONArray e = m.optJSONArray("efforts");
                        final boolean keep = has(e, chat.effort);
                        choice(m.optString("name"), (m.optBoolean("vision") ? "화면을 볼 수 있어요" : "글자만 읽어요") + (m.optBoolean("tools") ? "" : " · 도구를 잘 못 써요"),
                            m.optString("id").equals(chat.model), () -> chat.choose(m.optString("id"), keep ? chat.effort : ""));
                    }
                    break;
                case "efforts": {
                    choice("기본", "모델이 정한 만큼 생각해요", chat.effort.isEmpty(), () -> chat.choose(chat.model, ""));
                    JSONArray e = chat.efforts();
                    for (int i = 0; i < e.length(); i++) { final String v = e.optString(i); choice(v, "", v.equals(chat.effort), () -> chat.choose(chat.model, v)); }
                    break;
                }
                case "voices": {
                    choice("기본 목소리", standard.isEmpty() ? "" : name(standard), speaks().isEmpty(), () -> hear(""));
                    for (int i = 0; voices != null && i < voices.length(); i++) {
                        final JSONObject v = voices.optJSONObject(i);
                        choice(v.optString("name"), v.optString("about"), v.optString("id").equals(speaks()), () -> hear(v.optString("id")));
                    }
                    if (voices == null) { choices.addView(g.text("목소리를 불러오는 중이에요…", 13, Glass.SOFT, false)); voices(); }
                    break;
                }
                case "chats":
                    if (!chat.session.isEmpty()) choice("VeniceWeb에서 이 대화 열기 ↗", "브라우저에서 전체 화면으로 봐요", false, () -> {
                        try { service.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(Prefs.server(c) + "/?open=" + Uri.encode(chat.session) + "&mode=agent")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); close(); } catch (Exception ignored) {}
                    });
                    for (int i = 0; i < chat.sessions.length(); i++) {
                        final JSONObject s = chat.sessions.optJSONObject(i);
                        String at = s.optString("at");
                        choice(s.optString("title"), (s.optBoolean("running") ? "진행 중 · " : "") + (at.length() >= 10 ? at.substring(5, 10).replace('-', '/') : ""), s.optString("id").equals(chat.session),
                            () -> { setShot(null); bottom = true; chat.go(s.optString("id")); });
                    }
                    break;
                default: break;
            }
            if (choices.getChildCount() == 0) choices.addView(g.text(chat.trouble.isEmpty() ? "불러오는 중이에요…" : chat.trouble, 13, Glass.SOFT, false));
        }
        private String name(String id) {
            String n = id.startsWith("qwen:") ? id.substring(5) : id;
            return n.isEmpty() ? n : Character.toUpperCase(n.charAt(0)) + n.substring(1);
        }
        private boolean asking;
        private void voices() {
            if (asking) return;
            asking = true;
            new Thread(() -> {
                final JSONArray all = new JSONArray();
                String usual = "", why = "";
                try {
                    JSONObject o = Net.json(c, "GET", "../rt/config", null), own = o.optJSONObject("qwen");
                    usual = o.optString("ttsVoice");
                    JSONArray a = o.optJSONArray("voices"), b = own != null && own.optBoolean("available") ? own.optJSONArray("voices") : null;
                    for (int i = 0; a != null && i < a.length(); i++) all.put(new JSONObject().put("id", a.getString(i)).put("name", name(a.getString(i))).put("about", ""));
                    for (int i = 0; b != null && i < b.length(); i++) {
                        JSONObject v = b.getJSONObject(i);
                        all.put(new JSONObject().put("id", "qwen:" + v.optString("name")).put("name", name(v.optString("name"))).put("about", "내 PC에서 만드는 목소리" + (v.optString("description").isEmpty() ? "" : " · " + v.optString("description"))));
                    }
                } catch (Throwable t) { why = Net.why(t); }
                final String standard = usual, error = why;
                main.post(() -> {
                    asking = false;
                    if (!error.isEmpty()) { chat.trouble = error; pick(""); fill(); return; }
                    voices = all;
                    Bubble.this.standard = standard;
                    if (picking.equals("voices")) chooser();
                });
            }, "venice-voices").start();
        }
        /** Takes a voice and lets it be heard; the list stays open to compare. */
        private void hear(final String id) {
            Prefs.of(c).edit().putString("voice", id).apply();
            pick("voices");
            Bubble.this.changed();
            if (voice != null) { voice.sample(); return; }
            new Thread(() -> { try { Sample.play(c, id); } catch (Throwable t) { final String why = Net.why(t); main.post(() -> Bubble.this.trouble(why)); } }, "venice-sample").start();
        }
        private boolean has(JSONArray a, String v) { for (int i = 0; a != null && i < a.length(); i++) if (a.optString(i).equals(v)) return true; return false; }
        private void choice(String name, String about, boolean now, final Runnable then) {
            LinearLayout l = g.column();
            l.setMinimumHeight(g.px(46));
            l.setGravity(Gravity.CENTER_VERTICAL);
            l.setPadding(g.px(12), g.px(8), g.px(12), g.px(8));
            if (now) l.setBackground(g.pane(12, 0x406366F1, 0x336366F1, 0x80818CF8));
            TextView t = g.text(name, 13.5f, Glass.TEXT, true);
            t.setMaxLines(2);
            t.setEllipsize(TextUtils.TruncateAt.END);
            l.addView(t);
            if (!about.isEmpty()) { TextView a = g.text(about, 11.5f, Glass.SOFT, false); Glass.gap(a, g.px(2)); l.addView(a); }
            l.setClickable(true);
            l.setSelected(now);
            l.setOnClickListener(v -> { if (!picking.equals("voices")) pick(""); then.run(); });
            choices.addView(l, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        }

        // ---------- Messages ----------
        private void down() { scroll.post(() -> scroll.scrollTo(0, Math.max(0, list.getHeight() - scroll.getHeight()))); }

        void fill() {
            title.setText(chat.title);
            model.setText(chat.modelName());
            boolean thinks = chat.efforts().length() > 0;
            effort.setVisibility(thinks ? VISIBLE : GONE);
            LinearLayout talk = this.talk;
            talk.setVisibility(voice == null ? GONE : VISIBLE);
            foot.setVisibility(voice == null ? VISIBLE : GONE);
            if (voice != null) {
                said.setText(voice.status());
                said.setTextColor(voice.phase.equals("hearing") || voice.phase.equals("speaking") ? Glass.TEXT : Glass.SOFT);
                mute.setText(voice.muted ? "마이크 켜기" : "마이크 끄기");
                hush.setVisibility(voice.phase.equals("speaking") ? VISIBLE : GONE);
                halt.setVisibility(voice.phase.equals("thinking") || voice.phase.equals("working") ? VISIBLE : GONE);
            }
            effort.setText("추론 " + (chat.effort.isEmpty() ? "기본" : chat.effort));
            boolean always = always();
            auto.setText(always ? "화면 항상" : "화면 직접");
            auto.setTextColor(always ? Glass.SKY : 0xFFFFFFFF);
            auto.setContentDescription(always ? "보낼 때마다 화면을 함께 보내요. 누르면 꺼요" : "화면은 담을 때만 보내요. 누르면 보낼 때마다 함께 보내요");
            eye.setText(camera == null ? "카메라" : camera.front() ? "카메라 앞" : "카메라 뒤");
            eye.setTextColor(camera == null ? 0xFFFFFFFF : Glass.GREEN);
            eye.setContentDescription(camera == null ? "카메라를 켜서 보여 주면서 대화하기" : "카메라 끄기");
            tone.setText("목소리 " + (speaks().isEmpty() ? "기본" : name(speaks())));
            body.setText(character() ? "캐릭터 켬" : "캐릭터 끔");
            body.setTextColor(character() ? Glass.SKY : 0xFFFFFFFF);
            if (!picking.isEmpty()) chooser();

            Chat.Msg last = chat.last();
            String now = !chat.trouble.isEmpty() ? chat.trouble : sharing ? "화면을 담는 중" : gathering ? "카메라를 담는 중" : chat.sending ? "보내는 중" : chat.waiting ? "허용을 기다려요"
                : !chat.running ? "" : last == null || last.role.equals("user") ? "답을 준비하는 중" : last.thinking ? "생각하는 중" : "작업하는 중";
            state.setText(now);
            state.setVisibility(now.isEmpty() || (voice != null && chat.trouble.isEmpty() && !chat.waiting) ? GONE : VISIBLE);
            state.setTextColor(chat.trouble.isEmpty() ? Glass.SKY : Glass.ROSE);
            button();

            for (Iterator<Map.Entry<String, Line>> it = lines.entrySet().iterator(); it.hasNext(); ) {
                Map.Entry<String, Line> e = it.next();
                if (!chat.order.contains(e.getKey())) { list.removeView(e.getValue()); it.remove(); }
            }
            View empty = list.findViewWithTag("empty");
            if (chat.order.isEmpty() && empty == null) {
                TextView t = g.text("다른 앱을 쓰면서 여기서 부탁하세요.\n\"화면\"을 누르면 지금 보는 화면을 담고, \"카메라\"를 누르면 카메라로 보여 주면서 이야기해요.", 13, Glass.SOFT, false);
                t.setTag("empty");
                t.setPadding(g.px(6), g.px(10), g.px(6), 0);
                list.addView(t, 0);
            } else if (!chat.order.isEmpty() && empty != null) list.removeView(empty);
            int i = 0;
            for (String id : chat.order) {
                Chat.Msg m = chat.messages.get(id);
                if (m == null) continue;
                Line l = lines.get(id);
                if (l == null) lines.put(id, l = new Line(m.role.equals("user")));
                if (l.getParent() == null) list.addView(l, i); else if (list.indexOfChild(l) != i) { list.removeView(l); list.addView(l, i); }
                l.set(m);
                i++;
            }
        }

        private final class Line extends LinearLayout {
            private final TextView text, work;
            private final LinearLayout asks = g.column();
            private Chat.Msg shown;

            Line(boolean user) {
                super(c);
                setOrientation(VERTICAL);
                setGravity(user ? Gravity.RIGHT : Gravity.LEFT);
                LayoutParams p = new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                p.topMargin = g.px(10);
                setLayoutParams(p);
                work = g.text("", 12, Glass.SOFT, false);
                work.setPadding(g.px(4), 0, g.px(4), g.px(4));
                addView(work, new LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
                text = g.text("", 14, user ? 0xFFFFFFFF : 0xFFE2E8F0, false);
                text.setLineSpacing(0, 1.25f);
                LayoutParams q = new LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                if (user) {
                    text.setBackground(g.pane(16, 0x806366F1, 0x804F46E5, 0x59FFFFFF));
                    text.setPadding(g.px(12), g.px(8), g.px(12), g.px(8));
                    q.leftMargin = g.px(36);
                } else {
                    text.setPadding(g.px(4), 0, g.px(4), 0);
                    text.setMovementMethod(LinkMovementMethod.getInstance());
                }
                addView(text, q);
                addView(asks);
                text.setOnLongClickListener(v -> {
                    if (shown == null) return false;
                    ((ClipboardManager) c.getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("", shown.text));
                    if (Build.VERSION.SDK_INT < 33) Toast.makeText(service.getApplicationContext(), "복사했어요", Toast.LENGTH_SHORT).show();
                    return true;
                });
            }
            void set(Chat.Msg m) {
                if (m == shown) return; // unchanged messages keep their object
                shown = m;
                String body = m.text;
                if (!m.error.isEmpty() && !body.contains(m.error)) body = (body + "\n\n" + m.error).trim();
                text.setText(m.role.equals("user") ? body : Rich.format(body));
                text.setVisibility(body.trim().isEmpty() ? GONE : VISIBLE);
                String did = m.waits ? "에이전트가 곧 읽어요" : m.pictures > 0 ? "그림을 함께 보냄" : "";
                asks.removeAllViews();
                for (int i = 0; i < m.tools.length(); i++) {
                    final JSONObject t = m.tools.optJSONObject(i);
                    String about = t.optString("about");
                    if (t.has("approval")) { ask(t, about); continue; }
                    String sign = t.optString("status").equals("running") ? "◌ " : t.optString("status").equals("done") ? "✓ " : "✕ ";
                    if (i == m.tools.length() - 1) did = sign + t.optString("name") + (about.isEmpty() ? "" : " · " + about) + (m.steps > 1 ? " (" + m.steps + "번째)" : "");
                }
                work.setText(did);
                work.setMaxLines(2);
                work.setEllipsize(TextUtils.TruncateAt.END);
                work.setVisibility(did.isEmpty() ? GONE : VISIBLE);
            }
            private void ask(final JSONObject t, String about) {
                LinearLayout box = g.column();
                box.setBackground(g.pane(14, 0x1FFBBF24, 0x14FBBF24, 0x4DFBBF24));
                box.setPadding(g.px(12), g.px(10), g.px(12), g.px(10));
                box.addView(g.text(t.optString("name") + "을(를) 해도 될까요?", 13.5f, Glass.AMBER, true));
                if (!about.isEmpty()) { TextView a = g.text(about, 12.5f, 0xFFCBD5E1, false); Glass.gap(a, g.px(6)); box.addView(a); }
                LinearLayout r = g.row();
                Glass.gap(r, g.px(10));
                r.addView(g.button("허용", true, () -> chat.answer(t.optString("approval"), true)));
                TextView no = g.button("거부", false, () -> chat.answer(t.optString("approval"), false));
                LayoutParams p = new LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
                p.leftMargin = g.px(8);
                r.addView(no, p);
                box.addView(r);
                Glass.gap(box, g.px(8));
                asks.addView(box);
            }
        }
    }
}
