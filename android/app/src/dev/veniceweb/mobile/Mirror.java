package dev.veniceweb.mobile;

import android.graphics.Bitmap;
import android.graphics.Point;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.Surface;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import org.json.JSONObject;

/**
 * The live picture of the screen, and the touches of whoever watches it. One request carries the pictures to the
 * server, another stays open and brings the touches. With screen sharing allowed it is H.264 video; without it,
 * a few screenshots per second.
 */
final class Mirror {
    private static final int BEAT = 0, KEY = 1, DELTA = 2, PICTURE = 3, INFO = 4;
    private static Mirror current;

    private final ControlService service;
    private final Finger finger;
    private volatile boolean stopped, keyWanted, brokenVideo;
    private volatile int bitrate = 3000000, side = 1280;
    private volatile HttpURLConnection up, down;
    private volatile String note = "";
    private Point size = new Point(1, 1);

    private Mirror(ControlService service) { this.service = service; finger = new Finger(service); }

    static synchronized void start(ControlService s) {
        if (current != null && !current.stopped) return;
        current = new Mirror(s);
        current.size = Screen.size(s);
        new Thread(current::watch, "venice-mirror-in").start();
        new Thread(current::show, "venice-mirror-out").start();
    }
    static synchronized void stop() { if (current != null) current.end(); current = null; }
    static synchronized boolean on() { return current != null && !current.stopped; }

    private void end() {
        stopped = true;
        final HttpURLConnection a = up, b = down;
        new Thread(() -> { if (a != null) a.disconnect(); if (b != null) b.disconnect(); }).start();
    }
    private String who() { return "?id=" + Prefs.id(service); }

    // ---------- Touches ----------
    private void watch() {
        int failures = 0;
        while (!stopped && failures < 8) {
            try {
                HttpURLConnection h = down = Net.open(service, "mirror/events" + who(), 30000);
                BufferedReader in = new BufferedReader(new InputStreamReader(h.getInputStream(), StandardCharsets.UTF_8));
                for (String line; !stopped && (line = in.readLine()) != null; ) {
                    failures = 0;
                    if (line.length() < 3) continue;
                    try { event(new JSONObject(line)); } catch (Throwable t) { note = t.getMessage() == null ? t.toString() : t.getMessage(); }
                }
                failures++;
            } catch (Throwable t) { failures++; }
            if (!stopped) SystemClock.sleep(400L * failures);
        }
        end();
    }

    private void event(JSONObject e) throws Exception {
        float x = (float) e.optDouble("x", 0) * size.x, y = (float) e.optDouble("y", 0) * size.y;
        switch (e.optString("t")) {
            case "down": service.stayAwake(); finger.down(x, y); break;
            case "move": finger.move(x, y); break;
            case "up": finger.up(); break;
            case "press": service.key(new JSONObject().put("key", e.getString("key"))); break;
            case "text": service.type(new JSONObject().put("text", e.getString("text"))); break;
            case "erase": service.erase(); break;
            case "wake": service.wake(); break;
            case "refresh": keyWanted = true; break;
            case "quality": side = Math.max(480, Math.min(2400, e.optInt("side", side))); bitrate = Math.max(300000, Math.min(16000000, e.optInt("bitrate", bitrate))); break;
            case "smooth": MainActivity.askScreen(service); break;
            case "stop": end(); break;
            default: break;
        }
    }

    // ---------- Pictures ----------
    private static void put(DataOutputStream out, int type, byte[] data) throws Exception {
        out.writeByte(type);
        out.writeInt(data.length);
        out.write(data);
        out.flush();
    }
    private void info(DataOutputStream out, boolean video, String trouble) throws Exception {
        put(out, INFO, new JSONObject().put("width", size.x).put("height", size.y).put("video", video).put("note", trouble).toString().getBytes(StandardCharsets.UTF_8));
    }
    private void show() {
        int failures = 0;
        while (!stopped && failures < 8) {
            try {
                HttpURLConnection h = up = Net.upload(service, "mirror/up" + who());
                DataOutputStream out = new DataOutputStream(h.getOutputStream());
                while (!stopped) {
                    size = Screen.size(service);
                    service.stayAwake();
                    ProjectionService p = ProjectionService.live;
                    if (p != null && !brokenVideo) video(p, out); else pictures(out);
                    failures = 0;
                }
                out.close();
            } catch (Throwable t) { failures++; if (!stopped) SystemClock.sleep(400L * failures); }
        }
        end();
    }
    private void say(DataOutputStream out, boolean video) throws Exception {
        String n = note;
        if (n.isEmpty()) return;
        note = "";
        info(out, video, n);
    }

    /** Runs until the screen turns, sharing starts or the mirror ends. */
    private void pictures(DataOutputStream out) throws Exception {
        info(out, false, "");
        int before = 0;
        long sent = 0;
        while (!stopped && (ProjectionService.live == null || brokenVideo) && Screen.size(service).equals(size)) {
            long start = SystemClock.uptimeMillis();
            say(out, false);
            try {
                Bitmap full = service.capture();
                float k = Math.min(1f, Math.min(side, 1100) / (float) Math.max(size.x, size.y));
                Bitmap small = Bitmap.createScaledBitmap(full, Math.round(size.x * k), Math.round(size.y * k), true);
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                small.compress(Bitmap.CompressFormat.JPEG, 60, bytes);
                byte[] jpeg = bytes.toByteArray();
                int now = Arrays.hashCode(jpeg);
                if (now != before || keyWanted) { keyWanted = false; put(out, PICTURE, jpeg); before = now; sent = start; }
                else if (start - sent > 4000) { put(out, BEAT, new byte[0]); sent = start; }
            } catch (java.io.IOException e) { throw e; }
            catch (Exception e) { info(out, false, e.getMessage()); SystemClock.sleep(1500); }
            SystemClock.sleep(Math.max(20, 340 - (SystemClock.uptimeMillis() - start)));
        }
    }

    private void video(ProjectionService p, DataOutputStream out) throws Exception {
        int wantSide = side, wantRate = bitrate;
        float k = Math.min(1f, wantSide / (float) Math.max(size.x, size.y));
        int w = Math.max(16, Math.round(size.x * k / 16) * 16), h = Math.max(16, Math.round(size.y * k / 16) * 16);
        MediaCodec codec = null;
        Surface in = null;
        boolean started = false;
        try {
            try {
                MediaFormat f = MediaFormat.createVideoFormat("video/avc", w, h);
                f.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
                f.setInteger(MediaFormat.KEY_BIT_RATE, wantRate);
                f.setInteger(MediaFormat.KEY_FRAME_RATE, 30);
                f.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 10);
                f.setLong(MediaFormat.KEY_REPEAT_PREVIOUS_FRAME_AFTER, 120000);
                if (Build.VERSION.SDK_INT >= 29) f.setFloat("max-fps-to-encoder", 30f);
                codec = MediaCodec.createEncoderByType("video/avc");
                codec.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
                in = codec.createInputSurface();
                codec.start();
                p.show(in, w, h);
                started = true;
            } catch (Exception e) { brokenVideo = true; note = "이 폰에서는 부드러운 화면을 만들 수 없어 사진으로 보내요."; return; }
            info(out, true, "");
            MediaCodec.BufferInfo at = new MediaCodec.BufferInfo();
            byte[] head = new byte[0];
            long checked = SystemClock.uptimeMillis(), sent = checked;
            while (!stopped && ProjectionService.live == p) {
                long now = SystemClock.uptimeMillis();
                if (now - checked > 500) {
                    checked = now;
                    if (!Screen.size(service).equals(size) || side != wantSide || bitrate != wantRate) return;
                    say(out, true);
                    if (now - sent > 4000) { put(out, BEAT, new byte[0]); sent = now; }
                }
                if (keyWanted) {
                    keyWanted = false;
                    Bundle b = new Bundle();
                    b.putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0);
                    codec.setParameters(b);
                }
                int i = codec.dequeueOutputBuffer(at, 100000);
                if (i < 0) continue;
                ByteBuffer data = codec.getOutputBuffer(i);
                boolean setup = (at.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0, key = (at.flags & MediaCodec.BUFFER_FLAG_KEY_FRAME) != 0;
                int extra = key && !setup ? head.length : 0;
                byte[] frame = new byte[extra + at.size];
                System.arraycopy(head, 0, frame, 0, extra);
                data.position(at.offset);
                data.limit(at.offset + at.size);
                data.get(frame, extra, at.size);
                codec.releaseOutputBuffer(i, false);
                if (setup) { head = frame; continue; }
                if (at.size > 0) { put(out, key ? KEY : DELTA, frame); sent = now; }
            }
        } finally {
            if (started) p.hide();
            if (codec != null) { try { codec.stop(); } catch (Throwable ignored) {} codec.release(); }
            if (in != null) in.release();
        }
    }
}
