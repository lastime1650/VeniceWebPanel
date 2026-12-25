package dev.veniceweb.mobile;

import android.annotation.TargetApi;
import android.content.Context;
import android.security.advancedprotection.AdvancedProtectionManager;

/** Android 16+: the mode that blocks accessibility services like this one. */
@TargetApi(36)
final class Guard {
    private Guard() {}
    static boolean on(Context c) {
        try {
            AdvancedProtectionManager m = c.getSystemService(AdvancedProtectionManager.class);
            return m != null && m.isAdvancedProtectionEnabled();
        } catch (Throwable t) { return false; }
    }
}
