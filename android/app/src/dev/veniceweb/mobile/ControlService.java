package dev.veniceweb.mobile;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.Path;
import android.graphics.Rect;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Base64;
import android.view.KeyEvent;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/** Sees and operates the screen. Commands come one at a time from the thread of {@link Link}. */
public class ControlService extends AccessibilityService {
    static volatile ControlService live;
    private volatile long lastChange;
    private Screen screen;
    private PowerManager.WakeLock awake;
    private Bubble bubble;

    @Override protected void onServiceConnected() {
        super.onServiceConnected();
        live = this;
        try { if (bubble == null) bubble = new Bubble(this); } catch (RuntimeException e) { android.util.Log.w("Venice", e); }
        Link.refresh();
        Link.changed();
    }
    @Override public void onAccessibilityEvent(AccessibilityEvent event) { lastChange = SystemClock.uptimeMillis(); }
    @Override public void onInterrupt() {}
    @Override public void onConfigurationChanged(android.content.res.Configuration to) { super.onConfigurationChanged(to); if (bubble != null) bubble.turned(); }

    /** The app came to the front or left it. */
    void app(boolean front) { if (bubble != null) { if (front) bubble.again(); else bubble.update(); } }
    void chat() { if (bubble != null) bubble.open(); }
    /** The microphone may be used now. */
    void voice() { if (bubble != null) bubble.listen(); }
    void hush() { if (bubble != null) bubble.unlisten(); }
    /** The camera may be used now. */
    void camera() { if (bubble != null) bubble.watch(); }
    void blind() { if (bubble != null) bubble.unwatch(); }
    void trouble(String text) { if (bubble != null) bubble.trouble(text); }
    @Override public boolean onUnbind(Intent intent) { end(); return super.onUnbind(intent); }
    @Override public void onDestroy() { end(); super.onDestroy(); }
    private void end() {
        if (live != this) return;
        live = null;
        if (bubble != null) bubble.destroy();
        bubble = null;
        Mirror.stop();
        Link.refresh();
        Link.changed();
        if (awake != null && awake.isHeld()) awake.release();
    }

    /** Shows the state of the link as a lasting notification. */
    @SuppressWarnings("deprecation")
    void note() {
        // The link must go on even if a phone refuses the floating window
        try { if (bubble != null) bubble.update(); } catch (RuntimeException e) { android.util.Log.w("Venice", e); }
        NotificationManager m = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Link.state == Link.OFF) {
            try { stopForeground(true); m.cancel(1); } catch (Throwable ignored) {}
            return;
        }
        String title = Link.state == Link.WORKING ? "에이전트가 폰을 조작하고 있어요" : Link.state == Link.ONLINE ? "VeniceWeb Control 서버와 연결됨" : "VeniceWeb Control 서버에 연결하는 중";
        Notification n = Notes.build(this, title, Link.state == Link.FAILED ? Link.trouble : "누르면 앱이 열려요");
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE); else startForeground(1, n);
        } catch (Throwable t) {
            // The system keeps an accessibility service running anyway; only the notification matters then
            try { m.notify(1, n); } catch (Throwable ignored) {}
        }
    }

    private boolean locked() { return ((KeyguardManager) getSystemService(KEYGUARD_SERVICE)).isKeyguardLocked(); }
    private PowerManager power() { return (PowerManager) getSystemService(POWER_SERVICE); }

    /** Turns the screen on, and keeps it on between the steps: it would lock while the model thinks. */
    @SuppressWarnings("deprecation")
    synchronized void wake() throws Exception {
        if (!power().isInteractive()) {
            PowerManager.WakeLock on = power().newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP, "venice:on");
            on.acquire(3000);
            for (int i = 0; i < 15 && !power().isInteractive(); i++) Thread.sleep(100);
            Thread.sleep(400);
            if (!power().isInteractive()) throw new Exception("폰 화면이 꺼져 있고 켤 수 없어요. 사용자에게 화면을 켜 달라고 하세요.");
        }
        stayAwake();
    }
    @SuppressWarnings("deprecation")
    synchronized void stayAwake() {
        if (awake == null) {
            awake = power().newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK, "venice:work");
            awake.setReferenceCounted(false);
        }
        awake.acquire(150000);
    }

    /** Waits until the screen has stopped changing. */
    private void settle(long least, long most) throws InterruptedException {
        long start = SystemClock.uptimeMillis();
        Thread.sleep(least);
        while (SystemClock.uptimeMillis() - start < most && SystemClock.uptimeMillis() - lastChange < 350) Thread.sleep(50);
    }

    private JSONObject read() throws Exception {
        screen = Screen.read(this);
        if (screen.items.isEmpty()) { Thread.sleep(500); screen = Screen.read(this); } // a window that is still opening
        return screen.json(locked(), !power().isInteractive());
    }

    JSONObject perform(JSONObject cmd) throws Exception {
        String what = cmd.optString("do");
        JSONObject out = new JSONObject();
        if (what.equals("key") && cmd.optString("key").equals("lock")) {
            if (Build.VERSION.SDK_INT < 28) throw new Exception("이 안드로이드 버전에서는 화면을 잠글 수 없어요.");
            if (awake != null && awake.isHeld()) awake.release();
            performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN);
            Thread.sleep(600);
            return out.put("did", "Locked the phone.").put("screen", read());
        }
        switch (what) { // these work with the screen off
            case "shell": return Tools.shell(this, cmd);
            case "files": return Files.tidy(this, cmd);
            case "pull": return Files.pull(this, cmd);
            case "push": return Files.push(this, cmd);
            case "info": return Tools.info(this, cmd.optBoolean("apps")).put("app", front()).put("locked", locked()).put("off", !power().isInteractive());
            case "ring": return Tools.ring(this);
            case "camera": {
                Camera k = bubble == null ? null : bubble.camera();
                if (k == null) throw new Exception("카메라가 꺼져 있어요. 사용자에게 작은 대화창에서 \"카메라\"를 눌러 달라고 하세요.");
                return k.look(cmd);
            }
            case "clipboard": return Tools.clipboard(this, cmd);
            case "notes": {
                NoteService n = NoteService.live;
                if (n == null) throw new Exception("폰 앱에서 \"알림 읽기\" 권한을 켜야 해요.");
                if (cmd.optString("action").equals("open")) wake();
                return n.perform(cmd);
            }
            case "mirror":
                if (cmd.optBoolean("on")) { try { wake(); } catch (Exception ignored) {} Mirror.start(this); } else Mirror.stop();
                return out.put("did", "ok");
            default: break;
        }
        wake();
        Bubble b = bubble;
        if (b != null) b.aside(what.equals("look"));
        try { return onScreen(what, cmd, out); } finally { if (b != null) b.back(); }
    }
    private JSONObject onScreen(String what, JSONObject cmd, JSONObject out) throws Exception {
        String did;
        switch (what) {
            case "look": {
                out.put("screen", read());
                if (cmd.optBoolean("image", true)) {
                    try { out.put("image", picture()); } catch (Exception e) { out.put("imageError", e.getMessage()); }
                }
                return out;
            }
            case "steps": did = steps(cmd.getJSONArray("steps")); break;
            default: did = act(cmd);
        }
        return out.put("did", did).put("screen", read());
    }

    /** One action, until the screen is still again. */
    private String act(JSONObject cmd) throws Exception {
        String what = cmd.optString("do"), did;
        switch (what) {
            case "tap": did = tap(cmd); break;
            case "swipe": did = swipe(cmd); break;
            case "type": did = type(cmd); break;
            case "key": did = key(cmd); break;
            case "open": did = open(cmd); break;
            case "wait": return await(cmd);
            default: throw new Exception("이 앱이 모르는 명령이에요: " + what + ". 폰 앱을 새 버전으로 바꿔 주세요.");
        }
        if (what.equals("open")) settle(1200, 6000); else settle(350, 2500);
        return did;
    }

    /** Several actions in one go. Stops at the first that fails; the ones before it have happened. */
    private String steps(JSONArray list) throws Exception {
        StringBuilder done = new StringBuilder();
        for (int i = 0; i < Math.min(30, list.length()); i++) {
            JSONObject s = list.getJSONObject(i);
            // A step names what it wants by its text: the numbers of the last list no longer hold after the first step
            if (i > 0 && s.has("element")) throw new Exception(done + "" + (i + 1) + "번째 단계: 여러 단계에서는 element 대신 find로 지정하세요.");
            if (i > 0) stayAwake();
            try { done.append(i + 1).append(". ").append(act(s)).append('\n'); }
            catch (Exception e) { return done + "Step " + (i + 1) + " of " + list.length() + " failed, the rest was not run: " + e.getMessage(); }
        }
        return done.toString().trim();
    }

    private Screen.Item search(String text) {
        String want = plain(text);
        Screen.Item best = null;
        int points = 0;
        for (Screen.Item i : screen.items) {
            String label = plain(i.label);
            int p = label.equals(want) ? 4 : label.startsWith(want) ? 2 : label.contains(want) ? 1 : 0;
            if (p > 0 && i.operable) p += 2;
            if (p > points) { points = p; best = i; }
        }
        return best;
    }
    /** Looks again until the text is on the screen. */
    private Screen.Item appear(String text, long ms) throws Exception {
        long until = SystemClock.uptimeMillis() + ms;
        while (true) {
            screen = Screen.read(this);
            Screen.Item i = search(text);
            if (i != null) return i;
            if (SystemClock.uptimeMillis() > until) return null;
            Thread.sleep(300);
        }
    }
    private String await(JSONObject cmd) throws Exception {
        String text = cmd.optString("find");
        double seconds = Math.max(0, Math.min(120, cmd.optDouble("seconds", text.isEmpty() ? 1 : 15)));
        if (text.isEmpty()) { Thread.sleep((long) (seconds * 1000)); return "Waited " + seconds + " s."; }
        long until = SystemClock.uptimeMillis() + (long) (seconds * 1000);
        if (!cmd.optBoolean("gone")) {
            Screen.Item i = appear(text, (long) (seconds * 1000));
            if (i == null) throw new Exception("\"" + text + "\"이(가) " + seconds + "초 안에 나타나지 않았어요.");
            return "\"" + i.label + "\" is on the screen.";
        }
        while (true) {
            screen = Screen.read(this);
            if (search(text) == null) return "\"" + text + "\" is gone.";
            if (SystemClock.uptimeMillis() > until) throw new Exception("\"" + text + "\"이(가) " + seconds + "초가 지나도 그대로 있어요.");
            stayAwake();
            Thread.sleep(400);
        }
    }

    private String front() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        return root == null || root.getPackageName() == null ? "" : root.getPackageName().toString();
    }

    private String picture() throws Exception {
        Bitmap full = capture();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        screen.picture(full).compress(Bitmap.CompressFormat.JPEG, 72, bytes);
        return Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP);
    }

    /** The screen the user is looking at, for the small chat: the picture, and what stands on it. */
    JSONObject share() throws Exception {
        Screen s = Screen.read(this);
        JSONObject o = new JSONObject().put("screen", s.json(locked(), false));
        String app = s.app;
        try { app = String.valueOf(getPackageManager().getApplicationLabel(getPackageManager().getApplicationInfo(s.app, 0))); } catch (PackageManager.NameNotFoundException ignored) {}
        o.put("app", app);
        try {
            Bitmap full = capture();
            Bitmap small = s.scale < 1 ? Bitmap.createScaledBitmap(full, Math.round(full.getWidth() * s.scale), Math.round(full.getHeight() * s.scale), true) : full;
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            small.compress(Bitmap.CompressFormat.JPEG, 80, bytes);
            o.put("image", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP));
        } catch (Exception e) {
            if (s.items.isEmpty()) throw e; // neither picture nor text
        }
        return o;
    }

    Bitmap capture() throws Exception {
        if (Build.VERSION.SDK_INT >= 30) return Shot.take(this);
        ProjectionService p = ProjectionService.live;
        if (p == null) throw new Exception("이 안드로이드 버전에서는 폰 앱에서 화면 공유를 허용해야 화면을 볼 수 있어요.");
        return p.take();
    }

    private static boolean names(JSONObject cmd) { return cmd.has("element") || !cmd.optString("find").isEmpty(); }
    private Screen.Item item(JSONObject cmd) throws Exception {
        String find = cmd.optString("find");
        if (!find.isEmpty()) {
            Screen.Item i = appear(find, 5000);
            if (i == null) throw new Exception("화면에서 \"" + find + "\"을(를) 찾지 못했어요.");
            return i;
        }
        int n = cmd.optInt("element");
        if (screen != null) for (Screen.Item i : screen.items) if (i.n == n) {
            if (!i.node.refresh()) throw new Exception(n + "번 요소가 화면에서 사라졌어요. mobile_screen으로 새 목록을 받으세요.");
            Rect now = new Rect();
            i.node.getBoundsInScreen(now);
            if (now.intersect(0, 0, screen.size.x, screen.size.y)) i.box = now;
            return i;
        }
        throw new Exception(n + "번 요소가 지금 목록에 없어요. mobile_screen으로 새 목록을 받으세요.");
    }
    private Screen scaled() { return screen != null && screen.size.equals(Screen.size(this)) ? screen : (screen = Screen.read(this)); }

    private void gesture(GestureDescription.StrokeDescription... strokes) throws Exception {
        GestureDescription.Builder b = new GestureDescription.Builder();
        for (GestureDescription.StrokeDescription s : strokes) b.addStroke(s);
        final CountDownLatch done = new CountDownLatch(1);
        final boolean[] ok = new boolean[1];
        boolean taken = dispatchGesture(b.build(), new GestureResultCallback() {
            @Override public void onCompleted(GestureDescription g) { ok[0] = true; done.countDown(); }
            @Override public void onCancelled(GestureDescription g) { done.countDown(); }
        }, null);
        if (!taken) throw new Exception("폰이 터치를 받지 않았어요.");
        if (!done.await(12, TimeUnit.SECONDS) || !ok[0]) throw new Exception("터치가 중간에 끊겼어요(사용자가 화면을 만졌을 수 있어요). mobile_screen으로 확인하세요.");
    }
    private static GestureDescription.StrokeDescription stroke(float x1, float y1, float x2, float y2, long at, long ms) {
        Path p = new Path();
        p.moveTo(Math.max(0, x1), Math.max(0, y1));
        if (x1 != x2 || y1 != y2) p.lineTo(Math.max(0, x2), Math.max(0, y2));
        return new GestureDescription.StrokeDescription(p, at, ms);
    }

    private String tap(JSONObject cmd) throws Exception {
        boolean hold = cmd.optBoolean("long_press"), twice = cmd.optBoolean("double_tap");
        float x, y;
        String name = "";
        if (names(cmd)) {
            Screen.Item i = item(cmd);
            name = "[" + i.n + "] " + i.label + " ";
            x = i.box.exactCenterX();
            y = i.box.exactCenterY();
            // Under the keyboard a touch would press a key
            if (screen.keyboard != null && screen.keyboard.contains((int) x, (int) y) && !twice) {
                if (!i.node.performAction(hold ? AccessibilityNodeInfo.ACTION_LONG_CLICK : AccessibilityNodeInfo.ACTION_CLICK))
                    throw new Exception("이 요소는 키보드에 가려져 있어요. mobile_key back으로 키보드를 닫고 다시 누르세요.");
                return "Pressed " + name.trim() + ".";
            }
        } else {
            if (!cmd.has("x") || !cmd.has("y")) throw new Exception("요소 번호, find, x·y 좌표 중 하나가 필요해요.");
            Screen s = scaled();
            x = s.in(cmd.getDouble("x"));
            y = s.in(cmd.getDouble("y"));
            if (x < 0 || y < 0 || x >= s.size.x || y >= s.size.y) throw new Exception("좌표가 화면 밖이에요. 화면은 " + s.out(s.size.x) + "x" + s.out(s.size.y) + "이에요.");
        }
        if (twice) gesture(stroke(x, y, x, y, 0, 50), stroke(x, y, x, y, 150, 50));
        else gesture(stroke(x, y, x, y, 0, hold ? 800 : 60));
        return (hold ? "Long-pressed " : twice ? "Double-tapped " : "Tapped ") + name + "@" + screen.out(x) + "," + screen.out(y) + ".";
    }

    private String swipe(JSONObject cmd) throws Exception {
        long ms = Math.max(50, Math.min(5000, cmd.optLong("duration_ms", 350)));
        String way = cmd.optString("direction");
        Screen s = scaled();
        String zoom = cmd.optString("zoom");
        if (!zoom.isEmpty()) {
            float cx = cmd.has("x") ? s.in(cmd.getDouble("x")) : s.size.x / 2f, cy = cmd.has("y") ? s.in(cmd.getDouble("y")) : s.size.y / 2f;
            float wide = Math.min(s.size.x, s.size.y) * .32f, tight = wide * .22f, a = zoom.equals("in") ? tight : wide, b = zoom.equals("in") ? wide : tight;
            gesture(stroke(cx - a, cy, cx - b, cy, 0, ms), stroke(cx + a, cy, cx + b, cy, 0, ms));
            return "Zoomed " + zoom + ".";
        }
        String find = cmd.optString("find");
        if (!way.isEmpty() && !find.isEmpty()) {
            JSONObject once = new JSONObject().put("direction", way).put("duration_ms", ms);
            String before = "";
            for (int i = 0; i < 25; i++) {
                screen = Screen.read(this);
                Screen.Item found = search(find);
                if (found != null) return "\"" + found.label + "\" is on the screen after " + i + " scrolls.";
                StringBuilder now = new StringBuilder();
                for (Screen.Item x : screen.items) now.append(x.label).append(x.box.top).append('|');
                if (now.toString().equals(before)) break; // the end of the list
                before = now.toString();
                stayAwake();
                swipe(once);
                settle(350, 1800);
            }
            throw new Exception("끝까지 넘겨도 \"" + find + "\"을(를) 찾지 못했어요.");
        }
        if (!way.isEmpty()) {
            Rect r = cmd.has("element") ? new Rect(item(cmd).box) : new Rect(0, 0, s.size.x, s.size.y);
            if (s.keyboard != null && r.bottom > s.keyboard.top && r.top < s.keyboard.top) r.bottom = s.keyboard.top;
            float cx = r.exactCenterX(), cy = r.exactCenterY(), near = 0.25f, far = 0.75f;
            // The finger moves against the content: "down" shows what is further down
            switch (way) {
                case "down": gesture(stroke(cx, r.top + r.height() * far, cx, r.top + r.height() * near, 0, ms)); break;
                case "up": gesture(stroke(cx, r.top + r.height() * near, cx, r.top + r.height() * far, 0, ms)); break;
                case "right": gesture(stroke(r.left + r.width() * far, cy, r.left + r.width() * near, cy, 0, ms)); break;
                case "left": gesture(stroke(r.left + r.width() * near, cy, r.left + r.width() * far, cy, 0, ms)); break;
                default: throw new Exception("direction은 up, down, left, right 중 하나예요.");
            }
            return "Scrolled " + way + ".";
        }
        if (!cmd.has("x") || !cmd.has("y") || !cmd.has("to_x") || !cmd.has("to_y")) throw new Exception("direction, zoom, 또는 x, y, to_x, to_y가 필요해요.");
        gesture(stroke(s.in(cmd.getDouble("x")), s.in(cmd.getDouble("y")), s.in(cmd.getDouble("to_x")), s.in(cmd.getDouble("to_y")), 0, ms));
        return "Swiped.";
    }

    private AccessibilityNodeInfo field() {
        AccessibilityNodeInfo n = findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        return n != null && n.isEditable() ? n : null;
    }

    /** Backspace for the one at the mirror. */
    void erase() throws Exception {
        AccessibilityNodeInfo n = field();
        String old = n == null || n.getText() == null || (Build.VERSION.SDK_INT >= 26 && n.isShowingHintText()) ? "" : n.getText().toString();
        if (old.isEmpty()) return;
        int from = n.getTextSelectionStart(), to = n.getTextSelectionEnd();
        if (from < 0 || to < 0 || from > old.length() || to > old.length()) from = to = old.length();
        int a = Math.min(from, to), z = Math.max(from, to);
        if (a == z) { if (a == 0) return; a = old.offsetByCodePoints(a, -1); }
        Bundle b = new Bundle();
        b.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, old.substring(0, a) + old.substring(z));
        n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, b);
        Bundle at = new Bundle();
        at.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, a);
        at.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, a);
        n.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, at);
    }

    String type(JSONObject cmd) throws Exception {
        String text = cmd.optString("text");
        boolean clear = cmd.optBoolean("clear");
        AccessibilityNodeInfo n;
        if (names(cmd)) {
            Screen.Item i = item(cmd);
            n = i.node;
            if (!n.isFocused()) {
                tap(new JSONObject().put("element", i.n));
                settle(300, 2000);
                AccessibilityNodeInfo now = field(); // a search box often opens another field
                if (now != null) n = now; else n.refresh();
            }
        } else n = field();
        if (n == null || !n.isEditable()) throw new Exception("글을 넣을 칸이 선택돼 있지 않아요. 입력 칸을 먼저 누르거나 element로 지정하세요.");
        String old = n.getText() == null ? "" : n.getText().toString();
        int from = n.getTextSelectionStart(), to = n.getTextSelectionEnd();
        // An empty field reports its hint as its text
        if (Build.VERSION.SDK_INT >= 26 ? n.isShowingHintText() : to <= 0) old = "";
        if (clear) old = "";
        if (from < 0 || to < 0 || from > old.length() || to > old.length()) from = to = old.length();
        String next = old.substring(0, Math.min(from, to)) + text + old.substring(Math.max(from, to));
        int caret = Math.min(from, to) + text.length();
        if (!text.isEmpty() || clear) {
            Bundle b = new Bundle();
            b.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, next);
            if (!n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, b)) {
                if (clear) {
                    Bundle all = new Bundle();
                    all.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, 0);
                    all.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, n.getText() == null ? 0 : n.getText().length());
                    n.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, all);
                }
                ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("", text));
                if (!n.performAction(AccessibilityNodeInfo.ACTION_PASTE)) throw new Exception("이 칸은 글 입력을 받지 않아요. 화면의 키보드를 눌러 입력하거나 사용자에게 맡기세요.");
            } else {
                Bundle end = new Bundle();
                end.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, caret);
                end.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, caret);
                n.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, end);
            }
        }
        String did = "Typed the text.";
        if (cmd.optBoolean("press_enter")) {
            settle(200, 1200);
            n.refresh();
            did += enter(n) ? " Pressed Enter." : " Enter could not be pressed here: tap the search or send button instead.";
        }
        return did;
    }

    private boolean enter(AccessibilityNodeInfo n) {
        return Build.VERSION.SDK_INT >= 30 && n != null && n.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.getId());
    }

    String key(JSONObject cmd) throws Exception {
        String key = cmd.optString("key").toLowerCase(Locale.ROOT);
        int times = Math.max(1, Math.min(20, cmd.optInt("times", 1)));
        AudioManager audio = (AudioManager) getSystemService(AUDIO_SERVICE);
        for (int i = 0; i < times; i++) {
            boolean ok = true;
            switch (key) {
                case "back": ok = performGlobalAction(GLOBAL_ACTION_BACK); break;
                case "home": ok = performGlobalAction(GLOBAL_ACTION_HOME); break;
                case "recents": ok = performGlobalAction(GLOBAL_ACTION_RECENTS); break;
                case "notifications": ok = performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS); break;
                case "quick_settings": ok = performGlobalAction(GLOBAL_ACTION_QUICK_SETTINGS); break;
                case "enter": if (!enter(field())) throw new Exception("여기서는 Enter를 누를 수 없어요. 화면의 검색·보내기 버튼을 누르세요."); break;
                case "wake": break; // already done
                case "volume_up": audio.adjustSuggestedStreamVolume(AudioManager.ADJUST_RAISE, AudioManager.USE_DEFAULT_STREAM_TYPE, AudioManager.FLAG_SHOW_UI); break;
                case "volume_down": audio.adjustSuggestedStreamVolume(AudioManager.ADJUST_LOWER, AudioManager.USE_DEFAULT_STREAM_TYPE, AudioManager.FLAG_SHOW_UI); break;
                case "play_pause":
                    audio.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE));
                    audio.dispatchMediaKeyEvent(new KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE));
                    break;
                default: throw new Exception("모르는 키예요: " + key);
            }
            if (!ok) throw new Exception("폰이 " + key + " 키를 받지 않았어요.");
            if (times > 1) Thread.sleep(250);
        }
        return "Pressed " + key + (times > 1 ? " x" + times : "") + ".";
    }

    private static String plain(String s) { return s.toLowerCase(Locale.ROOT).replaceAll("\\s+", ""); }

    private String open(JSONObject cmd) throws Exception {
        String url = cmd.optString("url");
        if (!url.isEmpty()) {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try { startActivity(i); } catch (android.content.ActivityNotFoundException e) { throw new Exception("이 주소를 열 앱이 폰에 없어요: " + url); }
            return "Opened " + url + ".";
        }
        String want = cmd.optString("app").trim();
        if (want.isEmpty()) throw new Exception("app 또는 url이 필요해요.");
        PackageManager pm = getPackageManager();
        List<ResolveInfo> all = pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0);
        ResolveInfo exact = null;
        List<ResolveInfo> near = new ArrayList<>();
        StringBuilder names = new StringBuilder();
        for (ResolveInfo r : all) {
            String label = String.valueOf(r.loadLabel(pm)), id = r.activityInfo.packageName;
            if (id.equals(want) || plain(label).equals(plain(want))) { if (exact == null) exact = r; }
            else if (plain(label).contains(plain(want)) || id.toLowerCase(Locale.ROOT).contains(plain(want))) near.add(r);
            if (names.length() < 1000) names.append(names.length() > 0 ? ", " : "").append(label);
        }
        if (exact == null && near.size() == 1) exact = near.get(0);
        if (exact == null) {
            if (near.isEmpty()) throw new Exception("\"" + want + "\" 앱을 찾지 못했어요. 설치된 앱: " + names);
            StringBuilder some = new StringBuilder();
            for (ResolveInfo r : near) some.append(some.length() > 0 ? ", " : "").append(r.loadLabel(pm)).append(" (").append(r.activityInfo.packageName).append(")");
            throw new Exception("\"" + want + "\"에 맞는 앱이 여러 개예요: " + some);
        }
        startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setClassName(exact.activityInfo.packageName, exact.activityInfo.name)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED));
        return "Opened " + exact.loadLabel(pm) + " (" + exact.activityInfo.packageName + ").";
    }
}
