package dev.veniceweb.mobile;

import android.content.Intent;
import android.graphics.Typeface;
import android.net.Uri;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.TextPaint;
import android.text.style.BackgroundColorSpan;
import android.text.style.ClickableSpan;
import android.text.style.ForegroundColorSpan;
import android.text.style.RelativeSizeSpan;
import android.text.style.StyleSpan;
import android.text.style.TypefaceSpan;
import android.view.View;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** The little Markdown a small chat needs: headings, lists, bold, code and links. */
final class Rich {
    private static final Pattern INLINE = Pattern.compile("\\*\\*(.+?)\\*\\*|`([^`\\n]+)`|!?\\[([^\\]\\n]*)\\]\\((https?://[^)\\s]+)[^)]*\\)|(https?://[^\\s<>\"')\\]]+)");
    private Rich() {}

    static CharSequence format(String text) {
        SpannableStringBuilder out = new SpannableStringBuilder();
        boolean code = false;
        for (String line : text.trim().split("\n", -1)) {
            if (line.trim().startsWith("```")) { code = !code; continue; }
            if (out.length() > 0) out.append('\n');
            int from = out.length();
            if (code) {
                out.append(line.isEmpty() ? " " : line);
                mono(out, from);
                continue;
            }
            String t = line.replaceAll("\\s+$", "");
            Matcher head = Pattern.compile("^#{1,6}\\s+").matcher(t);
            if (head.find()) {
                inline(out, t.substring(head.end()));
                out.setSpan(new StyleSpan(Typeface.BOLD), from, out.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                out.setSpan(new RelativeSizeSpan(1.08f), from, out.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            } else if (t.matches("^\\s*([-*_])\\1{2,}$")) out.append("———");
            else inline(out, t.replaceFirst("^(\\s*)[-*+]\\s+", "$1• ").replaceFirst("^\\s*>\\s?", "│ "));
        }
        return out;
    }

    private static void mono(SpannableStringBuilder out, int from) {
        out.setSpan(new TypefaceSpan("monospace"), from, out.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        out.setSpan(new RelativeSizeSpan(.92f), from, out.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        out.setSpan(new BackgroundColorSpan(0x1FFFFFFF), from, out.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
    }

    private static void inline(SpannableStringBuilder out, String t) {
        Matcher m = INLINE.matcher(t);
        int at = 0;
        while (m.find()) {
            out.append(t, at, m.start());
            int from = out.length();
            if (m.group(1) != null) {
                out.append(m.group(1));
                out.setSpan(new StyleSpan(Typeface.BOLD), from, out.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            } else if (m.group(2) != null) {
                out.append(m.group(2));
                mono(out, from);
            } else {
                final String url = m.group(4) != null ? m.group(4) : m.group(5);
                out.append(m.group(3) != null && !m.group(3).isEmpty() ? m.group(3) : url);
                out.setSpan(new ClickableSpan() {
                    @Override public void onClick(View v) {
                        try { v.getContext().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) {}
                    }
                    @Override public void updateDrawState(TextPaint p) { p.setColor(Glass.SKY); }
                }, from, out.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                out.setSpan(new ForegroundColorSpan(Glass.SKY), from, out.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            }
            at = m.end();
        }
        out.append(t, at, t.length());
    }
}
