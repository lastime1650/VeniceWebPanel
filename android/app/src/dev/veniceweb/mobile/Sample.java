package dev.veniceweb.mobile;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** Lets a voice be heard before a hands-free talk begins. */
final class Sample {
    private static volatile int turn;
    private static AudioTrack track;
    private Sample() {}

    static void stop() { turn++; quiet(); }
    private static synchronized void quiet() {
        if (track != null) { try { track.pause(); } catch (IllegalStateException ignored) {} track.release(); track = null; }
    }

    /** From a thread of its own; a second voice ends the first. */
    static void play(Context c, String voice) throws Exception {
        final int mine = ++turn;
        quiet();
        boolean qwen = voice.startsWith("qwen:");
        JSONObject ask = new JSONObject().put("text", "안녕하세요. 이 목소리로 말할게요.").put("engine", qwen ? "qwen" : "xai");
        if (!voice.isEmpty()) ask.put("voice", qwen ? voice.substring(5) : voice);
        HttpURLConnection h = Net.open(c, "../rt/tts", 40000);
        try {
            h.setRequestMethod("POST");
            h.setDoOutput(true);
            h.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            try (OutputStream out = h.getOutputStream()) { out.write(ask.toString().getBytes(StandardCharsets.UTF_8)); }
            if (h.getResponseCode() != 200) throw new Net.Said("목소리를 들려주지 못했어요.");
            int rate = h.getHeaderFieldInt("X-Sample-Rate", 24000);
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            try (InputStream in = h.getInputStream()) { Net.copy(in, all); }
            byte[] pcm = all.toByteArray();
            synchronized (Sample.class) {
                if (mine != turn || pcm.length < 1000) return;
                track = new AudioTrack(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build(),
                    new AudioFormat.Builder().setSampleRate(rate).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build(),
                    pcm.length & ~1, AudioTrack.MODE_STATIC, 0);
                track.write(pcm, 0, pcm.length & ~1);
                track.play();
            }
        } finally { h.disconnect(); }
    }
}
