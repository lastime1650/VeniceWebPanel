package dev.veniceweb.mobile;

import android.accessibilityservice.AccessibilityService;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Point;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.hardware.display.DisplayManager;
import android.os.Build;
import android.view.Display;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * What is on the screen, as numbered things: everything that can be operated (with the text inside it) and the
 * other text. All coordinates that leave the phone are pixels of the reduced picture, so the model can use what
 * it sees and what it reads in the same way.
 */
final class Screen {
    private static final int MAX_ITEMS = 120, MAX_NODES = 3000, LONG_SIDE = 1400, LABEL = 240;

    static final class Item {
        AccessibilityNodeInfo node;
        int n;
        String kind, label;
        Rect box;
        boolean operable;
    }
    private static final class Node {
        AccessibilityNodeInfo info;
        Rect box = new Rect();
        List<Node> kids = new ArrayList<>();
        boolean operable, scrollable;
        String own = "";
    }

    final List<Item> items = new ArrayList<>();
    final Point size;
    final float scale;
    /** Where the keyboard is, or null. */
    Rect keyboard;
    String app = "", title = "";
    private int more, nodes;

    private Screen(Point size) {
        this.size = size;
        this.scale = Math.min(1f, LONG_SIDE / (float) Math.max(size.x, size.y));
    }

    @SuppressWarnings("deprecation")
    static Point size(Context c) {
        Point p = new Point();
        Display d = ((DisplayManager) c.getSystemService(Context.DISPLAY_SERVICE)).getDisplay(Display.DEFAULT_DISPLAY);
        d.getRealSize(p);
        return p;
    }

    static Screen read(AccessibilityService service) {
        Screen s = new Screen(size(service));
        List<Rect> above = new ArrayList<>(); // what lies on top hides what is below it
        List<AccessibilityWindowInfo> windows = service.getWindows(); // topmost first
        AccessibilityNodeInfo front = service.getRootInActiveWindow();
        String me = service.getPackageName();
        // The floating chat is not part of what the user looks at
        if (front != null && !MainActivity.shown && me.contentEquals(String.valueOf(front.getPackageName()))) front = null;
        if (front != null && front.getPackageName() != null) s.app = front.getPackageName().toString();
        boolean any = false;
        for (AccessibilityWindowInfo w : windows) {
            Rect box = new Rect();
            w.getBoundsInScreen(box);
            int type = w.getType();
            if (type == AccessibilityWindowInfo.TYPE_INPUT_METHOD) { if (box.height() > 0) s.keyboard = box; continue; }
            boolean wanted = type == AccessibilityWindowInfo.TYPE_APPLICATION
                || (type == AccessibilityWindowInfo.TYPE_SYSTEM && (w.isActive() || w.isFocused() || box.height() > s.size.y / 4));
            if (!wanted) continue;
            AccessibilityNodeInfo root = w.getRoot();
            if (root == null || (!MainActivity.shown && me.contentEquals(String.valueOf(root.getPackageName())))) continue;
            if (s.app.isEmpty() && type == AccessibilityWindowInfo.TYPE_APPLICATION && root.getPackageName() != null) s.app = root.getPackageName().toString();
            if (w.isActive() && w.getTitle() != null) s.title = w.getTitle().toString();
            s.add(root, above);
            above.add(box);
            any = true;
        }
        if (!any && front != null) s.add(front, above);
        return s;
    }

    private void add(AccessibilityNodeInfo root, List<Rect> above) {
        Node tree = build(root, 0);
        if (tree != null) list(tree, false, above);
    }

    private Node build(AccessibilityNodeInfo info, int depth) {
        if (info == null || nodes++ > MAX_NODES || depth > 80 || !info.isVisibleToUser()) return null;
        Node n = new Node();
        n.info = info;
        info.getBoundsInScreen(n.box);
        n.operable = info.isClickable() || info.isLongClickable() || info.isCheckable() || info.isEditable();
        n.scrollable = info.isScrollable();
        CharSequence text = info.getText(), about = info.getContentDescription();
        n.own = text != null && text.length() > 0 ? text.toString() : about != null ? about.toString() : "";
        if (n.own.isEmpty() && Build.VERSION.SDK_INT >= 26 && info.getHintText() != null) n.own = info.getHintText().toString();
        for (int i = 0, count = info.getChildCount(); i < count; i++) {
            Node kid = build(info.getChild(i), depth + 1);
            if (kid != null) n.kids.add(kid);
        }
        return n;
    }

    /** The words of a button are often in children that cannot be operated themselves. */
    private static void inside(Node n, StringBuilder out) {
        for (Node k : n.kids) {
            if (k.operable) continue;
            if (!k.own.trim().isEmpty()) out.append(out.length() > 0 ? " · " : "").append(k.own.trim());
            inside(k, out);
        }
    }

    private static String shorten(String s) {
        s = s.replaceAll("\\s+", " ").trim();
        if (s.length() <= LABEL) return s;
        int end = Character.isHighSurrogate(s.charAt(LABEL - 1)) ? LABEL - 1 : LABEL;
        return s.substring(0, end) + "…";
    }

    private void list(Node n, boolean covered, List<Rect> above) {
        String label = n.own;
        boolean covers = covered;
        if (n.operable) {
            StringBuilder words = new StringBuilder();
            inside(n, words);
            if (label.trim().isEmpty()) label = words.toString();
            covers = words.length() <= LABEL; // a whole article in one touchable box is still listed piece by piece
        }
        Rect box = new Rect(n.box);
        boolean seen = box.intersect(0, 0, size.x, size.y) && box.width() > 2 && box.height() > 2;
        for (Rect r : above) if (r.contains(box.centerX(), box.centerY())) seen = false;
        if (seen && (n.operable || n.scrollable || (!label.trim().isEmpty() && !covered))) {
            if (items.size() >= MAX_ITEMS) more++;
            else {
                Item i = new Item();
                i.node = n.info;
                i.n = items.size() + 1;
                i.box = box;
                i.operable = n.operable;
                i.kind = n.info.isEditable() ? "input" : n.info.isCheckable() ? "switch" : n.operable ? "button" : n.scrollable ? "scroll area" : "text";
                i.label = shorten(n.scrollable && !n.operable ? n.own : label);
                items.add(i);
            }
        }
        for (Node k : n.kids) list(k, covers && (covered || n.operable), above);
    }

    int out(float v) { return Math.round(v * scale); }
    float in(double v) { return (float) v / scale; }

    JSONObject json(boolean locked, boolean off) throws Exception {
        JSONArray list = new JSONArray();
        for (Item i : items) {
            JSONArray flags = new JSONArray();
            AccessibilityNodeInfo a = i.node;
            if (a.isCheckable()) flags.put(a.isChecked() ? "on" : "off");
            if (a.isSelected()) flags.put("selected");
            if (a.isFocused() && a.isEditable()) flags.put("focused");
            if (a.isPassword()) flags.put("password");
            if (!a.isEnabled()) flags.put("disabled");
            if (a.isScrollable() && i.operable) flags.put("scrollable");
            if (Build.VERSION.SDK_INT >= 26 && a.isShowingHintText()) flags.put("empty");
            JSONObject o = new JSONObject().put("n", i.n).put("kind", i.kind).put("label", i.label)
                .put("x", out(i.box.exactCenterX())).put("y", out(i.box.exactCenterY())).put("flags", flags);
            String id = a.getViewIdResourceName();
            if (i.label.isEmpty() && id != null) o.put("id", id.substring(id.lastIndexOf('/') + 1));
            list.put(o);
        }
        return new JSONObject().put("app", app).put("title", title).put("width", out(size.x)).put("height", out(size.y))
            .put("locked", locked).put("off", off).put("keyboard", keyboard != null).put("more", more).put("elements", list);
    }

    /** The reduced picture, with the numbers of what can be operated. */
    Bitmap picture(Bitmap full) {
        Bitmap b = Bitmap.createScaledBitmap(full, out(size.x), out(size.y), true);
        if (!b.isMutable() || b == full) b = b.copy(Bitmap.Config.ARGB_8888, true);
        Canvas c = new Canvas(b);
        Paint line = new Paint(Paint.ANTI_ALIAS_FLAG), tag = new Paint(Paint.ANTI_ALIAS_FLAG), text = new Paint(Paint.ANTI_ALIAS_FLAG);
        line.setStyle(Paint.Style.STROKE);
        line.setStrokeWidth(1.5f);
        line.setColor(0xB3E11D48);
        tag.setColor(0xE6E11D48);
        text.setColor(0xFFFFFFFF);
        text.setTextSize(15);
        text.setTypeface(Typeface.DEFAULT_BOLD);
        for (Item i : items) {
            if (!i.operable) continue;
            RectF r = new RectF(out(i.box.left), out(i.box.top), out(i.box.right), out(i.box.bottom));
            c.drawRect(r, line);
            String n = String.valueOf(i.n);
            float w = text.measureText(n) + 6;
            c.drawRect(r.left, r.top, r.left + w, r.top + 17, tag);
            c.drawText(n, r.left + 3, r.top + 14, text);
        }
        return b;
    }
}
