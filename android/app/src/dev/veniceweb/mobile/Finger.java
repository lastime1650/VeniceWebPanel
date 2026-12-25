package dev.veniceweb.mobile;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.annotation.TargetApi;
import android.graphics.Path;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

/**
 * The touch of someone at the mirror. From Android 8 it follows live: a chain of short strokes, each continuing the
 * last one. Before that a gesture has to be complete, so it is replayed when the finger is lifted.
 */
final class Finger {
    private final AccessibilityService service;
    private final Handler main = new Handler(Looper.getMainLooper());
    private float x, y, atX, atY;
    private boolean held, busy;
    private Object last; // StrokeDescription that will continue
    private Path path;
    private long since;

    Finger(AccessibilityService service) { this.service = service; }

    void down(final float nx, final float ny) {
        main.post(() -> {
            x = atX = Math.max(0, nx);
            y = atY = Math.max(0, ny);
            held = true;
            since = SystemClock.uptimeMillis();
            path = new Path();
            path.moveTo(x, y);
            last = null;
            if (Build.VERSION.SDK_INT >= 26 && !busy) step();
        });
    }
    void move(final float nx, final float ny) {
        main.post(() -> {
            if (!held) return;
            x = Math.max(0, nx);
            y = Math.max(0, ny);
            if (path != null) path.lineTo(x, y);
        });
    }
    void up() {
        main.post(() -> {
            if (!held) return;
            held = false;
            if (Build.VERSION.SDK_INT >= 26) return; // the running chain sees it
            long ms = Math.max(50, Math.min(10000, SystemClock.uptimeMillis() - since));
            service.dispatchGesture(new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(path, 0, ms)).build(), null, null);
        });
    }

    @TargetApi(26)
    private void step() {
        final boolean goesOn = held;
        Path p = new Path();
        p.moveTo(atX, atY);
        boolean moved = atX != x || atY != y;
        if (moved) p.lineTo(x, y);
        atX = x;
        atY = y;
        long ms = moved ? 24 : goesOn && last != null ? 40 : 12;
        GestureDescription.StrokeDescription s = last == null ? new GestureDescription.StrokeDescription(p, 0, ms, goesOn)
            : ((GestureDescription.StrokeDescription) last).continueStroke(p, 0, ms, goesOn);
        last = goesOn ? s : null;
        busy = service.dispatchGesture(new GestureDescription.Builder().addStroke(s).build(), new AccessibilityService.GestureResultCallback() {
            @Override public void onCompleted(GestureDescription g) {
                busy = false;
                if (goesOn || held) step(); // still down, just lifted, or already down again
            }
            @Override public void onCancelled(GestureDescription g) { busy = false; last = null; held = false; }
        }, main);
        if (!busy) last = null;
    }
}
