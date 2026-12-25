package dev.veniceweb.mobile;

import android.app.KeyguardManager;
import android.content.Context;
import android.content.pm.PackageInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/**
 * The link to the user's VeniceWeb server. The phone always calls: one request stays open, its answer is the next
 * command, and the result travels with the next request. A repeated command (same number) is never run twice.
 */
final class Link {
    static final int OFF = 0, WAITING = 1, ONLINE = 2, WORKING = 3, FAILED = 4;
    static volatile int state = OFF;
    static volatile String trouble = "";
    /** Newest app version the server offers. */
    static volatile int offered;
    private static volatile Runnable watcher;
    private static final Handler main = new Handler(Looper.getMainLooper());

    private final ControlService service;
    private final Object pause = new Object();
    private volatile boolean stopped;
    private volatile HttpURLConnection open;
    private ConnectivityManager.NetworkCallback network;
    private long got;
    private JSONObject result;

    private Link(ControlService service) {
        this.service = service;
        got = Prefs.of(service).getLong("got", 0);
    }

    private static Link current;

    static void watch(Runnable r) { watcher = r; }
    static void changed() {
        main.post(() -> {
            Runnable w = watcher;
            if (w != null) w.run();
            ControlService s = ControlService.live;
            if (s != null) s.note();
        });
    }
    private static void set(int next, String why) {
        if (state == next && trouble.equals(why)) return;
        state = next;
        trouble = why;
        changed();
    }

    static void turn(Context c, boolean on) {
        Prefs.of(c).edit().putBoolean("on", on).apply();
        refresh();
    }

    /** Starts, restarts or stops the link to match the settings. */
    static synchronized void refresh() {
        if (current != null) current.stop();
        current = null;
        Mirror.stop();
        ControlService s = ControlService.live;
        if (s == null || !Prefs.on(s) || Prefs.server(s).isEmpty()) { set(OFF, ""); return; }
        set(WAITING, "");
        current = new Link(s);
        current.start();
    }

    private void start() {
        new Thread(this::loop, "venice-link").start();
        try {
            // Wi-Fi to mobile data, or the VPN coming up: the open request is dead, so call again at once
            network = new ConnectivityManager.NetworkCallback() {
                private boolean first = true;
                @Override public void onAvailable(Network n) { if (first) first = false; else again(); }
            };
            ((ConnectivityManager) service.getSystemService(Context.CONNECTIVITY_SERVICE)).registerDefaultNetworkCallback(network);
        } catch (Throwable t) { network = null; }
    }

    private void stop() {
        stopped = true;
        if (network != null) try { ((ConnectivityManager) service.getSystemService(Context.CONNECTIVITY_SERVICE)).unregisterNetworkCallback(network); } catch (Throwable ignored) {}
        final HttpURLConnection c = open;
        final String server = Prefs.server(service);
        new Thread(() -> {
            if (c != null) c.disconnect();
            if (!Prefs.on(service)) try { call(server, new JSONObject().put("id", Prefs.id(service)).put("hello", hello()).put("bye", true), 4000); } catch (Throwable ignored) {}
        }).start();
        synchronized (pause) { pause.notifyAll(); }
    }

    private void again() {
        final HttpURLConnection c = open;
        if (c != null) new Thread(c::disconnect).start();
        synchronized (pause) { pause.notifyAll(); }
    }

    private void loop() {
        int failures = 0;
        while (!stopped) {
            try {
                JSONObject body = new JSONObject().put("id", Prefs.id(service)).put("hello", hello()).put("got", got);
                final JSONObject sent = result;
                if (sent != null) body.put("result", sent);
                String crash = Prefs.of(service).getString("crash", "");
                if (!crash.isEmpty()) body.put("crash", crash);
                JSONObject answer = call(Prefs.server(service), body, 40000);
                failures = 0;
                if (stopped) return;
                if (result == sent) result = null;
                if (!crash.isEmpty()) Prefs.of(service).edit().remove("crash").apply();
                offered = answer.optInt("app", offered);
                if (answer.optBoolean("bye")) { main.post(() -> turn(service, false)); return; }
                JSONObject cmd = answer.optJSONObject("cmd");
                if (cmd == null || cmd.optLong("seq") <= got) { set(ONLINE, ""); continue; }
                got = cmd.optLong("seq");
                Prefs.of(service).edit().putLong("got", got).commit();
                set(WORKING, "");
                JSONObject r;
                try { r = service.perform(cmd).put("ok", true); }
                catch (Throwable t) { r = new JSONObject().put("ok", false).put("error", t.getMessage() == null ? t.toString() : t.getMessage()); }
                result = r.put("seq", got);
                set(ONLINE, "");
            } catch (Throwable t) {
                if (stopped) return;
                failures++;
                String why = t instanceof Refused ? t.getMessage()
                    : t instanceof java.net.UnknownHostException ? "서버 이름을 찾지 못했어요. VPN이 켜져 있는지 확인하세요."
                    : t instanceof java.net.ConnectException ? "서버에 닿지 않아요. PC와 VPN이 켜져 있는지 확인하세요."
                    : "서버에 닿지 않아요. 다시 시도하고 있어요.";
                if (failures > 1) set(FAILED, why); else set(WAITING, "");
                synchronized (pause) {
                    try { pause.wait(failures == 1 ? 300 : Math.min(30000, 1000L << Math.min(failures, 5))); } catch (InterruptedException e) { return; }
                }
            }
        }
    }

    private static final class Refused extends Exception { Refused(String m) { super(m); } }

    private JSONObject call(String server, JSONObject body, int wait) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(server + "/api/mobile/link").openConnection();
        if (wait > 10000) open = c;
        try {
            c.setConnectTimeout(12000);
            c.setReadTimeout(wait);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            byte[] data = body.toString().getBytes(StandardCharsets.UTF_8);
            c.setFixedLengthStreamingMode(data.length);
            try (OutputStream out = c.getOutputStream()) { out.write(data); }
            // The server took the request and now holds it: that is the link. An error would have come back at once.
            if (wait > 10000) main.postDelayed(() -> { if (open == c && !stopped) set(ONLINE, ""); }, 1200);
            int code = c.getResponseCode();
            InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream();
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            if (in != null) {
                byte[] part = new byte[8192];
                for (int n; (n = in.read(part)) > 0; ) all.write(part, 0, n);
                in.close();
            }
            if (code != 200) throw new Refused(code == 404 ? "이 서버에는 폰 연결 기능이 없어요. 서버를 다시 실행했는지 확인하세요." : "서버가 오류 " + code + "을(를) 돌려줬어요.");
            try { return new JSONObject(all.toString("UTF-8")); }
            catch (org.json.JSONException e) { throw new Refused("VeniceWeb 서버가 아니거나 옛 버전이에요. 주소를 확인하세요."); }
        } finally {
            if (open == c) open = null;
        }
    }

    static int version(Context c) {
        try {
            PackageInfo p = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            return p.versionCode;
        } catch (Exception e) { return 0; }
    }

    private JSONObject hello() throws Exception {
        String name = Build.VERSION.SDK_INT >= 25 ? Settings.Global.getString(service.getContentResolver(), Settings.Global.DEVICE_NAME) : null;
        String model = Build.MODEL;
        BatteryManager battery = (BatteryManager) service.getSystemService(Context.BATTERY_SERVICE);
        return new JSONObject().put("name", name == null || name.isEmpty() ? model : name).put("model", Build.MANUFACTURER + " " + model)
            .put("android", Build.VERSION.RELEASE).put("sdk", Build.VERSION.SDK_INT).put("app", version(service))
            .put("shot", Build.VERSION.SDK_INT >= 30 || ProjectionService.live != null)
            .put("smooth", ProjectionService.live != null).put("locked", ((KeyguardManager) service.getSystemService(Context.KEYGUARD_SERVICE)).isKeyguardLocked())
            .put("off", !((PowerManager) service.getSystemService(Context.POWER_SERVICE)).isInteractive())
            .put("battery", battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY));
    }
}
