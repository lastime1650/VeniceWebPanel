package dev.veniceweb.mobile;

import android.accessibilityservice.AccessibilityService;
import android.annotation.TargetApi;
import android.graphics.Bitmap;
import android.view.Display;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** Screen picture through the accessibility service (Android 11+). In its own class: older phones never load it. */
@TargetApi(30)
final class Shot {
    private Shot() {}

    static Bitmap take(AccessibilityService service) throws Exception {
        int code = 0;
        for (int round = 0; round < 4; round++) {
            final Bitmap[] got = new Bitmap[1];
            final int[] error = new int[1];
            final CountDownLatch done = new CountDownLatch(1);
            service.takeScreenshot(Display.DEFAULT_DISPLAY, Runnable::run, new AccessibilityService.TakeScreenshotCallback() {
                @Override public void onSuccess(AccessibilityService.ScreenshotResult r) {
                    try {
                        Bitmap hard = Bitmap.wrapHardwareBuffer(r.getHardwareBuffer(), r.getColorSpace());
                        if (hard != null) got[0] = hard.copy(Bitmap.Config.ARGB_8888, false);
                    } catch (Throwable t) {
                        error[0] = -1;
                    } finally {
                        r.getHardwareBuffer().close();
                        done.countDown();
                    }
                }
                @Override public void onFailure(int errorCode) { error[0] = errorCode; done.countDown(); }
            });
            if (!done.await(6, TimeUnit.SECONDS)) throw new Exception("화면을 찍는 데 시간이 너무 오래 걸려요.");
            if (got[0] != null) return got[0];
            code = error[0];
            if (code != AccessibilityService.ERROR_TAKE_SCREENSHOT_INTERVAL_TIME_SHORT) break;
            Thread.sleep(400);
        }
        // 6 = ERROR_TAKE_SCREENSHOT_SECURE_WINDOW (Android 14)
        throw new Exception(code == 6 ? "이 화면은 앱이 캡처를 막아 뒀어요. 요소 목록만 쓸 수 있어요." : "화면을 찍지 못했어요 (오류 " + code + ").");
    }
}
