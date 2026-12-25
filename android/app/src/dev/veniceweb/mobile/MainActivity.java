package dev.veniceweb.mobile;

import android.Manifest;
import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.List;

/** The only screen: the link, everything the phone needs for it in one go, and the limits. */
public class MainActivity extends Activity {
    /** In front of the user: the floating chat stays away. */
    static volatile boolean shown;
    private static final int ASK_NOTES = 1, ASK_SCREEN = 2, ASK_FILES = 3;

    private abstract static class Step {
        final String title, why;
        LinearLayout row;
        Glass.Mark mark;
        TextView act;
        Step(String title, String why) { this.title = title; this.why = why; }
        abstract boolean done();
        abstract void go();
    }

    private Glass g;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<Step> steps = new ArrayList<>();
    private EditText address;
    private TextView bubble, stateText, stateNote, link, all, allNote, update;
    private View dot;
    private LinearLayout restricted, guarded;
    /** The step the one-touch setup is on, or null. */
    private Step running;
    private boolean left;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        g = new Glass(this);
        addSteps();
        FrameLayout page = new FrameLayout(this);
        page.setBackground(g.page());
        final ScrollView scroll = new ScrollView(this);
        scroll.setClipToPadding(false);
        scroll.setVerticalScrollBarEnabled(false);
        LinearLayout body = g.column();
        body.setClipChildren(false);
        body.setClipToPadding(false);
        int wide = Math.max(g.px(16), (getResources().getDisplayMetrics().widthPixels - g.px(560)) / 2);
        body.setPadding(wide, g.px(18), wide, g.px(28));
        body.addView(head());
        body.addView(linkCard());
        body.addView(setupCard());
        body.addView(bubbleCard());
        body.addView(factsCard());
        scroll.addView(body);
        page.addView(scroll, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        else page.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        page.setOnApplyWindowInsetsListener((v, i) -> {
            int left, top, right, bottom;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets e = i.getInsets(android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout() | android.view.WindowInsets.Type.ime());
                left = e.left; top = e.top; right = e.right; bottom = e.bottom;
            } else { left = i.getSystemWindowInsetLeft(); top = i.getSystemWindowInsetTop(); right = i.getSystemWindowInsetRight(); bottom = i.getSystemWindowInsetBottom(); }
            scroll.setPadding(left, top, right, bottom);
            return i;
        });
        setContentView(page);
        fill(getIntent());
    }

    /** The one at the mirror wants the smooth picture: the system's question appears on the phone. */
    static void askScreen(android.content.Context c) {
        c.startActivity(new Intent(c, MainActivity.class).putExtra("share", true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }
    private void share() { startActivityForResult(((MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE)).createScreenCaptureIntent(), ASK_SCREEN); }

    @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); setIntent(intent); fill(intent); }

    /** The settings page of the studio opens the app with its address. The user still presses the button. */
    private void fill(Intent intent) {
        if (intent != null && intent.getBooleanExtra("share", false)) {
            intent.removeExtra("share");
            if (ProjectionService.live == null) share();
            return;
        }
        Uri u = intent == null ? null : intent.getData();
        String server = u == null || !"veniceweb".equals(u.getScheme()) ? null : u.getQueryParameter("server");
        if (server == null) return;
        address.setText(Prefs.clean(server));
        if (!Prefs.clean(server).equals(Prefs.server(this))) stateNote.setText("주소를 채웠어요. 내 서버가 맞으면 연결을 누르세요.");
    }

    // ---------- Parts ----------
    private View head() {
        LinearLayout r = g.row();
        r.addView(g.spark(34));
        LinearLayout t = g.column();
        t.setPadding(g.px(12), 0, 0, 0);
        t.addView(g.text("VeniceWeb Mobile Control", 20, Glass.TEXT, true));
        TextView sub = g.text("내 에이전트가 이 폰을 보고 조작해요", 13, Glass.SOFT, false);
        Glass.gap(sub, g.px(4));
        t.addView(sub);
        r.addView(t);
        r.setPadding(g.px(4), g.px(6), 0, g.px(4));
        return r;
    }

    private View linkCard() {
        LinearLayout card = g.card();
        LinearLayout top = g.row();
        dot = new View(this);
        top.addView(dot, new LinearLayout.LayoutParams(g.px(10), g.px(10)));
        stateText = g.text("", 17, Glass.TEXT, true);
        stateText.setPadding(g.px(10), 0, 0, 0);
        top.addView(stateText);
        card.addView(top);
        stateNote = g.text("", 13, Glass.SOFT, false);
        Glass.gap(stateNote, g.px(8));
        card.addView(stateNote);

        TextView label = g.text("서버 주소", 12.5f, Glass.SOFT, false);
        Glass.gap(label, g.px(16));
        card.addView(label);
        address = new EditText(this);
        address.setId(View.generateViewId());
        label.setLabelFor(address.getId());
        address.setText(Prefs.server(this));
        address.setHint("예: 내PC.이름.ts.net 또는 100.x.y.z");
        address.setHintTextColor(0xFF7C8AA0);
        address.setTextColor(Glass.TEXT);
        address.setTextSize(15);
        address.setSingleLine(true);
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        address.setImeOptions(EditorInfo.IME_ACTION_GO);
        address.setMinHeight(g.px(50));
        address.setPadding(g.px(14), 0, g.px(14), 0);
        address.setBackground(g.field(false));
        address.setOnFocusChangeListener((v, on) -> {
            address.setBackground(g.field(on));
            address.setPadding(g.px(14), 0, g.px(14), 0);
        });
        address.setOnEditorActionListener((v, action, e) -> { connect(); return true; });
        Glass.gap(address, g.px(6));
        card.addView(address);
        link = g.button("연결", true, () -> { if (Prefs.on(this) && Prefs.clean(address.getText().toString()).equals(Prefs.server(this))) { Link.turn(this, false); show(); } else connect(); });
        Glass.gap(link, g.px(14));
        card.addView(link);
        update = g.button("새 버전 받기", false, () -> {
            try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(Prefs.server(this) + "/api/mobile/app.apk"))); } catch (Exception e) { stateNote.setText("브라우저를 열지 못했어요."); }
        });
        Glass.gap(update, g.px(10));
        update.setVisibility(View.GONE);
        card.addView(update);
        return card;
    }

    private void connect() {
        String s = Prefs.clean(address.getText().toString());
        if (s.isEmpty()) { stateNote.setTextColor(Glass.ROSE); stateNote.setText("서버 주소를 확인해 주세요. 폰에서 VeniceWeb을 열 때 쓰는 주소예요."); return; }
        address.setText(s);
        address.clearFocus();
        ((InputMethodManager) getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(address.getWindowToken(), 0);
        Prefs.of(this).edit().putString("server", s).commit();
        Link.turn(this, true);
        show();
    }

    private View setupCard() {
        LinearLayout card = g.card();
        card.addView(g.text("필요한 권한", 17, Glass.TEXT, true));
        allNote = g.text("", 13, Glass.SOFT, false);
        Glass.gap(allNote, g.px(8));
        card.addView(allNote);
        all = g.button("한 번에 설정", true, () -> { running = null; next(); });
        Glass.gap(all, g.px(14));
        card.addView(all);
        for (final Step s : steps) {
            s.row = g.row();
            Glass.gap(s.row, g.px(16));
            s.mark = new Glass.Mark(this, g.dp);
            s.row.addView(s.mark, new LinearLayout.LayoutParams(g.px(24), g.px(24)));
            LinearLayout t = g.column();
            t.setPadding(g.px(12), 0, g.px(10), 0);
            t.addView(g.text(s.title, 14.5f, Glass.TEXT, true));
            TextView why = g.text(s.why, 12.5f, Glass.SOFT, false);
            Glass.gap(why, g.px(4));
            t.addView(why);
            s.row.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            s.act = g.button("켜기", false, () -> { running = null; left = false; s.go(); });
            s.row.addView(s.act);
            card.addView(s.row);
        }
        restricted = help("접근성 스위치가 회색이거나 \"제한된 설정\" 창이 뜨면", "아래 버튼으로 앱 정보를 열고, 오른쪽 위 ⋮ 메뉴에서 \"제한된 설정 허용\"을 누른 뒤 접근성을 다시 켜세요. 스토어 밖에서 설치한 앱이라 안드로이드가 한 번 막는 거예요.", "앱 정보 열기",
            () -> open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))));
        card.addView(restricted);
        guarded = help("고급 보호 모드가 켜져 있어요", "이 모드에서는 안드로이드가 이런 앱의 접근성 권한을 막아요. 설정 → 보안 및 개인정보 보호에서 고급 보호를 꺼야 조작할 수 있어요.", "보안 설정 열기",
            () -> open(new Intent(Settings.ACTION_SECURITY_SETTINGS)));
        card.addView(guarded);
        return card;
    }

    private LinearLayout help(String title, String text, String button, Runnable press) {
        LinearLayout box = g.column();
        box.setBackground(g.pane(14, 0x1FFBBF24, 0x14FBBF24, 0x4DFBBF24));
        box.setPadding(g.px(14), g.px(14), g.px(14), g.px(14));
        Glass.gap(box, g.px(16));
        box.addView(g.text(title, 13.5f, Glass.AMBER, true));
        TextView t = g.text(text, 12.5f, 0xFFCBD5E1, false);
        Glass.gap(t, g.px(6));
        box.addView(t);
        TextView b = g.button(button, false, press);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = g.px(12);
        box.addView(b, p);
        box.setVisibility(View.GONE);
        return box;
    }

    private Step sense(String name, String about, final String permission, final String asked) {
        return new Step(name, about) {
            @Override boolean done() { return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED; }
            @Override void go() {
                if (Prefs.of(MainActivity.this).getBoolean(asked, false) && !shouldShowRequestPermissionRationale(permission)) open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
                else { Prefs.of(MainActivity.this).edit().putBoolean(asked, true).apply(); requestPermissions(new String[] { permission }, ASK_FILES); }
            }
        };
    }

    private View bubbleCard() {
        LinearLayout card = g.card();
        card.addView(g.text("떠 있는 대화", 17, Glass.TEXT, true));
        TextView t = g.text("이 앱을 벗어나면 화면 가장자리에 동그라미가 떠요. 누르면 다른 앱을 쓰면서 작은 창에서 대화하고, 지금 보는 화면을 함께 보낼 수 있어요. 마이크를 누르면 말로 대화하고, 카메라를 누르면 보여 주면서 대화해요. 끌어서 옮기고, 아래 ✕로 끌면 사라져요.", 13, Glass.SOFT, false);
        Glass.gap(t, g.px(8));
        card.addView(t);
        bubble = g.button("", false, () -> { Prefs.of(this).edit().putBoolean("bubble", !Bubble.on(this)).apply(); show(); });
        Glass.gap(bubble, g.px(14));
        card.addView(bubble);
        return card;
    }

    private View factsCard() {
        LinearLayout card = g.card();
        card.addView(g.text("알아 두세요", 17, Glass.TEXT, true));
        String[] facts = {
            "잠금은 직접 풀어 주세요. 에이전트가 작업하는 동안에는 화면이 꺼지지 않게 해요.",
            "부드러운 미러링은 VeniceWeb에서 켤 때마다 폰에 뜨는 화면 공유 창을 허용해야 해요. 허용하지 않아도 초당 몇 장씩은 보여요.",
            "은행·결제 앱은 화면 캡처를 막거나, 접근성 앱이 켜져 있으면 실행되지 않을 수 있어요.",
            "안드로이드 7~10은 화면 공유를 허용해야 화면을 볼 수 있고, 폰을 다시 켜면 다시 허용해야 해요.",
            "연결돼 있는 동안 알림이 고정돼요. 알림을 누르면 이 앱이 열리고, \"연결 끊기\"를 누르면 바로 멈춰요.",
        };
        for (String f : facts) {
            LinearLayout r = g.row();
            r.setGravity(Gravity.TOP);
            Glass.gap(r, g.px(12));
            r.addView(g.text("•", 13, Glass.INDIGO, true));
            TextView t = g.text(f, 13, 0xFFCBD5E1, false);
            t.setPadding(g.px(9), 0, 0, 0);
            r.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
            card.addView(r);
        }
        TextView v = g.text("버전 " + Link.version(this) + " · Android " + Build.VERSION.RELEASE, 12, 0xFF7C8AA0, false);
        Glass.gap(v, g.px(16));
        card.addView(v);
        return card;
    }

    // ---------- Permissions ----------
    private void addSteps() {
        if (Build.VERSION.SDK_INT >= 33) steps.add(new Step("알림", "연결 상태와 조작 중임을 보여 줘요") {
            @Override boolean done() { return checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED; }
            @Override void go() {
                boolean asked = Prefs.of(MainActivity.this).getBoolean("askedNotes", false);
                if (asked && !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))
                    open(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
                else {
                    Prefs.of(MainActivity.this).edit().putBoolean("askedNotes", true).apply();
                    requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, ASK_NOTES);
                }
            }
        });
        steps.add(new Step("배터리 제한 없음", "앱을 닫아 둬도 연결이 끊기지 않아요") {
            @Override boolean done() { return ((PowerManager) getSystemService(POWER_SERVICE)).isIgnoringBatteryOptimizations(getPackageName()); }
            @Override void go() { open(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))); }
        });
        steps.add(new Step("다른 앱 위에 표시", "다른 앱을 쓰면서 작은 창으로 대화해요. 목록에서 VeniceWeb Mobile Control을 켜세요") {
            @Override boolean done() { return Bubble.allowed(MainActivity.this); }
            @Override void go() { open(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName()))); }
        });
        steps.add(sense("마이크", "작은 대화창에서 마이크를 누르면 말로 대화해요", Manifest.permission.RECORD_AUDIO, "askedMic"));
        steps.add(sense("카메라", "작은 대화창에서 카메라를 누르면 보여 주면서 대화해요", Manifest.permission.CAMERA, "askedCamera"));
        steps.add(new Step("파일", "PC와 파일을 주고받고 정리해요") {
            @Override boolean done() { return Files.allowed(MainActivity.this); }
            @Override void go() {
                if (Build.VERSION.SDK_INT >= 30) open(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + getPackageName())));
                else requestPermissions(new String[] { Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE }, ASK_FILES);
            }
        });
        if (Build.VERSION.SDK_INT < 30) steps.add(new Step("화면 공유", "에이전트가 화면을 볼 수 있어요") {
            @Override boolean done() { return ProjectionService.live != null; }
            @Override void go() { share(); }
        });
        steps.add(new Step("접근성", "화면을 읽고 누르고 입력해요. 설치된 앱 → VeniceWeb Mobile Control을 켜세요") {
            @Override boolean done() { return allowed(); }
            @Override void go() {
                String me = new ComponentName(MainActivity.this, ControlService.class).flattenToString();
                Bundle at = new Bundle();
                at.putString(":settings:fragment_args_key", me); // points at our line in the list, where the phone supports it
                open(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).putExtra(":settings:fragment_args_key", me).putExtra(":settings:show_fragment_args", at));
            }
        });
        steps.add(new Step("알림 읽기", "온 알림을 알려 주고, 부탁하면 답장해요") {
            @Override boolean done() { return notes(); }
            @Override void go() {
                Intent i = new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS");
                if (Build.VERSION.SDK_INT >= 30) i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                    .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, new ComponentName(MainActivity.this, NoteService.class).flattenToString());
                open(i);
            }
        });
    }

    private boolean notes() {
        String on = Settings.Secure.getString(getContentResolver(), "enabled_notification_listeners");
        return on != null && on.contains(getPackageName() + "/");
    }

    private boolean allowed() {
        if (ControlService.live != null) return true;
        String on = Settings.Secure.getString(getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
        if (on == null) return false;
        ComponentName me = new ComponentName(this, ControlService.class);
        for (String s : on.split(":")) if (me.equals(ComponentName.unflattenFromString(s))) return true;
        return false;
    }

    private void open(Intent i) {
        try { startActivity(i); left = true; }
        catch (Exception e) {
            try { startActivity(new Intent(Settings.ACTION_SETTINGS)); left = true; } catch (Exception ignored) { allNote.setText("설정 화면을 열지 못했어요."); }
        }
    }

    /** One touch: goes on to the next missing permission until one is declined. */
    private void next() {
        for (Step s : steps) {
            if (s.done()) continue;
            if (s == running) { running = null; show(); return; } // came back without it: stop here, the row shows what is missing
            running = s;
            left = false;
            s.go();
            return;
        }
        running = null;
        show();
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) { show(); if (running != null) main.postDelayed(this::next, 250); }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code != ASK_SCREEN) return;
        if (result == RESULT_OK && data != null) ProjectionService.start(this, result, data);
        if (running != null) main.postDelayed(this::next, 900);
    }

    private static void front(boolean now) {
        shown = now;
        ControlService s = ControlService.live;
        if (s != null) s.app(now);
    }
    @Override protected void onStart() { super.onStart(); front(true); }
    @Override protected void onStop() { front(false); super.onStop(); }

    @Override protected void onResume() {
        super.onResume();
        Link.watch(this::show);
        show();
        if (left) {
            left = false;
            main.postDelayed(() -> { show(); if (running != null) next(); }, 500); // the system needs a moment to record the switch
        }
    }
    @Override protected void onPause() { Link.watch(null); super.onPause(); }

    // ---------- State ----------
    private void show() {
        int missing = 0;
        for (Step s : steps) {
            boolean ok = s.done();
            if (!ok) missing++;
            s.mark.set(ok ? 1 : 0);
            s.mark.setContentDescription(ok ? "켜짐" : "꺼짐");
            s.act.setVisibility(ok ? View.GONE : View.VISIBLE);
        }
        allNote.setText(missing == 0 ? "모두 켜져 있어요." : "버튼 하나로 차례대로 진행돼요. 안드로이드가 묻는 창에서 허용만 눌러 주세요.");
        all.setVisibility(missing == 0 ? View.GONE : View.VISIBLE);
        bubble.setText(Bubble.on(this) ? "동그라미 끄기" : "동그라미 켜기");
        boolean can = allowed();
        restricted.setVisibility(!can && Build.VERSION.SDK_INT >= 33 ? View.VISIBLE : View.GONE);
        guarded.setVisibility(Build.VERSION.SDK_INT >= 36 && Guard.on(this) ? View.VISIBLE : View.GONE);

        boolean on = Prefs.on(this);
        int state = Link.state, color = Glass.SOFT;
        String title = "연결 안 됨", note = Prefs.server(this).isEmpty() ? "PC의 VeniceWeb 서버 주소를 적고 연결을 누르세요. 같은 Wi-Fi가 아니어도 VPN으로 닿으면 돼요." : "연결을 누르면 에이전트가 이 폰을 조작할 수 있어요.";
        if (on && ControlService.live == null) { title = can ? "준비하는 중" : "권한이 필요해요"; note = can ? "잠시만 기다려 주세요." : "아래에서 접근성을 켜면 바로 연결돼요."; color = Glass.AMBER; }
        else if (on && state == Link.ONLINE) { title = "연결됨"; note = "VeniceWeb 에이전트 탭이나 떠 있는 동그라미에서 폰으로 할 일을 부탁하세요."; color = Glass.GREEN; }
        else if (on && state == Link.WORKING) { title = "조작하는 중"; note = "에이전트가 폰을 쓰고 있어요."; color = Glass.SKY; }
        else if (on && state == Link.FAILED) { title = "연결하지 못했어요"; note = Link.trouble; color = Glass.ROSE; }
        else if (on) { title = "연결하는 중"; note = Prefs.server(this); color = Glass.AMBER; }
        stateText.setText(title);
        stateNote.setTextColor(Glass.SOFT);
        stateNote.setText(note);
        dot.setBackground(g.pane(8, color, color, color));
        link.setText(on ? "연결 끊기" : "연결");
        g.look(link, !on);
        update.setVisibility(Link.offered > Link.version(this) ? View.VISIBLE : View.GONE);
    }
}
