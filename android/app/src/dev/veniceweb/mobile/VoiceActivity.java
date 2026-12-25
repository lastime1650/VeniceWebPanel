package dev.veniceweb.mobile;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

/**
 * Invisible, and gone after a moment: Android gives the microphone and the camera to the background only when it was asked for
 * from a screen of the app.
 */
public class VoiceActivity extends Activity {
    private static VoiceActivity live;
    private boolean begun;

    /** what: MicService.MIC or CAMERA */
    static void open(Context c, int what) {
        c.startActivity(new Intent(c, VoiceActivity.class).putExtra("what", what).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION | Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS));
    }
    static void close() {
        final VoiceActivity a = live;
        if (a != null) a.end(300);
    }

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable leave = this::finish;
    private void end(long ms) { main.removeCallbacks(leave); main.postDelayed(leave, ms); }
    private boolean camera() { return getIntent().getIntExtra("what", MicService.MIC) == MicService.CAMERA; }
    private String need() { return camera() ? Manifest.permission.CAMERA : Manifest.permission.RECORD_AUDIO; }
    private String name() { return camera() ? "카메라" : "마이크"; }
    private boolean may() { return checkSelfPermission(need()) == PackageManager.PERMISSION_GRANTED; }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        live = this;
        if (!may()) requestPermissions(new String[] { need() }, 1);
    }
    /** The other of the two, right after the first. */
    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        main.removeCallbacks(leave);
        begun = false;
        if (!may()) requestPermissions(new String[] { need() }, 1);
    }
    @Override protected void onResume() {
        super.onResume();
        if (begun || !may()) return;
        begun = true;
        Intent i = MicService.with(this, getIntent().getIntExtra("what", MicService.MIC));
        try { if (Build.VERSION.SDK_INT >= 26) startForegroundService(i); else startService(i); } catch (RuntimeException e) { say(name() + "를 켜지 못했어요. 다시 눌러 주세요."); finish(); }
        end(4000);
    }
    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) return; // onResume goes on
        if (results.length > 0 && !shouldShowRequestPermissionRationale(need())) {
            say("앱 정보 → 권한 → " + name() + "를 허용한 뒤 다시 눌러 주세요.");
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } else say(camera() ? "카메라를 허용해야 보여 줄 수 있어요." : "마이크를 허용해야 핸즈프리를 쓸 수 있어요.");
        finish();
    }
    private void say(String text) { ControlService s = ControlService.live; if (s != null) s.trouble(text); }
    @Override protected void onDestroy() { if (live == this) live = null; super.onDestroy(); }
    @Override public void finish() { super.finish(); overridePendingTransition(0, 0); }
}
