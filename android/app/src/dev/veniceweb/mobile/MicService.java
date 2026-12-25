package dev.veniceweb.mobile;

import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/** Lets the hands-free talk and the shared camera go on while other apps are in front. Started by VoiceActivity only. */
public class MicService extends Service {
    static final int MIC = 1, CAMERA = 2;
    /** What is in use now, and what this service was allowed to use since it runs. */
    private static int used, granted;

    static Intent with(Context c, int what) { return new Intent(c, MicService.class).putExtra("what", what); }
    /** One of the two is over; the service ends with the last. */
    static void done(Context c, int what) {
        used &= ~what;
        if (used == 0) c.stopService(new Intent(c, MicService.class));
        else ((NotificationManager) c.getSystemService(NOTIFICATION_SERVICE)).notify(3, Notes.sense(c, (used & MIC) != 0, (used & CAMERA) != 0));
    }

    @Override public IBinder onBind(Intent intent) { return null; }
    @Override public void onDestroy() { used = granted = 0; super.onDestroy(); }
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        ControlService s = ControlService.live;
        int what = intent == null ? 0 : intent.getIntExtra("what", MIC);
        used |= what;
        granted |= what;
        try {
            android.app.Notification n = Notes.sense(this, (used & MIC) != 0, (used & CAMERA) != 0);
            if (Build.VERSION.SDK_INT >= 30) startForeground(3, n, ((granted & MIC) != 0 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE : 0) | ((granted & CAMERA) != 0 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA : 0));
            else startForeground(3, n);
            if (s == null) done(this, what); else if (what == CAMERA) s.camera(); else s.voice();
        } catch (RuntimeException e) {
            granted &= ~what;
            if (s != null) s.trouble(what == CAMERA ? "이 폰이 카메라를 허용하지 않았어요. 앱의 카메라 권한을 확인해 주세요." : "이 폰이 마이크를 허용하지 않았어요. 앱의 마이크 권한을 확인해 주세요.");
            done(this, what);
        }
        VoiceActivity.close();
        return START_NOT_STICKY;
    }
}
