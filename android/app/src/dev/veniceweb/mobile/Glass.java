package dev.veniceweb.mobile;

import android.animation.ObjectAnimator;
import android.animation.PropertyValuesHolder;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.OvershootInterpolator;
import android.widget.LinearLayout;
import android.widget.TextView;

/** The look of the VeniceWeb studio: a dark page with soft colour behind it, frosted panels, and glass buttons that swell when pressed. */
final class Glass {
    static final int TEXT = 0xFFF1F5F9, SOFT = 0xFF94A3B8, SKY = 0xFF7DD3FC, INDIGO = 0xFF818CF8, GREEN = 0xFF34D399, AMBER = 0xFFFCD34D, ROSE = 0xFFFB7185;
    final Context c;
    final float dp;

    Glass(Context c) { this.c = c; dp = c.getResources().getDisplayMetrics().density; }
    int px(float v) { return Math.round(v * dp); }

    abstract static class Paints extends Drawable {
        final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        @Override public void setAlpha(int a) {}
        @Override public void setColorFilter(ColorFilter f) {}
        @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    }

    /** Same places and colours as .glass-backdrop of the studio. */
    Drawable page() {
        final float[][] spots = { { .12f, .08f, 672, 480 }, { .88f, .14f, 576, 448 }, { .78f, .92f, 704, 544 }, { .18f, .88f, 480, 384 }, { .5f, .5f, 416, 320 } };
        final int[] tints = { 0x6B6366F1, 0x4D0EA5E9, 0x57A855F7, 0x4214B8A6, 0x1FF43F5E };
        return new Paints() {
            @Override public void draw(Canvas cv) {
                float w = getBounds().width(), h = getBounds().height();
                cv.drawColor(0xFF06070D);
                for (int i = tints.length - 1; i >= 0; i--) {
                    float[] s = spots[i];
                    float r = s[2] * dp * Math.min(1f, .62f + w / dp / 3000f);
                    Shader g = new RadialGradient(0, 0, r, new int[] { tints[i], tints[i] & 0xFFFFFF }, new float[] { 0, .7f }, Shader.TileMode.CLAMP);
                    Matrix m = new Matrix();
                    m.setScale(1, s[3] / s[2]);
                    m.postTranslate(w * s[0], h * s[1]);
                    g.setLocalMatrix(m);
                    p.setShader(g);
                    cv.drawRect(0, 0, w, h, p);
                }
                p.setShader(null);
                p.setColor(0x09FFFFFF);
                p.setStrokeWidth(Math.max(1, dp * .5f));
                for (float x = 40 * dp; x < w; x += 40 * dp) cv.drawLine(x, 0, x, h, p);
                for (float y = 40 * dp; y < h; y += 40 * dp) cv.drawLine(0, y, w, y, p);
            }
        };
    }

    /** A pane: fill (top → bottom), a lit upper edge and a fine border. */
    Drawable pane(final float radius, final int top, final int bottom, final int edge) {
        return new Paints() {
            @Override public void draw(Canvas cv) {
                RectF r = new RectF(getBounds());
                float round = Math.min(radius * dp, r.height() / 2);
                p.setStyle(Paint.Style.FILL);
                p.setShader(new LinearGradient(0, r.top, 0, r.bottom, top, bottom, Shader.TileMode.CLAMP));
                cv.drawRoundRect(r, round, round, p);
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(dp);
                r.inset(dp / 2, dp / 2);
                p.setShader(new LinearGradient(0, r.top, 0, r.bottom, edge, (edge & 0xFFFFFF) | ((edge >>> 24) / 3 << 24), Shader.TileMode.CLAMP));
                cv.drawRoundRect(r, round, round, p);
            }
        };
    }
    Drawable field(boolean focused) { return pane(14, 0x66080A12, 0x66080A12, focused ? 0xCC818CF8 : 0x2EFFFFFF); }

    /** The four-pointed star of the studio's icon, in its colours. */
    View spark(int size) {
        View v = new View(c);
        v.setBackground(new Paints() {
            @Override public void draw(Canvas cv) {
                float s = getBounds().width() / 512f;
                Path a = new Path();
                a.moveTo(256, 40);
                a.cubicTo(270, 170, 342, 242, 472, 256);
                a.cubicTo(342, 270, 270, 342, 256, 472);
                a.cubicTo(242, 342, 170, 270, 40, 256);
                a.cubicTo(170, 242, 242, 170, 256, 40);
                a.close();
                p.setShader(new LinearGradient(0, 0, 512, 512, new int[] { 0xFF818CF8, 0xFF38BDF8, 0xFFC084FC }, new float[] { 0, .55f, 1 }, Shader.TileMode.CLAMP));
                cv.save();
                cv.scale(s, s);
                cv.drawPath(a, p);
                cv.restore();
            }
        });
        v.setLayoutParams(new LinearLayout.LayoutParams(px(size), px(size)));
        return v;
    }

    /** A round mark: done, still to do, or a warning. */
    static final class Mark extends View {
        private int kind;
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final float dp;
        Mark(Context c, float dp) { super(c); this.dp = dp; }
        void set(int kind) { if (this.kind != kind) { this.kind = kind; invalidate(); } }
        @Override protected void onDraw(Canvas cv) {
            float r = getWidth() / 2f, k = dp;
            p.setStyle(Paint.Style.FILL);
            p.setColor(kind == 1 ? 0x3334D399 : kind == 2 ? 0x33FBBF24 : 0x14FFFFFF);
            cv.drawCircle(r, r, r, p);
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(2 * k);
            p.setStrokeCap(Paint.Cap.ROUND);
            p.setStrokeJoin(Paint.Join.ROUND);
            if (kind == 1) {
                p.setColor(GREEN);
                Path a = new Path();
                a.moveTo(r - 4.5f * k, r + .3f * k);
                a.lineTo(r - 1.3f * k, r + 3.4f * k);
                a.lineTo(r + 4.7f * k, r - 3.4f * k);
                cv.drawPath(a, p);
            } else if (kind == 2) {
                p.setColor(AMBER);
                cv.drawLine(r, r - 4.5f * k, r, r + .8f * k, p);
                cv.drawPoint(r, r + 4.6f * k, p);
            } else {
                p.setStrokeWidth(1.4f * k);
                p.setColor(0x59FFFFFF);
                cv.drawCircle(r, r, r - k, p);
            }
        }
    }

    LinearLayout column() {
        LinearLayout l = new LinearLayout(c);
        l.setOrientation(LinearLayout.VERTICAL);
        return l;
    }
    LinearLayout row() {
        LinearLayout l = new LinearLayout(c);
        l.setGravity(Gravity.CENTER_VERTICAL);
        return l;
    }
    LinearLayout card() {
        LinearLayout l = column();
        l.setBackground(pane(20, 0x8C141829, 0x800C0E18, 0x33FFFFFF));
        l.setPadding(px(18), px(18), px(18), px(18));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = px(14);
        l.setLayoutParams(p);
        return l;
    }
    TextView text(String s, float sp, int color, boolean bold) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        t.setLineSpacing(0, 1.18f);
        t.setIncludeFontPadding(false);
        if (bold) t.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        return t;
    }

    /** strong = the coloured glass of the main action, else clear glass. */
    TextView button(String label, boolean strong, final Runnable press) {
        TextView t = text(label, strong ? 15.5f : 13.5f, 0xFFFFFFFF, true);
        t.setGravity(Gravity.CENTER);
        t.setMinHeight(px(48));
        t.setPadding(px(strong ? 22 : 16), px(8), px(strong ? 22 : 16), px(8));
        look(t, strong);
        t.setClickable(true);
        t.setFocusable(true);
        t.setAccessibilityDelegate(new View.AccessibilityDelegate() {
            @Override public void onInitializeAccessibilityNodeInfo(View v, android.view.accessibility.AccessibilityNodeInfo i) {
                super.onInitializeAccessibilityNodeInfo(v, i);
                i.setClassName("android.widget.Button");
            }
        });
        t.setOnClickListener(v -> press.run());
        t.setOnTouchListener((v, e) -> {
            if (e.getActionMasked() == MotionEvent.ACTION_DOWN) { swell(v, 1.045f, 160); v.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY); }
            else if (e.getActionMasked() == MotionEvent.ACTION_UP || e.getActionMasked() == MotionEvent.ACTION_CANCEL) swell(v, 1f, 380);
            return false;
        });
        return t;
    }
    void look(TextView t, boolean strong) {
        t.setBackground(strong ? pane(24, 0xF27C80F5, 0xF24F46E5, 0x8CFFFFFF) : pane(24, 0x2EFFFFFF, 0x14FFFFFF, 0x59FFFFFF));
    }
    private static void swell(View v, float to, long ms) {
        ObjectAnimator a = ObjectAnimator.ofPropertyValuesHolder(v, PropertyValuesHolder.ofFloat(View.SCALE_X, to), PropertyValuesHolder.ofFloat(View.SCALE_Y, to));
        a.setDuration(ms);
        a.setInterpolator(new OvershootInterpolator(3f));
        a.start();
    }
    static LinearLayout.LayoutParams gap(View v, int top) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = top;
        v.setLayoutParams(p);
        return p;
    }
}
