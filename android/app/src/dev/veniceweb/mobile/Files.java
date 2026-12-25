package dev.veniceweb.mobile;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.MediaScannerConnection;
import android.os.Build;
import android.os.Environment;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.util.Arrays;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.json.JSONArray;
import org.json.JSONObject;

/** The phone's storage: look, tidy, and send files both ways. */
final class Files {
    private Files() {}

    static boolean allowed(Context c) {
        return Build.VERSION.SDK_INT >= 30 ? Environment.isExternalStorageManager()
            : c.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }
    private static File at(Context c, String path) throws Exception {
        if (!allowed(c)) throw new Exception("폰 앱에서 \"파일\" 권한을 켜야 파일을 다룰 수 있어요.");
        String p = path == null ? "" : path.trim();
        File root = Environment.getExternalStorageDirectory();
        if (p.isEmpty() || p.equals("~") || p.equals("/")) return root;
        if (p.startsWith("~/")) p = p.substring(2);
        return p.startsWith("/") ? new File(p) : new File(root, p);
    }
    private static JSONObject facts(File f) throws Exception {
        return new JSONObject().put("name", f.getName()).put("dir", f.isDirectory()).put("size", f.isDirectory() ? 0 : f.length()).put("at", f.lastModified());
    }
    private static void scan(Context c, File... files) {
        String[] paths = new String[files.length];
        for (int i = 0; i < files.length; i++) paths[i] = files[i].getAbsolutePath();
        MediaScannerConnection.scanFile(c, paths, null, null); // galleries and file apps see the change
    }

    static JSONObject tidy(Context c, JSONObject cmd) throws Exception {
        String action = cmd.optString("action", "list");
        File f = at(c, cmd.optString("path"));
        JSONObject out = new JSONObject().put("path", f.getAbsolutePath());
        if (action.equals("mkdir")) {
            if (!f.isDirectory() && !f.mkdirs()) throw new Exception("폴더를 만들지 못했어요: " + f);
            return out.put("did", "Created the folder.");
        }
        if (!f.exists()) throw new Exception("폰에 없는 경로예요: " + f);
        switch (action) {
            case "list": {
                if (!f.isDirectory()) return out.put("files", new JSONArray().put(facts(f)));
                File[] all = f.listFiles();
                if (all == null) throw new Exception("안드로이드가 이 폴더를 열어 주지 않아요: " + f);
                boolean recent = cmd.optString("sort").equals("recent");
                Arrays.sort(all, (a, b) -> recent ? Long.compare(b.lastModified(), a.lastModified())
                    : a.isDirectory() != b.isDirectory() ? (a.isDirectory() ? -1 : 1) : a.getName().compareToIgnoreCase(b.getName()));
                JSONArray list = new JSONArray();
                for (int i = 0; i < Math.min(300, all.length); i++) list.put(facts(all[i]));
                return out.put("files", list).put("total", all.length);
            }
            case "delete": {
                if (f.isDirectory() && f.list() != null && f.list().length > 0 && !cmd.optBoolean("recursive")) throw new Exception("비어 있지 않은 폴더예요. 안의 파일까지 지우려면 recursive를 켜세요.");
                if (f.equals(Environment.getExternalStorageDirectory())) throw new Exception("저장소 전체는 지울 수 없어요.");
                erase(f);
                scan(c, f);
                return out.put("did", "Deleted " + f + ".");
            }
            case "move": {
                File to = at(c, cmd.getString("to"));
                if (to.isDirectory()) to = new File(to, f.getName());
                if (to.exists()) throw new Exception("옮길 자리에 이미 파일이 있어요: " + to);
                if (!f.renameTo(to)) throw new Exception("옮기지 못했어요: " + to);
                scan(c, f, to);
                return out.put("did", "Moved to " + to + ".");
            }
            default: throw new Exception("모르는 동작이에요: " + action);
        }
    }
    private static void erase(File f) throws Exception {
        // A link to a folder is removed itself, never what it points to
        boolean link = !f.getCanonicalFile().equals(new File(f.getParentFile().getCanonicalFile(), f.getName()));
        File[] kids = f.isDirectory() && !link ? f.listFiles() : null;
        if (kids != null) for (File k : kids) erase(k);
        if (!f.delete()) throw new Exception("지우지 못했어요: " + f);
    }

    /** Phone to server. A folder travels as one ZIP. */
    static JSONObject pull(Context c, JSONObject cmd) throws Exception {
        File f = at(c, cmd.optString("path"));
        if (!f.exists()) throw new Exception("폰에 없는 파일이에요: " + f);
        boolean zip = f.isDirectory();
        HttpURLConnection h = Net.upload(c, "file/" + cmd.getString("token"));
        try {
            try (OutputStream out = h.getOutputStream()) {
                if (zip) try (ZipOutputStream z = new ZipOutputStream(out)) { pack(f, f.getName() + "/", z); }
                else try (InputStream in = new FileInputStream(f)) { Net.copy(in, out); }
            }
            if (h.getResponseCode() != 200) throw new Exception("서버가 파일을 받지 못했어요 (" + h.getResponseCode() + ").");
        } finally { h.disconnect(); }
        return new JSONObject().put("name", f.getName() + (zip ? ".zip" : "")).put("path", f.getAbsolutePath()).put("size", zip ? -1 : f.length());
    }
    private static void pack(File dir, String at, ZipOutputStream z) throws Exception {
        File[] kids = dir.listFiles();
        if (kids == null) return;
        for (File k : kids) {
            if (k.isDirectory()) { pack(k, at + k.getName() + "/", z); continue; }
            z.putNextEntry(new ZipEntry(at + k.getName()));
            try (InputStream in = new FileInputStream(k)) { Net.copy(in, z); }
            z.closeEntry();
        }
    }

    /** Server to phone. */
    static JSONObject push(Context c, JSONObject cmd) throws Exception {
        String name = cmd.getString("name").replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_"), path = cmd.optString("path");
        File f = at(c, path.isEmpty() ? "Download" : path);
        if (f.isDirectory() || path.isEmpty() || path.endsWith("/")) f = new File(f, name);
        File dir = f.getParentFile();
        if (!dir.isDirectory() && !dir.mkdirs()) throw new Exception("폴더를 만들지 못했어요: " + dir);
        if (f.exists() && !cmd.optBoolean("overwrite")) throw new Exception("폰에 이미 있는 파일이에요: " + f + ". 덮어쓰려면 overwrite를 켜세요.");
        File part = new File(dir, "." + f.getName() + ".part");
        HttpURLConnection h = Net.open(c, "file/" + cmd.getString("token"), 60000);
        try {
            if (h.getResponseCode() != 200) throw new Exception("서버에서 파일을 받지 못했어요 (" + h.getResponseCode() + ").");
            long got;
            try (InputStream in = h.getInputStream(); OutputStream out = new FileOutputStream(part)) { got = Net.copy(in, out); }
            if (got != cmd.getLong("size")) throw new Exception("파일이 중간에 끊겼어요.");
            if (f.exists() && !f.delete()) throw new Exception("기존 파일을 바꾸지 못했어요: " + f);
            if (!part.renameTo(f)) throw new Exception("파일을 저장하지 못했어요: " + f);
        } finally { h.disconnect(); part.delete(); }
        scan(c, f);
        return new JSONObject().put("path", f.getAbsolutePath()).put("size", f.length());
    }
}
