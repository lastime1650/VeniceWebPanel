package dev.veniceweb.mobile;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** Requests of the phone to its server, besides the link itself. */
final class Net {
    private Net() {}

    /** A path of /api/mobile; "../x" is /api/x. */
    static HttpURLConnection open(Context c, String path, int readTimeout) throws Exception {
        String at = path.startsWith("../") ? "/api/" + path.substring(3) : "/api/mobile/" + path;
        HttpURLConnection h = (HttpURLConnection) new URL(Prefs.server(c) + at).openConnection();
        h.setConnectTimeout(12000);
        h.setReadTimeout(readTimeout);
        return h;
    }
    /** A POST whose body is written piece by piece as it comes into being. */
    static HttpURLConnection upload(Context c, String path) throws Exception {
        HttpURLConnection h = open(c, path, 60000);
        h.setRequestMethod("POST");
        h.setDoOutput(true);
        h.setRequestProperty("Content-Type", "application/octet-stream");
        h.setChunkedStreamingMode(16 * 1024);
        return h;
    }
    static long copy(InputStream in, OutputStream out) throws Exception {
        byte[] part = new byte[64 * 1024];
        long all = 0;
        for (int n; (n = in.read(part)) > 0; all += n) out.write(part, 0, n);
        return all;
    }

    /** An answer of the server that is an error, in its own words. */
    static final class Said extends Exception { Said(String m) { super(m); } }

    static JSONObject json(Context c, String method, String path, JSONObject body) throws Exception {
        HttpURLConnection h = open(c, path, 45000);
        try {
            h.setRequestMethod(method);
            if (body != null) {
                byte[] data = body.toString().getBytes(StandardCharsets.UTF_8);
                h.setDoOutput(true);
                h.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                h.setFixedLengthStreamingMode(data.length);
                try (OutputStream out = h.getOutputStream()) { out.write(data); }
            }
            int code = h.getResponseCode();
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            try (InputStream in = code < 400 ? h.getInputStream() : h.getErrorStream()) { if (in != null) copy(in, all); }
            JSONObject o = null;
            try { o = new JSONObject(all.toString("UTF-8")); } catch (org.json.JSONException ignored) {}
            if (code >= 400 || o == null)
                throw new Said(o != null && !o.optString("error").isEmpty() ? o.optString("error") : "PC의 VeniceWeb 서버를 다시 실행하면 쓸 수 있어요.");
            return o;
        } finally { h.disconnect(); }
    }
    static String why(Throwable t) {
        return t instanceof Said ? t.getMessage() : t instanceof java.io.IOException ? "서버에 닿지 않아요. PC와 VPN이 켜져 있는지 확인하세요." : String.valueOf(t.getMessage());
    }
}
