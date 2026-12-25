package dev.veniceweb.mobile;

import android.app.Activity;
import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.view.Surface;
import java.nio.ByteBuffer;

/** The system's screen sharing, which the user allows on the phone: the smooth mirror, and every picture on Android 7-10. */
public class ProjectionService extends Service {
    static volatile ProjectionService live;
    private MediaProjection projection;
    private VirtualDisplay display;
    private ImageReader reader;
    private Bitmap last;
    private int width, height;
    /** The mirror's video, while it is on. */
    private Surface video;
    private int videoWidth, videoHeight;

    static void start(Context c, int code, Intent data) {
        Intent i = new Intent(c, ProjectionService.class).putExtra("code", code).putExtra("data", data);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        Notification n = Notes.build(this, "화면을 볼 수 있어요", "에이전트가 요청할 때만 화면을 보내요");
        if (Build.VERSION.SDK_INT >= 29) startForeground(2, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION); else startForeground(2, n);
        Intent data = intent == null ? null : intent.getParcelableExtra("data");
        if (data == null) { stopSelf(); return START_NOT_STICKY; }
        release();
        projection = ((MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE)).getMediaProjection(intent.getIntExtra("code", Activity.RESULT_CANCELED), data);
        if (projection == null) { stopSelf(); return START_NOT_STICKY; }
        projection.registerCallback(new MediaProjection.Callback() {
            @Override public void onStop() { stopSelf(); }
        }, new Handler(Looper.getMainLooper()));
        if (Build.VERSION.SDK_INT < 30) open();
        else display = projection.createVirtualDisplay("venice", 16, 16, getResources().getDisplayMetrics().densityDpi, DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, null, null, null);
        live = this;
        Link.changed();
        return START_NOT_STICKY;
    }

    private void open() {
        Point size = Screen.size(this);
        width = size.x;
        height = size.y;
        ImageReader next = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2);
        int dpi = getResources().getDisplayMetrics().densityDpi;
        if (display == null) display = projection.createVirtualDisplay("venice", width, height, dpi, DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, next.getSurface(), null, null);
        else { display.resize(width, height, dpi); display.setSurface(next.getSurface()); }
        if (reader != null) reader.close();
        reader = next;
        last = null;
    }

    /** The screen goes to the mirror's encoder. */
    synchronized void show(Surface s, int w, int h) {
        video = s;
        videoWidth = w;
        videoHeight = h;
        display.resize(w, h, getResources().getDisplayMetrics().densityDpi);
        display.setSurface(s);
    }
    synchronized void hide() {
        video = null;
        if (display == null) return;
        if (Build.VERSION.SDK_INT < 30) open(); else display.setSurface(null);
    }

    synchronized Bitmap take() throws Exception {
        Surface mirror = video;
        if (mirror != null) open();
        try { return grab(); } finally { if (mirror != null) show(mirror, videoWidth, videoHeight); }
    }
    private Bitmap grab() throws Exception {
        Point size = Screen.size(this);
        if (reader == null || size.x != width || size.y != height) open();
        // A still screen sends no new frame: the last one is then still what is shown
        for (int i = 0; i < 20; i++) {
            Image image = reader.acquireLatestImage();
            if (image != null) {
                try {
                    Image.Plane plane = image.getPlanes()[0];
                    ByteBuffer pixels = plane.getBuffer();
                    Bitmap b = Bitmap.createBitmap(plane.getRowStride() / plane.getPixelStride(), height, Bitmap.Config.ARGB_8888);
                    b.copyPixelsFromBuffer(pixels);
                    last = Bitmap.createBitmap(b, 0, 0, width, height);
                } finally { image.close(); }
                return last;
            }
            if (last != null) return last;
            Thread.sleep(100);
        }
        throw new Exception("화면 공유에서 그림이 오지 않았어요. 앱에서 화면 공유를 다시 허용해 주세요.");
    }

    private void release() {
        if (display != null) display.release();
        if (reader != null) reader.close();
        if (projection != null) projection.stop();
        display = null;
        reader = null;
        projection = null;
    }

    @Override public void onDestroy() {
        live = null;
        release();
        Link.changed();
        super.onDestroy();
    }
}
