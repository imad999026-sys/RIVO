package app.rivo.social.voice

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat

/**
 * Android Foreground Service for RIVO Floating Mini Voice Room.
 * Keeps microphone and room audio alive in background with persistent notification:
 * "In voice room: <name>" plus Mute and Leave quick actions.
 *
 * Register in AndroidManifest.xml with:
 *   android:foregroundServiceType="microphone|mediaPlayback"
 */
class VoiceRoomForegroundService : Service() {

    companion object {
        const val CHANNEL_ID = "rivo_voice_room_channel"
        const val NOTIFICATION_ID = 4108
        const val ACTION_START = "app.rivo.social.voice.START"
        const val ACTION_UPDATE = "app.rivo.social.voice.UPDATE"
        const val ACTION_STOP = "app.rivo.social.voice.STOP"
        const val ACTION_TOGGLE_MUTE = "app.rivo.social.voice.TOGGLE_MUTE"
        const val ACTION_LEAVE_ROOM = "app.rivo.social.voice.LEAVE_ROOM"
        const val EXTRA_ROOM_TITLE = "roomTitle"
        const val EXTRA_MUTED = "muted"
        const val BROADCAST_VOICE_ACTION = "app.rivo.social.voice.EVENT"
    }

    private var roomTitle: String = "Voice Room"
    private var isMuted: Boolean = true

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_TOGGLE_MUTE -> {
                isMuted = !isMuted
                sendBroadcast(Intent(BROADCAST_VOICE_ACTION).putExtra("action", "mute"))
                updateNotification()
                return START_STICKY
            }
            ACTION_LEAVE_ROOM -> {
                sendBroadcast(Intent(BROADCAST_VOICE_ACTION).putExtra("action", "leave"))
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_START, ACTION_UPDATE -> {
                roomTitle = intent.getStringExtra(EXTRA_ROOM_TITLE) ?: roomTitle
                isMuted = intent.getBooleanExtra(EXTRA_MUTED, isMuted)
                ensureChannel()
                val notif = buildNotification()
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(
                        NOTIFICATION_ID,
                        notif,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE or
                            ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                    )
                } else {
                    startForeground(NOTIFICATION_ID, notif)
                }
            }
        }
        return START_STICKY
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java)
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Active Voice Room",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Shows when you are connected to a RIVO voice room"
                setShowBadge(false)
            }
            manager?.createNotificationChannel(channel)
        }
    }

    private fun updateNotification() {
        val manager = getSystemService(NotificationManager::class.java)
        manager?.notify(NOTIFICATION_ID, buildNotification())
    }

    private fun buildNotification(): Notification {
        val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
        val contentPending = PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val mutePending = PendingIntent.getService(
            this,
            1,
            Intent(this, VoiceRoomForegroundService::class.java).setAction(ACTION_TOGGLE_MUTE),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val leavePending = PendingIntent.getService(
            this,
            2,
            Intent(this, VoiceRoomForegroundService::class.java).setAction(ACTION_LEAVE_ROOM),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("In voice room: $roomTitle")
            .setContentText(if (isMuted) "Microphone muted · Tap to return" else "Microphone live · Tap to return")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setOngoing(true)
            .setContentIntent(contentPending)
            .addAction(0, if (isMuted) "Unmute" else "Mute", mutePending)
            .addAction(0, "Leave", leavePending)
            .build()
    }
}
