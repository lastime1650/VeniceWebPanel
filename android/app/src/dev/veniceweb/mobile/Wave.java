package dev.veniceweb.mobile;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.os.SystemClock;
import android.view.View;

/** The hands-free talk as light: a glowing drop that follows the voices, with waves running out of it to both sides. */
final class Wave extends View {
    interface Source { Voice voice(); }
    private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();
    private final Glass g;
    private final Source source;
    private float level, tint = 1;
    private int from = Glass.SKY, to = Glass.SKY;
    private long last;

    Wave(Context c, Glass g, Source source) { super(c); this.g = g; this.source = source; }

    static int mix(int a, int b, float t) {
        int out = 0;
        for (int s = 0; s < 32; s += 8) out |= Math.round((a >>> s & 255) + ((b >>> s & 255) - (a >>> s & 255)) * t) << s;
        return out;
    }
    static int fade(int color, float alpha) { return (color & 0xFFFFFF) | Math.round(255 * Math.max(0, Math.min(1, alpha))) << 24; }

    @Override protected void onDraw(Canvas cv) {
        Voice v = source.voice();
        if (v == null) return;
        long now = SystemClock.uptimeMillis();
        float dt = Math.min(.1f, (now - last) / 1000f), time = now % 600000 / 1000f;
        last = now;
        // Quick to rise, slow to fall
        level += (v.level - level) * Math.min(1, dt * (v.level > level ? 18 : 6));
        if (v.color() != to) { from = mix(from, to, tint); to = v.color(); tint = 0; }
        tint = Math.min(1, tint + dt * 3);
        int color = mix(from, to, tint);
        boolean busy = v.phase.equals("thinking") || v.phase.equals("working") || v.phase.equals("loading");
        float w = getWidth(), h = getHeight(), x = w / 2, y = h / 2, k = g.dp;
        float breath = (float) Math.sin(time * (busy ? 3.2 : 1.6)) * .5f + .5f;
        float size = (15 + 2.5f * breath + 15 * level) * k;

        p.setStyle(Paint.Style.STROKE);
        p.setStrokeCap(Paint.Cap.ROUND);
        float reach = busy ? .16f : .12f + level * .95f;
        for (int line = 0; line < 3; line++) {
            path.rewind();
            float tall = h * .42f * reach * (1 - line * .27f), speed = (busy ? 4.2f : 2.6f) + line * 1.1f;
            for (float px = 0; px <= w; px += 5 * k) {
                float d = (px - x) / x, edge = 1 - d * d;
                float yy = y + (float) (Math.sin(d * (7 + line * 2.4) * (d < 0 ? -1 : 1) - time * speed + line) * tall * edge * edge);
                if (px == 0) path.moveTo(px, yy); else path.lineTo(px, yy);
            }
            p.setStrokeWidth((2.2f - line * .5f) * k);
            p.setShader(new LinearGradient(0, 0, w, 0, new int[] { fade(color, 0), fade(color, .75f - line * .22f), fade(color, 0) }, null, Shader.TileMode.CLAMP));
            cv.drawPath(path, p);
        }
        p.setStyle(Paint.Style.FILL);
        p.setShader(new RadialGradient(x, y, size * 2.3f, new int[] { fade(color, .5f), fade(color, 0) }, null, Shader.TileMode.CLAMP));
        cv.drawCircle(x, y, size * 2.3f, p);
        p.setShader(new RadialGradient(x - size * .3f, y - size * .4f, size * 1.7f, new int[] { 0xFFFFFFFF, color, mix(color, 0xFF312E81, .6f) }, new float[] { 0, .45f, 1 }, Shader.TileMode.CLAMP));
        cv.drawCircle(x, y, size, p);
        p.setShader(null);
        if (busy) {
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(2.2f * k);
            p.setColor(fade(color, .9f));
            float r = size + 7 * k;
            cv.drawArc(new RectF(x - r, y - r, x + r, y + r), time * 260 % 360, 85, false, p);
        }
        if (isShown()) postInvalidateOnAnimation();
    }

    /** The same, inside the small circle at the edge. */
    static void rings(Canvas cv, Paint p, Voice v, float x, float y, float r, float k, boolean active) {
        float time = SystemClock.uptimeMillis() % 600000 / 1000f;
        boolean busy = v.phase.equals("thinking") || v.phase.equals("working") || v.phase.equals("loading");
        float pulse = busy ? (float) Math.sin(time * 3.2) * .15f + .3f : Math.max(.12f, v.level);
        int color = v.color();
        p.setStyle(Paint.Style.FILL);
        p.setColor(fade(color, .22f));
        cv.drawCircle(x, y, r * (.55f + .45f * Math.min(1, pulse)), p);
        p.setColor(color);
        // Five bars, tallest in the middle
        for (int i = -2; i <= 2; i++) {
            float tall = (4 + (13 - Math.abs(i) * 3) * Math.min(1, pulse * (1.1f + .5f * (float) Math.sin(time * 9 + i * 1.7)))) * k;
            cv.drawRoundRect(new RectF(x + i * 5.5f * k - 1.6f * k, y - tall, x + i * 5.5f * k + 1.6f * k, y + tall), 2 * k, 2 * k, p);
        }
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(1.6f * k);
        p.setColor(fade(color, .8f));
        cv.drawCircle(x, y, r - k, p);
    }

    /** The microphone button. */
    static final class Mic extends View {
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final float k;
        Mic(Context c, Glass g, Runnable press) {
            super(c);
            k = g.dp;
            setBackground(g.pane(24, 0xF27C80F5, 0xF24F46E5, 0x8CFFFFFF));
            setContentDescription("핸즈프리로 말하기");
            setClickable(true);
            setFocusable(true);
            setAccessibilityDelegate(new View.AccessibilityDelegate() {
                @Override public void onInitializeAccessibilityNodeInfo(View v, android.view.accessibility.AccessibilityNodeInfo i) { super.onInitializeAccessibilityNodeInfo(v, i); i.setClassName("android.widget.Button"); }
            });
            setOnClickListener(v -> { v.performHapticFeedback(android.view.HapticFeedbackConstants.VIRTUAL_KEY); press.run(); });
        }
        @Override protected void onDraw(Canvas cv) {
            float x = getWidth() / 2f, y = getHeight() / 2f;
            p.setColor(0xFFFFFFFF);
            p.setStyle(Paint.Style.FILL);
            cv.drawRoundRect(new RectF(x - 3.6f * k, y - 10 * k, x + 3.6f * k, y + 2.5f * k), 3.6f * k, 3.6f * k, p);
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(1.9f * k);
            p.setStrokeCap(Paint.Cap.ROUND);
            cv.drawArc(new RectF(x - 6.8f * k, y - 7.6f * k, x + 6.8f * k, y + 6 * k), 15, 150, false, p);
            cv.drawLine(x, y + 6.2f * k, x, y + 9.4f * k, p);
            cv.drawLine(x - 3.6f * k, y + 9.6f * k, x + 3.6f * k, y + 9.6f * k, p);
        }
    }
}
