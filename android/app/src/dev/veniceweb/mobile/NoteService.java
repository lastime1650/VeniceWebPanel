package dev.veniceweb.mobile;

import android.app.ActivityOptions;
import android.app.Notification;
import android.app.PendingIntent;
import android.app.RemoteInput;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** Reads the notifications of the phone and can open, answer or dismiss one. Optional permission. */
public class NoteService extends NotificationListenerService {
    static volatile NoteService live;
    private final List<StatusBarNotification> shown = new ArrayList<>();

    @Override public void onListenerConnected() { live = this; Link.changed(); }
    @Override public void onListenerDisconnected() { live = null; Link.changed(); }
    @Override public void onDestroy() { live = null; super.onDestroy(); }

    private static String text(Bundle b, String key) { CharSequence c = b.getCharSequence(key); return c == null ? "" : c.toString(); }

    JSONObject perform(JSONObject cmd) throws Exception {
        String action = cmd.optString("action", "list");
        if (action.equals("list")) return list();
        int n = cmd.optInt("n");
        if (n < 1 || n > shown.size()) throw new Exception(n + "번 알림이 목록에 없어요. 먼저 목록을 받으세요.");
        StatusBarNotification s = shown.get(n - 1);
        Notification.Action[] buttons = s.getNotification().actions == null ? new Notification.Action[0] : s.getNotification().actions;
        switch (action) {
            case "open":
                if (s.getNotification().contentIntent == null) throw new Exception("이 알림은 열 수 있는 화면이 없어요.");
                send(s.getNotification().contentIntent, null);
                return new JSONObject().put("did", "Opened the notification.");
            case "dismiss":
                if (!s.isClearable()) throw new Exception("이 알림은 지울 수 없어요.");
                cancelNotification(s.getKey());
                return new JSONObject().put("did", "Dismissed the notification.");
            case "press": {
                int b = cmd.optInt("button");
                if (b < 1 || b > buttons.length) throw new Exception("이 알림에는 " + b + "번 버튼이 없어요.");
                send(buttons[b - 1].actionIntent, null);
                return new JSONObject().put("did", "Pressed \"" + buttons[b - 1].title + "\".");
            }
            case "reply": {
                for (Notification.Action a : buttons) {
                    if (a.getRemoteInputs() == null) continue;
                    for (RemoteInput r : a.getRemoteInputs()) if (r.getAllowFreeFormInput()) {
                        Bundle words = new Bundle();
                        words.putCharSequence(r.getResultKey(), cmd.getString("text"));
                        Intent i = new Intent();
                        RemoteInput.addResultsToIntent(a.getRemoteInputs(), i, words);
                        send(a.actionIntent, i);
                        return new JSONObject().put("did", "Sent the reply.");
                    }
                }
                throw new Exception("이 알림에는 바로 답장할 수 없어요. 앱을 열어 답하세요.");
            }
            default: throw new Exception("모르는 동작이에요: " + action);
        }
    }

    private void send(PendingIntent p, Intent fill) throws Exception {
        Bundle options = null;
        if (Build.VERSION.SDK_INT >= 34) options = ActivityOptions.makeBasic().setPendingIntentBackgroundActivityStartMode(ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED).toBundle();
        p.send(this, 0, fill, null, null, null, options);
    }

    private JSONObject list() throws Exception {
        shown.clear();
        JSONArray out = new JSONArray();
        for (StatusBarNotification s : getActiveNotifications()) {
            Notification n = s.getNotification();
            Bundle b = n.extras;
            String title = text(b, Notification.EXTRA_TITLE), text = text(b, Notification.EXTRA_BIG_TEXT);
            if (text.isEmpty()) text = text(b, Notification.EXTRA_TEXT);
            if (s.getPackageName().equals(getPackageName()) || (title.isEmpty() && text.isEmpty()) || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) continue;
            shown.add(s);
            JSONArray buttons = new JSONArray();
            boolean reply = false;
            if (n.actions != null) for (Notification.Action a : n.actions) { buttons.put(String.valueOf(a.title)); reply |= a.getRemoteInputs() != null; }
            String app = s.getPackageName();
            try { app = String.valueOf(getPackageManager().getApplicationLabel(getPackageManager().getApplicationInfo(app, 0))); } catch (Exception ignored) {}
            out.put(new JSONObject().put("n", shown.size()).put("app", app).put("title", title).put("text", text.length() > 600 ? text.substring(0, 600) + "…" : text)
                .put("at", s.getPostTime()).put("buttons", buttons).put("reply", reply).put("fixed", !s.isClearable()));
            if (shown.size() >= 60) break;
        }
        return new JSONObject().put("notifications", out);
    }
}
