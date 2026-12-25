package dev.veniceweb.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/** The one lasting notification: it says when the phone is linked or being operated, opens the app and the small chat, and can cut the link. */
final class Notes {
    private Notes() {}

    /** While the microphone or the camera is on. */
    @SuppressWarnings("deprecation")
    static Notification sense(Context c, boolean mic, boolean camera) {
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel("voice", "핸즈프리 대화", NotificationManager.IMPORTANCE_LOW);
            channel.setShowBadge(false);
            ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).createNotificationChannel(channel);
            b = new Notification.Builder(c, "voice");
        } else b = new Notification.Builder(c).setPriority(Notification.PRIORITY_LOW);
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        PendingIntent chat = PendingIntent.getBroadcast(c, 2, new Intent(c, StopReceiver.class).setAction(StopReceiver.CHAT), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        PendingIntent end = PendingIntent.getBroadcast(c, 3, new Intent(c, StopReceiver.class).setAction(StopReceiver.HUSH), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        PendingIntent blind = PendingIntent.getBroadcast(c, 4, new Intent(c, StopReceiver.class).setAction(StopReceiver.BLIND), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        b.setSmallIcon(R.drawable.spark).setColor(0xFF818CF8).setContentTitle(mic ? "핸즈프리로 대화하고 있어요" : "카메라를 보여 주고 있어요")
            .setContentText(mic && camera ? "마이크와 카메라가 켜져 있어요" : mic ? "마이크가 켜져 있어요" : "메시지를 보낼 때 카메라 그림이 함께 가요").setContentIntent(chat)
            .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false).setCategory(Notification.CATEGORY_SERVICE);
        if (camera) b.addAction(new Notification.Action.Builder(null, "카메라 끄기", blind).build());
        if (mic) b.addAction(new Notification.Action.Builder(null, "핸즈프리 끝내기", end).build());
        return b.build();
    }

    @SuppressWarnings("deprecation")
    static Notification build(Context c, String title, String text) {
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager m = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            NotificationChannel channel = new NotificationChannel("link", "연결 상태", NotificationManager.IMPORTANCE_LOW);
            channel.setShowBadge(false);
            m.createNotificationChannel(channel);
            b = new Notification.Builder(c, "link");
        } else b = new Notification.Builder(c).setPriority(Notification.PRIORITY_LOW);
        PendingIntent open = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getBroadcast(c, 0, new Intent(c, StopReceiver.class), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        // Android 14 lets a lasting notification be swiped away: then it asks to be shown again
        PendingIntent pin = PendingIntent.getBroadcast(c, 1, new Intent(c, StopReceiver.class).setAction(StopReceiver.PIN), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        PendingIntent chat = PendingIntent.getBroadcast(c, 2, new Intent(c, StopReceiver.class).setAction(StopReceiver.CHAT), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        Notification n = b.setSmallIcon(R.drawable.spark).setColor(0xFF818CF8).setContentTitle(title).setContentText(text).setContentIntent(open)
            .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
            .setDeleteIntent(pin).setCategory(Notification.CATEGORY_SERVICE)
            .addAction(new Notification.Action.Builder(null, "대화 열기", chat).build())
            .addAction(new Notification.Action.Builder(null, "연결 끊기", stop).build()).build();
        n.flags |= Notification.FLAG_NO_CLEAR | Notification.FLAG_ONGOING_EVENT;
        return n;
    }
}
