package app.mobilellm.backgroundwork

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log

/**
 * Keeps the app running while it writes a reply. Without a foreground service
 * Android may freeze the app when the screen turns off or another app covers
 * it, and the reply stops. The wake lock keeps the processor going meanwhile.
 */
class BackgroundWorkService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action != ACTION_START) {
      stopSelf()
      return START_NOT_STICKY
    }
    val notification = notification(intent.getStringExtra(EXTRA_TITLE) ?: "Working")
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
      if (wakeLock?.isHeld != true) {
        wakeLock = getSystemService(PowerManager::class.java)
          .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MobileLLM:reply")
          .apply { acquire(MAX_WAKE_MS) }
      }
    } catch (e: Exception) {
      Log.w(TAG, "Can't keep running in the background: ${e.message}")
      stopSelf()
    }
    return START_NOT_STICKY
  }

  /** Swiped away from recents: the JS side is going too, so nothing would stop this service. */
  override fun onTaskRemoved(rootIntent: Intent?) = stopSelf()

  override fun onDestroy() {
    wakeLock?.takeIf { it.isHeld }?.release()
    wakeLock = null
    super.onDestroy()
  }

  private fun notification(title: String): Notification {
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      getSystemService(NotificationManager::class.java).createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Writing replies", NotificationManager.IMPORTANCE_LOW)
      )
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE)
    }
    return builder
      .setSmallIcon(android.R.drawable.stat_notify_chat)
      .setContentTitle(title)
      .setContentText("Closing the app may stop it.")
      .setContentIntent(open)
      .setOngoing(true)
      .build()
  }

  companion object {
    const val ACTION_START = "app.mobilellm.backgroundwork.START"
    const val ACTION_STOP = "app.mobilellm.backgroundwork.STOP"
    const val EXTRA_TITLE = "title"
    private const val TAG = "BackgroundWork"
    private const val CHANNEL_ID = "replies"
    private const val NOTIFICATION_ID = 4101
    /** A safety net: a reply that hangs can't drain the battery for longer than this. */
    private const val MAX_WAKE_MS = 15 * 60 * 1000L
  }
}
