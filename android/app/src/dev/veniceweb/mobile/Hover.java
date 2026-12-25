package dev.veniceweb.mobile;

import android.content.Context;
import android.graphics.Point;
import android.view.MotionEvent;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.widget.FrameLayout;
import java.util.function.Supplier;

/** A small window over the other apps that is dragged with a finger and remembers its place: the camera, the character. */
class Hover extends FrameLayout {
    private final WindowManager wm;
    private final WindowManager.LayoutParams at;
    private final Supplier<Point> area;
    private final String name;
    private final int slop;
    private final float firstX, firstY;
    private float downX, downY;
    private int fromX, fromY;
    private boolean dragged;

    /** x, y: where it stands the first time, 0-1 of the free way. */
    Hover(Context c, WindowManager wm, WindowManager.LayoutParams at, Supplier<Point> area, String name, float x, float y) {
        super(c);
        this.wm = wm;
        this.at = at;
        this.area = area;
        this.name = name;
        firstX = x;
        firstY = y;
        slop = ViewConfiguration.get(c).getScaledTouchSlop();
        setClickable(true);
        place();
    }
    boolean show() { try { wm.addView(this, at); return true; } catch (RuntimeException e) { return false; } }
    void drop() { try { wm.removeViewImmediate(this); } catch (RuntimeException ignored) {} }
    private void move() { if (isAttachedToWindow()) try { wm.updateViewLayout(this, at); } catch (RuntimeException ignored) {} }

    private void put(float x, float y) {
        Point a = area.get();
        at.x = Math.round(Math.max(0, Math.min(1, x)) * Math.max(0, a.x - at.width));
        at.y = Math.round(Math.max(0, Math.min(1, y)) * Math.max(0, a.y - at.height));
    }
    /** Grows and shrinks around its middle. */
    void size(int w, int h) {
        Point a = area.get();
        at.x = Math.max(0, Math.min(a.x - w, at.x + (at.width - w) / 2));
        at.y = Math.max(0, Math.min(a.y - h, at.y + (at.height - h) / 2));
        at.width = w;
        at.height = h;
        move();
    }
    private void place() { put(Prefs.of(getContext()).getFloat(name + ".x", firstX), Prefs.of(getContext()).getFloat(name + ".y", firstY)); }
    void turned() { place(); move(); }

    static final int SHOWN = 0, CLEAR = 1, HIDDEN = 2;
    /** CLEAR lets the touches of the agent through; HIDDEN is for a picture of the screen. The window itself stays, so what runs in it goes on. */
    void see(int how) {
        at.alpha = how == SHOWN ? 1 : how == CLEAR ? .35f : 0;
        if (how == SHOWN) at.flags &= ~WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE; else at.flags |= WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
        move();
    }

    private void down(MotionEvent e) {
        downX = e.getRawX();
        downY = e.getRawY();
        fromX = at.x;
        fromY = at.y;
        dragged = false;
    }
    private boolean far(MotionEvent e) { return Math.hypot(e.getRawX() - downX, e.getRawY() - downY) > slop; }
    @Override public boolean onInterceptTouchEvent(MotionEvent e) {
        if (e.getActionMasked() == MotionEvent.ACTION_DOWN) down(e);
        return e.getActionMasked() == MotionEvent.ACTION_MOVE && far(e);
    }
    @Override public boolean onTouchEvent(MotionEvent e) {
        Point a = area.get();
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN: down(e); return true;
            case MotionEvent.ACTION_MOVE:
                if (!dragged && !far(e)) return true;
                dragged = true;
                at.x = Math.max(0, Math.min(a.x - at.width, Math.round(fromX + e.getRawX() - downX)));
                at.y = Math.max(0, Math.min(a.y - at.height, Math.round(fromY + e.getRawY() - downY)));
                move();
                return true;
            case MotionEvent.ACTION_UP:
                if (!dragged) { performClick(); return true; }
                Prefs.of(getContext()).edit().putFloat(name + ".x", at.x / (float) Math.max(1, a.x - at.width)).putFloat(name + ".y", at.y / (float) Math.max(1, a.y - at.height)).apply();
                return true;
            default: return true;
        }
    }
}
