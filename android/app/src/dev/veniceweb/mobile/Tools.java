package dev.veniceweb.mobile;

import android.accessibilityservice.AccessibilityService;
import android.app.ActivityManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.PixelFormat;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.StatFs;
import android.view.View;
import android.view.WindowManager;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/** Commands, clipboard and facts about the phone. */
final class Tools {
    private static final int MOST = 60000;
    private Tools() {}

    /** One command line in Android's own shell, with the rights of this app. */
    static JSONObject shell(Context c, JSONObject cmd) throws Exception {
        String cwd = cmd.optString("cwd");
        File dir = !cwd.isEmpty() ? new File(cwd) : Files.allowed(c) ? Environment.getExternalStorageDirectory() : c.getFilesDir();
        if (!dir.isDirectory()) throw new Exception("폰에 없는 폴더예요: " + dir);
        int seconds = Math.max(1, Math.min(600, cmd.optInt("timeout_s", 30)));
        ProcessBuilder b = new ProcessBuilder("/system/bin/sh", "-c", cmd.getString("command")).redirectErrorStream(true).directory(dir);
        b.environment().put("HOME", dir.getPath());
        b.environment().put("TMPDIR", c.getCacheDir().getPath());
        final Process p = b.start();
        p.getOutputStream().close();
        final ByteArrayOutputStream out = new ByteArrayOutputStream();
        final long[] all = new long[1];
        Thread reader = new Thread(() -> {
            byte[] part = new byte[8192];
            try (InputStream in = p.getInputStream()) {
                for (int n; (n = in.read(part)) > 0; all[0] += n) synchronized (out) { if (out.size() < MOST) out.write(part, 0, Math.min(n, MOST - out.size())); }
            } catch (Exception ignored) {}
        }, "venice-shell");
        reader.start();
        boolean late = !ended(p, seconds * 1000L);
        if (late) p.destroy();
        reader.join(1500); // a program left in the background may keep the pipe open
        String text;
        synchronized (out) { text = out.toString("UTF-8"); }
        return new JSONObject().put("output", text).put("exit", late ? -1 : p.exitValue()).put("late", late).put("cut", all[0] > MOST).put("cwd", dir.getPath());
    }
    private static boolean ended(Process p, long ms) throws InterruptedException {
        if (Build.VERSION.SDK_INT >= 26) return p.waitFor(ms, TimeUnit.MILLISECONDS);
        for (long t = 0; t < ms; t += 50) { try { p.exitValue(); return true; } catch (IllegalThreadStateException e) { Thread.sleep(50); } }
        return false;
    }

    static JSONObject clipboard(final AccessibilityService s, JSONObject cmd) throws Exception {
        final ClipboardManager m = (ClipboardManager) s.getSystemService(Context.CLIPBOARD_SERVICE);
        if (cmd.has("text")) {
            m.setPrimaryClip(ClipData.newPlainText("", cmd.getString("text")));
            return new JSONObject().put("did", "Copied to the phone's clipboard.");
        }
        // Since Android 10 only the app in front may read the clipboard: take the focus for a moment with an unseen window
        final String[] got = new String[1];
        final CountDownLatch done = new CountDownLatch(1);
        final Handler main = new Handler(Looper.getMainLooper());
        final WindowManager w = (WindowManager) s.getSystemService(Context.WINDOW_SERVICE);
        final View[] shown = new View[1];
        main.post(() -> {
            View v = new View(s) {
                @Override public void onWindowFocusChanged(boolean on) {
                    if (!on) return;
                    post(() -> {
                        ClipData d = m.getPrimaryClip();
                        CharSequence t = d == null || d.getItemCount() == 0 ? "" : d.getItemAt(0).coerceToText(s);
                        got[0] = t == null ? "" : t.toString();
                        done.countDown();
                    });
                }
            };
            try {
                w.addView(v, new WindowManager.LayoutParams(1, 1, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL, PixelFormat.TRANSLUCENT));
                shown[0] = v;
            } catch (Throwable t) { done.countDown(); }
        });
        done.await(2500, TimeUnit.MILLISECONDS);
        main.post(() -> { if (shown[0] != null) try { w.removeView(shown[0]); } catch (Throwable ignored) {} });
        if (got[0] == null) throw new Exception("클립보드를 읽지 못했어요. 폰이 잠겨 있지 않은지 확인하세요.");
        return new JSONObject().put("text", got[0].length() > MOST ? got[0].substring(0, MOST) : got[0]);
    }

    static JSONObject info(Context c, boolean apps) throws Exception {
        BatteryManager b = (BatteryManager) c.getSystemService(Context.BATTERY_SERVICE);
        StatFs disk = new StatFs(Environment.getDataDirectory().getPath());
        ActivityManager.MemoryInfo ram = new ActivityManager.MemoryInfo();
        ((ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE)).getMemoryInfo(ram);
        AudioManager a = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        ConnectivityManager net = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
        NetworkCapabilities n = net.getNetworkCapabilities(net.getActiveNetwork());
        String via = n == null ? "none" : (n.hasTransport(NetworkCapabilities.TRANSPORT_VPN) ? "vpn " : "")
            + (n.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ? "wifi" : n.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ? "mobile data" : "");
        JSONObject o = new JSONObject().put("model", Build.MANUFACTURER + " " + Build.MODEL).put("android", Build.VERSION.RELEASE).put("sdk", Build.VERSION.SDK_INT)
            .put("battery", b.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)).put("charging", b.isCharging())
            .put("storageFree", disk.getAvailableBytes()).put("storageTotal", disk.getTotalBytes()).put("memoryFree", ram.availMem).put("memoryTotal", ram.totalMem)
            .put("network", via.trim()).put("mediaVolume", a.getStreamVolume(AudioManager.STREAM_MUSIC) + "/" + a.getStreamMaxVolume(AudioManager.STREAM_MUSIC))
            .put("ringer", a.getRingerMode() == AudioManager.RINGER_MODE_SILENT ? "silent" : a.getRingerMode() == AudioManager.RINGER_MODE_VIBRATE ? "vibrate" : "sound")
            .put("files", Files.allowed(c)).put("notifications", NoteService.live != null).put("smoothMirror", ProjectionService.live != null);
        if (apps) {
            PackageManager pm = c.getPackageManager();
            JSONArray list = new JSONArray();
            for (ResolveInfo r : pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)) list.put(r.loadLabel(pm) + " (" + r.activityInfo.packageName + ")");
            o.put("apps", list);
        }
        return o;
    }

    /** Helps to find the phone: sounds even when it is on silent. */
    static JSONObject ring(Context c) throws Exception {
        final Ringtone r = RingtoneManager.getRingtone(c, RingtoneManager.getActualDefaultRingtoneUri(c, RingtoneManager.TYPE_RINGTONE));
        if (r == null) throw new Exception("벨소리를 낼 수 없어요.");
        r.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
        r.play();
        new Handler(Looper.getMainLooper()).postDelayed(r::stop, 8000);
        return new JSONObject().put("did", "The phone rings for 8 seconds.");
    }
}
