package dev.veniceweb.mobile;

import android.annotation.SuppressLint;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageFormat;
import android.graphics.Matrix;
import android.graphics.Point;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.SurfaceTexture;
import android.graphics.YuvImage;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.Image;
import android.media.ImageReader;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Base64;
import android.util.Size;
import android.view.Gravity;
import android.view.OrientationEventListener;
import android.view.Surface;
import android.view.TextureView;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.function.Supplier;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The camera the user shares while talking: a small live picture over the other apps, front or back. A picture is
 * kept every second, so a message can carry what was seen while it was spoken. All of the camera happens on its own thread.
 */
@SuppressLint("MissingPermission")
final class Camera {
    interface Owner { void changed(); void trouble(String text); void ended(); }

    private static final long EVERY = 900, KEEP = 30000;
    private static final class Frame {
        byte[] jpeg;
        /** Eight by eight brightnesses: enough to tell another view from the same one. */
        int[] look = new int[64];
        int turn;
        boolean front;
        long at;
    }

    private final Context c;
    private final Glass g;
    private final Owner owner;
    private final CameraManager cameras;
    private final Hover box;
    private final TextureView view;
    private final TextView say;
    private final Handler main = new Handler(Looper.getMainLooper()), back;
    private final HandlerThread thread = new HandlerThread("venice-camera");
    private final Supplier<Point> area;
    private final OrientationEventListener tilt;
    private volatile int held;
    private volatile boolean over, large;

    // On the camera's thread
    private CameraDevice device;
    private CameraCaptureSession session;
    private CaptureRequest.Builder ask;
    private ImageReader reader;
    private Surface surface;
    private CameraCharacteristics facts;
    private String id = "";
    private boolean wantFront, opening, light;
    private float zoom = 1;
    private Size size = new Size(1280, 960);
    private long asked;
    private final ArrayDeque<Frame> frames = new ArrayDeque<>();
    private volatile long wanted;

    Camera(Context c, WindowManager wm, WindowManager.LayoutParams at, Supplier<Point> area, Glass g, Owner owner) throws Exception {
        this.c = c;
        this.g = g;
        this.area = area;
        this.owner = owner;
        cameras = (CameraManager) c.getSystemService(Context.CAMERA_SERVICE);
        wantFront = Prefs.of(c).getBoolean("front", false);
        at.flags |= WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED;
        Point p = room();
        at.width = p.x;
        at.height = p.y;
        box = new Hover(c, wm, at, area, "camera", 1, .02f);
        box.setBackground(g.pane(18, 0xFF0A0C16, 0xFF0A0C16, 0x99FFFFFF));
        box.setClipToOutline(true);
        box.setOutlineProvider(new android.view.ViewOutlineProvider() {
            @Override public void getOutline(android.view.View v, android.graphics.Outline o) { o.setRoundRect(0, 0, v.getWidth(), v.getHeight(), g.px(18)); }
        });
        box.setContentDescription("카메라. 누르면 크기가 바뀌고, 끌면 옮겨져요");
        box.setOnClickListener(v -> { large = !large; Point r = room(); box.size(r.x, r.y); });
        view = new TextureView(c);
        box.addView(view, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        say = g.text("카메라를 켜는 중", 12, Glass.TEXT, false);
        say.setGravity(Gravity.CENTER);
        say.setPadding(g.px(10), g.px(6), g.px(10), g.px(52));
        box.addView(say, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        LinearLayout keys = g.row();
        keys.setGravity(Gravity.CENTER);
        keys.addView(key("⟲", "앞뒤 카메라 바꾸기", this::flip));
        keys.addView(key("✕", "카메라 끄기", this::stop));
        box.addView(keys, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, g.px(52), Gravity.BOTTOM));

        thread.start();
        back = new Handler(thread.getLooper());
        tilt = new OrientationEventListener(c) {
            // Lying flat it says nothing: the last way of holding still counts
            @Override public void onOrientationChanged(int degrees) { if (degrees != ORIENTATION_UNKNOWN) held = (degrees + 45) / 90 * 90 % 360; }
        };
        view.setSurfaceTextureListener(new TextureView.SurfaceTextureListener() {
            @Override public void onSurfaceTextureAvailable(SurfaceTexture t, int w, int h) { fit(); back.post(Camera.this::open); }
            @Override public void onSurfaceTextureSizeChanged(SurfaceTexture t, int w, int h) { fit(); }
            @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture t) { return true; }
            @Override public void onSurfaceTextureUpdated(SurfaceTexture t) {}
        });
        if (!box.show()) { thread.quitSafely(); throw new Exception("no window"); }
        if (tilt.canDetectOrientation()) tilt.enable();
        c.registerReceiver(dark, new IntentFilter(Intent.ACTION_SCREEN_OFF));
        cameras.registerAvailabilityCallback(free, back);
    }

    private TextView key(String sign, String name, Runnable press) {
        TextView t = g.button(sign, false, press);
        t.setTextSize(17);
        t.setPadding(0, 0, 0, 0);
        t.setMinHeight(0);
        t.setBackground(g.pane(22, 0xB3141829, 0xB30A0C16, 0x66FFFFFF));
        t.setContentDescription(name);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(g.px(44), g.px(44));
        p.leftMargin = p.rightMargin = g.px(5);
        t.setLayoutParams(p);
        return t;
    }
    private Point room() {
        Point a = area.get();
        boolean flat = a.x > a.y;
        int small = large ? Math.round(Math.min(a.x, a.y) * (flat ? .6f : .62f)) : g.px(126);
        return flat ? new Point(small * 4 / 3, small) : new Point(small, small * 4 / 3);
    }

    // ---------- What the window can do ----------
    boolean front() { return wantFront; }
    void flip() { back.post(() -> use(!wantFront)); }
    void see(int how) { box.see(how); }
    void turned() { Point r = room(); box.size(r.x, r.y); box.turned(); fit(); }

    void stop() {
        if (over) return;
        over = true;
        tilt.disable();
        try { c.unregisterReceiver(dark); } catch (RuntimeException ignored) {}
        cameras.unregisterAvailabilityCallback(free);
        back.post(() -> { shut(); thread.quitSafely(); main.post(box::drop); });
        owner.ended();
    }
    /** Nobody looks through a phone that is switched off. */
    private final BroadcastReceiver dark = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent i) { if (!over) { owner.trouble("화면이 꺼져서 카메라도 껐어요."); stop(); } }
    };
    private void tell(final String text) { main.post(() -> { say.setText(text); say.setVisibility(text.isEmpty() ? android.view.View.GONE : android.view.View.VISIBLE); }); }

    /** The picture upright and unstretched, whichever way the screen is turned. */
    @SuppressWarnings("deprecation")
    private void fit() {
        int w = view.getWidth(), h = view.getHeight();
        if (w == 0 || h == 0) return;
        int turn = ((android.hardware.display.DisplayManager) c.getSystemService(Context.DISPLAY_SERVICE)).getDisplay(android.view.Display.DEFAULT_DISPLAY).getRotation();
        Matrix m = new Matrix();
        float cx = w / 2f, cy = h / 2f;
        if (turn == Surface.ROTATION_90 || turn == Surface.ROTATION_270) {
            Size s = size;
            RectF from = new RectF(0, 0, w, h), to = new RectF(0, 0, s.getHeight(), s.getWidth());
            to.offset(cx - to.centerX(), cy - to.centerY());
            m.setRectToRect(from, to, Matrix.ScaleToFit.FILL);
            float k = Math.max((float) h / s.getHeight(), (float) w / s.getWidth());
            m.postScale(k, k, cx, cy);
            m.postRotate(90 * (turn - 2), cx, cy);
        } else if (turn == Surface.ROTATION_180) m.postRotate(180, cx, cy);
        view.setTransform(m);
    }

    // ---------- The camera, on its thread ----------
    private String find(boolean front) throws CameraAccessException {
        int way = front ? CameraCharacteristics.LENS_FACING_FRONT : CameraCharacteristics.LENS_FACING_BACK;
        for (String one : cameras.getCameraIdList()) {
            Integer f = cameras.getCameraCharacteristics(one).get(CameraCharacteristics.LENS_FACING);
            if (f != null && f == way) return one;
        }
        return "";
    }
    private boolean use(boolean front) {
        try { if (over || find(front).isEmpty()) return false; } catch (Exception e) { return false; }
        wantFront = front;
        Prefs.of(c).edit().putBoolean("front", front).apply();
        zoom = 1;
        light = false;
        shut();
        open();
        main.post(owner::changed);
        return true;
    }
    private void open() {
        final SurfaceTexture t = view.getSurfaceTexture();
        if (over || opening || device != null || t == null) return;
        try {
            id = find(wantFront);
            if (id.isEmpty()) { wantFront = !wantFront; id = find(wantFront); }
            if (id.isEmpty()) throw new Exception("이 폰에서 카메라를 찾지 못했어요.");
            facts = cameras.getCameraCharacteristics(id);
            size = pick(facts.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP));
            t.setDefaultBufferSize(size.getWidth(), size.getHeight());
            main.post(this::fit);
            surface = new Surface(t);
            reader = ImageReader.newInstance(size.getWidth(), size.getHeight(), ImageFormat.YUV_420_888, 3);
            reader.setOnImageAvailableListener(this::frame, back);
            opening = true;
            cameras.openCamera(id, new CameraDevice.StateCallback() {
                @Override public void onOpened(CameraDevice d) {
                    opening = false;
                    if (over) { d.close(); return; }
                    device = d;
                    begin();
                }
                @Override public void onDisconnected(CameraDevice d) { opening = false; d.close(); shut(); tell("다른 앱이 카메라를 쓰고 있어요"); }
                @Override public void onError(CameraDevice d, int code) { opening = false; d.close(); shut(); tell("카메라를 열지 못했어요.\n⟲를 눌러 보세요"); }
            }, back);
        } catch (SecurityException e) { fail("이 폰이 카메라를 허용하지 않았어요. 앱의 카메라 권한을 확인해 주세요."); }
        catch (CameraAccessException e) { opening = false; shut(); tell(e.getReason() == CameraAccessException.CAMERA_DISABLED ? "폰 설정이 카메라를 막고 있어요" : "다른 앱이 카메라를 쓰고 있어요"); }
        catch (Exception e) { fail(e.getMessage() == null ? "카메라를 켜지 못했어요." : e.getMessage()); }
    }
    private void fail(final String why) { opening = false; main.post(() -> { if (!over) { owner.trouble(why); stop(); } }); }
    /** Another app gave the camera back. */
    private final CameraManager.AvailabilityCallback free = new CameraManager.AvailabilityCallback() {
        @Override public void onCameraAvailable(String which) { if (which.equals(id) && device == null && !opening) back.postDelayed(Camera.this::open, 400); }
    };

    private static Size pick(StreamConfigurationMap map) throws Exception {
        if (map == null) throw new Exception("이 폰의 카메라를 쓸 수 없어요.");
        List<Size> shown = Arrays.asList(map.getOutputSizes(SurfaceTexture.class));
        Size best = null;
        double bad = 0;
        for (Size s : map.getOutputSizes(ImageFormat.YUV_420_888)) {
            if (!shown.contains(s)) continue;
            double off = Math.abs(s.getWidth() / (double) s.getHeight() - 4 / 3.0) * 4 + Math.abs(s.getWidth() - 1280) / 1280.0;
            if (best == null || off < bad) { best = s; bad = off; }
        }
        if (best == null) throw new Exception("이 폰의 카메라를 쓸 수 없어요.");
        return best;
    }

    @SuppressWarnings("deprecation")
    private void begin() {
        try {
            ask = device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
            ask.addTarget(surface);
            ask.addTarget(reader.getSurface());
            final CameraDevice mine = device;
            device.createCaptureSession(Arrays.asList(surface, reader.getSurface()), new CameraCaptureSession.StateCallback() {
                @Override public void onConfigured(CameraCaptureSession s) { if (device != mine) return; session = s; apply(); tell(""); }
                @Override public void onConfigureFailed(CameraCaptureSession s) { shut(); tell("카메라를 열지 못했어요.\n⟲를 눌러 보세요"); }
            }, back);
        } catch (Exception e) { shut(); tell("카메라를 열지 못했어요.\n⟲를 눌러 보세요"); }
    }
    private void apply() {
        if (session == null) return;
        try {
            int[] af = facts.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES);
            if (af != null) for (int mode : af) if (mode == CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE) ask.set(CaptureRequest.CONTROL_AF_MODE, mode);
            ask.set(CaptureRequest.FLASH_MODE, light ? CaptureRequest.FLASH_MODE_TORCH : CaptureRequest.FLASH_MODE_OFF);
            Rect all = facts.get(CameraCharacteristics.SENSOR_INFO_ACTIVE_ARRAY_SIZE);
            if (Build.VERSION.SDK_INT >= 30 && facts.get(CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE) != null) ask.set(CaptureRequest.CONTROL_ZOOM_RATIO, zoom);
            else if (all != null) {
                int w = Math.round(all.width() / zoom / 2), h = Math.round(all.height() / zoom / 2);
                ask.set(CaptureRequest.SCALER_CROP_REGION, new Rect(all.width() / 2 - w, all.height() / 2 - h, all.width() / 2 + w, all.height() / 2 + h));
            }
            session.setRepeatingRequest(ask.build(), null, back);
        } catch (Exception e) { shut(); tell("카메라가 멈췄어요.\n⟲를 눌러 보세요"); }
        asked = SystemClock.uptimeMillis();
    }
    private void shut() {
        if (session != null) try { session.close(); } catch (Exception ignored) {}
        if (device != null) device.close();
        if (reader != null) reader.close();
        if (surface != null) surface.release();
        session = null;
        device = null;
        reader = null;
        surface = null;
        synchronized (frames) { frames.clear(); }
    }

    private void frame(ImageReader r) {
        Image i;
        try { i = r.acquireLatestImage(); } catch (RuntimeException e) { return; }
        if (i == null) return;
        try {
            long now = SystemClock.uptimeMillis();
            Frame last;
            synchronized (frames) { last = frames.peekLast(); }
            // Brightness and focus need a moment after a change
            boolean needed = wanted > 0 && now - asked > 700 && (last == null || last.at < wanted);
            if (facts == null || now - asked < 350 || !(needed || last == null || now - last.at >= EVERY)) return;
            Frame f = new Frame();
            int w = i.getWidth(), h = i.getHeight();
            byte[] yuv = nv21(i, w, h);
            for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) {
                int sum = 0;
                for (int b = 0; b < 4; b++) for (int a = 0; a < 4; a++) sum += yuv[(y * 4 + b) * h / 32 * w + (x * 4 + a) * w / 32] & 255;
                f.look[y * 8 + x] = sum / 16;
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream(200000);
            new YuvImage(yuv, ImageFormat.NV21, w, h, null).compressToJpeg(new Rect(0, 0, w, h), 88, out);
            f.jpeg = out.toByteArray();
            f.front = wantFront;
            Integer sensor = facts.get(CameraCharacteristics.SENSOR_ORIENTATION);
            f.turn = ((sensor == null ? 90 : sensor) + (f.front ? -held : held) + 360) % 360;
            f.at = now;
            synchronized (frames) {
                frames.add(f);
                while (frames.peekFirst() != null && now - frames.peekFirst().at > KEEP) frames.poll();
                frames.notifyAll();
            }
        } catch (RuntimeException ignored) { // the reader was closed meanwhile
        } finally { i.close(); }
    }
    private static byte[] nv21(Image i, int w, int h) {
        byte[] out = new byte[w * h * 3 / 2];
        Image.Plane[] p = i.getPlanes();
        ByteBuffer y = p[0].getBuffer(), u = p[1].getBuffer(), v = p[2].getBuffer();
        int row = p[0].getRowStride();
        for (int r = 0; r < h; r++) { y.position(r * row); y.get(out, r * w, w); }
        int wide = p[1].getRowStride(), step = p[1].getPixelStride(), at = w * h;
        byte[] us = new byte[wide], vs = new byte[wide];
        for (int r = 0; r < h / 2; r++) {
            u.position(r * wide);
            v.position(r * wide);
            u.get(us, 0, Math.min(wide, u.remaining()));
            v.get(vs, 0, Math.min(wide, v.remaining()));
            for (int x = 0; x < w / 2; x++) { out[at++] = vs[x * step]; out[at++] = us[x * step]; }
        }
        return out;
    }

    // ---------- Pictures for the agent; never on the main thread ----------
    private Frame fresh(long since, long wait) throws InterruptedException {
        long until = SystemClock.uptimeMillis() + wait;
        wanted = since;
        synchronized (frames) {
            while (!over) {
                Frame f = frames.peekLast();
                if (f != null && f.at >= since) { wanted = 0; return f; }
                long left = until - SystemClock.uptimeMillis();
                if (left <= 0) { wanted = 0; return f; }
                frames.wait(left);
            }
        }
        return null;
    }
    private static JSONObject picture(Frame f, int side, int quality) throws Exception {
        Bitmap b = BitmapFactory.decodeByteArray(f.jpeg, 0, f.jpeg.length);
        float k = Math.min(1, side / (float) Math.max(b.getWidth(), b.getHeight()));
        Matrix m = new Matrix();
        m.postScale(k, k);
        m.postRotate(f.turn);
        Bitmap up = Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        up.compress(Bitmap.CompressFormat.JPEG, quality, out);
        return new JSONObject().put("image", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)).put("width", up.getWidth()).put("height", up.getHeight());
    }
    private static boolean differs(Frame a, Frame b) {
        int sum = 0, ma = 0, mb = 0;
        for (int i = 0; i < 64; i++) { ma += a.look[i]; mb += b.look[i]; }
        for (int i = 0; i < 64; i++) sum += Math.abs((a.look[i] - ma / 64) - (b.look[i] - mb / 64)); // brighter alone is the same view
        return sum / 64 > 11;
    }

    /** What the camera sees now, and before it up to two other views of the last `spoken` milliseconds. Null when it shows nothing. */
    JSONObject seen(long spoken) {
        try {
            long now = SystemClock.uptimeMillis();
            Frame last = fresh(now, 1300);
            if (last == null || now - last.at > 6000) return null;
            List<Frame> picked = new ArrayList<>();
            synchronized (frames) {
                List<Frame> all = new ArrayList<>(frames);
                for (int i = all.size() - 1; i >= 0 && picked.size() < 2; i--) {
                    Frame f = all.get(i);
                    if (f.at < now - spoken || f.front != last.front) break;
                    if (f != last && differs(f, picked.isEmpty() ? last : picked.get(0)) && differs(f, last)) picked.add(0, f);
                }
            }
            JSONArray images = new JSONArray();
            for (Frame f : picked) images.put(picture(f, 800, 74).getString("image"));
            images.put(picture(last, 1280, 82).getString("image"));
            return new JSONObject().put("facing", last.front ? "front" : "back").put("images", images);
        } catch (Exception e) { return null; }
    }

    /** For the agent's own look: from the thread of the link. */
    JSONObject look(final JSONObject cmd) throws Exception {
        final StringBuilder note = new StringBuilder();
        final String use = cmd.optString("use");
        if (!use.isEmpty() || cmd.has("zoom") || cmd.has("light")) {
            final java.util.concurrent.CountDownLatch done = new java.util.concurrent.CountDownLatch(1);
            back.post(() -> {
                boolean front = use.equals("front");
                if (!use.isEmpty() && front != wantFront && !use(front)) note.append("the phone has no such camera; ");
                if (facts != null && cmd.has("zoom")) {
                    Float most = facts.get(CameraCharacteristics.SCALER_AVAILABLE_MAX_DIGITAL_ZOOM);
                    zoom = (float) Math.max(1, Math.min(Math.min(10, most == null ? 1 : most), cmd.optDouble("zoom", 1)));
                    note.append("zoom ").append(zoom).append("; ");
                }
                if (cmd.has("light")) {
                    light = cmd.optBoolean("light") && facts != null && Boolean.TRUE.equals(facts.get(CameraCharacteristics.FLASH_INFO_AVAILABLE));
                    note.append(light ? "light on; " : cmd.optBoolean("light") ? "this camera has no light; " : "light off; ");
                }
                apply();
                done.countDown();
            });
            done.await(4, java.util.concurrent.TimeUnit.SECONDS);
        }
        long since = SystemClock.uptimeMillis();
        Frame f = fresh(since, 5000);
        if (f == null || f.at < since) throw new Exception(over ? "사용자가 카메라를 껐어요." : "카메라에서 그림이 오지 않아요. 다른 앱이 카메라를 쓰고 있을 수 있어요.");
        return picture(f, 1280, 82).put("facing", f.front ? "front" : "back").put("note", note.toString().replaceAll("; $", ""));
    }
}
