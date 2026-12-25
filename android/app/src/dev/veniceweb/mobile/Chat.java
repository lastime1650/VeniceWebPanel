package dev.veniceweb.mobile;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/** One conversation with the agent, as the server tells it. Everything here is read and changed on the main thread. */
final class Chat {
    static final class Msg {
        String id, role, text = "", error = "";
        int pictures, steps;
        boolean thinking, waits;
        JSONArray tools = new JSONArray();
    }
    interface Listener { void changed(); void finished(Msg answer); }

    final Map<String, Msg> messages = new HashMap<>();
    List<String> order = new ArrayList<>();
    String session, title = "새 대화", model, effort, trouble = "";
    boolean running, waiting, sending;
    JSONArray models = new JSONArray(), sessions = new JSONArray();
    private final Context c;
    private final Listener listener;
    private final Handler main = new Handler(Looper.getMainLooper());
    private boolean wanted, known;
    private volatile int turn;
    private volatile HttpURLConnection open;

    Chat(Context c, Listener listener) {
        this.c = c;
        this.listener = listener;
        session = Prefs.of(c).getString("chat", "");
        model = Prefs.of(c).getString("model", "");
        effort = Prefs.of(c).getString("effort", "");
    }

    private interface Work { JSONObject run() throws Exception; }
    private interface Then { void with(JSONObject o, String error); }
    private void ask(final Work w, final Then then) {
        new Thread(() -> {
            JSONObject o = null;
            String error = "";
            try { o = w.run(); } catch (Throwable t) { error = Net.why(t); }
            final JSONObject got = o;
            final String why = error;
            main.post(() -> then.with(got, why));
        }, "venice-chat").start();
    }

    JSONObject spec() {
        for (int i = 0; i < models.length(); i++) if (models.optJSONObject(i).optString("id").equals(model)) return models.optJSONObject(i);
        return null;
    }
    String modelName() { JSONObject m = spec(); return m != null ? m.optString("name") : model.isEmpty() ? "모델" : model; }
    JSONArray efforts() { JSONObject m = spec(); JSONArray e = m == null ? null : m.optJSONArray("efforts"); return e == null ? new JSONArray() : e; }
    Msg last() { return order.isEmpty() ? null : messages.get(order.get(order.size() - 1)); }

    /** The models and the other chats. */
    void overview() {
        ask(() -> Net.json(c, "GET", "chat", null), (o, error) -> {
            if (o == null) { trouble = error; listener.changed(); return; }
            trouble = "";
            models = o.optJSONArray("models");
            sessions = o.optJSONArray("sessions");
            if (models == null) models = new JSONArray();
            if (sessions == null) sessions = new JSONArray();
            if (spec() == null) model = o.optString("defaultModel");
            listener.changed();
        });
    }

    void choose(String nextModel, String nextEffort) {
        known = true;
        model = nextModel;
        effort = nextEffort;
        Prefs.of(c).edit().putString("model", model).putString("effort", effort).apply();
        listener.changed();
    }

    /** Another conversation; "" starts a new one with the next message. */
    void go(String id) {
        stop();
        session = id;
        Prefs.of(c).edit().putString("chat", id).apply();
        messages.clear();
        known = false;
        order = new ArrayList<>();
        title = "새 대화";
        running = waiting = false;
        trouble = "";
        listener.changed();
        follow();
    }

    /** Keeps the conversation up to date from now on. */
    void follow() {
        if (wanted || session.isEmpty()) return;
        wanted = true;
        final int mine = ++turn;
        final String id = session;
        new Thread(() -> listen(mine, id), "venice-chat-live").start();
    }
    void stop() {
        wanted = false;
        turn++;
        final HttpURLConnection h = open;
        open = null;
        if (h != null) new Thread(h::disconnect).start();
    }

    private void listen(final int mine, String id) {
        int failures = 0;
        while (mine == turn) {
            HttpURLConnection h = null;
            try {
                h = Net.open(c, "chat/" + id, 30000);
                open = h;
                int code = h.getResponseCode();
                if (code == 404) { main.post(() -> { if (mine == turn) go(""); }); return; }
                if (code != 200) throw new Exception("서버가 오류 " + code + "을(를) 돌려줬어요.");
                try (BufferedReader in = new BufferedReader(new InputStreamReader(h.getInputStream(), StandardCharsets.UTF_8))) {
                    boolean first = true;
                    for (String line; mine == turn && (line = in.readLine()) != null; ) {
                        if (line.isEmpty()) continue;
                        failures = 0;
                        final JSONObject o = new JSONObject(line);
                        final boolean fresh = first;
                        first = false;
                        main.post(() -> { if (mine == turn) take(o, fresh); });
                    }
                }
            } catch (Throwable t) {
                if (mine != turn) return;
                final String why = Net.why(t);
                if (++failures > 2) main.post(() -> { if (mine == turn) { trouble = why; listener.changed(); } });
            } finally { if (h != null) h.disconnect(); }
            try { Thread.sleep(Math.min(15000, 800L << Math.min(failures, 4))); } catch (InterruptedException e) { return; }
        }
    }

    private void take(JSONObject o, boolean fresh) {
        trouble = "";
        if (fresh) messages.clear();
        JSONArray list = o.optJSONArray("messages"), ids = o.optJSONArray("order");
        for (int i = 0; list != null && i < list.length(); i++) {
            JSONObject j = list.optJSONObject(i);
            Msg m = new Msg(), old = messages.get(j.optString("id"));
            m.id = j.optString("id");
            m.role = j.optString("role");
            m.text = j.has("add") ? (old == null ? "" : old.text) + j.optString("add") : j.optString("text");
            m.error = j.optString("error");
            m.pictures = j.optInt("pictures");
            m.steps = j.optInt("steps");
            m.thinking = j.optBoolean("thinking");
            m.waits = j.optBoolean("waits");
            if (j.optJSONArray("tools") != null) m.tools = j.optJSONArray("tools");
            messages.put(m.id, m);
        }
        if (ids != null) {
            order = new ArrayList<>();
            for (int i = 0; i < ids.length(); i++) order.add(ids.optString(i));
        }
        boolean before = running;
        JSONObject s = o.optJSONObject("session");
        if (s != null) {
            title = s.optString("title");
            running = s.optBoolean("running");
            waiting = s.optString("waiting").equals("approval");
            if (!s.optString("error").isEmpty() && !running) trouble = s.optString("error");
            // The chat brings its own choice when it is opened; afterwards the phone's choice counts
            if (!known) {
                known = true;
                if (!s.optString("model").isEmpty()) { model = s.optString("model"); effort = s.optString("effort"); }
            }
        }
        listener.changed();
        if (before && !running) {
            Msg m = last();
            listener.finished(m != null && m.role.equals("assistant") ? m : null);
        }
    }

    interface Sent { void done(boolean ok); }
    /** shot: what ControlService.share() returned, or null. */
    void send(final String text, final JSONObject shot, final Sent sent) {
        if (sending) return;
        sending = true;
        trouble = "";
        final Msg m = new Msg();
        m.id = "local";
        m.role = "user";
        m.text = text;
        m.pictures = shot != null && (shot.has("image") || shot.has("camera")) ? 1 : 0;
        messages.put(m.id, m);
        order.add(m.id);
        listener.changed();
        ask(() -> {
            JSONObject body = new JSONObject().put("text", text).put("model", model).put("effort", effort);
            if (!session.isEmpty()) body.put("session", session);
            if (shot != null) for (String k : new String[] { "image", "screen", "app", "camera" }) if (shot.has(k)) body.put(k, shot.get(k));
            return Net.json(c, "POST", "chat", body);
        }, (o, error) -> {
            sending = false;
            if (o == null) {
                order.remove("local");
                trouble = error;
                sent.done(false);
                listener.changed();
                return;
            }
            running = true;
            if (!o.optString("session").equals(session)) {
                stop();
                known = true;
                session = o.optString("session");
                Prefs.of(c).edit().putString("chat", session).apply();
            }
            sent.done(true);
            listener.changed();
            follow();
        });
    }

    void halt() {
        ask(() -> Net.json(c, "POST", "../runtime/sessions/" + session + "/stop", new JSONObject()), (o, error) -> { if (o == null) { trouble = error; listener.changed(); } });
    }
    void answer(final String approval, final boolean yes) {
        ask(() -> Net.json(c, "POST", "../agent/approve", new JSONObject().put("approvalId", approval).put("decision", yes ? "approve" : "reject")),
            (o, error) -> { if (o == null || !o.optBoolean("ok")) { trouble = o == null ? error : o.optString("message"); listener.changed(); } });
    }
}
