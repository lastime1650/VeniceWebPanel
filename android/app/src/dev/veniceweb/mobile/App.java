package dev.veniceweb.mobile;

import android.app.Application;
import android.util.Log;

/** Keeps the text of a crash, so the next connection can report it to the user's own server. */
public class App extends Application {
    @Override public void onCreate() {
        super.onCreate();
        final Thread.UncaughtExceptionHandler before = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            try { Prefs.of(this).edit().putString("crash", Log.getStackTraceString(error)).commit(); } catch (Throwable ignored) {}
            if (before != null) before.uncaughtException(thread, error);
        });
    }
}
