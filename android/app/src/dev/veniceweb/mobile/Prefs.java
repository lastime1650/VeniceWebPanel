package dev.veniceweb.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.UUID;

/** What the app remembers. */
final class Prefs {
    private Prefs() {}

    static SharedPreferences of(Context c) { return c.getSharedPreferences("venice", Context.MODE_PRIVATE); }

    static String id(Context c) {
        String id = of(c).getString("id", "");
        if (id.isEmpty()) {
            id = UUID.randomUUID().toString();
            of(c).edit().putString("id", id).apply();
        }
        return id;
    }

    static String server(Context c) { return of(c).getString("server", ""); }
    static boolean on(Context c) { return of(c).getBoolean("on", false); }

    /** "my-pc.example.ts.net", "100.80.1.2" or a whole address → scheme://host[:port], or "" when it cannot be one. */
    static String clean(String text) {
        String s = text == null ? "" : text.trim();
        if (s.isEmpty() || s.contains(" ")) return "";
        if (!s.matches("(?i)^https?://.*")) {
            String host = s.replaceAll("[/?#].*$", "");
            boolean port = host.matches(".*:\\d+$");
            boolean ip = host.matches("^\\d+\\.\\d+\\.\\d+\\.\\d+(:\\d+)?$");
            boolean named = host.contains(".");
            // A full name is served over HTTPS; a bare address or PC name is the studio's own port
            s = (named && !ip && !port ? "https://" + host : "http://" + host + (port ? "" : ":3847"));
        }
        android.net.Uri u = android.net.Uri.parse(s);
        if (u.getHost() == null || u.getHost().isEmpty()) return "";
        return u.getScheme().toLowerCase(java.util.Locale.ROOT) + "://" + u.getEncodedAuthority();
    }
}
