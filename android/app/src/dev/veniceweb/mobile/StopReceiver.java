package dev.veniceweb.mobile;

import android.accessibilityservice.AccessibilityService;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/** The buttons of the notification, and its return when it was swiped away. */
public class StopReceiver extends BroadcastReceiver {
    static final String PIN = "pin", CHAT = "chat", HUSH = "hush", BLIND = "blind";
    @Override public void onReceive(Context context, Intent intent) {
        String what = intent.getAction();
        ControlService s = ControlService.live;
        if (what == null) Link.turn(context, false);
        else if (s == null) return;
        else if (what.equals(PIN)) s.note();
        else if (what.equals(HUSH)) s.hush();
        else if (what.equals(BLIND)) s.blind();
        else if (what.equals(CHAT)) {
            if (Build.VERSION.SDK_INT >= 31) s.performGlobalAction(AccessibilityService.GLOBAL_ACTION_DISMISS_NOTIFICATION_SHADE);
            else try { context.sendBroadcast(new Intent(Intent.ACTION_CLOSE_SYSTEM_DIALOGS)); } catch (Exception ignored) {}
            s.chat();
        }
    }
}
